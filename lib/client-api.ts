type ApiSuccess<T> = {
  ok: true;
  data: T;
};

export type ApiError = {
  ok: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
};

export type ApiResult<T> = ApiSuccess<T> | ApiError;

export async function parseApiResponse<T>(response: Response): Promise<ApiResult<T>> {
  const payload = (await response.json().catch(() => null)) as ApiResult<T> | null;

  if (!payload) {
    return {
      ok: false,
      error: {
        code: "bad_response",
        message: "Пустой или некорректный ответ сервера",
      },
    };
  }

  return payload;
}

export function getErrorMessage(error: ApiError["error"], fallback: string): string {
  if (error.code === "unauthorized") {
    return "Сессия истекла. Войдите снова.";
  }

  if (error.code === "not_found") {
    return "Запись не найдена или у вас нет доступа.";
  }

  if (error.code === "upstream_error") {
    return "Не удалось подключиться к ИИ. Попробуйте еще раз.";
  }

  if (error.message) {
    return error.message;
  }

  return fallback;
}
