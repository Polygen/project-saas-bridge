import type { SalesKitData } from "@/types/sales-kit";

interface FalQueueSubmitResponse {
  request_id?: string;
  status_url?: string;
  response_url?: string;
}

interface FalQueueStatusResponse {
  status: "IN_QUEUE" | "IN_PROGRESS" | "COMPLETED" | "FAILED";
  queue_position?: number;
  logs?: Array<{ message: string }>;
}

function getFalApiKey(): string {
  const apiKey = process.env.FAL_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "FAL_API_KEY tanımlı değil. Görsel ve video üretimi için .env.local dosyasına ekleyin."
    );
  }
  return apiKey;
}

async function submitFalJob(
  modelId: string,
  payload: Record<string, unknown>
): Promise<FalQueueSubmitResponse> {
  const apiKey = getFalApiKey();
  const res = await fetch(`https://queue.fal.run/${modelId}`, {
    method: "POST",
    headers: {
      Authorization: `Key ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`Fal.ai (${modelId}) HTTP ${res.status}: ${errText.slice(0, 200)}`);
  }

  return (await res.json()) as FalQueueSubmitResponse;
}

async function pollFalJob<T>(
  submitRes: FalQueueSubmitResponse,
  options: {
    maxWaitMs: number;
    pollIntervalMs: number;
    onProgress?: (progress: number) => void;
  }
): Promise<T> {
  const apiKey = getFalApiKey();
  const statusUrl = submitRes.status_url;
  const responseUrl = submitRes.response_url;
  if (!statusUrl || !responseUrl) {
    throw new Error("Fal.ai kuyruk URL bilgisi döndürmedi.");
  }

  const startedAt = Date.now();
  let syntheticProgress = 8;

  while (Date.now() - startedAt < options.maxWaitMs) {
    await new Promise((r) => setTimeout(r, options.pollIntervalMs));

    const statusRes = await fetch(statusUrl, {
      headers: { Authorization: `Key ${apiKey}` },
    });
    if (!statusRes.ok) continue;

    const statusData = (await statusRes.json()) as FalQueueStatusResponse;
    if (statusData.status === "COMPLETED") {
      options.onProgress?.(100);
      const finalRes = await fetch(responseUrl, {
        headers: { Authorization: `Key ${apiKey}` },
      });
      if (!finalRes.ok) {
        throw new Error(`Fal.ai sonuç alınamadı: HTTP ${finalRes.status}`);
      }
      return (await finalRes.json()) as T;
    }

    if (statusData.status === "FAILED") {
      throw new Error("Fal.ai üretim görevi başarısız oldu.");
    }

    syntheticProgress = Math.min(
      94,
      syntheticProgress + (statusData.status === "IN_PROGRESS" ? 7 : 3)
    );
    options.onProgress?.(syntheticProgress);
  }

  throw new Error("Fal.ai üretim süresi zaman aşımına uğradı.");
}

export async function generateUsageImageWithFal(
  product: SalesKitData["product"]
): Promise<{ imageUrl: string }> {
  if (!product.originalImageUrl) {
    throw new Error("Referans ürün görseli bulunamadığı için kullanım görseli üretilemedi.");
  }

  const modelId =
    process.env.FAL_IMAGE_MODEL?.trim() || "fal-ai/flux-pro/kontext";

  const prompt = `Place this exact product (${product.name}, ${product.variantLock}) into a clean, natural, editorial real-life home or lifestyle usage scene with soft natural daylight and realistic scale. STRICT CONSTRAINT: Preserve the exact physical shape, color, brand logo, surface materials, and proportions of the product from the reference image. Do NOT invent or add any new buttons, screens, text, labels, or features that do not exist on the original product. Apple-grade commercial product photography, crisp focus, minimal uncluttered environment.`;

  const submitRes = await submitFalJob(modelId, {
    prompt,
    image_url: product.originalImageUrl,
    aspect_ratio: "4:3",
    output_format: "jpeg",
  });

  const result = await pollFalJob<{
    images?: Array<{ url?: string }>;
    image?: { url?: string };
  }>(submitRes, {
    maxWaitMs: 90000,
    pollIntervalMs: 2500,
  });

  const url = result.images?.[0]?.url || result.image?.url;
  if (!url) {
    throw new Error("Fal.ai kullanım görseli URL döndürmedi.");
  }
  return { imageUrl: url };
}

export async function generateProductVideoWithFal(
  referenceImageUrl: string,
  product: SalesKitData["product"],
  onProgress?: (progress: number) => void
): Promise<{ videoUrl: string; durationSec: number }> {
  const modelId =
    process.env.FAL_VIDEO_MODEL?.trim() ||
    "fal-ai/kling-video/v2.1/standard/image-to-video";

  const prompt = `Subtle, smooth cinematic product showcase camera pan around the exact ${product.name} (${product.variantLock}) in its real-life usage environment. Soft natural daylight, realistic scale and reflections. STRICT CONSTRAINT: Keep the product's exact shape, color, logo, and physical details completely unchanged throughout the clip. No morphing, no invented screens or buttons, no overlaid text.`;

  const submitRes = await submitFalJob(modelId, {
    prompt,
    image_url: referenceImageUrl,
    duration: "5",
    aspect_ratio: "16:9",
  });

  const result = await pollFalJob<{
    video?: { url?: string };
    url?: string;
  }>(submitRes, {
    maxWaitMs: 210000,
    pollIntervalMs: 3500,
    onProgress,
  });

  const videoUrl = result.video?.url || result.url;
  if (!videoUrl) {
    throw new Error("Fal.ai video URL döndürmedi.");
  }

  return { videoUrl, durationSec: 5 };
}
