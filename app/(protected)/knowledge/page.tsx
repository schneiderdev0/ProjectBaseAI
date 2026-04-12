import Link from "next/link";

import { KnowledgeFactsClient } from "@/components/knowledge-facts-client";
import { createClient } from "@/lib/supabase/server";

type KnowledgePageProps = {
  searchParams: Promise<{
    q?: string;
  }>;
};

type FactListItem = {
  id: string;
  title: string;
  tags: string[] | null;
  author_id: string;
  created_at: string;
  original_text: string;
};

export default async function KnowledgePage({ searchParams }: KnowledgePageProps) {
  const supabase = await createClient();
  const params = await searchParams;
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let query = supabase
    .from("facts")
    .select("id,title,tags,author_id,created_at,original_text")
    .eq("is_deleted", false)
    .order("created_at", { ascending: false })
    .limit(50);

  if (params.q) {
    query = query.or(`title.ilike.%${params.q}%,original_text.ilike.%${params.q}%`);
  }

  const { data: facts, error } = (await query) as {
    data: FactListItem[] | null;
    error: { message: string } | null;
  };

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">База знаний</h2>
          <p className="text-sm text-ink-soft">Поиск по заголовкам и тексту фактов работает через Supabase.</p>
        </div>
        <form className="flex w-full max-w-md gap-2">
          <input
            type="text"
            name="q"
            defaultValue={params.q ?? ""}
            placeholder="Поиск по заголовкам"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-4 py-2 text-sm text-slate-100 outline-none transition focus:border-cyan-400"
          />
          <button
            type="submit"
            className="rounded-xl bg-cyan-400 px-4 py-2 text-sm font-semibold text-slate-950"
          >
            Найти
          </button>
        </form>
      </div>

      {params.q ? (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {params.q ? (
            <span className="rounded-full border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-medium text-slate-300">
              Поиск: {params.q}
            </span>
          ) : null}
          <Link
            href="/knowledge"
            className="rounded-lg border border-slate-700 bg-slate-800 px-3 py-1 text-xs font-medium text-slate-200"
          >
            Сбросить фильтры
          </Link>
        </div>
      ) : null}

      {error ? (
        <p className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200">
          Не удалось загрузить факты: {error.message}
        </p>
      ) : null}

      {!error && (!facts || facts.length === 0) ? (
        <p className="rounded-xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm text-slate-400">
          Пока нет фактов. Добавьте первый факт на главной странице.
        </p>
      ) : null}

      <KnowledgeFactsClient initialFacts={facts ?? []} currentUserId={user?.id ?? ""} />
    </section>
  );
}
