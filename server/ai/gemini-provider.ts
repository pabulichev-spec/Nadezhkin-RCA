import { ENV } from "../_core/env";
import { AiGatewayError, type AiMessage, type AiRequest, type AiResponse } from "./types";
import { assertTaskCapability } from "./cost-guard";

// This is the only Gemini route permitted by the application. Do not make this
// configurable: an arbitrary model name could silently move traffic to a paid tier.
export const GEMINI_FREE_MODEL = "gemini-flash-lite-latest" as const;
const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta";
const REQUEST_TIMEOUT_MS = 60_000;
const RETRIES = 2;

type GeminiModel = {
  id: string;
  provider: "google";
  free: true;
  inputModalities: string[];
  outputModalities: string[];
  supportedParameters: string[];
  priority: number;
  enabled: boolean;
  pricing: Record<string, string>;
};

type GeminiPart = { text: string } | { inline_data: { mime_type: string; data: string } };

const GEMINI_MODEL: GeminiModel = {
  id: GEMINI_FREE_MODEL,
  provider: "google",
  free: true,
  inputModalities: ["text", "image", "video", "audio"],
  outputModalities: ["text"],
  supportedParameters: ["max_tokens", "response_format"],
  priority: 0,
  enabled: true,
  pricing: { prompt: "0", completion: "0" },
};

function isDataUri(value: string): boolean {
  return value.startsWith("data:") && value.includes(";base64,");
}

function dataUriToInlineData(value: string) {
  const match = /^data:([^;]+);base64,(.+)$/s.exec(value);
  if (!match) return undefined;
  return { mime_type: match[1], data: match[2] };
}

function messageParts(message: AiMessage): GeminiPart[] {
  if (typeof message.content === "string") return [{ text: message.content }];
  return message.content.flatMap<GeminiPart>((part) => {
    if (part.type === "text" && part.text) return [{ text: part.text }];
    const source = part.type === "image_url" ? part.image_url?.url : part.type === "video_url" ? part.video_url?.url : part.file?.file_data;
    if (source && isDataUri(source)) {
      const inlineData = dataUriToInlineData(source);
      if (inlineData) return [{ inline_data: inlineData }];
    }
    return [];
  });
}

function toGeminiContents(messages: AiMessage[]) {
  const systemParts = messages.filter((message) => message.role === "system").flatMap(messageParts);
  const contents = messages
    .filter((message) => message.role !== "system")
    .map((message) => ({
      role: message.role === "assistant" ? "model" : "user",
      parts: messageParts(message),
    }))
    .filter((message) => message.parts.length > 0);
  return { systemParts, contents };
}

function responseSchema(responseFormat?: Record<string, unknown>) {
  if (!responseFormat || responseFormat.type !== "json_schema") return undefined;
  const schema = responseFormat.json_schema;
  if (!schema || typeof schema !== "object") return undefined;
  const candidate = (schema as { schema?: unknown }).schema;
  return candidate && typeof candidate === "object" ? candidate : undefined;
}

function camelizeJsonKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(camelizeJsonKeys);
  if (!value || typeof value !== "object") return value;
  const aliases: Record<string, string> = {
    visibleFeatures: "visibleFacts",
    visibleDetails: "visibleFacts",
    engineerChecks: "recommendedChecks",
    potentialDefects: "possibleDefects",
    cautiousHypotheses: "hypotheses",
  };
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [
    aliases[key.replace(/_([a-z])/g, (_match, character: string) => character.toUpperCase())]
      ?? key.replace(/_([a-z])/g, (_match, character: string) => character.toUpperCase()),
    camelizeJsonKeys(item),
  ]));
}

function normalizeGeminiJson(content: string) {
  const cleaned = content.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "").trim();
  try {
    return JSON.stringify(camelizeJsonKeys(JSON.parse(cleaned)));
  } catch {
    return content;
  }
}

function parseError(status: number, modelId = GEMINI_FREE_MODEL): AiGatewayError {
  if (status === 429) return new AiGatewayError("FREE_QUOTA_EXCEEDED", "Gemini Free Tier quota is temporarily exhausted.", status, modelId);
  if (status === 404) return new AiGatewayError("MODEL_UNAVAILABLE", "The allowlisted Gemini Free Tier model is unavailable.", status, modelId);
  if (status === 401 || status === 403) return new AiGatewayError("PROVIDER_UNAVAILABLE", "Google AI credential is unavailable or blocked.", status, modelId);
  return new AiGatewayError("PROVIDER_UNAVAILABLE", `Gemini API returned HTTP ${status}.`, status, modelId);
}

async function requestGemini(request: AiRequest): Promise<AiResponse> {
  const { systemParts, contents } = toGeminiContents(request.messages);
  if (!contents.length) throw new AiGatewayError("INVALID_AI_RESPONSE", "Gemini request has no usable content.", undefined, GEMINI_FREE_MODEL);
  const generationConfig: Record<string, unknown> = { maxOutputTokens: request.maxTokens ?? 2400 };
  const schema = responseSchema(request.responseFormat);
  if (schema) {
    generationConfig.responseMimeType = "application/json";
    generationConfig.temperature = 0;
  }
  const payload: Record<string, unknown> = { contents, generationConfig };
  if (systemParts.length) payload.systemInstruction = { parts: systemParts };
  const url = `${GEMINI_BASE_URL}/models/${GEMINI_FREE_MODEL}:generateContent?key=${encodeURIComponent(ENV.googleAiApiKey)}`;
  let response: Response | undefined;
  let rawBody = "";
  for (let attempt = 0; attempt <= RETRIES; attempt += 1) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: controller.signal });
      rawBody = await response.text();
      if (response.ok || ![500, 502, 503, 504].includes(response.status) || attempt === RETRIES) break;
    } catch {
      if (attempt === RETRIES) throw new AiGatewayError("PROVIDER_UNAVAILABLE", "Gemini request timed out or could not be reached.", undefined, GEMINI_FREE_MODEL);
    } finally {
      clearTimeout(timeout);
    }
  }
  if (!response) throw new AiGatewayError("PROVIDER_UNAVAILABLE", "Gemini request did not return a response.", undefined, GEMINI_FREE_MODEL);
  if (!response.ok) throw parseError(response.status);
  try {
    const body = JSON.parse(rawBody) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>; usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; totalTokenCount?: number } };
    const content = body.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim();
    if (!content) throw new Error("empty");
    return {
      // Gemini can emit fenced JSON and snake_case even when responseFormat is
      // omitted on a bounded retry. Normalize only parseable JSON; ordinary
      // prose remains unchanged for non-structured tasks.
      content: normalizeGeminiJson(content),
      model: GEMINI_FREE_MODEL,
      provider: "google" as AiResponse["provider"],
      usage: { promptTokens: body.usageMetadata?.promptTokenCount, completionTokens: body.usageMetadata?.candidatesTokenCount, totalTokens: body.usageMetadata?.totalTokenCount, cost: 0 },
    };
  } catch {
    throw new AiGatewayError("INVALID_AI_RESPONSE", "Gemini returned an invalid or empty response.", undefined, GEMINI_FREE_MODEL);
  }
}

export async function callGemini(request: AiRequest): Promise<AiResponse> {
  if (!ENV.googleAiApiKey) throw new AiGatewayError("OPENROUTER_NOT_CONFIGURED", "Google AI is not configured on the server.");
  const needsVision = request.task === "PHOTO_ANALYSIS" || request.task === "VIDEO_ANALYSIS" || request.task === "DOCUMENT_ANALYSIS" || request.messages.some((message) => Array.isArray(message.content) && message.content.some((part) => part.type === "image_url" || part.type === "video_url" || part.type === "file"));
  assertTaskCapability(GEMINI_MODEL, needsVision, Boolean(request.responseFormat));
  return requestGemini(request);
}

export async function checkGeminiApiKey(apiKey = ENV.googleAiApiKey) {
  if (!apiKey) return { ok: false as const, kind: "invalid" as const, message: "Google AI API key is not configured." };
  try {
    const response = await fetch(`${GEMINI_BASE_URL}/models?key=${encodeURIComponent(apiKey)}`, { headers: { Accept: "application/json" } });
    if (!response.ok) {
      return { ok: false as const, kind: response.status === 401 || response.status === 403 ? "invalid" as const : "unreachable" as const, message: response.status === 401 || response.status === 403 ? "Google AI credential is invalid or blocked." : `Google AI model registry returned HTTP ${response.status}.` };
    }
    const payload = (await response.json()) as { models?: Array<{ name?: string; supportedGenerationMethods?: string[] }> };
    const model = payload.models?.find((item) => item.name === `models/${GEMINI_FREE_MODEL}` && item.supportedGenerationMethods?.includes("generateContent"));
    return model ? { ok: true as const } : { ok: false as const, kind: "invalid" as const, message: "The allowlisted Gemini Free Tier model is not available for this key." };
  } catch {
    return { ok: false as const, kind: "unreachable" as const, message: "Google AI model registry timed out or could not be reached." };
  }
}
