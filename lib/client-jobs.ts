import { parseApiResponse, type ApiResult } from "@/lib/client-api";

export type BackgroundJob = {
  id: string;
  job_type: "fact_create" | "search_answer";
  status: "pending" | "processing" | "completed" | "failed";
  payload: unknown;
  result: unknown;
  error_message: string | null;
  created_at: string;
  updated_at: string;
};

/** Опрашивает задачу до статуса completed или failed. */
export async function pollJobUntilTerminal(
  jobId: string,
  options?: { intervalMs?: number; signal?: AbortSignal },
): Promise<ApiResult<{ job: BackgroundJob }>> {
  const intervalMs = options?.intervalMs ?? 1500;
  const signal = options?.signal;

  for (;;) {
    if (signal?.aborted) {
      return {
        ok: false,
        error: { code: "bad_request", message: "Опрос отменён" },
      };
    }

    const res = await fetch(`/api/jobs/${jobId}`, { signal });
    const payload = await parseApiResponse<{ job: BackgroundJob }>(res);
    if (!payload.ok) {
      return payload;
    }

    const { job } = payload.data;
    if (job.status === "completed" || job.status === "failed") {
      return payload;
    }

    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}
