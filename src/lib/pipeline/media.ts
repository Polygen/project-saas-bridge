import { z } from "zod";
import {
  createFalMediaClient,
  type FalImageGenerationResult,
  type FalMediaClient,
  type VideoDurationSeconds,
} from "@/lib/clients/fal";
import { mediaAssetsSchema } from "@/lib/schemas/sales-kit";
import {
  assertSafeExternalUrl,
  isSafeExternalUrl,
} from "@/lib/security/url-guard";
import { createClient } from "@/lib/supabase/server";
import type {
  MediaAssets,
  MediaStatus,
  ProductIdentity,
} from "@/types/sales-kit";

export const SALES_KITS_BUCKET = "sales-kits";
const DEFAULT_MAX_MEDIA_BYTES = 50 * 1024 * 1024; // 50 MB
const DEFAULT_POLL_INTERVAL_MS = 3_000;
const DEFAULT_POLL_TIMEOUT_MS = 5 * 60 * 1000; // 5 min
const MAX_MEDIA_ERROR_LENGTH = 240;

function sanitizeMediaError(error: unknown): string {
  let message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : String(error ?? "");

  message = message.replace(/\s+/g, " ").trim();
  if (!message) {
    return "Media generation failed";
  }

  for (const envKey of ["FAL_KEY", "SUPABASE_SERVICE_ROLE_KEY"] as const) {
    const secret = process.env[envKey]?.trim();
    if (secret && secret.length >= 4 && message.includes(secret)) {
      message = message.split(secret).join("[REDACTED]");
    }
  }

  message = message
    .replace(/\b(Bearer|Key)\s+[A-Za-z0-9._:/-]{8,}\b/gi, "$1 [REDACTED]")
    .replace(/(https?:\/\/[^\s?]+)\?[^\s]+/gi, "$1?[REDACTED]");

  if (message.length > MAX_MEDIA_ERROR_LENGTH) {
    return `${message.slice(0, MAX_MEDIA_ERROR_LENGTH)}...`;
  }

  return message;
}

export type MediaPipelineErrorCode =
  | "PROMPT_GENERATION_FAILED"
  | "INVALID_PROMPTS"
  | "MISSING_SOURCE_IMAGE"
  | "INVALID_STORAGE_PATH"
  | "DOWNLOAD_FAILED"
  | "MEDIA_TOO_LARGE"
  | "STORAGE_UPLOAD_FAILED";

export class MediaPipelineError extends Error {
  readonly code: MediaPipelineErrorCode;

  constructor(message: string, code: MediaPipelineErrorCode, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = "MediaPipelineError";
    this.code = code;
  }
}

export const mediaPromptsSchema = z.object({
  lifestyleImagePrompt: z.string().trim().min(1),
  videoPrompt: z.string().trim().min(1),
  durationSeconds: z
    .number()
    .int()
    .min(5)
    .max(8)
    .default(6) as z.ZodType<VideoDurationSeconds>,
  storyboard: z
    .union([z.string().trim().min(1), z.array(z.string().trim().min(1))])
    .optional(),
  preserveFeatures: z.array(z.string().trim().min(1)).optional(),
});

export type MediaPrompts = z.infer<typeof mediaPromptsSchema>;

export const creativeQcResultSchema = z.object({
  passed: z.boolean(),
  deformationDetected: z.boolean().default(false),
  misleadingFeatureDetected: z.boolean().default(false),
  issues: z.array(z.string()).default([]),
});

export type CreativeQcResult = z.infer<typeof creativeQcResultSchema>;

export type CreativeQcRunner = (input: {
  product: ProductIdentity;
  referenceImageUrl: string;
  generatedImageUrl: string;
}) => Promise<CreativeQcResult>;

export type WiroPromptRunner = (input: {
  systemPrompt: string;
  userPrompt: string;
  referenceImageUrl?: string;
}) => Promise<unknown>;

export interface StorageBucketLike {
  upload(
    path: string,
    fileBody: Uint8Array,
    options?: { contentType?: string; upsert?: boolean },
  ): Promise<{
    data: { path: string } | null;
    error: { message: string } | null;
  }>;
}

export interface StorageClientLike {
  storage: {
    from(bucket: string): StorageBucketLike;
  };
}

// BE-23: Generate lifestyle image prompt & 5-8s video prompt from ProductIdentity
export async function generateMediaPrompts(
  product: ProductIdentity,
  wiro: WiroPromptRunner,
  referenceImageUrl?: string,
): Promise<MediaPrompts> {
  const specsSummary = Object.entries(product.specs)
    .map(([key, value]) => `${key}: ${value}`)
    .join(", ");

  const systemPrompt = [
    "You are an e-commerce creative director.",
    "Return ONLY a JSON object with keys: lifestyleImagePrompt (string), videoPrompt (string), durationSeconds (integer 5..8), and optional storyboard (string[]), preserveFeatures (string[]).",
    "Keep the actual product visually faithful to the reference product photo.",
  ].join(" ");

  const userPrompt = [
    `Product: ${product.name}`,
    product.brand ? `Brand: ${product.brand}` : null,
    product.category ? `Category: ${product.category}` : null,
    product.variants.length > 0
      ? `Variants: ${product.variants.join(", ")}`
      : null,
    specsSummary ? `Specs: ${specsSummary}` : null,
    "Create: (1) a photorealistic lifestyle usage image prompt showing the product in a natural real-world setting, and (2) a 5-8 second product showcase video prompt with smooth camera motion.",
    'Return ONLY a JSON object with keys: "lifestyleImagePrompt" (string), "videoPrompt" (string), "durationSeconds" (integer 5..8), and optional "storyboard" / "preserveFeatures".',
  ]
    .filter(Boolean)
    .join("\n");

  let raw: unknown;
  try {
    raw = await wiro({
      systemPrompt,
      userPrompt,
      ...(referenceImageUrl ? { referenceImageUrl } : {}),
    });
  } catch (error) {
    throw new MediaPipelineError(
      `Failed to generate media prompts via Wiro: ${error instanceof Error ? error.message : String(error)}`,
      "PROMPT_GENERATION_FAILED",
      error,
    );
  }

  const parsed = mediaPromptsSchema.safeParse(raw);
  if (!parsed.success) {
    throw new MediaPipelineError(
      `Invalid media prompts returned by Wiro: ${parsed.error.message}`,
      "INVALID_PROMPTS",
      parsed.error,
    );
  }

  return parsed.data;
}

const MIN_SOURCE_IMAGE_PX = 300;
const MAX_IMAGE_PROBE_CANDIDATES = 6;

interface ImageDimensions {
  width: number;
  height: number;
}

function parseImageDimensions(bytes: Uint8Array): ImageDimensions | null {
  if (bytes.length < 10) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A + IHDR width/height at offsets 16..23
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return {
      width: view.getUint32(16, false),
      height: view.getUint32(20, false),
    };
  }

  // GIF: "GIF87a" / "GIF89a"
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return {
      width: view.getUint16(6, true),
      height: view.getUint16(8, true),
    };
  }

  // WebP: "RIFF....WEBP"
  if (
    bytes.length >= 30 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (chunk === "VP8 " && bytes.length >= 30) {
      return {
        width: view.getUint16(26, true) & 0x3fff,
        height: view.getUint16(28, true) & 0x3fff,
      };
    }
    if (chunk === "VP8L" && bytes.length >= 25) {
      const b0 = bytes[21];
      const b1 = bytes[22];
      const b2 = bytes[23];
      const b3 = bytes[24];
      return {
        width: 1 + (((b1 & 0x3f) << 8) | b0),
        height: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)),
      };
    }
    if (chunk === "VP8X" && bytes.length >= 30) {
      return {
        width: 1 + (bytes[24] | (bytes[25] << 8) | (bytes[26] << 16)),
        height: 1 + (bytes[27] | (bytes[28] << 8) | (bytes[29] << 16)),
      };
    }
  }

  // JPEG: FF D8 followed by SOF0..SOF3/SOF5..SOF7/SOF9..SOF11/SOF13..SOF15
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = bytes[offset + 1];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd8) || marker === 0x01) {
        offset += 2;
        continue;
      }
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof) {
        const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        return {
          height: view.getUint16(offset + 5, false),
          width: view.getUint16(offset + 7, false),
        };
      }
      const segLen = (bytes[offset + 2] << 8) | bytes[offset + 3];
      if (segLen < 2) break;
      offset += 2 + segLen;
    }
  }

  return null;
}

async function selectSuitableSourceImage(
  imageUrls: string[],
  fetchFn: typeof fetch = globalThis.fetch,
): Promise<string> {
  const candidates = imageUrls.map((u) => u.trim()).filter(Boolean);
  if (candidates.length <= 1) {
    return candidates[0] ?? "";
  }

  for (const url of candidates.slice(0, MAX_IMAGE_PROBE_CANDIDATES)) {
    try {
      assertSafeExternalUrl(url);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3_000);
      try {
        const res = await fetchFn(url, { signal: controller.signal });
        if (!res.ok) continue;
        const buf = new Uint8Array(await res.arrayBuffer());
        const dims = parseImageDimensions(buf);
        if (
          dims &&
          dims.width >= MIN_SOURCE_IMAGE_PX &&
          dims.height >= MIN_SOURCE_IMAGE_PX
        ) {
          return url;
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Probe failure should not block trying remaining candidates
    }
  }

  return candidates.find((url) => isSafeExternalUrl(url)) ?? candidates[0];
}

// BE-24: Generate lifestyle usage image from real product photo via fal.ai
export async function generateLifestyleImage(params: {
  product: ProductIdentity;
  prompt: string;
  falClient: FalMediaClient;
  sourceImageUrl?: string;
  strength?: number;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}): Promise<FalImageGenerationResult> {
  const explicitUrl = params.sourceImageUrl?.trim();
  const sourceImageUrl = explicitUrl
    ? explicitUrl
    : await selectSuitableSourceImage(params.product.imageUrls, params.fetchFn);

  if (!sourceImageUrl) {
    throw new MediaPipelineError(
      "Product has no source image URL for lifestyle generation",
      "MISSING_SOURCE_IMAGE",
    );
  }

  assertSafeExternalUrl(sourceImageUrl);

  return params.falClient.generateImage({
    prompt: params.prompt,
    imageUrl: sourceImageUrl,
    strength: params.strength,
    timeoutMs: params.timeoutMs,
  });
}

// BE-25: Start async 5-8s video generation via fal.ai queue API
export async function startVideoGeneration(params: {
  imageUrl: string;
  prompt: string;
  durationSeconds?: VideoDurationSeconds;
  falClient: FalMediaClient;
  model?: string;
  webhookUrl?: string;
}): Promise<{ requestId: string; model: string; status: MediaStatus }> {
  assertSafeExternalUrl(params.imageUrl);

  const submitted = await params.falClient.submitVideo({
    imageUrl: params.imageUrl,
    prompt: params.prompt,
    durationSeconds: params.durationSeconds,
    model: params.model,
    webhookUrl: params.webhookUrl,
  });

  return {
    requestId: submitted.requestId,
    model: submitted.model,
    status: "processing",
  };
}

// BE-26: Track/poll media generation status cleanly with timeout & failed handling
export type VideoPollOutcome =
  | {
      status: "ready";
      requestId: string;
      videoUrl: string;
      contentType?: string;
    }
  | {
      status: "failed";
      requestId: string;
      reason: "FAILED" | "TIMEOUT" | "ABORTED";
      error: string;
    };

export interface PollVideoOptions {
  requestId: string;
  falClient: FalMediaClient;
  model?: string;
  pollIntervalMs?: number;
  timeoutMs?: number;
  maxAttempts?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  signal?: AbortSignal;
}

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export async function pollVideoGeneration(
  options: PollVideoOptions,
): Promise<VideoPollOutcome> {
  const {
    requestId,
    falClient,
    model,
    pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
    timeoutMs = DEFAULT_POLL_TIMEOUT_MS,
    maxAttempts = Number.POSITIVE_INFINITY,
    sleep = defaultSleep,
    now = Date.now,
    signal,
  } = options;

  const startedAt = now();
  let attempts = 0;

  while (attempts < maxAttempts) {
    if (signal?.aborted) {
      return {
        status: "failed",
        requestId,
        reason: "ABORTED",
        error: "Video polling was aborted",
      };
    }

    if (attempts > 0 && now() - startedAt >= timeoutMs) {
      return {
        status: "failed",
        requestId,
        reason: "TIMEOUT",
        error: `Video generation timed out after ${timeoutMs}ms`,
      };
    }

    attempts += 1;

    try {
      const current = await falClient.getVideoStatus({ requestId, model });

      if (current.status === "ready") {
        const result = await falClient.getVideoResult({ requestId, model });
        return {
          status: "ready",
          requestId,
          videoUrl: result.videoUrl,
          contentType: result.contentType,
        };
      }

      if (current.status === "failed") {
        return {
          status: "failed",
          requestId,
          reason: "FAILED",
          error: `Video generation failed with status: ${current.rawStatus}`,
        };
      }
    } catch (error) {
      return {
        status: "failed",
        requestId,
        reason: "FAILED",
        error: error instanceof Error ? error.message : String(error),
      };
    }

    if (now() - startedAt >= timeoutMs || attempts >= maxAttempts) {
      return {
        status: "failed",
        requestId,
        reason: "TIMEOUT",
        error: `Video generation timed out after ${timeoutMs}ms`,
      };
    }

    await sleep(pollIntervalMs);
  }

  return {
    status: "failed",
    requestId,
    reason: "TIMEOUT",
    error: `Video generation timed out after ${timeoutMs}ms`,
  };
}

// BE-27: Save generated media bytes to Supabase Storage private bucket `sales-kits`
function assertSafePathSegment(segment: string, label: string): string {
  const trimmed = segment.trim();
  if (
    !trimmed ||
    trimmed === "." ||
    trimmed === ".." ||
    trimmed.includes("/") ||
    trimmed.includes("\\") ||
    trimmed.includes("..")
  ) {
    throw new MediaPipelineError(
      `Invalid storage path segment for ${label}`,
      "INVALID_STORAGE_PATH",
    );
  }
  return trimmed;
}

export function buildMediaStoragePath(
  userId: string,
  kitId: string,
  filename: string,
): string {
  const safeUser = assertSafePathSegment(userId, "userId");
  const safeKit = assertSafePathSegment(kitId, "kitId");
  const safeFile = assertSafePathSegment(filename, "filename");
  return `${safeUser}/${safeKit}/${safeFile}`;
}

export interface SaveMediaResult {
  bucket: string;
  path: string;
  contentType: string;
  size: number;
}

export async function saveMediaToStorage(params: {
  url: string;
  userId: string;
  kitId: string;
  filename: string;
  contentType?: string;
  supabase?: StorageClientLike;
  fetchFn?: typeof fetch;
  maxBytes?: number;
}): Promise<SaveMediaResult> {
  assertSafeExternalUrl(params.url);

  const path = buildMediaStoragePath(
    params.userId,
    params.kitId,
    params.filename,
  );
  const maxBytes = params.maxBytes ?? DEFAULT_MAX_MEDIA_BYTES;
  const fetchFn = params.fetchFn ?? fetch;

  let response: Response;
  try {
    response = await fetchFn(params.url);
  } catch (error) {
    throw new MediaPipelineError(
      `Failed to fetch generated media: ${error instanceof Error ? error.message : String(error)}`,
      "DOWNLOAD_FAILED",
      error,
    );
  }

  if (!response.ok) {
    throw new MediaPipelineError(
      `Failed to download generated media (HTTP ${response.status})`,
      "DOWNLOAD_FAILED",
    );
  }

  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > maxBytes) {
    throw new MediaPipelineError(
      `Generated media exceeds max size of ${maxBytes} bytes`,
      "MEDIA_TOO_LARGE",
    );
  }

  const bytes = new Uint8Array(buffer);
  const contentType =
    params.contentType ??
    response.headers.get("content-type")?.split(";")[0]?.trim() ??
    "application/octet-stream";

  const supabase =
    params.supabase ?? ((await createClient()) as unknown as StorageClientLike);

  const { error } = await supabase.storage
    .from(SALES_KITS_BUCKET)
    .upload(path, bytes, { contentType, upsert: true });

  if (error) {
    throw new MediaPipelineError(
      `Supabase storage upload failed: ${error.message}`,
      "STORAGE_UPLOAD_FAILED",
      error,
    );
  }

  return {
    bucket: SALES_KITS_BUCKET,
    path,
    contentType,
    size: bytes.byteLength,
  };
}

function extensionForContentType(
  contentType: string | undefined,
  fallback: string,
): string {
  switch (contentType?.toLowerCase()) {
    case "image/jpeg":
    case "image/jpg":
      return "jpg";
    case "image/webp":
      return "webp";
    case "image/png":
      return "png";
    case "video/mp4":
      return "mp4";
    case "video/webm":
      return "webm";
    default:
      return fallback;
  }
}

export interface RunMediaPipelineOptions {
  product: ProductIdentity;
  userId: string;
  kitId: string;
  wiro: WiroPromptRunner;
  falClient: FalMediaClient;
  supabase?: StorageClientLike;
  fetchFn?: typeof fetch;
  awaitVideo?: boolean;
  pollOptions?: Omit<PollVideoOptions, "requestId" | "falClient" | "model">;
  webhookUrl?: string;
  creativeQc?: CreativeQcRunner;
}

export async function runMediaPipeline(
  options: RunMediaPipelineOptions,
): Promise<MediaAssets> {
  const selectedSourceUrl = await selectSuitableSourceImage(
    options.product.imageUrls,
    options.fetchFn,
  );
  const referenceImageUrl =
    selectedSourceUrl && isSafeExternalUrl(selectedSourceUrl)
      ? selectedSourceUrl
      : undefined;

  const prompts = await generateMediaPrompts(
    options.product,
    options.wiro,
    referenceImageUrl,
  );

  let lifestyle = await generateLifestyleImage({
    product: options.product,
    prompt: prompts.lifestyleImagePrompt,
    falClient: options.falClient,
    sourceImageUrl: selectedSourceUrl || undefined,
    fetchFn: options.fetchFn,
  });

  if (options.creativeQc && referenceImageUrl) {
    let qc: CreativeQcResult | null = null;
    try {
      qc = await options.creativeQc({
        product: options.product,
        referenceImageUrl,
        generatedImageUrl: lifestyle.imageUrl,
      });
    } catch {
      // QC failure should not block media generation
    }

    if (
      qc &&
      (!qc.passed || qc.deformationDetected || qc.misleadingFeatureDetected)
    ) {
      const issuesSuffix =
        qc.issues.length > 0 ? ` Fix these issues: ${qc.issues.join("; ")}.` : "";
      const correctivePrompt = [
        prompts.lifestyleImagePrompt,
        "CRITICAL: Preserve the exact product geometry, proportions, logos, buttons, colors, and physical features from the reference product photo without any deformation, distortion, or misleading features.",
        issuesSuffix,
      ]
        .filter(Boolean)
        .join(" ");

      lifestyle = await generateLifestyleImage({
        product: options.product,
        prompt: correctivePrompt,
        falClient: options.falClient,
        sourceImageUrl: selectedSourceUrl,
        fetchFn: options.fetchFn,
      });
    }
  }

  const imageExt = extensionForContentType(lifestyle.contentType, "png");
  const savedImage = await saveMediaToStorage({
    url: lifestyle.imageUrl,
    userId: options.userId,
    kitId: options.kitId,
    filename: `lifestyle.${imageExt}`,
    contentType: lifestyle.contentType,
    supabase: options.supabase,
    fetchFn: options.fetchFn,
  });

  let videoJob: { requestId: string; model: string; status: MediaStatus };
  try {
    videoJob = await startVideoGeneration({
      imageUrl: lifestyle.imageUrl,
      prompt: prompts.videoPrompt,
      durationSeconds: prompts.durationSeconds,
      falClient: options.falClient,
      webhookUrl: options.webhookUrl,
    });
  } catch (error) {
    return mediaAssetsSchema.parse({
      lifestyleImageUrl: lifestyle.imageUrl,
      lifestyleImagePath: savedImage.path,
      videoPosterPath: savedImage.path,
      videoPosterUrl: lifestyle.imageUrl,
      videoRequestId: null,
      videoUrl: null,
      videoPath: null,
      error: sanitizeMediaError(error),
      status: "failed",
    });
  }

  if (!options.awaitVideo) {
    return mediaAssetsSchema.parse({
      lifestyleImageUrl: lifestyle.imageUrl,
      lifestyleImagePath: savedImage.path,
      videoPosterPath: savedImage.path,
      videoPosterUrl: lifestyle.imageUrl,
      videoRequestId: videoJob.requestId,
      videoUrl: null,
      videoPath: null,
      status: "processing",
    });
  }

  const outcome = await pollVideoGeneration({
    ...options.pollOptions,
    requestId: videoJob.requestId,
    model: videoJob.model,
    falClient: options.falClient,
  });

  if (outcome.status !== "ready") {
    return mediaAssetsSchema.parse({
      lifestyleImageUrl: lifestyle.imageUrl,
      lifestyleImagePath: savedImage.path,
      videoPosterPath: savedImage.path,
      videoPosterUrl: lifestyle.imageUrl,
      videoRequestId: videoJob.requestId,
      videoUrl: null,
      videoPath: null,
      error: sanitizeMediaError(outcome.error),
      status: "failed",
    });
  }

  const videoExt = extensionForContentType(outcome.contentType, "mp4");
  const savedVideo = await saveMediaToStorage({
    url: outcome.videoUrl,
    userId: options.userId,
    kitId: options.kitId,
    filename: `showcase.${videoExt}`,
    contentType: outcome.contentType,
    supabase: options.supabase,
    fetchFn: options.fetchFn,
  });

  return mediaAssetsSchema.parse({
    lifestyleImageUrl: lifestyle.imageUrl,
    lifestyleImagePath: savedImage.path,
    videoPosterPath: savedImage.path,
    videoPosterUrl: lifestyle.imageUrl,
    videoRequestId: videoJob.requestId,
    videoUrl: outcome.videoUrl,
    videoPath: savedVideo.path,
    status: "ready",
  });
}

export interface SyncPendingVideoDeps {
  falClient?: FalMediaClient;
  supabase?: StorageClientLike;
  fetchFn?: typeof fetch;
  model?: string;
}

export type SyncPendingVideoResult =
  | { updated: false }
  | { updated: true; media: MediaAssets };

/**
 * Checks fal.ai for a kit's in-flight video job and persists the finished MP4
 * to Storage when ready, or marks it failed if fal.ai reports failure.
 */
export async function syncPendingVideoMedia(
  kit: { id: string; user_id: string; payload: Record<string, unknown> },
  deps: SyncPendingVideoDeps = {},
): Promise<SyncPendingVideoResult> {
  const parsedMedia = mediaAssetsSchema.safeParse(kit.payload?.media);
  if (
    !parsedMedia.success ||
    parsedMedia.data.status !== "processing" ||
    !parsedMedia.data.videoRequestId
  ) {
    return { updated: false };
  }

  const media = parsedMedia.data;
  const videoRequestId = media.videoRequestId!;
  const falClient = deps.falClient ?? createFalMediaClient();
  const statusResult = await falClient.getVideoStatus({
    requestId: videoRequestId,
    model: deps.model,
  });

  if (statusResult.status === "ready") {
    try {
      const videoResult = await falClient.getVideoResult({
        requestId: videoRequestId,
        model: deps.model,
      });
      const videoExt = extensionForContentType(videoResult.contentType, "mp4");
      const savedVideo = await saveMediaToStorage({
        url: videoResult.videoUrl,
        userId: kit.user_id,
        kitId: kit.id,
        filename: `showcase.${videoExt}`,
        contentType: videoResult.contentType,
        supabase: deps.supabase,
        fetchFn: deps.fetchFn,
      });

      return {
        updated: true,
        media: mediaAssetsSchema.parse({
          ...media,
          videoUrl: videoResult.videoUrl,
          videoPath: savedVideo.path,
          videoPosterPath: media.videoPosterPath ?? media.lifestyleImagePath,
          videoPosterUrl: media.videoPosterUrl ?? media.lifestyleImageUrl,
          status: "ready",
          error: null,
        }),
      };
    } catch (error) {
      return {
        updated: true,
        media: mediaAssetsSchema.parse({
          ...media,
          videoUrl: null,
          videoPath: null,
          videoPosterPath: media.videoPosterPath ?? media.lifestyleImagePath,
          videoPosterUrl: media.videoPosterUrl ?? media.lifestyleImageUrl,
          status: "failed",
          error: sanitizeMediaError(error),
        }),
      };
    }
  }

  if (statusResult.status === "failed") {
    return {
      updated: true,
      media: mediaAssetsSchema.parse({
        ...media,
        videoUrl: null,
        videoPath: null,
        videoPosterPath: media.videoPosterPath ?? media.lifestyleImagePath,
        videoPosterUrl: media.videoPosterUrl ?? media.lifestyleImageUrl,
        status: "failed",
        error: sanitizeMediaError(
          `Video generation failed with status: ${statusResult.rawStatus}`,
        ),
      }),
    };
  }

  return { updated: false };
}
