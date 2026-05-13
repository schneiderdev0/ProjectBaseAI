import { NextRequest } from "next/server";

import { requireAuth } from "@/lib/api";
import { apiError, apiSuccess } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth();
  if (auth.response) {
    return auth.response;
  }

  const { id } = await context.params;
  if (!id) {
    return apiError({ code: "bad_request", message: "Missing job id" });
  }

  const { data, error } = await auth.supabase
    .from("background_jobs")
    .select("id,job_type,status,payload,result,error_message,created_at,updated_at")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    return apiError({ code: "db_error", message: error.message });
  }

  if (!data) {
    return apiError({ code: "not_found", message: "Задача не найдена", status: 404 });
  }

  return apiSuccess({ job: data });
}
