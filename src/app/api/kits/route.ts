import { NextResponse } from "next/server";
import { z } from "zod";
import { createSalesKit } from "@/lib/db/sales-kits";
import { runSalesKitPipeline } from "@/lib/pipeline/orchestrator";
import { createRateLimiter, getClientKey } from "@/lib/security/rate-limit";
import { assertSafeExternalUrl, UrlGuardError } from "@/lib/security/url-guard";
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
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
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
      payload: { stage: "queued" },
    },
    supabase,
  );

  const finalKit = await runSalesKitPipeline(
    {
      kitId: createdKit.id,
      userId: user.id,
      sourceUrl: normalizedUrl,
    },
    { supabase },
  );

  return NextResponse.json(finalKit ?? createdKit, { status: 201 });
}
