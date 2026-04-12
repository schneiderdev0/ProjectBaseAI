import { env } from "@/lib/env";

const BLOCK_EMBEDDING_FOR_MS = 10 * 60 * 1000;
const BLOCK_JSON_FOR_MS = 60 * 1000;
const FORCED_LLM_BASE_URL = "https://softish-guy-signally.ngrok-free.dev";

let embeddingBlockedUntil = 0;
let jsonBlockedUntil = 0;

const FACT_NORMALIZATION_PROMPT = `Ты — система структурирования базы знаний команды разработки.
Получи факт и верни JSON без markdown-обертки:
{"title":"...","normalized_text":"...","tags":[...]}

Правила:
- title: до 60 символов, конкретный и информативный
- tags: от 1 до 5 строк, только технологии или темы проекта
- normalized_text: чистая формулировка без воды и лишних слов`;

const RAG_ANSWER_PROMPT = `Ты — ассистент базы знаний команды разработки.
Отвечай на вопрос, опираясь ТОЛЬКО на переданные факты.
Не придумывай информацию, которой нет в фактах.
Если ответ есть — дай его кратко и четко.
Если ответа нет — скажи что в базе нет информации по этому вопросу.`;

export type NormalizedFact = {
  title: string;
  normalized_text: string;
  tags: string[];
};

type SearchFactForContext = {
  title: string;
  normalized_text: string;
  original_text: string;
};

export type SynthesizedAnswer = {
  answer: string;
  citationIndexes: number[];
};

type AiRuntimeOptions = {
  llmBaseUrl?: string;
};

export async function splitFactsWithGemini(
  text: string,
  _options?: AiRuntimeOptions,
): Promise<string[] | null> {
  void _options;

  if (!canUseLlm()) {
    logAiWarning("fact split skipped: no LLM provider available");
    return null;
  }

  const prompt = `Ты редактор базы знаний команды.
Раздели текст на логически отдельные ключевые факты.

Верни JSON без markdown:
{"facts":["...","..."]}

Правила:
- Каждый факт = одна завершенная мысль.
- Не теряй важные детали (сроки, интеграции, ограничения, этапы).
- Убери дубли и воду.
- 1 факт: 1-4 предложения.
- Не объединяй разные этапы/модули в один факт.
- Если в тексте есть первый/второй/третий модуль, разнеси их в разные факты.

Текст:
${text}`;

  const raw = await requestJsonByProvider(prompt);
  if (!raw || typeof raw !== "object") {
    logAiWarning("fact split failed: invalid JSON payload");
    return null;
  }

  const facts = cleanFactList(raw.facts);
  return facts.length > 0 ? facts : null;
}

export async function normalizeWithGemini(
  text: string,
  _options?: AiRuntimeOptions,
): Promise<NormalizedFact | null> {
  void _options;

  if (!canUseLlm()) {
    logAiWarning("normalize skipped: no LLM provider available");
    return null;
  }

  const prompt = `${FACT_NORMALIZATION_PROMPT}\n\nФакт: ${text}`;
  const raw = await requestJsonByProvider(prompt);

  if (!raw || typeof raw !== "object") {
    logAiWarning("normalize failed: invalid JSON payload");
    return null;
  }

  const title = cleanString(raw.title, 60);
  const normalizedText = cleanString(raw.normalized_text, 10_000);
  const tags = cleanTags(raw.tags);

  if (!title || !normalizedText || tags.length === 0) {
    logAiWarning("normalize failed: response fields are incomplete");
    return null;
  }

  return {
    title,
    normalized_text: normalizedText,
    tags,
  };
}

export async function createEmbedding(
  text: string,
  _options?: AiRuntimeOptions,
): Promise<number[] | null> {
  void _options;

  if (shouldUseLocalProvider()) {
    return requestLocalEmbedding(text);
  }

  if (!env.geminiApiKey) {
    logAiWarning("embedding skipped: GEMINI_API_KEY is missing");
    return null;
  }

  if (Date.now() < embeddingBlockedUntil) {
    return null;
  }

  const payload = {
    content: {
      parts: [{ text }],
    },
    outputDimensionality: 1536,
  };

  const primary = await requestEmbedding("gemini-embedding-001", payload);
  if (primary) {
    return primary;
  }

  const fallback = await requestEmbedding("text-embedding-004", payload);
  return fallback;
}

async function requestEmbedding(
  model: "gemini-embedding-001" | "text-embedding-004",
  payload: {
    content: { parts: Array<{ text: string }> };
    outputDimensionality: number;
  },
): Promise<number[] | null> {
  if (!env.geminiApiKey) {
    return null;
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:embedContent?key=${env.geminiApiKey}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    },
  );

  if (!response.ok) {
    if (response.status === 404) {
      embeddingBlockedUntil = Date.now() + BLOCK_EMBEDDING_FOR_MS;
      logAiWarning(`embedding endpoint unavailable for model ${model}; disabling embeddings temporarily`);
      return null;
    }

    if (response.status === 429) {
      embeddingBlockedUntil = Date.now() + BLOCK_JSON_FOR_MS;
    }

    logAiWarning(`embedding request failed: ${response.status}`);
    return null;
  }

  const responsePayload = (await response.json()) as {
    embedding?: {
      values?: number[];
    };
  };
  const embedding = responsePayload.embedding?.values;

  if (!embedding || embedding.length !== 1536) {
    logAiWarning("embedding request failed: invalid vector size");
    return null;
  }

  return embedding;
}

export async function synthesizeAnswerWithGemini(
  query: string,
  facts: SearchFactForContext[],
  _options?: AiRuntimeOptions,
): Promise<SynthesizedAnswer | null> {
  void _options;

  if (!canUseLlm()) {
    logAiWarning("answer synthesis skipped: no LLM provider available");
    return null;
  }

  const context = facts
    .map((fact, index) => {
      const normalized = truncateForContext(fact.normalized_text, 420);
      const original = truncateForContext(fact.original_text, 240);
      return `[${index + 1}] ${fact.title}\n${normalized}\nОригинал: ${original}`;
    })
    .join("\n\n");

  const prompt = `${RAG_ANSWER_PROMPT}

Формат ответа: верни JSON без markdown:
{"answer":"...","citations":[1,2]}

Правила:
- answer: 1-3 коротких предложения, простыми словами.
- Не копируй длинные куски текста дословно.
- citations: индексы фактов, на которые ты реально опирался.
- Используй только индексы из переданного списка фактов.

Факты из базы:
${context}

Вопрос: ${query}`;

  const raw = await requestJsonByProvider(prompt);
  if (!raw || typeof raw !== "object") {
    logAiWarning("answer synthesis failed: invalid JSON payload");
    return null;
  }

  const answer = cleanString(raw.answer, 600);
  const citationIndexes = cleanCitationIndexes(raw.citations, facts.length);
  if (!answer) {
    return null;
  }

  return {
    answer,
    citationIndexes,
  };
}

async function requestGeminiJson(prompt: string): Promise<Record<string, unknown> | null> {
  if (!env.geminiApiKey) {
    return null;
  }

  if (Date.now() < jsonBlockedUntil) {
    return null;
  }

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${env.geminiApiKey}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
        },
      }),
      cache: "no-store",
    },
  );

  if (!response.ok) {
    if (response.status === 429) {
      jsonBlockedUntil = Date.now() + BLOCK_JSON_FOR_MS;
    }

    logAiWarning(`json generation failed: ${response.status}`);
    return null;
  }

  const payload = (await response.json()) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{ text?: string }>;
      };
    }>;
  };

  const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    logAiWarning("json generation failed: empty response text");
    return null;
  }

  try {
    return JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    logAiWarning("json generation failed: parse error");
    return null;
  }
}

async function requestLocalJson(
  prompt: string,
  _options?: AiRuntimeOptions,
): Promise<Record<string, unknown> | null> {
  void _options;

  const baseUrl = getLocalBaseUrl();

  const openAiPayload = {
    model: env.llmModel,
    messages: [
      {
        role: "user",
        content: prompt,
      },
    ],
    temperature: 0.1,
    response_format: {
      type: "json_object",
    },
  };

  const response = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "ngrok-skip-browser-warning": "1",
    },
    body: JSON.stringify(openAiPayload),
    cache: "no-store",
  });

  if (response.ok) {
    const parsed = await parseOpenAiJsonCompletion(response);
    if (parsed) {
      return parsed;
    }
  }

  const fallbackResponse = await fetch(`${baseUrl}/api/v1/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "ngrok-skip-browser-warning": "1",
    },
    body: JSON.stringify({
      model: env.llmModel,
      input: prompt,
      temperature: 0.1,
    }),
    cache: "no-store",
  });

  if (!fallbackResponse.ok) {
    logAiWarning(`local generation failed: ${fallbackResponse.status}`);
    return null;
  }

  const fallbackPayload = (await fallbackResponse.json()) as {
    output?: string | Array<{ type?: string; content?: string }>;
    response?: string;
    text?: string;
    content?: string;
    choices?: Array<{
      message?: {
        content?: string;
      };
      text?: string;
      content?: string;
    }>;
  };

  const rawText =
    (typeof fallbackPayload.output === "string"
      ? fallbackPayload.output
      : pickLmStudioOutputMessage(fallbackPayload.output)) ??
    fallbackPayload.response ??
    fallbackPayload.content ??
    fallbackPayload.choices?.[0]?.message?.content ??
    fallbackPayload.choices?.[0]?.text ??
    fallbackPayload.choices?.[0]?.content ??
    fallbackPayload.text;

  if (!rawText) {
    logAiWarning("local generation failed: empty response text");
    return null;
  }

  const parsed = parseMaybeJsonObject(rawText);
  if (!parsed) {
    logAiWarning("local generation failed: parse error");
    return null;
  }

  return parsed;
}

async function parseOpenAiJsonCompletion(response: Response): Promise<Record<string, unknown> | null> {
  const payload = (await response.json()) as {
    choices?: Array<{
      message?: {
        content?: string;
      };
    }>;
  };

  const rawText = payload.choices?.[0]?.message?.content;
  if (!rawText) {
    logAiWarning("local generation failed: empty response text");
    return null;
  }

  const parsed = parseMaybeJsonObject(rawText);
  if (!parsed) {
    logAiWarning("local generation failed: parse error");
    return null;
  }

  return parsed;
}

async function requestLocalEmbedding(text: string): Promise<number[] | null> {
  if (!env.llmEmbeddingModel) {
    return null;
  }

  const baseUrl = getLocalBaseUrl();

  const response = await fetch(`${baseUrl}/v1/embeddings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "ngrok-skip-browser-warning": "1",
    },
    body: JSON.stringify({
      model: env.llmEmbeddingModel,
      input: text,
    }),
    cache: "no-store",
  });

  if (!response.ok) {
    const fallbackResponse = await fetch(`${baseUrl}/api/v1/embeddings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "ngrok-skip-browser-warning": "1",
      },
      body: JSON.stringify({
        model: env.llmEmbeddingModel,
        input: text,
      }),
      cache: "no-store",
    });

    if (!fallbackResponse.ok) {
      logAiWarning(`local embedding failed: ${fallbackResponse.status}`);
      return null;
    }

    const fallbackPayload = (await fallbackResponse.json()) as {
      data?: Array<{ embedding?: number[] }>;
      embedding?: number[];
    };

    const fallbackEmbedding = fallbackPayload.data?.[0]?.embedding ?? fallbackPayload.embedding;
    if (!fallbackEmbedding || fallbackEmbedding.length === 0) {
      logAiWarning("local embedding failed: invalid vector size");
      return null;
    }

    return normalizeEmbeddingDimensions(fallbackEmbedding);
  }

  const payload = (await response.json()) as {
    data?: Array<{ embedding?: number[] }>;
  };

  const embedding = payload.data?.[0]?.embedding;
  if (!embedding || embedding.length === 0) {
    logAiWarning("local embedding failed: invalid vector size");
    return null;
  }

  return normalizeEmbeddingDimensions(embedding);
}

function canUseLlm(): boolean {
  if (shouldUseLocalProvider()) {
    return true;
  }

  return Boolean(env.geminiApiKey);
}

async function requestJsonByProvider(
  prompt: string,
  _options?: AiRuntimeOptions,
): Promise<Record<string, unknown> | null> {
  void _options;

  if (shouldUseLocalProvider()) {
    return requestLocalJson(prompt);
  }

  return requestGeminiJson(prompt);
}

function shouldUseLocalProvider(): boolean {
  return true;
}

function getLocalBaseUrl(): string {
  return FORCED_LLM_BASE_URL.replace(/\/+$/, "");
}

function normalizeEmbeddingDimensions(values: number[]): number[] {
  if (values.length === 1536) {
    return values;
  }

  if (values.length > 1536) {
    return values.slice(0, 1536);
  }

  return [...values, ...Array.from({ length: 1536 - values.length }, () => 0)];
}

function parseMaybeJsonObject(text: string): Record<string, unknown> | null {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    const match = text.match(/\{[\s\S]*\}/);
    if (!match) {
      return null;
    }

    try {
      return JSON.parse(match[0]) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
}

function pickLmStudioOutputMessage(
  output: Array<{ type?: string; content?: string }> | undefined,
): string | undefined {
  if (!output || output.length === 0) {
    return undefined;
  }

  const message = output.find((item) => item.type === "message" && item.content)?.content;
  if (message) {
    return message;
  }

  return output.find((item) => item.content)?.content;
}

function logAiWarning(message: string) {
  console.warn(`[ai] ${message}`);
}

function cleanString(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const compact = value.trim().replace(/\s+/g, " ");
  if (!compact) {
    return null;
  }

  return compact.slice(0, maxLength);
}

function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return Array.from(
    new Set(
      value
        .map((item) => (typeof item === "string" ? item.trim().toLowerCase() : ""))
        .filter((item) => item.length > 0)
        .slice(0, 5),
    ),
  );
}

function cleanCitationIndexes(value: unknown, maxIndex: number): number[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const indexes = value
    .map((item) => (typeof item === "number" ? Math.trunc(item) : Number(item)))
    .filter((item) => Number.isFinite(item))
    .filter((item) => item >= 1 && item <= maxIndex);

  return Array.from(new Set(indexes)).slice(0, 3);
}

function cleanFactList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const cleaned = value
    .map((item) => (typeof item === "string" ? item.trim().replace(/\s+/g, " ") : ""))
    .filter((item) => item.length >= 15)
    .slice(0, 30);

  return Array.from(new Set(cleaned));
}

function truncateForContext(value: string, maxLength: number): string {
  const compact = value.replace(/\s+/g, " ").trim();
  if (compact.length <= maxLength) {
    return compact;
  }

  return `${compact.slice(0, maxLength)}...`;
}
