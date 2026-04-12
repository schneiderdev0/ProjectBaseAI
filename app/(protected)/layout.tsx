import Link from "next/link";
import { redirect } from "next/navigation";

import { SignOutButton } from "@/components/sign-out-button";
import { createClient } from "@/lib/supabase/server";

export default async function ProtectedLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/auth/login");
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col px-4 py-5 sm:px-8">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-line bg-surface-strong px-5 py-4">
        <div>
          <p className="text-xs uppercase tracking-[0.16em] text-ink-soft">ProjectBaseAI</p>
          <h1 className="text-xl font-semibold text-slate-900">База знаний команды</h1>
        </div>
        <nav className="flex items-center gap-2">
          <Link
            href="/"
            className="rounded-xl px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100"
          >
            Главная
          </Link>
          <Link
            href="/knowledge"
            className="rounded-xl px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100"
          >
            База знаний
          </Link>
          <SignOutButton />
        </nav>
      </header>
      <main className="flex-1">{children}</main>
    </div>
  );
}
