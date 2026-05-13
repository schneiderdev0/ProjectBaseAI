"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { useToast } from "@/components/toast-provider";
import { getErrorMessage, parseApiResponse } from "@/lib/client-api";
import { pollJobUntilTerminal, type BackgroundJob } from "@/lib/client-jobs";
import { getStoredLlmBaseUrl, LLM_STORAGE_EVENT } from "@/lib/client-llm";

type CreatedFact = {
  id: string;
  title: string;
  tags: string[];
};

type FactJobResult =
  | {
      outcome: "facts_created";
      fact: CreatedFact | null;
      facts: CreatedFact[];
      createdCount: number;
    }
  | {
      outcome: "duplicate_conflict";
      message: string;
      duplicate: { title: string };
      chunks: number;
    };

export function AddFactForm() {
  const [text, setText] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [createdFact, setCreatedFact] = useState<CreatedFact | null>(null);
  const [llmBaseUrl, setLlmBaseUrl] = useState("");
  const { showToast } = useToast();
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    const sync = () => {
      setLlmBaseUrl(getStoredLlmBaseUrl());
    };

    sync();
    window.addEventListener(LLM_STORAGE_EVENT, sync);

    return () => {
      window.removeEventListener(LLM_STORAGE_EVENT, sync);
    };
  }, []);

  const applyFactsCreated = useCallback(
    (data: Extract<FactJobResult, { outcome: "facts_created" }>) => {
      if (!mounted.current) {
        return;
      }
      setCreatedFact(data.fact ?? data.facts[0] ?? null);
      const createdCount = data.createdCount ?? data.facts.length;
      setStatus(createdCount > 1 ? `Сохранено ${createdCount} фактов` : "Факт добавлен в базу знаний");
      showToast(createdCount > 1 ? `Сохранено ${createdCount} фактов` : "Факт добавлен в базу знаний", "success");
      setText("");
    },
    [showToast],
  );

  const runDuplicateForceSave = useCallback(
    async (bodyText: string, url: string) => {
      const forceResponse = await fetch("/api/facts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text: bodyText, forceSave: true, llmBaseUrl: url }),
      });

      const forcedPayload = await parseApiResponse<{ jobId: string }>(forceResponse);
      if (!forcedPayload.ok) {
        const message = getErrorMessage(forcedPayload.error, "Не удалось сохранить факт");
        if (mounted.current) {
          setError(message);
          showToast(message, "error");
        }
        return;
      }

      if (!forcedPayload.data.jobId) {
        return;
      }

      if (mounted.current) {
        setStatus("Повторное сохранение, факты в обработке…");
      }

      const polled = await pollJobUntilTerminal(forcedPayload.data.jobId);
      if (!polled.ok) {
        const message = getErrorMessage(polled.error, "Не удалось дождаться результата");
        if (mounted.current) {
          setError(message);
          showToast(message, "error");
        }
        return;
      }

      const job = polled.data.job;
      if (job.status === "failed") {
        if (mounted.current) {
          setError(job.error_message ?? "Ошибка обработки");
          showToast(job.error_message ?? "Ошибка обработки", "error");
        }
        return;
      }

      const r = job.result as FactJobResult | null;
      if (r?.outcome === "facts_created") {
        applyFactsCreated(r);
      } else if (mounted.current) {
        setError("Неожиданный результат после повторного сохранения");
        showToast("Неожиданный результат после повторного сохранения", "error");
      }
    },
    [applyFactsCreated, showToast],
  );

  const finalizeFactJob = useCallback(
    async (job: BackgroundJob) => {
      const payload = job.payload as { text?: string; llmBaseUrl?: string | null };
      const bodyText = payload.text?.trim() ?? "";
      const url = payload.llmBaseUrl ?? "";

      if (job.status === "failed") {
        if (mounted.current) {
          setError(job.error_message ?? "Ошибка обработки");
          showToast(job.error_message ?? "Ошибка обработки", "error");
        }
        return;
      }

      const result = job.result as FactJobResult | null;
      if (!result || typeof result !== "object" || !("outcome" in result)) {
        if (mounted.current) {
          setError("Пустой результат задачи");
          showToast("Пустой результат задачи", "error");
        }
        return;
      }

      if (result.outcome === "duplicate_conflict") {
        const proceed = window.confirm(
          `${result.message}\n\nНайдено: ${result.duplicate?.title ?? "без названия"}\n\nСохранить все равно?`,
        );
        if (!proceed) {
          if (mounted.current) {
            showToast("Сохранение отменено", "info");
            setStatus(null);
          }
          return;
        }
        await runDuplicateForceSave(bodyText, url);
        return;
      }

      if (result.outcome === "facts_created") {
        applyFactsCreated(result);
      }
    },
    [applyFactsCreated, runDuplicateForceSave, showToast],
  );

  const waitForQueuedFactJob = useCallback(
    async (jobId: string) => {
      const polled = await pollJobUntilTerminal(jobId);
      if (!polled.ok) {
        const message = getErrorMessage(polled.error, "Не удалось дождаться результата");
        if (mounted.current) {
          setError(message);
          showToast(message, "error");
        }
        return;
      }
      await finalizeFactJob(polled.data.job);
    },
    [finalizeFactJob, showToast],
  );

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const res = await fetch("/api/jobs?incomplete=1&job_type=fact_create&limit=1");
      const payload = await parseApiResponse<{ jobs: Array<{ id: string }> }>(res);
      if (!payload.ok || cancelled || !mounted.current) {
        return;
      }
      const id = payload.data.jobs?.[0]?.id;
      if (!id) {
        return;
      }
      setBusy(true);
      setStatus("Факты в обработке…");
      await waitForQueuedFactJob(id);
      if (!cancelled && mounted.current) {
        setBusy(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [waitForQueuedFactJob]);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setStatus(null);
    setBusy(true);

    const response = await fetch("/api/facts", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text, llmBaseUrl }),
    });

    const payload = await parseApiResponse<{ jobId: string }>(response);

    if (!payload.ok) {
      const message = getErrorMessage(payload.error, "Не удалось сохранить факт");
      setError(message);
      showToast(message, "error");
      setBusy(false);
      return;
    }

    if (response.status !== 202 || !payload.data.jobId) {
      setError("Сервер не вернул задачу на обработку");
      showToast("Сервер не вернул задачу на обработку", "error");
      setBusy(false);
      return;
    }

    setStatus("Текст принят, факты в обработке…");
    showToast("Факты поставлены в очередь", "info");

    await waitForQueuedFactJob(payload.data.jobId);
    if (mounted.current) {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <textarea
        rows={8}
        value={text}
        onChange={(event) => setText(event.target.value)}
        required
        placeholder="Опишите важный контекст, решение или договоренность..."
        className="w-full resize-none rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-cyan-400"
      />
      <button
        type="submit"
        disabled={busy}
        className="rounded-xl bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {busy ? (
          <span className="inline-flex items-center gap-2">
            Сохранение
            <span className="flex items-center gap-1">
              <span className="loader-dot h-1.5 w-1.5 rounded-full bg-slate-900" />
              <span className="loader-dot h-1.5 w-1.5 rounded-full bg-slate-900" />
              <span className="loader-dot h-1.5 w-1.5 rounded-full bg-slate-900" />
            </span>
          </span>
        ) : (
          "Сохранить факт"
        )}
      </button>

      {status ? <p className="text-sm text-emerald-200">{status}</p> : null}
      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      {createdFact ? (
        <article className="rounded-xl border border-cyan-400/40 bg-cyan-500/10 p-3">
          <p className="text-sm font-medium text-cyan-200">{createdFact.title}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {createdFact.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full border border-cyan-400/50 bg-slate-900 px-2 py-1 text-xs text-cyan-300"
              >
                #{tag}
              </span>
            ))}
          </div>
        </article>
      ) : null}
    </form>
  );
}
