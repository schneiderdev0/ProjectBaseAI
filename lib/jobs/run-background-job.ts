import { createUserScopedSupabase } from "@/lib/supabase/user-scoped";
import { runFactCreationPipeline, type FactJobPayload } from "@/lib/jobs/fact-creation-pipeline";
import { runSearchPipeline, type SearchJobPayload } from "@/lib/jobs/search-pipeline";

type BackgroundJobRow = {
  id: string;
  user_id: string;
  job_type: string;
  status: string;
  payload: unknown;
  result: unknown;
  error_message: string | null;
};

export async function processFactBackgroundJob(jobId: string, accessToken: string): Promise<void> {
  const supabase = createUserScopedSupabase(accessToken);

  const { error: markErr } = await supabase
    .from("background_jobs")
    .update({ status: "processing" })
    .eq("id", jobId)
    .in("status", ["pending"]);

  if (markErr) {
    console.error("[jobs] fact mark processing", markErr);
  }

  const { data: job, error: readErr } = await supabase
    .from("background_jobs")
    .select("id,user_id,payload,job_type,status")
    .eq("id", jobId)
    .maybeSingle();

  if (readErr || !job) {
    console.error("[jobs] fact read job", readErr);
    return;
  }

  const row = job as BackgroundJobRow;
  if (row.job_type !== "fact_create") {
    return;
  }

  const payload = row.payload as FactJobPayload;
  if (!payload?.text) {
    await supabase
      .from("background_jobs")
      .update({ status: "failed", error_message: "Пустой payload" })
      .eq("id", jobId);
    return;
  }

  try {
    const pipeline = await runFactCreationPipeline(supabase, row.user_id, payload);
    if (!pipeline.ok) {
      await supabase
        .from("background_jobs")
        .update({
          status: "failed",
          error_message: pipeline.message,
        })
        .eq("id", jobId);
      return;
    }

    await supabase
      .from("background_jobs")
      .update({
        status: "completed",
        result: pipeline.data as unknown as Record<string, unknown>,
      })
      .eq("id", jobId);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[jobs] fact pipeline", error);
    await supabase
      .from("background_jobs")
      .update({
        status: "failed",
        error_message: message,
      })
      .eq("id", jobId);
  }
}

export async function processSearchBackgroundJob(jobId: string, accessToken: string): Promise<void> {
  const supabase = createUserScopedSupabase(accessToken);

  const { error: markErr } = await supabase
    .from("background_jobs")
    .update({ status: "processing" })
    .eq("id", jobId)
    .in("status", ["pending"]);

  if (markErr) {
    console.error("[jobs] search mark processing", markErr);
  }

  const { data: job, error: readErr } = await supabase
    .from("background_jobs")
    .select("id,user_id,payload,job_type,status")
    .eq("id", jobId)
    .maybeSingle();

  if (readErr || !job) {
    console.error("[jobs] search read job", readErr);
    return;
  }

  const row = job as BackgroundJobRow;
  if (row.job_type !== "search_answer") {
    return;
  }

  const raw = row.payload as { query?: string; llmBaseUrl?: string };
  const query = raw?.query?.trim();
  if (!query) {
    await supabase
      .from("background_jobs")
      .update({ status: "failed", error_message: "Пустой запрос" })
      .eq("id", jobId);
    return;
  }

  const payload: SearchJobPayload = { query, llmBaseUrl: raw.llmBaseUrl };

  try {
    const pipeline = await runSearchPipeline(supabase, row.user_id, payload);
    if (!pipeline.ok) {
      await supabase
        .from("background_jobs")
        .update({
          status: "failed",
          error_message: pipeline.message,
        })
        .eq("id", jobId);
      return;
    }

    await supabase
      .from("background_jobs")
      .update({
        status: "completed",
        result: pipeline.data as unknown as Record<string, unknown>,
      })
      .eq("id", jobId);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[jobs] search pipeline", error);
    await supabase
      .from("background_jobs")
      .update({
        status: "failed",
        error_message: message,
      })
      .eq("id", jobId);
  }
}
