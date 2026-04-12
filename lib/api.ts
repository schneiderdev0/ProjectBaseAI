import { createClient } from "@/lib/supabase/server";
import { apiError } from "@/lib/http";

export async function requireAuth() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      response: apiError({
        code: "unauthorized",
        message: "Unauthorized",
        status: 401,
      }),
      supabase,
      user: null,
    };
  }

  return {
    response: null,
    supabase,
    user,
  };
}
