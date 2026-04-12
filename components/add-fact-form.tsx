"use client";

import { FormEvent, useEffect, useState } from "react";

import { useToast } from "@/components/toast-provider";
import { getErrorMessage, parseApiResponse } from "@/lib/client-api";
import { getStoredLlmBaseUrl, LLM_STORAGE_EVENT } from "@/lib/client-llm";

type CreatedFact = {
  id: string;
  title: string;
  tags: string[];
};

export function AddFactForm() {
  const [text, setText] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [createdFact, setCreatedFact] = useState<CreatedFact | null>(null);
  const [llmBaseUrl, setLlmBaseUrl] = useState("");
  const { showToast } = useToast();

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

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setStatus(null);
    setLoading(true);

    const response = await fetch("/api/facts", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text, llmBaseUrl }),
    });

    const payload = await parseApiResponse<{
      fact: CreatedFact | null;
      facts: CreatedFact[];
      createdCount: number;
    }>(response);

    if (!payload.ok && response.status === 409) {
      const duplicate = (payload.error.details as { duplicate?: { title?: string } } | undefined)?.duplicate;
      const proceed = window.confirm(
        `${payload.error.message ?? "Похожий факт уже существует."}\n\nНайдено: ${duplicate?.title ?? "без названия"}\n\nСохранить все равно?`,
      );

      if (!proceed) {
        setLoading(false);
        showToast("Сохранение отменено", "info");
        return;
      }

      const forceResponse = await fetch("/api/facts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ text, forceSave: true, llmBaseUrl }),
      });

      const forcedPayload = await parseApiResponse<{
        fact: CreatedFact | null;
        facts: CreatedFact[];
        createdCount: number;
      }>(forceResponse);

      if (!forcedPayload.ok) {
        const message = getErrorMessage(forcedPayload.error, "Не удалось сохранить факт");
        setError(message);
        showToast(message, "error");
        setLoading(false);
        return;
      }

      setCreatedFact(forcedPayload.data.fact ?? forcedPayload.data.facts[0] ?? null);
      setStatus(
        forcedPayload.data.createdCount > 1
          ? `Похожие факты найдены, но сохранено ${forcedPayload.data.createdCount} фрагментов.`
          : "Похожий факт найден, но новый факт сохранен.",
      );
      showToast(
        forcedPayload.data.createdCount > 1
          ? `Сохранено ${forcedPayload.data.createdCount} фрагментов`
          : "Похожий факт найден, но сохранение выполнено",
        "success",
      );
      setText("");
      setLoading(false);
      return;
    }

    if (!payload.ok) {
      const message = getErrorMessage(payload.error, "Не удалось сохранить факт");
      setError(message);
      showToast(message, "error");
      setLoading(false);
      return;
    }

    setCreatedFact(payload.data.fact ?? payload.data.facts[0] ?? null);
    const createdCount = payload.data.createdCount ?? payload.data.facts.length;
    setStatus(createdCount > 1 ? `Сохранено ${createdCount} фактов` : "Факт добавлен в базу знаний");
    showToast(createdCount > 1 ? `Сохранено ${createdCount} фактов` : "Факт добавлен в базу знаний", "success");
    setText("");
    setLoading(false);
  };

  return (
    <form onSubmit={onSubmit} className="space-y-3">
      <textarea
        rows={8}
        value={text}
        onChange={(event) => setText(event.target.value)}
        required
        placeholder="Опишите важный контекст, решение или договоренность..."
        className="w-full resize-none rounded-xl border border-line bg-white px-4 py-3 text-sm outline-none transition focus:border-brand"
      />
      <button
        type="submit"
        disabled={loading}
        className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
      >
        {loading ? "Сохранение..." : "Сохранить факт"}
      </button>

      {status ? <p className="text-sm text-emerald-700">{status}</p> : null}
      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      {createdFact ? (
        <article className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
          <p className="text-sm font-medium text-emerald-900">{createdFact.title}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {createdFact.tags.map((tag) => (
              <span
                key={tag}
                className="rounded-full border border-emerald-300 bg-white px-2 py-1 text-xs text-emerald-800"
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
