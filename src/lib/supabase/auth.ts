import type { User } from "@supabase/supabase-js";

export interface AuthSupabaseClient {
  auth: {
    getUser: () => Promise<{
      data: { user: User | null };
      error: { message: string } | null;
    }>;
    signInAnonymously: () => Promise<{
      data: { user: User | null };
      error: { message: string } | null;
    }>;
  };
}

export interface EnsureSessionUserResult {
  user: User;
  isAnonymous: boolean;
}

/**
 * Returns the current authenticated user, or signs in anonymously if no session exists.
 */
export async function ensureSessionUser(
  supabase: AuthSupabaseClient,
): Promise<EnsureSessionUserResult> {
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (user) {
    return {
      user,
      isAnonymous: Boolean(user.is_anonymous),
    };
  }

  const { data, error } = await supabase.auth.signInAnonymously();

  if (error || !data.user) {
    throw new Error(
      `Failed to establish anonymous session: ${error?.message ?? "Anonymous sign-in returned no user"}`,
    );
  }

  return {
    user: data.user,
    isAnonymous: true,
  };
}
