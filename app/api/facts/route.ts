import { NextRequest } from "next/server";

import { requireAuth } from "@/lib/api";
import { createEmbedding, normalizeWithGemini, splitFactsWithGemini } from "@/lib/ai";
import { env } from "@/lib/env";
import { apiError, apiSuccess } from "@/lib/http";
import {
  buildKeywordSearchOrFilter,
  getZeroEmbedding,
  normalizeFactText,
  splitTextIntoFactChunks,
  textSimilarity,
  toVectorLiteral,
  type FactSource,
} from "@/lib/facts";

type CreateFactInput = {
  text?: string;
  source?: FactSource;
  forceSave?: boolean;
  llmBaseUrl?: string;
};

export async function GET(request: NextRequest) {
  const auth = await requireAuth();
  if (auth.response) {
    return auth.response;
  }

  const tag = request.nextUrl.searchParams.get("tag");
  const q = request.nextUrl.searchParams.get("q");

  let query = auth.supabase
    .from("facts")
    .select("id,title,original_text,normalized_text,tags,source,author_id,created_at,updated_at")
    .eq("is_deleted", false)
    .order("created_at", { ascending: false })
    .limit(100);

  if (tag) {
    query = query.contains("tags", [tag]);
  }

  if (q) {
    query = query.or(buildKeywordSearchOrFilter(q));
  }

  const { data, error } = await query;
  if (error) {
    return apiError({
      code: "db_error",
      message: error.message,
    });
  }

  return apiSuccess({ facts: data ?? [] });
}

export async function POST(request: NextRequest) {
  const auth = await requireAuth();
  if (auth.response) {
    return auth.response;
  }

  const payload = (await request.json().catch(() => null)) as CreateFactInput | null;
  if (!payload) {
    return apiError({
      code: "bad_request",
      message: "Invalid JSON body",
    });
  }

  const text = payload.text?.trim();

  if (!text) {
    return apiError({ code: "bad_request", message: "Field 'text' is required" });
  }

  if (text.length > 10000) {
    return apiError({ code: "bad_request", message: "Text is too long" });
  }

  const aiOptions = { llmBaseUrl: payload.llmBaseUrl };

  const aiSplitFacts = await splitFactsWithGemini(text, aiOptions);
  const chunks = aiSplitFacts ?? splitTextIntoFactChunks(text);
  if (!aiSplitFacts) {
    console.warn("[facts] fallback to local chunking");
  }

  const useModelNormalization = chunks.length <= 4;
  if (!useModelNormalization) {
    console.warn("[facts] too many chunks; using local normalization to reduce AI quota usage");
  }
  if (chunks.length === 0) {
    return apiError({ code: "bad_request", message: "Text is empty" });
  }

  const { data: recentFacts, error: recentFactsError } = await auth.supabase
    .from("facts")
    .select("id,normalized_text,title")
    .eq("is_deleted", false)
    .order("created_at", { ascending: false })
    .limit(50);

  if (recentFactsError) {
    return apiError({
      code: "db_error",
      message: recentFactsError.message,
    });
  }

  const recentNormalized = (recentFacts ?? []).map((fact) => fact.normalized_text);
  const preparedChunks = chunks.map((chunk) => {
    const localNormalized = normalizeFactText(chunk);
    return {
      raw: chunk,
      localNormalized,
    };
  });

  const duplicate = preparedChunks.find(({ localNormalized }) => {
    return recentNormalized.some((existingText) => {
      return textSimilarity(existingText, localNormalized.normalized_text) >= env.factDuplicateThreshold;
    });
  });

  if (duplicate && !payload.forceSave) {
    return apiError({
      code: "conflict",
      message: "Похожий факт уже существует. Сохранить все равно?",
      status: 409,
      details: { duplicate: { title: duplicate.localNormalized.title }, chunks: chunks.length },
    });
  }

  const rowsToInsert: Array<{
    author_id: string;
    title: string;
    original_text: string;
    normalized_text: string;
    tags: string[];
    source: FactSource;
    embedding: string;
  }> = [];

  for (const chunk of chunks) {
    const normalizedByModel = useModelNormalization ? await normalizeWithGemini(chunk, aiOptions) : null;
    const normalized = normalizedByModel ?? normalizeFactText(chunk);
    if (!normalizedByModel) {
      console.warn("[facts] fallback to local normalization");
    }

    const embedding = await createEmbedding(normalized.normalized_text, aiOptions);
    if (!embedding) {
      console.warn("[facts] fallback to zero embedding");
    }

    rowsToInsert.push({
      author_id: auth.user.id,
      title: normalized.title,
      original_text: chunk,
      normalized_text: normalized.normalized_text,
      tags: normalized.tags,
      source: payload.source ?? "manual",
      embedding: embedding ? toVectorLiteral(embedding) : getZeroEmbedding(),
    });
  }

  const { data: createdFacts, error: createError } = await auth.supabase
    .from("facts")
    .insert(rowsToInsert)
    .select("id,title,original_text,normalized_text,tags,source,author_id,created_at,updated_at")
    .order("created_at", { ascending: false });

  if (createError) {
    return apiError({
      code: "db_error",
      message: createError.message,
    });
  }

  const facts = createdFacts ?? [];
  return apiSuccess(
    {
      fact: facts[0] ?? null,
      facts,
      createdCount: facts.length,
    },
    201,
  );
}
