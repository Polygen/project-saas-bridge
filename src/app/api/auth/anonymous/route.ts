import { NextResponse } from "next/server";
import { ensureSessionUser, type AuthSupabaseClient } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";

export async function POST(): Promise<Response> {
  const supabase = await createClient();

  try {
    const { user, isAnonymous } = await ensureSessionUser(
      supabase as unknown as AuthSupabaseClient,
    );

    return NextResponse.json(
      { userId: user.id, isAnonymous },
      { status: 200 },
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Anonymous sign-in is unavailable";
    return NextResponse.json(
      {
        error: "Anonymous sign-ins are disabled or unavailable",
        details: message,
      },
      { status: 503 },
    );
  }
}
