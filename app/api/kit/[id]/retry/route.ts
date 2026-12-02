import { NextRequest, NextResponse } from "next/server";
import { getKit, updateKit } from "@/lib/store";
import { runSalesKitPipeline } from "@/lib/pipeline";
import {
  generateProductVideoWithFal,
  generateUsageImageWithFal,
} from "@/lib/services/fal";

export async function POST(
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

  let body: { module?: "image" | "video" | "full" } = {};
  try {
    body = (await request.json()) as { module?: "image" | "video" | "full" };
  } catch {
    body = { module: "full" };
  }

  const target = body.module || "full";

  if (target === "image") {
    void (async () => {
      try {
        updateKit(id, (k) => {
          const nextErrors = { ...(k.errors || {}) };
          delete nextErrors.image;
          return {
            ...k,
            errors: nextErrors,
            media: { ...k.media, imageStatus: "generating" },
          };
        });
        const { imageUrl } = await generateUsageImageWithFal(kit.product);
        updateKit(
          id,
          (k) => ({
            ...k,
            media: {
              ...k.media,
              imageStatus: "ready",
              usageImageUrl: imageUrl,
              videoCoverUrl: k.media.videoCoverUrl || imageUrl,
            },
          }),
          "image_ready"
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Görsel üretilemedi.";
        updateKit(
          id,
          (k) => ({
            ...k,
            errors: { ...(k.errors || {}), image: msg },
            media: { ...k.media, imageStatus: "failed" },
          }),
          "module_error",
          msg
        );
      }
    })();
    return NextResponse.json({ ok: true, retrying: "image" });
  }

  if (target === "video") {
    void (async () => {
      try {
        const refImg =
          kit.media.usageImageUrl || kit.product.originalImageUrl;
        if (!refImg) throw new Error("Referans görsel bulunamadı.");

        updateKit(
          id,
          (k) => {
            const nextErrors = { ...(k.errors || {}) };
            delete nextErrors.video;
            return {
              ...k,
              errors: nextErrors,
              media: {
                ...k.media,
                videoStatus: "generating",
                videoProgress: 5,
              },
            };
          },
          "video_progress"
        );

        const { videoUrl, durationSec } = await generateProductVideoWithFal(
          refImg,
          kit.product,
          (progress) => {
            updateKit(
              id,
              (k) => ({
                ...k,
                media: {
                  ...k.media,
                  videoStatus: "generating",
                  videoProgress: progress,
                },
              }),
              "video_progress"
            );
          }
        );

        updateKit(
          id,
          (k) => ({
            ...k,
            media: {
              ...k.media,
              videoStatus: "ready",
              videoProgress: 100,
              videoUrl,
              videoDurationSec: durationSec,
            },
          }),
          "video_ready"
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Video üretilemedi.";
        updateKit(
          id,
          (k) => ({
            ...k,
            errors: { ...(k.errors || {}), video: msg },
            media: { ...k.media, videoStatus: "failed" },
          }),
          "module_error",
          msg
        );
      }
    })();
    return NextResponse.json({ ok: true, retrying: "video" });
  }

  // Full pipeline retry
  void runSalesKitPipeline({
    jobId: id,
    url: kit.product.originalUrl || undefined,
    productQuery: kit.product.originalUrl ? undefined : kit.product.name,
  });

  return NextResponse.json({ ok: true, retrying: "full" });
}
