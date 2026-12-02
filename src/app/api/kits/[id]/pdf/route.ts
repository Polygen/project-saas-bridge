import { NextResponse } from "next/server";
import { z } from "zod";
import { getSalesKitById } from "@/lib/db/sales-kits";
import { renderSalesKitPdf, type ResolvedPdfMedia } from "@/lib/pdf/render";
import { createClient } from "@/lib/supabase/server";
import {
  createSignedMediaUrls,
  downloadStorageFile,
  type StorageSupabaseClient,
} from "@/lib/supabase/storage";
import type { MediaAssets } from "@/types/sales-kit";

const uuidSchema = z.string().uuid();

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Invalid kit ID" }, { status: 400 });
  }

  const kit = await getSalesKitById(parsedId.data, supabase);
  if (!kit) {
    return NextResponse.json({ error: "Sales kit not found" }, { status: 404 });
  }

  const rawMedia = kit.payload?.media as Partial<MediaAssets> | undefined;
  const hasLifestylePath =
    typeof rawMedia?.lifestyleImagePath === "string" &&
    rawMedia.lifestyleImagePath.trim().length > 0;
  const hasVideoPath =
    typeof rawMedia?.videoPath === "string" &&
    rawMedia.videoPath.trim().length > 0;

  let pdfBuffer: Buffer;
  if (hasLifestylePath || hasVideoPath) {
    const storageClient = supabase as unknown as StorageSupabaseClient;
    const shareToken =
      typeof kit.share_token === "string" && kit.share_token.trim().length > 0
        ? kit.share_token.trim()
        : null;
    const [lifestyleBuffer, signedMedia] = await Promise.all([
      hasLifestylePath
        ? downloadStorageFile(rawMedia!.lifestyleImagePath!, storageClient)
        : Promise.resolve(null),
      hasVideoPath && !shareToken
        ? createSignedMediaUrls(rawMedia as MediaAssets, storageClient)
        : Promise.resolve(null),
    ]);

    const baseUrl =
      process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "") ||
      new URL(request.url).origin;
    const videoLinkUrl =
      hasVideoPath && shareToken
        ? `${baseUrl}/api/public/kits/${shareToken}/video`
        : (signedMedia?.videoUrl ?? undefined);

    const lifestyleImageSrc = lifestyleBuffer ?? undefined;
    const resolvedMedia: ResolvedPdfMedia = {
      lifestyleImageSrc,
      videoCoverSrc: lifestyleImageSrc,
      videoLinkUrl,
    };

    pdfBuffer = await renderSalesKitPdf(kit, { media: resolvedMedia });
  } else {
    pdfBuffer = await renderSalesKitPdf(kit);
  }

  return new Response(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="sales-kit-${parsedId.data}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
