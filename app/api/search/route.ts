import { NextRequest } from "next/server";

import { requireAuth } from "@/lib/api";
import { createEmbedding, synthesizeAnswerWithGemini } from "@/lib/ai";
import { env } from "@/lib/env";
import {
  buildKeywordSearchOrFilter,
  extractSearchTokens,
  scoreFactRelevance,
  toVectorLiteral,
} from "@/lib/facts";
import { apiError, apiSuccess } from "@/lib/http";

type SearchInput = {
  query?: string;
  llmBaseUrl?: string;
};

type SearchFact = {
  id: string;
  title: string;
  original_text: string;
  normalized_text: string;
  tags: string[];
  source: string;
  author_id: string;
  created_at: string;
  similarity?: number;
};

export async function POST(request: NextRequest) {
  const auth = await requireAuth();
  if (auth.response) {
    return auth.response;
  }

  const payload = (await request.json().catch(() => null)) as SearchInput | null;
  if (!payload) {
    return apiError({
      code: "bad_request",
      message: "Invalid JSON body",
    });
  }

  const query = payload.query?.trim();

  if (!query) {
    return apiError({
      code: "bad_request",
      message: "Field 'query' is required",
    });
  }

  const aiOptions = { llmBaseUrl: payload.llmBaseUrl };

  const embedding = await createEmbedding(query, aiOptions);

  let vectorFacts: SearchFact[] = [];
  let keywordFacts: SearchFact[] = [];
  let vectorError: { message: string } | null = null;
  let keywordError: { message: string } | null = null;

  if (embedding) {
    const rpcResult = await auth.supabase.rpc("match_facts", {
      query_embedding: toVectorLiteral(embedding),
      match_threshold: env.factSearchMatchThreshold,
      match_count: 12,
    });

    vectorFacts = rpcResult.data ?? [];
    vectorError = rpcResult.error;
  } else {
    console.warn("[search] embedding unavailable, using keyword-only mode");
  }

  const keywordResult = await auth.supabase
    .from("facts")
    .select("id,title,original_text,normalized_text,tags,source,author_id,created_at")
    .eq("is_deleted", false)
    .or(buildKeywordSearchOrFilter(query))
    .order("created_at", { ascending: false })
    .limit(50);

  keywordFacts = keywordResult.data ?? [];
  keywordError = keywordResult.error;

  if (vectorError && keywordError) {
    return apiError({
      code: "db_error",
      message: vectorError.message,
    });
  }

  const combinedFacts = mergeFactsById([...vectorFacts, ...keywordFacts]);
  const data = rankFactsForQuery(combinedFacts, query).slice(0, 5);
  const usedKeywordFallback = !embedding || vectorFacts.length === 0;

  if (!data || data.length === 0) {
    return apiSuccess({
      answer: "В базе знаний нет информации по этому вопросу. Вы можете добавить факт вручную.",
      sources: [],
      mode: "no_match",
    });
  }

  const synthesized = await synthesizeAnswerWithGemini(query, data, aiOptions);
  if (!synthesized) {
    return apiError({
      code: "upstream_error",
      message: "Не удалось получить ответ от Gemini. Проверьте квоту и биллинг Gemini API.",
      status: 503,
      details: {
        reason: "gemini_generate_unavailable",
      },
    });
  }

  const answer = withInlineCitations(synthesized.answer, synthesized.citationIndexes);
  const citedSourceIndexes = synthesized?.citationIndexes ?? [1];

  return apiSuccess({
    answer,
    citedSourceIndexes,
    sources: data.map((fact, index) => ({
      ...fact,
      source_index: index + 1,
      author_label: fact.author_id === auth.user.id ? "Вы" : "Участник команды",
    })),
    mode: embedding && !usedKeywordFallback ? "vector_rag" : "keyword_fallback",
  });
}

function withInlineCitations(answer: string, citationIndexes: number[]): string {
  if (citationIndexes.length === 0) {
    return answer;
  }

  const refs = citationIndexes.map((index) => `[${index}]`).join(" ");
  return `${answer} ${refs}`;
}

function mergeFactsById(facts: SearchFact[]): SearchFact[] {
  const map = new Map<string, SearchFact>();

  for (const fact of facts) {
    const existing = map.get(fact.id);
    if (!existing) {
      map.set(fact.id, fact);
      continue;
    }

    map.set(fact.id, {
      ...existing,
      similarity: Math.max(existing.similarity ?? 0, fact.similarity ?? 0),
    });
  }

  return Array.from(map.values());
}

function rankFactsForQuery(facts: SearchFact[], query: string): SearchFact[] {
  const tokens = extractSearchTokens(query);
  const phrases = buildPhrases(tokens);
  const ordinalRoots = getOrdinalRoots(query);

  return facts
    .map((fact) => {
      const searchable = `${fact.title}\n${fact.normalized_text}\n${fact.original_text}`.toLowerCase();
      let score = scoreFactRelevance(searchable, tokens);

      for (const phrase of phrases) {
        if (searchable.includes(phrase)) {
          score += 2;
        }
      }

      for (const root of ordinalRoots) {
        if (searchable.includes(root)) {
          score += 4;
        } else {
          score -= 2;
        }
      }

      score += (fact.similarity ?? 0) * 2;

      return { fact, score };
    })
    .sort((a, b) => b.score - a.score)
    .map((item) => item.fact);
}

function buildPhrases(tokens: string[]): string[] {
  const phrases: string[] = [];

  for (let i = 0; i < tokens.length - 1; i += 1) {
    phrases.push(`${tokens[i]} ${tokens[i + 1]}`);
  }

  return phrases;
}

function getOrdinalRoots(query: string): string[] {
  const lower = query.toLowerCase();
  const roots = ["перв", "втор", "трет", "четвер", "пят"];
  return roots.filter((root) => lower.includes(root));
}
