import Link from "next/link";

import { KnowledgeFactsClient } from "@/components/knowledge-facts-client";
import { createClient } from "@/lib/supabase/server";

type KnowledgePageProps = {
  searchParams: Promise<{
    q?: string;
    tag?: string;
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

  if (params.tag) {
    query = query.contains("tags", [params.tag]);
  }

  if (params.q) {
    query = query.or(`title.ilike.%${params.q}%,original_text.ilike.%${params.q}%`);
  }

  const { data: facts, error } = (await query) as {
    data: FactListItem[] | null;
    error: { message: string } | null;
  };

  return (
    <section className="rounded-2xl border border-line bg-surface p-5">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">База знаний</h2>
          <p className="text-sm text-ink-soft">Фильтр по тегам и поиск по заголовкам работают через Supabase.</p>
        </div>
        <form className="flex w-full max-w-md gap-2">
          <input
            type="text"
            name="q"
            defaultValue={params.q ?? ""}
            placeholder="Поиск по заголовкам"
            className="w-full rounded-xl border border-line bg-white px-4 py-2 text-sm outline-none transition focus:border-brand"
          />
          <button
            type="submit"
            className="rounded-xl bg-brand px-4 py-2 text-sm font-semibold text-brand-ink"
          >
            Найти
          </button>
        </form>
      </div>

      {params.tag || params.q ? (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {params.tag ? (
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-800">
              Тег: #{params.tag}
            </span>
          ) : null}
          {params.q ? (
            <span className="rounded-full border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700">
              Поиск: {params.q}
            </span>
          ) : null}
          <Link
            href="/knowledge"
            className="rounded-lg border border-line bg-white px-3 py-1 text-xs font-medium text-slate-700"
          >
            Сбросить фильтры
          </Link>
        </div>
      ) : null}

      {error ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Не удалось загрузить факты: {error.message}
        </p>
      ) : null}

      {!error && (!facts || facts.length === 0) ? (
        <p className="rounded-xl border border-line bg-white px-4 py-3 text-sm text-ink-soft">
          Пока нет фактов. Добавьте первый факт на главной странице.
        </p>
      ) : null}

      <KnowledgeFactsClient initialFacts={facts ?? []} currentUserId={user?.id ?? ""} />
    </section>
  );
}
