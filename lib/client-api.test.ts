import { describe, expect, it } from "vitest";

import { getErrorMessage, parseApiResponse } from "./client-api";

describe("parseApiResponse", () => {
  it("returns success payload as is", async () => {
    const response = new Response(
      JSON.stringify({
        ok: true,
        data: { value: 42 },
      }),
      {
        status: 200,
        headers: {
          "Content-Type": "application/json",
        },
      },
    );

    const payload = await parseApiResponse<{ value: number }>(response);
    expect(payload).toEqual({
      ok: true,
      data: { value: 42 },
    });
  });

  it("returns bad_response on invalid json", async () => {
    const response = new Response("not-json", {
      status: 500,
      headers: {
        "Content-Type": "text/plain",
      },
    });

    const payload = await parseApiResponse(response);
    expect(payload.ok).toBe(false);
    if (!payload.ok) {
      expect(payload.error.code).toBe("bad_response");
    }
  });
});

describe("getErrorMessage", () => {
  it("maps known codes to localized messages", () => {
    expect(getErrorMessage({ code: "unauthorized", message: "Unauthorized" }, "fallback")).toBe(
      "Сессия истекла. Войдите снова.",
    );
    expect(getErrorMessage({ code: "not_found", message: "Not found" }, "fallback")).toBe(
      "Запись не найдена или у вас нет доступа.",
    );
    expect(getErrorMessage({ code: "upstream_error", message: "Upstream" }, "fallback")).toBe(
      "Не удалось подключиться к ИИ. Попробуйте еще раз.",
    );
  });

  it("falls back to server message or fallback", () => {
    expect(getErrorMessage({ code: "db_error", message: "db is down" }, "fallback")).toBe("db is down");
    expect(getErrorMessage({ code: "db_error", message: "" }, "fallback")).toBe("fallback");
  });
});
