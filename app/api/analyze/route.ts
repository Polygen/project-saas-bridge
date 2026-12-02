import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import { consumeQuota, QUOTA_COOKIE_NAME } from "@/lib/rate-limit";
import { createInitialKit, runSalesKitPipeline } from "@/lib/pipeline";
import { saveKit } from "@/lib/store";

export async function POST(request: NextRequest) {
  let body: { url?: string; productQuery?: string };
  try {
    body = (await request.json()) as { url?: string; productQuery?: string };
  } catch {
    return NextResponse.json(
      { error: "Geçersiz istek gövdesi." },
      { status: 400 }
    );
  }

  const rawUrl = body.url?.trim() || "";
  const rawQuery = body.productQuery?.trim() || "";

  if (!rawUrl && !rawQuery) {
    return NextResponse.json(
      { error: "Lütfen bir ürün linki yapıştırın veya ürün adı girin." },
      { status: 400 }
    );
  }

  let normalizedUrl = rawUrl;
  if (rawUrl) {
    if (!/^https?:\/\//i.test(rawUrl)) {
      normalizedUrl = `https://${rawUrl}`;
    }
    try {
      const parsed = new URL(normalizedUrl);
      if (!parsed.hostname.includes(".")) {
        throw new Error("invalid host");
      }
    } catch {
      return NextResponse.json(
        {
          error:
            "Geçerli bir ürün URL'si girin (ör. https://www.trendyol.com/...).",
        },
        { status: 400 }
      );
    }
  }

  const existingCookieId = request.cookies.get(QUOTA_COOKIE_NAME)?.value;
  const assignedCookieId =
    existingCookieId || crypto.randomBytes(12).toString("hex");

  const quota = consumeQuota(request, assignedCookieId);
  if (!quota.allowed) {
    return NextResponse.json(
      {
        error:
          "Günlük ücretsiz analiz limitinize (2 / 2) ulaştınız. Kredi yükleyerek devam edebilirsiniz.",
        code: "QUOTA_EXCEEDED",
        quota,
      },
      { status: 429 }
    );
  }

  const jobId = `kit_${crypto.randomBytes(6).toString("hex")}`;
  const initialKit = createInitialKit({
    jobId,
    url: normalizedUrl || undefined,
    productQuery: rawQuery || undefined,
  });
  saveKit(initialKit);

  // Trigger asynchronous pipeline immediately without blocking response
  void runSalesKitPipeline({
    jobId,
    url: normalizedUrl || undefined,
    productQuery: rawQuery || undefined,
  }).catch((err) => {
    console.error(`[bakbence:pipeline] Unhandled error for ${jobId}:`, err);
  });

  const res = NextResponse.json(
    {
      jobId,
      kitUrl: `/kit/${jobId}`,
      quota,
    },
    { status: 201 }
  );

  if (!existingCookieId) {
    res.cookies.set(QUOTA_COOKIE_NAME, assignedCookieId, {
      httpOnly: true,
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 30,
      path: "/",
    });
  }

  return res;
}
