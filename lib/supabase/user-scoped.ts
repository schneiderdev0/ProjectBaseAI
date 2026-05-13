import { createClient } from "@supabase/supabase-js";

import { env } from "@/lib/env";

/** Клиент с JWT пользователя для фоновых задач после ответа HTTP (без cookie store). */
export function createUserScopedSupabase(accessToken: string) {
  return createClient(env.supabaseServerUrl, env.supabasePublishableKey, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
