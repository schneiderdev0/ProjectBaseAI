export const LLM_STORAGE_KEY = "projectbaseai.llmBaseUrl";
export const LLM_STORAGE_EVENT = "projectbaseai:llm-endpoint-changed";
export const LLM_DEFAULT_BASE_URL = "http://127.0.0.1:11434";

export function getStoredLlmBaseUrl(): string {
  if (typeof window === "undefined") {
    return LLM_DEFAULT_BASE_URL;
  }

  const value = window.localStorage.getItem(LLM_STORAGE_KEY);
  if (!value || value.trim().length === 0) {
    return LLM_DEFAULT_BASE_URL;
  }

  return value;
}
