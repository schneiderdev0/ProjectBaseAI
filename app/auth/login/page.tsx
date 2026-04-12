"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useState } from "react";

import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const router = useRouter();
  const searchParams = useSearchParams();
  const registered = searchParams.get("registered") === "1";

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    setError(null);
    setLoading(true);

    const supabase = createClient();
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (signInError) {
      setError(signInError.message);
      setLoading(false);
      return;
    }

    router.push("/");
    router.refresh();
    setLoading(false);
  };

  return (
    <>
      <h1 className="text-2xl font-semibold">Вход</h1>
      <p className="mt-2 text-sm text-ink-soft">Войдите, чтобы получить доступ к базе знаний команды.</p>
      {registered ? (
        <p className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
          Аккаунт создан. Подтвердите email, если это требуется в настройках Supabase.
        </p>
      ) : null}

      <form onSubmit={onSubmit} className="mt-6 space-y-3">
        <label className="block text-sm font-medium">
          Email
          <input
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2 outline-none transition focus:border-brand"
          />
        </label>

        <label className="block text-sm font-medium">
          Пароль
          <input
            type="password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-1 w-full rounded-xl border border-line bg-white px-3 py-2 outline-none transition focus:border-brand"
          />
        </label>

        {error ? <p className="text-sm text-red-600">{error}</p> : null}

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-xl bg-brand px-4 py-2 font-semibold text-brand-ink disabled:cursor-not-allowed disabled:opacity-60"
        >
          {loading ? "Вход..." : "Войти"}
        </button>
      </form>

      <p className="mt-5 text-sm text-ink-soft">
        Нет аккаунта?{" "}
        <Link href="/auth/register" className="font-medium text-brand">
          Зарегистрироваться
        </Link>
      </p>
    </>
  );
}
