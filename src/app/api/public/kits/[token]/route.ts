import { NextResponse } from "next/server";
import { z } from "zod";
import {
  getSalesKitByShareToken,
  updateSalesKit,
  type SalesKitDbClient,
} from "@/lib/db/sales-kits";
import {
  syncPendingVideoMedia,
  type StorageClientLike,
} from "@/lib/pipeline/media";
import { publicSalesKitSchema } from "@/lib/schemas/sales-kit";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  createSignedMediaUrls,
  type StorageSupabaseClient,
} from "@/lib/supabase/storage";
import type { MediaAssets, SalesKit } from "@/types/sales-kit";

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

  let resolvedKit: SalesKit = kit;
  const rawMedia = kit.payload?.media as
    | { status?: unknown; videoRequestId?: unknown }
    | undefined;
  if (
    rawMedia?.status === "processing" &&
    typeof rawMedia.videoRequestId === "string" &&
    rawMedia.videoRequestId.trim().length > 0
  ) {
    try {
      const syncResult = await syncPendingVideoMedia(kit, {
        supabase: adminClient as unknown as StorageClientLike,
      });
      if (syncResult.updated) {
        resolvedKit = await updateSalesKit(
          kit.id,
          {
            payload: {
              ...kit.payload,
              media: syncResult.media,
            },
          },
          adminClient as unknown as SalesKitDbClient,
        );
      }
    } catch {
      // Graceful degradation: transient fal.ai or storage errors still return the kit
    }
  }

  const mediaPayload = resolvedKit.payload?.media;
  if (mediaPayload && typeof mediaPayload === "object") {
    const signedMedia = await createSignedMediaUrls(
      mediaPayload as MediaAssets,
      adminClient as unknown as StorageSupabaseClient,
    );
    resolvedKit = {
      ...resolvedKit,
      payload: {
        ...resolvedKit.payload,
        media: signedMedia,
      },
    };
  }

  const publicKit = publicSalesKitSchema.parse(resolvedKit);

  return NextResponse.json(publicKit, {
    status: 200,
    headers: {
      "Cache-Control": "private, no-store",
    },
  });
}
