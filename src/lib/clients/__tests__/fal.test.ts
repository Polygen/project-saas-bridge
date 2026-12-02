import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createFalMediaClient,
  DEFAULT_IMAGE_MODEL,
  DEFAULT_VIDEO_MODEL,
  FalClientError,
  type FalSdkLike,
} from "@/lib/clients/fal";

function createMockSdk(): FalSdkLike {
  return {
    subscribe: vi.fn(),
    queue: {
      submit: vi.fn(),
      status: vi.fn(),
      result: vi.fn(),
    },
  };
}

describe("createFalMediaClient", () => {
  const originalFalKey = process.env.FAL_KEY;
  const originalImageModel = process.env.FAL_IMAGE_MODEL;
  const originalVideoModel = process.env.FAL_VIDEO_MODEL;

  afterEach(() => {
    if (originalFalKey === undefined) {
      delete process.env.FAL_KEY;
    } else {
      process.env.FAL_KEY = originalFalKey;
    }
    if (originalImageModel === undefined) {
      delete process.env.FAL_IMAGE_MODEL;
    } else {
      process.env.FAL_IMAGE_MODEL = originalImageModel;
    }
    if (originalVideoModel === undefined) {
      delete process.env.FAL_VIDEO_MODEL;
    } else {
      process.env.FAL_VIDEO_MODEL = originalVideoModel;
    }
    vi.restoreAllMocks();
  });

  it("throws FalClientError when FAL_KEY is missing and no sdk is injected", () => {
    delete process.env.FAL_KEY;

    expect(() => createFalMediaClient()).toThrowError(FalClientError);
    try {
      createFalMediaClient();
    } catch (error) {
      expect(error).toBeInstanceOf(FalClientError);
      expect((error as FalClientError).code).toBe("MISSING_API_KEY");
    }
  });

  it("initializes with FAL_KEY from environment when no sdk is injected", () => {
    process.env.FAL_KEY = "test-fal-key";

    const client = createFalMediaClient();
    expect(client).toBeDefined();
    expect(typeof client.generateImage).toBe("function");
    expect(typeof client.submitVideo).toBe("function");
    expect(typeof client.getVideoStatus).toBe("function");
    expect(typeof client.getVideoResult).toBe("function");
  });

  it("uses FAL_IMAGE_MODEL and FAL_VIDEO_MODEL env overrides when options are omitted", async () => {
    process.env.FAL_IMAGE_MODEL = "fal-ai/custom-env-image";
    process.env.FAL_VIDEO_MODEL = "fal-ai/custom-env-video";

    const sdk = createMockSdk();
    vi.mocked(sdk.subscribe).mockResolvedValueOnce({
      requestId: "img-env-1",
      data: { images: [{ url: "https://fal.media/files/env.png" }] },
    });
    vi.mocked(sdk.queue.submit).mockResolvedValueOnce({
      request_id: "vid-env-1",
      status: "IN_QUEUE",
    });

    const client = createFalMediaClient({ sdk });
    await client.generateImage({ prompt: "Env model image" });
    const vid = await client.submitVideo({
      prompt: "Env model video",
      imageUrl: "https://fal.media/files/env.png",
    });

    expect(sdk.subscribe).toHaveBeenCalledWith(
      "fal-ai/custom-env-image",
      expect.any(Object),
    );
    expect(sdk.queue.submit).toHaveBeenCalledWith(
      "fal-ai/custom-env-video",
      expect.any(Object),
    );
    expect(vid.model).toBe("fal-ai/custom-env-video");
  });

  describe("generateImage", () => {
    it("generates an image via sdk.subscribe using default openai/gpt-image-2/edit model and returns URL + requestId", async () => {
      const sdk = createMockSdk();
      vi.mocked(sdk.subscribe).mockResolvedValueOnce({
        requestId: "img-req-1",
        data: {
          images: [
            {
              url: "https://fal.media/files/lifestyle-1.png",
              content_type: "image/png",
            },
          ],
        },
      });

      const client = createFalMediaClient({ sdk });
      const result = await client.generateImage({
        prompt: "Minimalist espresso machine on sunlit marble counter",
        imageUrl: "https://cdn.example.com/product.jpg",
        strength: 0.75,
        timeoutMs: 30_000,
      });

      expect(DEFAULT_IMAGE_MODEL).toBe("openai/gpt-image-2/edit");
      expect(sdk.subscribe).toHaveBeenCalledWith(DEFAULT_IMAGE_MODEL, {
        input: {
          prompt: "Minimalist espresso machine on sunlit marble counter",
          image_urls: ["https://cdn.example.com/product.jpg"],
          output_format: "jpeg",
        },
        timeout: 30_000,
      });
      expect(result).toEqual({
        imageUrl: "https://fal.media/files/lifestyle-1.png",
        contentType: "image/png",
        requestId: "img-req-1",
      });
    });

    it("supports nano-banana models with image_urls, jpeg output_format, and 1K resolution", async () => {
      process.env.FAL_IMAGE_MODEL = "fal-ai/nano-banana-2/edit";
      const sdk = createMockSdk();
      vi.mocked(sdk.subscribe).mockResolvedValueOnce({
        requestId: "img-nano",
        data: { images: [{ url: "https://fal.media/files/nano.jpg" }] },
      });

      const client = createFalMediaClient({ sdk });
      await client.generateImage({
        prompt: "Product on oak desk",
        imageUrl: "https://cdn.example.com/product.jpg",
      });

      expect(sdk.subscribe).toHaveBeenCalledWith("fal-ai/nano-banana-2/edit", {
        input: {
          prompt: "Product on oak desk",
          image_urls: ["https://cdn.example.com/product.jpg"],
          output_format: "jpeg",
          resolution: "1K",
        },
        timeout: undefined,
      });
    });

    it("supports seedream models with image_urls, jpeg output_format, and 1K resolution", async () => {
      process.env.FAL_IMAGE_MODEL = "fal-ai/bytedance/seedream/v4/edit";
      const sdk = createMockSdk();
      vi.mocked(sdk.subscribe).mockResolvedValueOnce({
        requestId: "img-seedream",
        data: { images: [{ url: "https://fal.media/files/seedream.jpg" }] },
      });

      const client = createFalMediaClient({ sdk });
      await client.generateImage({
        prompt: "Product on oak desk",
        imageUrl: "https://cdn.example.com/product.jpg",
      });

      expect(sdk.subscribe).toHaveBeenCalledWith(
        "fal-ai/bytedance/seedream/v4/edit",
        {
          input: {
            prompt: "Product on oak desk",
            image_urls: ["https://cdn.example.com/product.jpg"],
            output_format: "jpeg",
            resolution: "1K",
          },
          timeout: undefined,
        },
      );
    });

    it("preserves flux/dev/image-to-image input format when overridden via FAL_IMAGE_MODEL", async () => {
      process.env.FAL_IMAGE_MODEL = "fal-ai/flux/dev/image-to-image";
      const sdk = createMockSdk();
      vi.mocked(sdk.subscribe)
        .mockResolvedValueOnce({
          requestId: "img-req-default",
          data: { images: [{ url: "https://fal.media/files/default.jpg" }] },
        })
        .mockResolvedValueOnce({
          requestId: "img-req-override",
          data: { images: [{ url: "https://fal.media/files/override.jpg" }] },
        });

      const client = createFalMediaClient({ sdk });
      await client.generateImage({
        prompt: "Product on oak desk",
        imageUrl: "https://cdn.example.com/product.jpg",
      });
      await client.generateImage({
        prompt: "Product on oak desk",
        imageUrl: "https://cdn.example.com/product.jpg",
        strength: 0.55,
      });

      expect(sdk.subscribe).toHaveBeenNthCalledWith(
        1,
        "fal-ai/flux/dev/image-to-image",
        {
          input: {
            prompt: "Product on oak desk",
            image_url: "https://cdn.example.com/product.jpg",
            acceleration: "high",
            num_inference_steps: 24,
            strength: 0.75,
            output_format: "jpeg",
          },
          timeout: undefined,
        },
      );
      expect(sdk.subscribe).toHaveBeenNthCalledWith(
        2,
        "fal-ai/flux/dev/image-to-image",
        {
          input: {
            prompt: "Product on oak desk",
            image_url: "https://cdn.example.com/product.jpg",
            acceleration: "high",
            num_inference_steps: 24,
            strength: 0.55,
            output_format: "jpeg",
          },
          timeout: undefined,
        },
      );
    });

    it("supports single image response shape ({ image: { url } })", async () => {
      const sdk = createMockSdk();
      vi.mocked(sdk.subscribe).mockResolvedValueOnce({
        requestId: "img-req-2",
        data: {
          image: {
            url: "https://fal.media/files/single.webp",
            content_type: "image/webp",
          },
        },
      });

      const client = createFalMediaClient({ sdk });
      const result = await client.generateImage({
        prompt: "Product lifestyle photo",
        model: "fal-ai/custom-image",
      });

      expect(sdk.subscribe).toHaveBeenCalledWith("fal-ai/custom-image", {
        input: { prompt: "Product lifestyle photo" },
        timeout: undefined,
      });
      expect(result.imageUrl).toBe("https://fal.media/files/single.webp");
      expect(result.contentType).toBe("image/webp");
    });

    it("throws INVALID_INPUT for empty prompt", async () => {
      const sdk = createMockSdk();
      const client = createFalMediaClient({ sdk });

      await expect(
        client.generateImage({ prompt: "   " }),
      ).rejects.toMatchObject({
        name: "FalClientError",
        code: "INVALID_INPUT",
      });
      expect(sdk.subscribe).not.toHaveBeenCalled();
    });

    it("throws INVALID_RESPONSE when response contains no image URL", async () => {
      const sdk = createMockSdk();
      vi.mocked(sdk.subscribe).mockResolvedValueOnce({
        requestId: "img-req-empty",
        data: { images: [] },
      });

      const client = createFalMediaClient({ sdk });
      await expect(
        client.generateImage({ prompt: "Valid prompt" }),
      ).rejects.toMatchObject({
        name: "FalClientError",
        code: "INVALID_RESPONSE",
      });
    });

    it("wraps SDK errors in FalClientError with REQUEST_FAILED", async () => {
      const sdk = createMockSdk();
      vi.mocked(sdk.subscribe).mockRejectedValue(new Error("503 upstream"));

      const client = createFalMediaClient({ sdk, retryDelayMs: 0 });
      await expect(
        client.generateImage({ prompt: "Valid prompt" }),
      ).rejects.toMatchObject({
        name: "FalClientError",
        code: "REQUEST_FAILED",
      });
      expect(sdk.subscribe).toHaveBeenCalledTimes(2);
    });

    it("retries generateImage once on transient 5xx/network error and succeeds", async () => {
      const sdk = createMockSdk();
      const sleep = vi.fn().mockResolvedValue(undefined);
      vi.mocked(sdk.subscribe)
        .mockRejectedValueOnce(new Error("503 upstream"))
        .mockResolvedValueOnce({
          requestId: "img-retry-ok",
          data: { images: [{ url: "https://fal.media/files/retry-ok.jpg" }] },
        });

      const client = createFalMediaClient({ sdk, sleep });
      const result = await client.generateImage({ prompt: "Valid prompt" });

      expect(result.imageUrl).toBe("https://fal.media/files/retry-ok.jpg");
      expect(sdk.subscribe).toHaveBeenCalledTimes(2);
      expect(sleep).toHaveBeenCalledWith(1_000);
    });

    it("does not retry generateImage on 4xx client error", async () => {
      const sdk = createMockSdk();
      const sleep = vi.fn().mockResolvedValue(undefined);
      vi.mocked(sdk.subscribe).mockRejectedValueOnce(
        Object.assign(new Error("422 Unprocessable Entity"), { status: 422 }),
      );

      const client = createFalMediaClient({ sdk, sleep });
      await expect(
        client.generateImage({ prompt: "Valid prompt" }),
      ).rejects.toMatchObject({
        name: "FalClientError",
        code: "REQUEST_FAILED",
      });
      expect(sdk.subscribe).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
    });
  });

  describe("video queue lifecycle", () => {
    it("submits async video generation job with minimax/h3-max-turbo default and returns requestId", async () => {
      const sdk = createMockSdk();
      vi.mocked(sdk.queue.submit).mockResolvedValueOnce({
        request_id: "vid-req-123",
        status: "IN_QUEUE",
      });

      const client = createFalMediaClient({ sdk });
      const result = await client.submitVideo({
        prompt: "Slow cinematic pan around espresso machine",
        imageUrl: "https://fal.media/files/lifestyle-1.png",
        durationSeconds: 6,
        webhookUrl: "https://app.example.com/api/webhooks/fal",
      });

      expect(DEFAULT_VIDEO_MODEL).toBe("minimax/h3-max-turbo/image-to-video");
      expect(sdk.queue.submit).toHaveBeenCalledWith(DEFAULT_VIDEO_MODEL, {
        input: {
          prompt: "Slow cinematic pan around espresso machine",
          image_url: "https://fal.media/files/lifestyle-1.png",
          duration: 6,
          resolution: "768P",
          prompt_expansion_mode: "disabled",
        },
        webhookUrl: "https://app.example.com/api/webhooks/fal",
      });
      expect(result).toEqual({
        requestId: "vid-req-123",
        model: DEFAULT_VIDEO_MODEL,
        status: "pending",
      });
    });

    it("preserves ltx-video and kling-video input formats when overridden via FAL_VIDEO_MODEL", async () => {
      const sdk = createMockSdk();
      vi.mocked(sdk.queue.submit)
        .mockResolvedValueOnce({ request_id: "vid-ltx", status: "IN_QUEUE" })
        .mockResolvedValueOnce({ request_id: "vid-kling", status: "IN_QUEUE" });

      process.env.FAL_VIDEO_MODEL = "fal-ai/ltx-video/image-to-video";
      const ltxClient = createFalMediaClient({ sdk });
      await ltxClient.submitVideo({
        prompt: "LTX pan",
        imageUrl: "https://fal.media/files/lifestyle-1.png",
        durationSeconds: 6,
      });

      process.env.FAL_VIDEO_MODEL = "fal-ai/kling-video/v2/master/image-to-video";
      const klingClient = createFalMediaClient({ sdk });
      await klingClient.submitVideo({
        prompt: "Kling pan",
        imageUrl: "https://fal.media/files/lifestyle-1.png",
        durationSeconds: 6,
      });

      expect(sdk.queue.submit).toHaveBeenNthCalledWith(
        1,
        "fal-ai/ltx-video/image-to-video",
        {
          input: {
            prompt: "LTX pan",
            image_url: "https://fal.media/files/lifestyle-1.png",
            num_inference_steps: 24,
            guidance_scale: 3,
          },
        },
      );
      expect(sdk.queue.submit).toHaveBeenNthCalledWith(
        2,
        "fal-ai/kling-video/v2/master/image-to-video",
        {
          input: {
            prompt: "Kling pan",
            image_url: "https://fal.media/files/lifestyle-1.png",
            duration: "5",
          },
        },
      );
    });

    it("retries submitVideo once with 1s backoff on transient error on the same configured model", async () => {
      const sdk = createMockSdk();
      const sleep = vi.fn().mockResolvedValue(undefined);
      vi.mocked(sdk.queue.submit)
        .mockRejectedValueOnce(new Error("fetch failed"))
        .mockResolvedValueOnce({
          request_id: "vid-retry-ok",
          status: "IN_QUEUE",
        });

      const client = createFalMediaClient({ sdk, sleep });
      const result = await client.submitVideo({
        prompt: "Smooth pan",
        imageUrl: "https://fal.media/files/lifestyle-1.png",
      });

      expect(result).toEqual({
        requestId: "vid-retry-ok",
        model: DEFAULT_VIDEO_MODEL,
        status: "pending",
      });
      expect(sdk.queue.submit).toHaveBeenCalledTimes(2);
      expect(sdk.queue.submit).toHaveBeenNthCalledWith(
        1,
        DEFAULT_VIDEO_MODEL,
        expect.any(Object),
      );
      expect(sdk.queue.submit).toHaveBeenNthCalledWith(
        2,
        DEFAULT_VIDEO_MODEL,
        expect.any(Object),
      );
      expect(sleep).toHaveBeenCalledWith(1_000);
    });

    it("does not retry submitVideo on 4xx client error", async () => {
      const sdk = createMockSdk();
      const sleep = vi.fn().mockResolvedValue(undefined);
      vi.mocked(sdk.queue.submit).mockRejectedValueOnce(
        Object.assign(new Error("400 Bad Request"), { status: 400 }),
      );

      const client = createFalMediaClient({ sdk, sleep });
      await expect(
        client.submitVideo({
          prompt: "Smooth pan",
          imageUrl: "https://fal.media/files/lifestyle-1.png",
        }),
      ).rejects.toMatchObject({
        name: "FalClientError",
        code: "REQUEST_FAILED",
      });
      expect(sdk.queue.submit).toHaveBeenCalledTimes(1);
      expect(sleep).not.toHaveBeenCalled();
    });

    it("rejects submitVideo with invalid duration or empty inputs", async () => {
      const sdk = createMockSdk();
      const client = createFalMediaClient({ sdk });

      await expect(
        client.submitVideo({
          prompt: "",
          imageUrl: "https://fal.media/files/img.png",
        }),
      ).rejects.toMatchObject({ code: "INVALID_INPUT" });

      await expect(
        client.submitVideo({
          prompt: "Pan shot",
          imageUrl: "   ",
        }),
      ).rejects.toMatchObject({ code: "INVALID_INPUT" });

      await expect(
        client.submitVideo({
          prompt: "Pan shot",
          imageUrl: "https://fal.media/files/img.png",
          durationSeconds: 12 as 5,
        }),
      ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    });

    it("maps queue status values to MediaStatus cleanly", async () => {
      const sdk = createMockSdk();
      vi.mocked(sdk.queue.status)
        .mockResolvedValueOnce({ request_id: "r1", status: "IN_QUEUE" })
        .mockResolvedValueOnce({ request_id: "r1", status: "IN_PROGRESS" })
        .mockResolvedValueOnce({ request_id: "r1", status: "COMPLETED" })
        .mockResolvedValueOnce({ request_id: "r1", status: "FAILED" });

      const client = createFalMediaClient({ sdk });

      await expect(client.getVideoStatus({ requestId: "r1" })).resolves.toEqual({
        requestId: "r1",
        model: DEFAULT_VIDEO_MODEL,
        rawStatus: "IN_QUEUE",
        status: "pending",
      });
      await expect(client.getVideoStatus({ requestId: "r1" })).resolves.toEqual({
        requestId: "r1",
        model: DEFAULT_VIDEO_MODEL,
        rawStatus: "IN_PROGRESS",
        status: "processing",
      });
      await expect(client.getVideoStatus({ requestId: "r1" })).resolves.toEqual({
        requestId: "r1",
        model: DEFAULT_VIDEO_MODEL,
        rawStatus: "COMPLETED",
        status: "ready",
      });
      await expect(client.getVideoStatus({ requestId: "r1" })).resolves.toEqual({
        requestId: "r1",
        model: DEFAULT_VIDEO_MODEL,
        rawStatus: "FAILED",
        status: "failed",
      });
    });

    it("fetches completed video result URL via queue.result", async () => {
      const sdk = createMockSdk();
      vi.mocked(sdk.queue.result).mockResolvedValueOnce({
        requestId: "vid-req-123",
        data: {
          video: {
            url: "https://fal.media/files/showcase.mp4",
            content_type: "video/mp4",
          },
        },
      });

      const client = createFalMediaClient({ sdk });
      const result = await client.getVideoResult({ requestId: "vid-req-123" });

      expect(sdk.queue.result).toHaveBeenCalledWith(DEFAULT_VIDEO_MODEL, {
        requestId: "vid-req-123",
      });
      expect(result).toEqual({
        videoUrl: "https://fal.media/files/showcase.mp4",
        contentType: "video/mp4",
        requestId: "vid-req-123",
      });
    });

    it("throws INVALID_RESPONSE if video result has no URL", async () => {
      const sdk = createMockSdk();
      vi.mocked(sdk.queue.result).mockResolvedValueOnce({
        requestId: "vid-req-123",
        data: {},
      });

      const client = createFalMediaClient({ sdk });
      await expect(
        client.getVideoResult({ requestId: "vid-req-123" }),
      ).rejects.toMatchObject({
        name: "FalClientError",
        code: "INVALID_RESPONSE",
      });
    });
  });
});
