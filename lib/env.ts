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

export const env = {
  supabaseUrl: requirePublicEnv(process.env.NEXT_PUBLIC_SUPABASE_URL, "NEXT_PUBLIC_SUPABASE_URL"),
  supabasePublishableKey: requirePublicEnv(
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  ),
  geminiApiKey: process.env.GEMINI_API_KEY ?? null,
  llmProvider: (process.env.LLM_PROVIDER ?? "gemini") as "gemini" | "local",
  llmBaseUrl: process.env.LLM_BASE_URL ?? "http://localhost:12434",
  llmModel: process.env.LLM_MODEL ?? "google/gemma-4-e4b",
  llmEmbeddingModel: process.env.LLM_EMBEDDING_MODEL ?? null,
  factDuplicateThreshold: getOptionalNumber(process.env.FACT_DUPLICATE_THRESHOLD, 0.92),
  factSearchMatchThreshold: getOptionalNumber(process.env.FACT_SEARCH_MATCH_THRESHOLD, 0.75),
};
