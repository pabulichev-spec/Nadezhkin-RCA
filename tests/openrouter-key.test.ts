import { afterEach, describe, expect, it, vi } from "vitest";
import { checkOpenRouterApiKey } from "../server/ai/openrouter-provider";

describe("OpenRouter credential check", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uses GET /api/v1/key and does not call inference", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));

    await expect(checkOpenRouterApiKey("test-key")).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://openrouter.ai/api/v1/key",
      expect.objectContaining({ method: "GET", headers: { Authorization: "Bearer test-key", Accept: "application/json" } }),
    );
  });

  it("reports a blocked or invalid credential without exposing it", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ error: { message: "User not found." } }), { status: 401 }));

    await expect(checkOpenRouterApiKey("secret-key")).resolves.toEqual({
      ok: false,
      kind: "invalid",
      message: "OpenRouter credential is invalid or blocked.",
    });
  });

  it("reports transport failure as unreachable", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("network down"));

    await expect(checkOpenRouterApiKey("test-key")).resolves.toEqual({
      ok: false,
      kind: "unreachable",
      message: "OpenRouter key check timed out or could not be reached.",
    });
  });
});
