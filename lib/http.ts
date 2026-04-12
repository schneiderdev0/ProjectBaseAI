import { NextResponse } from "next/server";

type ErrorCode =
  | "bad_request"
  | "unauthorized"
  | "conflict"
  | "upstream_error"
  | "db_error"
  | "not_found";

type ApiErrorOptions = {
  message: string;
  code: ErrorCode;
  status?: number;
  details?: unknown;
};

export function apiSuccess<T>(data: T, status = 200) {
  return NextResponse.json({ ok: true, data }, { status });
}

export function apiError(options: ApiErrorOptions) {
  return NextResponse.json(
    {
      ok: false,
      error: {
        code: options.code,
        message: options.message,
        details: options.details,
      },
    },
    { status: options.status ?? 400 },
  );
}
