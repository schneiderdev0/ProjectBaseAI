"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";

import { createClient } from "@/lib/supabase/client";

export default function RegisterPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const router = useRouter();

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    setError(null);
    setLoading(true);

    const supabase = createClient();
    const { data, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
    });

    if (signUpError) {
      setError(signUpError.message);
      setLoading(false);
      return;
    }

    if (data.session) {
      router.push("/");
    } else {
      router.push("/auth/login?registered=1");
    }
    router.refresh();
    setLoading(false);
  };

  return (
    <>
      <h1 className="text-2xl font-semibold">Регистрация</h1>
      <p className="mt-2 text-sm text-ink-soft">Создайте аккаунт для работы с общей базой знаний.</p>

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
          {loading ? "Создание..." : "Создать аккаунт"}
        </button>
      </form>

      <p className="mt-5 text-sm text-ink-soft">
        Уже есть аккаунт?{" "}
        <Link href="/auth/login" className="font-medium text-brand">
          Войти
        </Link>
      </p>
    </>
  );
}
