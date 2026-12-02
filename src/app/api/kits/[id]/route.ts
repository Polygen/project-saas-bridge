import { NextResponse } from "next/server";
import { z } from "zod";
import { getSalesKitById, updateSalesKit } from "@/lib/db/sales-kits";
import {
  syncPendingVideoMedia,
  type StorageClientLike,
} from "@/lib/pipeline/media";
import { createClient } from "@/lib/supabase/server";
import {
  createSignedMediaUrls,
  type StorageSupabaseClient,
} from "@/lib/supabase/storage";
import type { MediaAssets, SalesKit } from "@/types/sales-kit";

const uuidSchema = z.string().uuid();

export async function GET(
  _request: Request,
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
        supabase: supabase as unknown as StorageClientLike,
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
          supabase,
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
      supabase as unknown as StorageSupabaseClient,
    );
    resolvedKit = {
      ...resolvedKit,
      payload: {
        ...resolvedKit.payload,
        media: signedMedia,
      },
    };
  }

  return NextResponse.json(resolvedKit, { status: 200 });
}
