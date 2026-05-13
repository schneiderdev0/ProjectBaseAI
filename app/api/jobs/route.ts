import { NextRequest } from "next/server";

import { requireAuth } from "@/lib/api";
import { apiError, apiSuccess } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Список фоновых задач текущего пользователя (RLS). */
export async function GET(request: NextRequest) {
  const auth = await requireAuth();
  if (auth.response) {
    return auth.response;
  }

  const incomplete = request.nextUrl.searchParams.get("incomplete") === "1";
  const jobType = request.nextUrl.searchParams.get("job_type");
  const limit = Math.min(Number(request.nextUrl.searchParams.get("limit") ?? "20") || 20, 50);

  let q = auth.supabase
    .from("background_jobs")
    .select("id,job_type,status,payload,result,error_message,created_at,updated_at")
    .order("created_at", { ascending: false })
    .limit(limit);

  if (incomplete) {
    q = q.in("status", ["pending", "processing"]);
  }

  if (jobType === "fact_create" || jobType === "search_answer") {
    q = q.eq("job_type", jobType);
  }

  const { data, error } = await q;
  if (error) {
    return apiError({ code: "db_error", message: error.message });
  }

  return apiSuccess({ jobs: data ?? [] });
}
