import { env } from "@/lib/env";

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

export type AiRuntimeOptions = {
  llmBaseUrl?: string;
};

/** В production (в т.ч. Docker) localhost в теле запроса означает «машина браузера», а не контейнер Next. */
function isLoopbackLlmUrl(url: string): boolean {
  const withScheme = /^https?:\/\//i.test(url) ? url : `http://${url}`;
  try {
    const { hostname } = new URL(withScheme);
    const h = hostname.toLowerCase();
    return h === "localhost" || h === "127.0.0.1" || h === "::1";
  } catch {
    return false;
  }
}

function pickClientLlmBaseUrl(options?: AiRuntimeOptions): string | undefined {
  const raw = options?.llmBaseUrl?.trim();
  if (!raw) {
    return undefined;
  }
  if (process.env.NODE_ENV === "production" && isLoopbackLlmUrl(raw)) {
    logAiWarning(
      "игнорируется llmBaseUrl с localhost/127.0.0.1 в production — в Docker это адрес контейнера, а не LM Studio на хосте; используется LLM_BASE_URL сервера",
    );
    return undefined;
  }
  return raw;
}

export async function splitFactsWithGemini(
  text: string,
  options?: AiRuntimeOptions,
): Promise<string[] | null> {
  if (!canUseLlm()) {
    logAiWarning("fact split skipped: LLM is disabled");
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

  const raw = await requestLocalJson(prompt, options);
  if (!raw || typeof raw !== "object") {
    logAiWarning("fact split failed: invalid JSON payload");
    return null;
  }

  const facts = cleanFactList(raw.facts);
  return facts.length > 0 ? facts : null;
}

export async function normalizeWithGemini(
  text: string,
  options?: AiRuntimeOptions,
): Promise<NormalizedFact | null> {
  if (!canUseLlm()) {
    logAiWarning("normalize skipped: LLM is disabled");
    return null;
  }

  const prompt = `${FACT_NORMALIZATION_PROMPT}\n\nФакт: ${text}`;
  const raw = await requestLocalJson(prompt, options);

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
  options?: AiRuntimeOptions,
): Promise<number[] | null> {
  if (!env.llmEnabled) {
    logAiWarning("embedding skipped: LLM is disabled");
    return null;
  }

  return requestLocalEmbedding(text, options);
}

export async function synthesizeAnswerWithGemini(
  query: string,
  facts: SearchFactForContext[],
  options?: AiRuntimeOptions,
): Promise<SynthesizedAnswer | null> {
  if (!canUseLlm()) {
    logAiWarning("answer synthesis skipped: LLM is disabled");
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

  const raw = await requestLocalJson(prompt, options);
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

async function requestLocalJson(
  prompt: string,
  options?: AiRuntimeOptions,
): Promise<Record<string, unknown> | null> {
  const baseUrl = getLocalBaseUrl(options);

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

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/v1/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(openAiPayload),
      cache: "no-store",
    });
  } catch (error) {
    logAiWarning(`local generation network error (chat): ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }

  if (response.ok) {
    const parsed = await parseOpenAiJsonCompletion(response);
    if (parsed) {
      return parsed;
    }
  }

  let fallbackResponse: Response;
  try {
    fallbackResponse = await fetch(`${baseUrl}/api/v1/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: env.llmModel,
        input: prompt,
        temperature: 0.1,
      }),
      cache: "no-store",
    });
  } catch (error) {
    logAiWarning(`local generation network error (lm studio): ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }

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

async function requestLocalEmbedding(text: string, options?: AiRuntimeOptions): Promise<number[] | null> {
  if (!env.llmEmbeddingModel) {
    return null;
  }

  const baseUrl = getLocalBaseUrl(options);

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/v1/embeddings`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: env.llmEmbeddingModel,
        input: text,
      }),
      cache: "no-store",
    });
  } catch (error) {
    logAiWarning(`local embedding network error: ${error instanceof Error ? error.message : String(error)}`);
    return null;
  }

  if (!response.ok) {
    let fallbackResponse: Response;
    try {
      fallbackResponse = await fetch(`${baseUrl}/api/v1/embeddings`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: env.llmEmbeddingModel,
          input: text,
        }),
        cache: "no-store",
      });
    } catch (error) {
      logAiWarning(`local embedding network error (fallback): ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }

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
  return env.llmEnabled;
}

function getLocalBaseUrl(options?: AiRuntimeOptions): string {
  const fromRequest = pickClientLlmBaseUrl(options);
  const base = (fromRequest ?? env.llmBaseUrl).replace(/\/+$/, "");
  if (!base) {
    throw new Error("LLM_BASE_URL is empty");
  }
  return base;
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
