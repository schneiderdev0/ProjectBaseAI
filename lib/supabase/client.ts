"use client";

import { createBrowserClient } from "@supabase/ssr";

import { env } from "@/lib/env";

export function createClient() {
  const supabaseUrl = env.supabaseUrl.trim();
  const supabaseKey = env.supabasePublishableKey.trim();

  if (!/^https?:\/\//i.test(supabaseUrl)) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL должен начинаться с http:// или https:// (проверьте .env и перезапустите dev-сервер).",
    );
  }

  try {
    void new URL(supabaseUrl);
  } catch {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL не является корректным URL.");
  }

  return createBrowserClient(supabaseUrl, supabaseKey, {
    auth: {
      storageKey: env.supabaseAuthStorageKey,
      // На страницах логина/регистрации не разбираем OAuth/PKCE из hash — меньше ложных срабатываний fetch
      detectSessionInUrl: false,
    },
  });
}
