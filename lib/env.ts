function requirePublicEnv(value: string | undefined, key: string): string {
  if (!value) {
    throw new Error(
      `Missing environment variable: ${key}. If you just edited .env, restart the dev server.`,
    );
  }

  return value;
}

function getOptionalNumber(value: string | undefined, defaultValue: number): number {
  if (!value) {
    return defaultValue;
  }

  const parsed = Number(value);
  return Number.isNaN(parsed) ? defaultValue : parsed;
}

const publicSupabaseUrl = requirePublicEnv(process.env.NEXT_PUBLIC_SUPABASE_URL, "NEXT_PUBLIC_SUPABASE_URL").trim();
const publicSupabasePublishableKey = requirePublicEnv(
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
)
  .trim()
  .replace(/\r|\n/g, "");

/**
 * Должен совпадать у браузерного и серверного клиента. Supabase по умолчанию берёт его из hostname URL
 * (`sb-localhost-auth-token` vs `sb-kong-auth-token`), из‑за чего при SUPABASE_SERVER_URL с другим host
 * сессия в cookie не находится на сервере Next.
 */
function supabaseAuthStorageKeyFromPublicUrl(publicUrl: string): string {
  const trimmed = publicUrl.trim().replace(/\/+$/, "");
  const withSlash = trimmed.endsWith("/") ? trimmed : `${trimmed}/`;
  const base = new URL(withSlash);
  return `sb-${base.hostname.split(".")[0]}-auth-token`;
}

/**
 * Читаем LLM-настройки в рантайме (геттеры + ключ в скобках), чтобы `next build` на хосте
 * не «запекал» в серверный бандл LM Studio (`127.0.0.1:1234` и т.п.): в контейнере тогда
 * использовался бы localhost контейнера, а не Ollama по `docker-compose`.
 */
export const env = {
  supabaseUrl: publicSupabaseUrl,
  supabasePublishableKey: publicSupabasePublishableKey,
  /** Единый ключ хранилища auth (cookie), всегда из публичного URL — как в браузере. */
  supabaseAuthStorageKey: supabaseAuthStorageKeyFromPublicUrl(publicSupabaseUrl),
  /** URL для запросов с сервера Next (в Docker: http://kong:8000). Иначе — тот же, что в браузере. */
  supabaseServerUrl:
    process.env.SUPABASE_SERVER_URL?.trim() ||
    process.env.SUPABASE_URL_INTERNAL?.trim() ||
    publicSupabaseUrl,
  get llmEnabled(): boolean {
    return process.env["LLM_ENABLED"] !== "false";
  },
  get llmBaseUrl(): string {
    return (process.env["LLM_BASE_URL"] ?? "http://127.0.0.1:11434").replace(/\/+$/, "");
  },
  get llmModel(): string {
    return process.env["LLM_MODEL"] ?? "gemma3:4b";
  },
  get llmEmbeddingModel(): string | null {
    const v = process.env["LLM_EMBEDDING_MODEL"];
    return v && v.trim() !== "" ? v.trim() : null;
  },
  get factDuplicateThreshold(): number {
    return getOptionalNumber(process.env["FACT_DUPLICATE_THRESHOLD"], 0.92);
  },
  get factSearchMatchThreshold(): number {
    return getOptionalNumber(process.env["FACT_SEARCH_MATCH_THRESHOLD"], 0.75);
  },
};
