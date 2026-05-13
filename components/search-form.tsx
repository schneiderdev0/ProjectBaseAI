"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { useToast } from "@/components/toast-provider";
import { getErrorMessage, parseApiResponse } from "@/lib/client-api";
import { pollJobUntilTerminal, type BackgroundJob } from "@/lib/client-jobs";
import { getStoredLlmBaseUrl, LLM_STORAGE_EVENT } from "@/lib/client-llm";

type SearchSource = {
  id: string;
  title: string;
  original_text: string;
  author_id: string;
  author_label?: string;
  source_index?: number;
  created_at: string;
};

type SearchJobResult =
  | {
      outcome: "no_match";
      answer: string;
      sources: SearchSource[];
      citedSourceIndexes: number[];
      mode: "no_match";
    }
  | {
      outcome: "search_result";
      answer: string;
      sources: SearchSource[];
      citedSourceIndexes: number[];
      mode: string;
    };

export function SearchForm() {
  const [query, setQuery] = useState("");
  const [answer, setAnswer] = useState<string | null>(null);
  const [sources, setSources] = useState<SearchSource[]>([]);
  const [citedSourceIndexes, setCitedSourceIndexes] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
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

  const applySearchResult = useCallback(
    (result: SearchJobResult) => {
      if (!mounted.current) {
        return;
      }
      setAnswer(result.answer ?? null);
      setSources(result.sources ?? []);
      setCitedSourceIndexes(result.citedSourceIndexes ?? []);
      if ((result.sources ?? []).length === 0) {
        showToast("В базе нет информации по этому вопросу", "info");
      } else {
        showToast("Ответ готов", "success");
      }
    },
    [showToast],
  );

  const finalizeSearchJob = useCallback(
    async (job: BackgroundJob) => {
      if (job.status === "failed") {
        if (mounted.current) {
          setError(job.error_message ?? "Ошибка поиска");
          showToast(job.error_message ?? "Ошибка поиска", "error");
          setAnswer(null);
          setSources([]);
          setCitedSourceIndexes([]);
        }
        return;
      }

      const result = job.result as SearchJobResult | null;
      if (!result || typeof result !== "object" || !("outcome" in result)) {
        if (mounted.current) {
          setError("Пустой результат задачи");
          showToast("Пустой результат задачи", "error");
        }
        return;
      }

      if (result.outcome === "no_match" || result.outcome === "search_result") {
        applySearchResult(result);
      }
    },
    [applySearchResult, showToast],
  );

  const waitForQueuedSearchJob = useCallback(
    async (jobId: string) => {
      const polled = await pollJobUntilTerminal(jobId);
      if (!polled.ok) {
        const message = getErrorMessage(polled.error, "Не удалось выполнить поиск");
        if (mounted.current) {
          setError(message);
          showToast(message, "error");
          setAnswer(null);
          setSources([]);
          setCitedSourceIndexes([]);
        }
        return;
      }
      await finalizeSearchJob(polled.data.job);
    },
    [finalizeSearchJob, showToast],
  );

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const res = await fetch("/api/jobs?incomplete=1&job_type=search_answer&limit=1");
      const payload = await parseApiResponse<{ jobs: Array<{ id: string }> }>(res);
      if (!payload.ok || cancelled || !mounted.current) {
        return;
      }
      const id = payload.data.jobs?.[0]?.id;
      if (!id) {
        return;
      }
      setBusy(true);
      setStatus("Ваш вопрос в обработке…");
      await waitForQueuedSearchJob(id);
      if (!cancelled && mounted.current) {
        setBusy(false);
        setStatus(null);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [waitForQueuedSearchJob]);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setStatus(null);

    const response = await fetch("/api/search", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ query, llmBaseUrl }),
    });

    const payload = await parseApiResponse<{ jobId: string }>(response);

    if (!payload.ok) {
      const message = getErrorMessage(payload.error, "Не удалось выполнить поиск");
      setError(message);
      showToast(message, "error");
      setAnswer(null);
      setSources([]);
      setCitedSourceIndexes([]);
      setBusy(false);
      return;
    }

    if (response.status !== 202 || !payload.data.jobId) {
      setError("Сервер не вернул задачу на обработку");
      showToast("Сервер не вернул задачу на обработку", "error");
      setBusy(false);
      return;
    }

    setStatus("Вопрос принят, ищем ответ…");
    showToast("Поиск поставлен в очередь", "info");

    await waitForQueuedSearchJob(payload.data.jobId);
    if (mounted.current) {
      setBusy(false);
      setStatus(null);
    }
  };

  return (
    <div>
      <form onSubmit={onSubmit} className="space-y-3">
        <input
          type="text"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          required
          placeholder="Как настроен процесс деплоя?"
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-3 text-sm text-slate-100 outline-none transition focus:border-cyan-400"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded-xl bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? (
            <span className="inline-flex items-center gap-2">
              Поиск
              <span className="flex items-center gap-1">
                <span className="loader-dot h-1.5 w-1.5 rounded-full bg-brand-ink" />
                <span className="loader-dot h-1.5 w-1.5 rounded-full bg-brand-ink" />
                <span className="loader-dot h-1.5 w-1.5 rounded-full bg-brand-ink" />
              </span>
            </span>
          ) : (
            "Найти ответ"
          )}
        </button>
      </form>

      {status ? <p className="mt-2 text-sm text-cyan-200/90">{status}</p> : null}
      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

      {busy ? (
        <section className="mt-4 rounded-xl border border-slate-800 bg-slate-900 p-4">
          <p className="text-sm text-slate-400">Ответ формируется, это может занять до минуты…</p>
          <div className="mt-3 h-4 w-16 animate-pulse rounded bg-slate-700" />
          <div className="mt-3 space-y-2">
            <div className="h-3 w-full animate-pulse rounded bg-slate-800" />
            <div className="h-3 w-5/6 animate-pulse rounded bg-slate-800" />
            <div className="h-3 w-4/6 animate-pulse rounded bg-slate-800" />
          </div>
        </section>
      ) : null}

      {answer && !busy ? (
        <section className="mt-4 rounded-xl border border-slate-800 bg-slate-900 p-4">
          <h3 className="text-sm font-semibold text-slate-100">Ответ</h3>
          <p className="mt-2 whitespace-pre-wrap text-sm text-slate-300">{answer}</p>

          {sources.length > 0 ? (
            <div className="mt-4 space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-ink-soft">Источники</h4>
              {sources.map((source) => (
                <details
                  key={source.id}
                  className={`rounded-lg border p-3 ${
                    source.source_index && citedSourceIndexes.includes(source.source_index)
                      ? "border-cyan-400/50 bg-cyan-500/10"
                      : "border-slate-800 bg-slate-950"
                  }`}
                >
                  <summary className="cursor-pointer text-sm font-medium marker:text-slate-400">
                    [{source.source_index ?? "?"}] {source.title}
                  </summary>
                  <p className="mt-2 text-xs text-ink-soft">
                    Автор: {source.author_label ?? source.author_id} ·{" "}
                    {new Date(source.created_at).toLocaleDateString("ru-RU")}
                  </p>
                  <p className="mt-2 text-sm text-slate-300">{source.original_text}</p>
                </details>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
