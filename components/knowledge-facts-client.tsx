"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";

import { useToast } from "@/components/toast-provider";
import { getErrorMessage, parseApiResponse } from "@/lib/client-api";
import { getStoredLlmBaseUrl, LLM_STORAGE_EVENT } from "@/lib/client-llm";

type KnowledgeFact = {
  id: string;
  title: string;
  tags: string[] | null;
  author_id: string;
  created_at: string;
  original_text: string;
};

type Props = {
  initialFacts: KnowledgeFact[];
  currentUserId: string;
};

export function KnowledgeFactsClient({ initialFacts, currentUserId }: Props) {
  const [facts, setFacts] = useState(initialFacts);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [llmBaseUrl, setLlmBaseUrl] = useState("");
  const { showToast } = useToast();
  const router = useRouter();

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

  const startEditing = (fact: KnowledgeFact) => {
    setEditingId(fact.id);
    setDraftText(fact.original_text);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setDraftText("");
  };

  const saveEdit = async (event: FormEvent<HTMLFormElement>, id: string) => {
    event.preventDefault();
    setLoadingId(id);

    const response = await fetch(`/api/facts/${id}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ text: draftText, llmBaseUrl }),
    });

    const payload = await parseApiResponse<{
      fact: Omit<KnowledgeFact, "created_at"> & { created_at: string };
    }>(response);

    if (!payload.ok) {
      showToast(getErrorMessage(payload.error, "Не удалось обновить факт"), "error");
      setLoadingId(null);
      return;
    }

    setFacts((prev) =>
      prev.map((fact) =>
        fact.id === id
          ? {
              ...fact,
              title: payload.data.fact.title ?? fact.title,
              tags: payload.data.fact.tags ?? fact.tags,
              original_text: payload.data.fact.original_text ?? fact.original_text,
            }
          : fact,
      ),
    );
    setEditingId(null);
    setDraftText("");
    setLoadingId(null);
    showToast("Факт обновлен", "success");
  };

  const removeFact = async (id: string) => {
    const proceed = window.confirm("Удалить факт? Его можно будет восстановить только через БД.");
    if (!proceed) {
      return;
    }

    setLoadingId(id);
    const response = await fetch(`/api/facts/${id}`, {
      method: "DELETE",
    });

    const payload = await parseApiResponse<{ deleted: boolean }>(response);
    if (!payload.ok) {
      showToast(getErrorMessage(payload.error, "Не удалось удалить факт"), "error");
      setLoadingId(null);
      return;
    }

    setFacts((prev) => prev.filter((fact) => fact.id !== id));
    setLoadingId(null);
    showToast("Факт удален", "success");
    router.refresh();
  };

  return (
    <div className="grid gap-3 md:grid-cols-2">
      {facts.map((fact) => {
        const isOwner = fact.author_id === currentUserId;
        const isEditing = fact.id === editingId;
        const isLoading = fact.id === loadingId;

        return (
          <article key={fact.id} className="rounded-xl border border-line bg-white p-4">
            {isEditing ? (
              <form onSubmit={(event) => saveEdit(event, fact.id)} className="space-y-3">
                <textarea
                  rows={5}
                  value={draftText}
                  onChange={(event) => setDraftText(event.target.value)}
                  className="w-full resize-none rounded-lg border border-line px-3 py-2 text-sm outline-none"
                />
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="rounded-lg bg-brand px-3 py-2 text-sm font-medium text-brand-ink disabled:opacity-60"
                  >
                    {isLoading ? "Сохранение..." : "Сохранить"}
                  </button>
                  <button
                    type="button"
                    onClick={cancelEditing}
                    className="rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium"
                  >
                    Отмена
                  </button>
                </div>
              </form>
            ) : (
              <>
                <h3 className="font-medium text-slate-900">{fact.title}</h3>
                <p className="mt-1 text-xs text-ink-soft">
                  {isOwner ? "Вы" : "Участник команды"} · {new Date(fact.created_at).toLocaleDateString("ru-RU")}
                </p>
                <p className="mt-2 line-clamp-3 text-sm text-slate-700">{fact.original_text}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {(fact.tags ?? []).map((tag) => (
                    <Link
                      key={tag}
                      href={`/knowledge?tag=${encodeURIComponent(tag)}`}
                      className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-800"
                    >
                      #{tag}
                    </Link>
                  ))}
                </div>

                {isOwner ? (
                  <div className="mt-4 flex gap-2">
                    <button
                      type="button"
                      onClick={() => startEditing(fact)}
                      className="rounded-lg border border-line bg-surface px-3 py-2 text-sm font-medium"
                    >
                      Редактировать
                    </button>
                    <button
                      type="button"
                      onClick={() => removeFact(fact.id)}
                      disabled={isLoading}
                      className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 disabled:opacity-60"
                    >
                      {isLoading ? "Удаление..." : "Удалить"}
                    </button>
                  </div>
                ) : null}
              </>
            )}
          </article>
        );
      })}
    </div>
  );
}
