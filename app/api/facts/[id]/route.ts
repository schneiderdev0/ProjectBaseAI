import { NextRequest } from "next/server";

import { requireAuth } from "@/lib/api";
import { createEmbedding, normalizeWithGemini } from "@/lib/ai";
import { normalizeFactText, toVectorLiteral } from "@/lib/facts";
import { apiError, apiSuccess } from "@/lib/http";

export const dynamic = "force-dynamic";

type UpdateFactInput = {
  text?: string;
  llmBaseUrl?: string;
};

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth();
  if (auth.response) {
    return auth.response;
  }

  const { id } = await context.params;
  const payload = (await request.json().catch(() => null)) as UpdateFactInput | null;
  if (!payload) {
    return apiError({
      code: "bad_request",
      message: "Invalid JSON body",
    });
  }

  const text = payload.text?.trim();

  if (!text) {
    return apiError({
      code: "bad_request",
      message: "Field 'text' is required",
    });
  }

  const aiOptions = { llmBaseUrl: payload.llmBaseUrl };

  const normalizedByModel = await normalizeWithGemini(text, aiOptions);
  const normalized = normalizedByModel ?? normalizeFactText(text);
  if (!normalizedByModel) {
    console.warn("[facts] update fallback to local normalization");
  }

  const embedding = await createEmbedding(normalized.normalized_text, aiOptions);
  if (!embedding) {
    console.warn("[facts] update keeps previous embedding");
  }
  const updateValues: {
    title: string;
    original_text: string;
    normalized_text: string;
    tags: string[];
    embedding?: string;
  } = {
    title: normalized.title,
    original_text: text,
    normalized_text: normalized.normalized_text,
    tags: normalized.tags,
  };

  if (embedding) {
    updateValues.embedding = toVectorLiteral(embedding);
  }

  const { data, error } = await auth.supabase
    .from("facts")
    .update(updateValues)
    .eq("id", id)
    .eq("author_id", auth.user.id)
    .eq("is_deleted", false)
    .select("id,title,original_text,normalized_text,tags,source,author_id,created_at,updated_at")
    .single();

  if (error) {
    if (error.code === "PGRST116") {
      return apiError({
        code: "not_found",
        message: "Факт не найден",
        status: 404,
      });
    }

    return apiError({
      code: "db_error",
      message: error.message,
    });
  }

  return apiSuccess({ fact: data });
}

export async function DELETE(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await requireAuth();
  if (auth.response) {
    return auth.response;
  }

  const { id } = await context.params;
  const { data: deleted, error } = await auth.supabase.rpc("soft_delete_fact", {
    target_id: id,
  });

  if (error) {
    return apiError({
      code: "db_error",
      message: error.message,
    });
  }

  if (!deleted) {
    return apiError({
      code: "not_found",
      message: "Факт не найден",
      status: 404,
    });
  }

  return apiSuccess({ deleted: true });
}
