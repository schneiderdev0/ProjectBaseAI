import { describe, expect, it } from "vitest";

import {
  buildKeywordSearchOrFilter,
  getZeroEmbedding,
  normalizeFactText,
  scoreFactRelevance,
  splitTextIntoFactChunks,
  textSimilarity,
  toVectorLiteral,
} from "./facts";

describe("normalizeFactText", () => {
  it("compacts whitespace and generates title/tags", () => {
    const result = normalizeFactText("   Next.js   App Router   Supabase   Supabase   ");

    expect(result.normalized_text).toBe("Next.js App Router Supabase Supabase");
    expect(result.title).toBe("Next.js App Router Supabase Supabase");
    expect(result.tags).toEqual(["next", "app", "router", "supabase"]);
  });

  it("limits title to 60 chars", () => {
    const text = "a".repeat(80);
    const result = normalizeFactText(text);
    expect(result.title.length).toBe(60);
  });
});

describe("vector helpers", () => {
  it("formats vector literal", () => {
    expect(toVectorLiteral([1, 2, 3])).toBe("[1,2,3]");
  });

  it("returns zero embedding with 1536 dimensions", () => {
    const vector = getZeroEmbedding();
    const values = vector.slice(1, -1).split(",");

    expect(values.length).toBe(1536);
    expect(values.every((item) => item === "0")).toBe(true);
  });
});

describe("textSimilarity", () => {
  it("returns 1 for identical semantic tokens", () => {
    expect(textSimilarity("Deploy to Vercel with CI", "Deploy to Vercel with CI")).toBe(1);
  });

  it("returns 0 for disjoint token sets", () => {
    expect(textSimilarity("postgres rls policy", "android kotlin coroutine")).toBe(0);
  });

  it("returns fractional score for partial overlap", () => {
    const score = textSimilarity("supabase auth rls", "supabase auth nextjs");
    expect(score).toBeGreaterThan(0);
    expect(score).toBeLessThan(1);
  });
});

describe("splitTextIntoFactChunks", () => {
  it("returns one chunk for short text", () => {
    const chunks = splitTextIntoFactChunks("short fact");
    expect(chunks).toEqual(["short fact"]);
  });

  it("splits very long text into multiple chunks", () => {
    const paragraph = "Next.js and Supabase are used in this project. ".repeat(120);
    const chunks = splitTextIntoFactChunks(paragraph);

    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.every((item) => item.length <= 1600)).toBe(true);
  });

  it("keeps separate module paragraphs as separate chunks", () => {
    const text = [
      "Первый модуль разработки включает: Авторизация и регистрация.",
      "",
      "Второй модуль разработки включает: Пуш-уведомления и аналитику.",
      "",
      "Третий модуль разработки включает: Новости, промокоды, акции.",
    ].join("\n");

    const chunks = splitTextIntoFactChunks(text);
    expect(chunks.length).toBe(3);
    expect(chunks[0]).toContain("Первый модуль");
    expect(chunks[1]).toContain("Второй модуль");
    expect(chunks[2]).toContain("Третий модуль");
  });
});

describe("buildKeywordSearchOrFilter", () => {
  it("creates OR filter from query tokens", () => {
    const filter = buildKeywordSearchOrFilter("Какая версия NextJS?");
    expect(filter).not.toContain("какая");
    expect(filter).toContain("title.ilike.%версия%");
    expect(filter).toContain("normalized_text.ilike.%nextjs%");
  });
});

describe("scoreFactRelevance", () => {
  it("matches russian word forms", () => {
    const score = scoreFactRelevance("Для фронтенд используется Next.js", ["фронтенда"]);
    expect(score).toBeGreaterThan(0);
  });
});
