import { NextRequest, after } from "next/server";

import { requireAuth } from "@/lib/api";
import { processSearchBackgroundJob } from "@/lib/jobs/run-background-job";
import { apiError, apiSuccess } from "@/lib/http";

export const dynamic = "force-dynamic";

type SearchInput = {
  query?: string;
  llmBaseUrl?: string;
};

export async function POST(request: NextRequest) {
  const auth = await requireAuth();
  if (auth.response) {
    return auth.response;
  }

  const payload = (await request.json().catch(() => null)) as SearchInput | null;
  if (!payload) {
    return apiError({
      code: "bad_request",
      message: "Invalid JSON body",
    });
  }

  const query = payload.query?.trim();
  if (!query) {
    return apiError({
      code: "bad_request",
      message: "Field 'query' is required",
    });
  }

  const {
    data: { session },
  } = await auth.supabase.auth.getSession();
  if (!session?.access_token) {
    return apiError({
      code: "unauthorized",
      message: "Нет активной сессии для фоновой обработки. Войдите снова.",
      status: 401,
    });
  }

  const { data: jobRow, error: jobError } = await auth.supabase
    .from("background_jobs")
    .insert({
      user_id: auth.user.id,
      job_type: "search_answer",
      status: "pending",
      payload: {
        query,
        llmBaseUrl: payload.llmBaseUrl ?? null,
      },
    })
    .select("id")
    .single();

  if (jobError || !jobRow) {
    return apiError({
      code: "db_error",
      message: jobError?.message ?? "Не удалось создать задачу",
    });
  }

  after(() =>
    processSearchBackgroundJob(jobRow.id, session.access_token).catch((error) => {
      console.error("[jobs] after search job", error);
    }),
  );

  return apiSuccess({ jobId: jobRow.id, queued: true }, 202);
}
