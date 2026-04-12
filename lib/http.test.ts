import { describe, expect, it } from "vitest";

import { apiError, apiSuccess } from "./http";

describe("apiSuccess", () => {
  it("wraps payload with ok=true", async () => {
    const response = apiSuccess({ facts: [] }, 201);
    const payload = (await response.json()) as { ok: boolean; data: { facts: unknown[] } };

    expect(response.status).toBe(201);
    expect(payload.ok).toBe(true);
    expect(payload.data.facts).toEqual([]);
  });
});

describe("apiError", () => {
  it("returns structured error payload", async () => {
    const response = apiError({
      code: "bad_request",
      message: "Invalid JSON body",
      status: 400,
    });
    const payload = (await response.json()) as {
      ok: boolean;
      error: { code: string; message: string };
    };

    expect(response.status).toBe(400);
    expect(payload.ok).toBe(false);
    expect(payload.error.code).toBe("bad_request");
    expect(payload.error.message).toBe("Invalid JSON body");
  });
});
