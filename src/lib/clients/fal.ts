import { createFalClient } from "@fal-ai/client";
import type { MediaStatus } from "@/types/sales-kit";

export const DEFAULT_IMAGE_MODEL = "fal-ai/nano-banana-2/edit";
export const DEFAULT_VIDEO_MODEL = "minimax/h3-max-turbo/image-to-video";

export type FalErrorCode =
  | "MISSING_API_KEY"
  | "INVALID_INPUT"
  | "INVALID_RESPONSE"
  | "REQUEST_FAILED";

export class FalClientError extends Error {
  readonly code: FalErrorCode;

  constructor(message: string, code: FalErrorCode, cause?: unknown) {
    super(message, cause !== undefined ? { cause } : undefined);
    this.name = "FalClientError";
    this.code = code;
  }
}

export interface FalSdkLike {
  subscribe(
    endpointId: string,
    options: {
      input: Record<string, unknown>;
      timeout?: number;
      logs?: boolean;
    },
  ): Promise<{ data: unknown; requestId: string }>;
  queue: {
    submit(
      endpointId: string,
      options: {
        input: Record<string, unknown>;
        webhookUrl?: string;
      },
    ): Promise<{ request_id: string; status: string }>;
    status(
      endpointId: string,
      options: {
        requestId: string;
        logs?: boolean;
      },
    ): Promise<{ request_id: string; status: string }>;
    result(
      endpointId: string,
      options: {
        requestId: string;
      },
    ): Promise<{ data: unknown; requestId: string }>;
  };
}

export interface FalMediaClientOptions {
  apiKey?: string;
  sdk?: FalSdkLike;
  imageModel?: string;
  videoModel?: string;
}

export interface FalImageGenerationInput {
  prompt: string;
  imageUrl?: string;
  model?: string;
  strength?: number;
  timeoutMs?: number;
}

export interface FalImageGenerationResult {
  imageUrl: string;
  contentType?: string;
  requestId: string;
}

export type VideoDurationSeconds = 5 | 6 | 7 | 8;

export interface FalVideoSubmitInput {
  prompt: string;
  imageUrl: string;
  durationSeconds?: VideoDurationSeconds;
  model?: string;
  webhookUrl?: string;
}

export interface FalVideoSubmitResult {
  requestId: string;
  model: string;
  status: MediaStatus;
}

export interface FalVideoStatusResult {
  requestId: string;
  model: string;
  rawStatus: string;
  status: MediaStatus;
}

export interface FalVideoResult {
  videoUrl: string;
  contentType?: string;
  requestId: string;
}

export interface FalMediaClient {
  generateImage(input: FalImageGenerationInput): Promise<FalImageGenerationResult>;
  submitVideo(input: FalVideoSubmitInput): Promise<FalVideoSubmitResult>;
  getVideoStatus(params: {
    requestId: string;
    model?: string;
  }): Promise<FalVideoStatusResult>;
  getVideoResult(params: {
    requestId: string;
    model?: string;
  }): Promise<FalVideoResult>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asNonEmptyString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0
    ? value.trim()
    : undefined;
}

function extractImageAsset(
  data: unknown,
): { url: string; contentType?: string } | null {
  if (!isRecord(data)) return null;

  if (Array.isArray(data.images) && data.images.length > 0) {
    const first = data.images[0];
    if (isRecord(first)) {
      const url = asNonEmptyString(first.url);
      if (url) {
        return {
          url,
          contentType: asNonEmptyString(first.content_type),
        };
      }
    }
  }

  if (isRecord(data.image)) {
    const url = asNonEmptyString(data.image.url);
    if (url) {
      return {
        url,
        contentType: asNonEmptyString(data.image.content_type),
      };
    }
  }

  return null;
}

function extractVideoAsset(
  data: unknown,
): { url: string; contentType?: string } | null {
  if (!isRecord(data)) return null;

  if (isRecord(data.video)) {
    const url = asNonEmptyString(data.video.url);
    if (url) {
      return {
        url,
        contentType: asNonEmptyString(data.video.content_type),
      };
    }
  }

  const directUrl = asNonEmptyString(data.video_url) ?? asNonEmptyString(data.url);
  if (directUrl) {
    return { url: directUrl };
  }

  return null;
}

function mapQueueStatus(rawStatus: string): MediaStatus {
  switch (rawStatus.toUpperCase()) {
    case "IN_QUEUE":
      return "pending";
    case "IN_PROGRESS":
      return "processing";
    case "COMPLETED":
      return "ready";
    default:
      return "failed";
  }
}

function buildVideoInput(
  model: string,
  prompt: string,
  imageUrl: string,
  duration: VideoDurationSeconds,
): Record<string, unknown> {
  const input: Record<string, unknown> = {
    prompt,
    image_url: imageUrl,
  };
  if (model.includes("minimax/h3")) {
    input.duration = duration;
    input.resolution = "768P";
    input.prompt_expansion_mode = "disabled";
    return input;
  }
  if (model.includes("ltx-video")) {
    input.num_inference_steps = 24;
    input.guidance_scale = 3;
    return input;
  }
  input.duration = model.includes("kling-video") ? "5" : String(duration);
  return input;
}

function buildImageInput(
  model: string,
  params: { prompt: string; imageUrl?: string; strength?: number },
): Record<string, unknown> {
  if (model.includes("nano-banana") || model.includes("seedream")) {
    return {
      prompt: params.prompt,
      ...(params.imageUrl ? { image_urls: [params.imageUrl] } : {}),
      output_format: "jpeg",
      resolution: "1K",
    };
  }
  const input: Record<string, unknown> = { prompt: params.prompt };
  if (params.imageUrl) {
    input.image_url = params.imageUrl;
  }
  if (model.includes("flux/dev/image-to-image")) {
    input.acceleration = "high";
    input.num_inference_steps = 24;
    input.strength = params.strength ?? 0.75;
    input.output_format = "jpeg";
    return input;
  }
  if (params.strength !== undefined) {
    input.strength = params.strength;
  }
  return input;
}

export function createFalMediaClient(
  options: FalMediaClientOptions = {},
): FalMediaClient {
  const defaultImageModel =
    options.imageModel?.trim() ||
    process.env.FAL_IMAGE_MODEL?.trim() ||
    DEFAULT_IMAGE_MODEL;
  const defaultVideoModel =
    options.videoModel?.trim() ||
    process.env.FAL_VIDEO_MODEL?.trim() ||
    DEFAULT_VIDEO_MODEL;

  let sdk: FalSdkLike;
  if (options.sdk) {
    sdk = options.sdk;
  } else {
    const apiKey = options.apiKey?.trim() || process.env.FAL_KEY?.trim();
    if (!apiKey) {
      throw new FalClientError("FAL_KEY is not configured", "MISSING_API_KEY");
    }
    sdk = createFalClient({ credentials: apiKey }) as unknown as FalSdkLike;
  }

  return {
    async generateImage(
      params: FalImageGenerationInput,
    ): Promise<FalImageGenerationResult> {
      const prompt = params.prompt.trim();
      if (!prompt) {
        throw new FalClientError(
          "Image generation prompt must not be empty",
          "INVALID_INPUT",
        );
      }

      const model = params.model ?? defaultImageModel;
      const input = buildImageInput(model, {
        prompt,
        imageUrl: params.imageUrl,
        strength: params.strength,
      });

      let response: { data: unknown; requestId: string };
      try {
        response = await sdk.subscribe(model, {
          input,
          timeout: params.timeoutMs,
        });
      } catch (error) {
        throw new FalClientError(
          `fal.ai image generation failed: ${error instanceof Error ? error.message : String(error)}`,
          "REQUEST_FAILED",
          error,
        );
      }

      const asset = extractImageAsset(response.data);
      if (!asset) {
        throw new FalClientError(
          "fal.ai image generation returned no image URL",
          "INVALID_RESPONSE",
        );
      }

      return {
        imageUrl: asset.url,
        contentType: asset.contentType,
        requestId: response.requestId,
      };
    },

    async submitVideo(
      params: FalVideoSubmitInput,
    ): Promise<FalVideoSubmitResult> {
      const prompt = params.prompt.trim();
      const imageUrl = params.imageUrl.trim();
      const duration = params.durationSeconds ?? 5;

      if (!prompt || !imageUrl) {
        throw new FalClientError(
          "Video generation requires non-empty prompt and imageUrl",
          "INVALID_INPUT",
        );
      }
      if (!Number.isInteger(duration) || duration < 5 || duration > 8) {
        throw new FalClientError(
          `Video duration must be an integer between 5 and 8 seconds, got ${duration}`,
          "INVALID_INPUT",
        );
      }

      const model = params.model ?? defaultVideoModel;
      const input = buildVideoInput(model, prompt, imageUrl, duration);
      let queued: { request_id: string; status: string };
      try {
        queued = await sdk.queue.submit(model, {
          input,
          ...(params.webhookUrl ? { webhookUrl: params.webhookUrl } : {}),
        });
      } catch (error) {
        throw new FalClientError(
          `fal.ai video submit failed: ${error instanceof Error ? error.message : String(error)}`,
          "REQUEST_FAILED",
          error,
        );
      }

      const requestId = asNonEmptyString(queued.request_id);
      if (!requestId) {
        throw new FalClientError(
          "fal.ai video submit returned no request_id",
          "INVALID_RESPONSE",
        );
      }

      return {
        requestId,
        model,
        status: mapQueueStatus(queued.status),
      };
    },

    async getVideoStatus(params: {
      requestId: string;
      model?: string;
    }): Promise<FalVideoStatusResult> {
      const requestId = params.requestId.trim();
      if (!requestId) {
        throw new FalClientError(
          "Video status check requires a non-empty requestId",
          "INVALID_INPUT",
        );
      }

      const model = params.model ?? defaultVideoModel;
      let statusResp: { request_id: string; status: string };
      try {
        statusResp = await sdk.queue.status(model, { requestId, logs: false });
      } catch (error) {
        throw new FalClientError(
          `fal.ai video status check failed: ${error instanceof Error ? error.message : String(error)}`,
          "REQUEST_FAILED",
          error,
        );
      }

      return {
        requestId,
        model,
        rawStatus: statusResp.status,
        status: mapQueueStatus(statusResp.status),
      };
    },

    async getVideoResult(params: {
      requestId: string;
      model?: string;
    }): Promise<FalVideoResult> {
      const requestId = params.requestId.trim();
      if (!requestId) {
        throw new FalClientError(
          "Video result fetch requires a non-empty requestId",
          "INVALID_INPUT",
        );
      }

      const model = params.model ?? defaultVideoModel;
      let response: { data: unknown; requestId: string };
      try {
        response = await sdk.queue.result(model, { requestId });
      } catch (error) {
        throw new FalClientError(
          `fal.ai video result fetch failed: ${error instanceof Error ? error.message : String(error)}`,
          "REQUEST_FAILED",
          error,
        );
      }

      const asset = extractVideoAsset(response.data);
      if (!asset) {
        throw new FalClientError(
          "fal.ai video result returned no video URL",
          "INVALID_RESPONSE",
        );
      }

      return {
        videoUrl: asset.url,
        contentType: asset.contentType,
        requestId: response.requestId,
      };
    },
  };
}
