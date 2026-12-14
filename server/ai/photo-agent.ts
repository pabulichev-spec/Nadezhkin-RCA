import { parseJsonPayload, normalizeAndValidateVision } from "./rca-validator";
import { allowlistedModelIds } from "./free-allowlist";
import { AiGatewayError, type AiRequest, type AiResponse } from "./types";
import { callFreeProvider } from "./provider-router";
import { VISION_RESPONSE_FORMAT } from "./vision-contract";

export type PhotoInput = { evidenceRef: string; imageData: string; note?: string };
export type PhotoFinding = { evidenceRef: string; visibleFacts: string[]; possibleDefects: string[]; hypotheses: string[]; missingData: string[]; recommendedChecks: string[]; confidence: number };
export type PhotoAnalysisResult = { images: PhotoFinding[] };

const PHOTO_SYSTEM_PROMPT = `Ты — Photo Agent системы RCA для промышленного насосного оборудования. Анализируй только непосредственно видимые признаки на переданном изображении. Игнорируй имя файла и примечание как визуальное доказательство. Не определяй скрытое внутреннее состояние и не выдавай визуальную гипотезу за установленную причину. Верни только JSON по заданной схеме. Все пять массивов должны содержать минимум одну непустую строку: если изображение недостаточно информативно, укажи ограничение наблюдения, не оставляй массив пустым и не выдумывай факт. Укажи видимые детали, возможные дефекты, осторожные гипотезы, недостающие данные и конкретные проверки инженера. Не утверждай, что измерения или проверки уже выполнены. Поле confidence обязательно: целое число от 0 до 100, отражающее только уверенность в полноте визуального наблюдения; если кадр черный или неинформативен, укажи низкое значение, но не пропускай поле.`;

function validatePhotoInput(photos: PhotoInput[]) {
  if (!photos.length || photos.length > 10) throw new AiGatewayError("INVALID_AI_RESPONSE", "Photo analysis requires between 1 and 10 images.");
  let total = 0;
  for (const photo of photos) {
    if (typeof photo.evidenceRef !== "string" || !photo.evidenceRef.trim() || typeof photo.imageData !== "string" || !/^data:image\/(jpeg|png|webp);base64,/i.test(photo.imageData) || photo.imageData.length > 7_000_000) {
      throw new AiGatewayError("INVALID_AI_RESPONSE", "Photo evidence payload is invalid.");
    }
    total += photo.imageData.length;
  }
  if (total > 24_000_000) throw new AiGatewayError("INVALID_AI_RESPONSE", "Photo evidence exceeds the 24 MB analysis limit.");
}

function photoRequest(photo: PhotoInput, options?: { model?: string; excludeModels?: string[]; responseFormat?: Record<string, unknown> }): AiRequest {
  return {
    task: "PHOTO_ANALYSIS",
    agentRole: "vision",
    model: options && Object.prototype.hasOwnProperty.call(options, "model") ? options.model : allowlistedModelIds("vision")[0],
    excludeModels: options?.excludeModels,
    messages: [
      { role: "system", content: PHOTO_SYSTEM_PROMPT },
      { role: "user", content: [
        { type: "text", text: "Проведи визуальную инспекцию этого изображения. Не используй примечание как доказательство: " + (photo.note ? "Примечание (только контекст): " + photo.note : "примечание отсутствует") },
        { type: "image_url", image_url: { url: photo.imageData, detail: "auto" } },
      ] },
    ],
    ...(options?.responseFormat ? { responseFormat: options.responseFormat } : {}),
    reasoning: { enabled: false },
    maxTokens: 1400,
  };
}

const RECOVERABLE_PHOTO_ERRORS = ["FREE_QUOTA_EXCEEDED", "MODEL_UNAVAILABLE", "VISION_UNAVAILABLE_FOR_CURRENT_FREE_POOL", "PROVIDER_UNAVAILABLE", "INVALID_AI_RESPONSE", "REQUEST_BLOCKED_BY_ZERO_COST_POLICY"] as const;

function normalizePhotoProviderError(error: unknown) {
  return error instanceof AiGatewayError
    ? error
    : new AiGatewayError("PROVIDER_UNAVAILABLE", "Free vision provider request failed.");
}

export async function runPhotoAnalysis(
  photos: PhotoInput[],
  provider: (request: AiRequest) => Promise<AiResponse> = callFreeProvider,
): Promise<AiResponse> {
  validatePhotoInput(photos);
  const images: PhotoFinding[] = [];
  let promptTokens = 0;
  let completionTokens = 0;
  let providerName: AiResponse["provider"] = "openrouter";
  let modelName = allowlistedModelIds("vision")[0];

  // Analyze separately so every observation is bound to one exact evidence reference.
  for (const photo of photos) {
    let lastError: unknown;
    const attemptedModels: string[] = [];
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const requestedModel = attempt === 0 ? allowlistedModelIds("vision")[0] : undefined;
      try {
        const response = await provider(photoRequest(photo, {
          model: requestedModel,
          excludeModels: attemptedModels,
          // Some free vision endpoints accept images but reject response_format.
          // The second attempt still passes through normalizeAndValidateVision.
          responseFormat: attempt === 0 ? VISION_RESPONSE_FORMAT : undefined,
        }));
        attemptedModels.push(response.model);
        let payload: unknown;
        try { payload = parseJsonPayload(response.content); } catch { throw new AiGatewayError("INVALID_AI_RESPONSE", "Photo Agent returned invalid JSON."); }
        const normalized = normalizeAndValidateVision(payload);
        images.push({ evidenceRef: photo.evidenceRef, ...normalized });
        promptTokens += response.usage.promptTokens ?? 0;
        completionTokens += response.usage.completionTokens ?? 0;
        providerName = response.provider;
        modelName = response.model;
        lastError = undefined;
        break;
      } catch (error) {
        const normalizedError = normalizePhotoProviderError(error);
        lastError = normalizedError;
        if (!RECOVERABLE_PHOTO_ERRORS.includes(normalizedError.code as typeof RECOVERABLE_PHOTO_ERRORS[number])) throw normalizedError;
        const failedModel = normalizedError.modelId ?? requestedModel;
        if (failedModel && !attemptedModels.includes(failedModel)) attemptedModels.push(failedModel);
      }
    }
    if (lastError) throw lastError instanceof Error ? lastError : new AiGatewayError("INVALID_AI_RESPONSE", "Photo Agent did not produce a compatible free response.");
  }

  const result: PhotoAnalysisResult = { images };
  return { content: JSON.stringify(result), model: modelName, provider: providerName, usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens, cost: 0 } };
}
