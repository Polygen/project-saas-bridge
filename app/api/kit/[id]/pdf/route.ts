import React from "react";
import { NextRequest, NextResponse } from "next/server";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import QRCode from "qrcode";
import { getKit } from "@/lib/store";
import { SalesKitPdfDocument } from "@/lib/pdf/sales-kit-document";

async function fetchImageAsDataUri(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const contentType = res.headers.get("content-type") || "image/jpeg";
    if (!contentType.startsWith("image/")) return null;
    // @react-pdf/renderer supports jpeg/png natively; skip webp/avif if incompatible
    if (contentType.includes("webp") || contentType.includes("avif")) {
      return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${contentType.split(";")[0]};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const kit = getKit(id);
  if (!kit) {
    return NextResponse.json(
      { error: "Satış kiti bulunamadı." },
      { status: 404 }
    );
  }

  const origin =
    process.env.NEXT_PUBLIC_APP_URL?.trim() || request.nextUrl.origin;
  const dashboardUrl = `${origin.replace(/\/$/, "")}/kit/${kit.id}`;
  const qrTargetUrl = kit.media.videoUrl || dashboardUrl;

  const [videoQrDataUrl, usageImageSrc, videoCoverSrc] = await Promise.all([
    QRCode.toDataURL(qrTargetUrl, {
      width: 180,
      margin: 1,
      color: { dark: "#111827", light: "#FFFFFF" },
    }).catch(() => null),
    fetchImageAsDataUri(
      kit.media.usageImageUrl || kit.product.originalImageUrl
    ),
    fetchImageAsDataUri(
      kit.media.videoCoverUrl ||
        kit.media.usageImageUrl ||
        kit.product.originalImageUrl
    ),
  ]);

  const pdfBuffer = await renderToBuffer(
    React.createElement(SalesKitPdfDocument, {
      kit,
      dashboardUrl,
      videoQrDataUrl,
      usageImageSrc,
      videoCoverSrc,
    }) as React.ReactElement<DocumentProps>
  );

  const slug = kit.product.name
    .toLowerCase()
    .replace(/[ğ]/g, "g")
    .replace(/[ü]/g, "u")
    .replace(/[ş]/g, "s")
    .replace(/[ı]/g, "i")
    .replace(/[ö]/g, "o")
    .replace(/[ç]/g, "c")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48);

  const fileName = `bakbence-satis-kiti-${slug || kit.id}.pdf`;

  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    },
  });
}
