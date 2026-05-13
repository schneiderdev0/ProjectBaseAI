import { NextRequest, after } from "next/server";

import { requireAuth } from "@/lib/api";
import { processFactBackgroundJob } from "@/lib/jobs/run-background-job";
import { apiError, apiSuccess } from "@/lib/http";
import { buildKeywordSearchOrFilter, type FactSource } from "@/lib/facts";

export const dynamic = "force-dynamic";

type CreateFactInput = {
  text?: string;
  source?: FactSource;
  forceSave?: boolean;
  llmBaseUrl?: string;
};

export async function GET(request: NextRequest) {
  const auth = await requireAuth();
  if (auth.response) {
    return auth.response;
  }

  const tag = request.nextUrl.searchParams.get("tag");
  const q = request.nextUrl.searchParams.get("q");

  let query = auth.supabase
    .from("facts")
    .select("id,title,original_text,normalized_text,tags,source,author_id,created_at,updated_at")
    .eq("is_deleted", false)
    .order("created_at", { ascending: false })
    .limit(100);

  if (tag) {
    query = query.contains("tags", [tag]);
  }

  if (q) {
    query = query.or(buildKeywordSearchOrFilter(q));
  }

  const { data, error } = await query;
  if (error) {
    return apiError({
      code: "db_error",
      message: error.message,
    });
  }

  return apiSuccess({ facts: data ?? [] });
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth();
  if (auth.response) {
    return auth.response;
  }

  const payload = (await request.json().catch(() => null)) as CreateFactInput | null;
  if (!payload) {
    return apiError({
      code: "bad_request",
      message: "Invalid JSON body",
    });
  }

  const text = payload.text?.trim();

  if (!text) {
    return apiError({ code: "bad_request", message: "Field 'text' is required" });
  }

  if (text.length > 10000) {
    return apiError({ code: "bad_request", message: "Text is too long" });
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
      job_type: "fact_create",
      status: "pending",
      payload: {
        text,
        source: payload.source ?? "manual",
        forceSave: payload.forceSave ?? false,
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
    processFactBackgroundJob(jobRow.id, session.access_token).catch((error) => {
      console.error("[jobs] after fact job", error);
    }),
  );

  return apiSuccess({ jobId: jobRow.id, queued: true }, 202);
}
