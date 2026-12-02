import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getSalesKitByShareToken,
  type SalesKitDbClient,
} from "@/lib/db/sales-kits";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  createSignedMediaUrls,
  type StorageSupabaseClient,
} from "@/lib/supabase/storage";
import type { MediaAssets } from "@/types/sales-kit";

const uuidSchema = z.string().uuid();

export async function GET(
  _request: Request,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await context.params;
  const parsedToken = uuidSchema.safeParse(token);
  if (!parsedToken.success) {
    return NextResponse.json({ error: "Invalid share token" }, { status: 400 });
  }

  const adminClient = createAdminClient();
  const kit = await getSalesKitByShareToken(
    parsedToken.data,
    adminClient as unknown as SalesKitDbClient,
  );
  if (!kit) {
    return NextResponse.json({ error: "Sales kit not found" }, { status: 404 });
  }

  const rawMedia = kit.payload?.media as Partial<MediaAssets> | undefined;
  const videoPath =
    typeof rawMedia?.videoPath === "string" &&
    rawMedia.videoPath.trim().length > 0
      ? rawMedia.videoPath.trim()
      : null;

  if (!videoPath) {
    return NextResponse.json({ error: "Video not found" }, { status: 404 });
  }

  const signedMedia = await createSignedMediaUrls(
    { ...(rawMedia as MediaAssets), videoPath },
    adminClient as unknown as StorageSupabaseClient,
  );

  if (!signedMedia.videoUrl) {
    return NextResponse.json({ error: "Video not found" }, { status: 404 });
  }

  return NextResponse.redirect(signedMedia.videoUrl, {
    status: 302,
    headers: {
      "Cache-Control": "private, no-store",
    },
  });
}
