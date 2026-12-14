import { afterEach, describe, expect, it, vi } from "vitest";
import { callGemini, checkGeminiApiKey, GEMINI_FREE_MODEL } from "../server/ai/gemini-provider";

const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("Gemini Free Tier provider", () => {
  afterEach(() => vi.restoreAllMocks());

  it("uses only the allowlisted free alias and maps image data to Gemini inline_data", async () => {
    let capturedUrl = "";
    let capturedBody: Record<string, any> | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      capturedUrl = String(input);
      capturedBody = JSON.parse(String(init?.body));
      return response({
        candidates: [{ content: { parts: [{ text: '{"visibleFacts":[]}' }] } }],
        usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2, totalTokenCount: 6 },
      });
    });

    const result = await callGemini({
      task: "PHOTO_ANALYSIS",
      messages: [{ role: "user", content: [{ type: "text", text: "Inspect." }, { type: "image_url", image_url: { url: "data:image/png;base64,AAAA" } }] }],
      maxTokens: 20,
    });

    expect(capturedUrl).toContain(`/models/${GEMINI_FREE_MODEL}:generateContent`);
    expect(capturedBody?.contents?.[0]?.parts?.[1]?.inline_data).toEqual({ mime_type: "image/png", data: "AAAA" });
    expect(result.provider).toBe("google");
    expect(result.model).toBe(GEMINI_FREE_MODEL);
    expect(result.usage.cost).toBe(0);
  });

  it("requests JSON MIME without the incompatible Gemini responseSchema", async () => {
    let capturedBody: Record<string, any> | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      capturedBody = JSON.parse(String(init?.body));
      return response({ candidates: [{ content: { parts: [{ text: "{}" }] } }] });
    });

    await callGemini({
      task: "RCA",
      messages: [{ role: "user", content: "Return JSON." }],
      responseFormat: { type: "json_schema", json_schema: { name: "test", schema: { type: "object", properties: {} } } },
    });

    expect(capturedBody?.generationConfig?.responseMimeType).toBe("application/json");
    expect(capturedBody?.generationConfig?.responseSchema).toBeUndefined();
  });

  it("normalizes Gemini snake_case vision fields to the existing camelCase contract", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(response({
      candidates: [{ content: { parts: [{ text: "```json\n{\"visible_details\":[\"seal\"],\"potential_defects\":[\"wear\"],\"missing_data\":[\"pressure\"],\"engineer_checks\":[\"inspect\"],\"confidence\":62}\n```" }] } }],
    }));

    const result = await callGemini({
      task: "PHOTO_ANALYSIS",
      messages: [{ role: "user", content: "Return the vision JSON." }],
      responseFormat: { type: "json_schema", json_schema: { name: "vision", schema: { type: "object" } } },
    });

    expect(JSON.parse(result.content)).toEqual({
      visibleFacts: ["seal"],
      possibleDefects: ["wear"],
      missingData: ["pressure"],
      recommendedChecks: ["inspect"],
      confidence: 62,
    });
  });

  it("checks the Gemini model registry without calling inference", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(response({ models: [{ name: `models/${GEMINI_FREE_MODEL}`, supportedGenerationMethods: ["generateContent"] }] }));

    await expect(checkGeminiApiKey("test-key")).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/models?key=");
  });
});
