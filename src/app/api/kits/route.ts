import { after, NextResponse } from "next/server";

export const maxDuration = 300;
import { z } from "zod";
import { createSalesKit, type SalesKitDbClient } from "@/lib/db/sales-kits";
import { runSalesKitPipeline } from "@/lib/pipeline/orchestrator";
import { createRateLimiter, getClientKey } from "@/lib/security/rate-limit";
import { assertSafeExternalUrl, UrlGuardError } from "@/lib/security/url-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { ensureSessionUser, type AuthSupabaseClient } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";

const postKitLimiter = createRateLimiter({
  limit: 10,
  windowMs: 60_000,
});

const createKitRequestSchema = z.object({
  source_url: z.string().trim().min(1, "source_url is required"),
  title: z.string().trim().min(1).max(200).optional(),
});

function extractClientIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0]?.trim() || null;
  }
  return request.headers.get("x-real-ip")?.trim() || null;
}

export async function POST(request: Request): Promise<Response> {
  const supabase = await createClient();

  let user: { id: string };
  try {
    const session = await ensureSessionUser(
      supabase as unknown as AuthSupabaseClient,
    );
    user = session.user;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unauthorized";
    if (message.toLowerCase().includes("disabled")) {
      return NextResponse.json(
        { error: "Anonymous sign-ins are disabled" },
        { status: 503 },
      );
    }
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rateKey = getClientKey(user.id, extractClientIp(request));
  const rateResult = postKitLimiter.check(rateKey);
  if (!rateResult.allowed) {
    const retryAfterSeconds = Math.ceil(rateResult.retryAfterMs / 1000);
    return NextResponse.json(
      { error: "Rate limit exceeded" },
      {
        status: 429,
        headers: {
          "Retry-After": String(retryAfterSeconds),
        },
      },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = createKitRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request payload", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  let safeUrl: URL;
  try {
    safeUrl = assertSafeExternalUrl(parsed.data.source_url);
  } catch (err) {
    if (err instanceof UrlGuardError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: 400 },
      );
    }
    return NextResponse.json({ error: "Invalid URL" }, { status: 400 });
  }

  const normalizedUrl = safeUrl.toString();
  const title = parsed.data.title ?? (safeUrl.hostname || "Sales Kit");

  const createdKit = await createSalesKit(
    {
      user_id: user.id,
      title,
      source_url: normalizedUrl,
      status: "processing",
      payload: {
        stage: "queued",
        progress: 5,
        stageMessage: "İstek sıraya alındı",
      },
    },
    supabase,
  );

  let pipelineSupabase: SalesKitDbClient = supabase;
  try {
    pipelineSupabase = createAdminClient() as unknown as SalesKitDbClient;
  } catch {
    // Fall back to request-scoped client when service role key is unavailable (e.g. unit tests)
  }

  after(async () => {
    try {
      await runSalesKitPipeline(
        {
          kitId: createdKit.id,
          userId: user.id,
          sourceUrl: normalizedUrl,
        },
        { supabase: pipelineSupabase },
      );
    } catch {
      // runSalesKitPipeline already persists failed stage; prevent unhandled rejection in after()
    }
  });

  return NextResponse.json(createdKit, { status: 202 });
}
