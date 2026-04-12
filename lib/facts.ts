export type FactSource = "manual" | "ai_dialog";

export type FactRecord = {
  id: string;
  author_id: string;
  title: string;
  original_text: string;
  normalized_text: string;
  tags: string[];
  source: FactSource;
  created_at: string;
  updated_at: string;
};

const MAX_TITLE_LENGTH = 60;
const TAG_LIMIT = 5;
const MAX_CHUNK_LENGTH = 1600;
const MAX_CHUNKS = 20;
const SEARCH_STOP_WORDS = new Set([
  "что",
  "какой",
  "какая",
  "какие",
  "какое",
  "для",
  "про",
  "это",
  "как",
  "ли",
  "или",
  "по",
  "в",
  "на",
  "и",
  "а",
  "the",
  "is",
  "are",
  "what",
  "which",
]);

export function normalizeFactText(text: string) {
  const compact = text.trim().replace(/\s+/g, " ");
  const title = compact.slice(0, MAX_TITLE_LENGTH);
  const tags = extractTags(compact);

  return {
    title,
    normalized_text: compact,
    tags,
  };
}

function extractTags(text: string): string[] {
  const candidates = text
    .toLowerCase()
    .match(/[a-zа-я0-9_-]{3,20}/gi)
    ?.filter((item) => !/^\d+$/.test(item)) ?? [];

  return Array.from(new Set(candidates)).slice(0, TAG_LIMIT);
}

export function toVectorLiteral(values: number[]): string {
  return `[${values.join(",")}]`;
}

export function getZeroEmbedding(): string {
  return toVectorLiteral(Array.from({ length: 1536 }, () => 0));
}

export function textSimilarity(a: string, b: string) {
  const wordsA = new Set(tokenize(a));
  const wordsB = new Set(tokenize(b));

  if (wordsA.size === 0 || wordsB.size === 0) {
    return 0;
  }

  let intersection = 0;
  wordsA.forEach((item) => {
    if (wordsB.has(item)) {
      intersection += 1;
    }
  });

  const union = new Set([...wordsA, ...wordsB]).size;
  return intersection / union;
}

export function splitTextIntoFactChunks(text: string): string[] {
  const compact = text.trim();
  if (!compact) {
    return [];
  }

  const chunks: string[] = [];

  const blocks = compact
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0);

  for (const block of blocks) {
    if (block.length <= MAX_CHUNK_LENGTH) {
      chunks.push(block);
      if (chunks.length >= MAX_CHUNKS) {
        return chunks;
      }
      continue;
    }

    const sentenceParts = splitLongBlock(block, MAX_CHUNK_LENGTH);
    for (const part of sentenceParts) {
      chunks.push(part);
      if (chunks.length >= MAX_CHUNKS) {
        return chunks;
      }
    }
  }

  return chunks;
}

export function buildKeywordSearchOrFilter(query: string): string {
  const tokens = Array.from(new Set(extractSearchTokens(query).flatMap((token) => expandTokenVariants(token))));

  const terms = tokens && tokens.length > 0 ? tokens : [query.trim()];

  return terms
    .flatMap((term) => {
      return [
        `title.ilike.%${term}%`,
        `normalized_text.ilike.%${term}%`,
        `original_text.ilike.%${term}%`,
      ];
    })
    .join(",");
}

export function extractSearchTokens(query: string): string[] {
  return (
    query
      .toLowerCase()
      .match(/[a-zа-я0-9._-]{2,}/gi)
      ?.filter((token) => token.length > 1)
      .filter((token) => !SEARCH_STOP_WORDS.has(token))
      .slice(0, 8) ?? []
  );
}

export function scoreFactRelevance(text: string, tokens: string[]): number {
  if (tokens.length === 0) {
    return 0;
  }

  const haystack = text.toLowerCase();
  let score = 0;

  for (const token of tokens) {
    const variants = expandTokenVariants(token);
    const hitVariant = variants.find((variant) => haystack.includes(variant));

    if (hitVariant) {
      score += 1;
      if (haystack.includes(`${hitVariant}:`) || haystack.includes(`${hitVariant} `)) {
        score += 0.5;
      }
    }
  }

  return score;
}

function tokenize(text: string) {
  return text
    .toLowerCase()
    .replace(/[^a-zа-я0-9\s_-]/gi, " ")
    .split(/\s+/)
    .filter((word) => word.length > 2);
}

function splitLongBlock(block: string, maxLength: number): string[] {
  const sentenceLikeParts = block
    .split(/(?<=[.!?])\s+/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);

  if (sentenceLikeParts.length === 0) {
    return [block.slice(0, maxLength)];
  }

  const chunks: string[] = [];
  let current = "";

  for (const part of sentenceLikeParts) {
    const candidate = current ? `${current} ${part}` : part;
    if (candidate.length <= maxLength) {
      current = candidate;
      continue;
    }

    if (current) {
      chunks.push(current);
    }

    if (part.length <= maxLength) {
      current = part;
    } else {
      chunks.push(part.slice(0, maxLength));
      current = "";
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks;
}

function expandTokenVariants(token: string): string[] {
  const variants = new Set<string>([token]);

  const trimmed = token
    .replace(
      /(иями|ями|ами|ого|ему|ому|иях|ах|ях|ий|ый|ая|ое|ые|ой|ей|ам|ям|ом|ем|а|я|ы|и|е|у|ю)$/,
      "",
    )
    .trim();

  if (trimmed.length >= 4) {
    variants.add(trimmed);
  }

  return Array.from(variants);
}
