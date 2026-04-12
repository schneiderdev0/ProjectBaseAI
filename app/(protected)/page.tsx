import { AddFactForm } from "@/components/add-fact-form";
import { SearchForm } from "@/components/search-form";

export default function HomePage() {
  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <section className="rounded-2xl border border-line bg-surface p-5 lg:col-span-3">
        <h2 className="mb-2 text-lg font-semibold">Поиск по знаниям</h2>
        <p className="mb-4 text-sm text-ink-soft">Задайте вопрос о проекте. Поиск использует векторы и fallback по ключевым словам.</p>
        <SearchForm />
      </section>

      <section className="rounded-2xl border border-line bg-surface p-5 lg:col-span-2">
        <h2 className="mb-2 text-lg font-semibold">Добавить факт</h2>
        <p className="mb-4 text-sm text-ink-soft">Что важно запомнить о проекте?</p>
        <AddFactForm />
      </section>
    </div>
  );
}
