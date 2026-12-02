import { describe, expect, it, vi } from "vitest";
import type { FalMediaClient } from "@/lib/clients/fal";
import {
  buildMediaStoragePath,
  generateLifestyleImage,
  generateMediaPrompts,
  MediaPipelineError,
  pollVideoGeneration,
  runMediaPipeline,
  SALES_KITS_BUCKET,
  saveMediaToStorage,
  startVideoGeneration,
  syncPendingVideoMedia,
  type StorageClientLike,
  type WiroPromptRunner,
} from "@/lib/pipeline/media";
import { mediaAssetsSchema } from "@/lib/schemas/sales-kit";
import type { ProductIdentity } from "@/types/sales-kit";

const sampleProduct: ProductIdentity = {
  name: "AeroBrew Pro Espresso Machine",
  brand: "AeroBrew",
  category: "Kitchen Appliances",
  sku: "AB-900",
  variants: ["Matte Black", "Brushed Steel"],
  imageUrls: ["https://cdn.example.com/products/aerobrew-pro.jpg"],
  specs: { pressure: "15 bar", tank: "1.8L" },
  sourceUrl: "https://shop.example.com/aerobrew-pro",
};

function createMockFalClient(): FalMediaClient {
  return {
    generateImage: vi.fn(),
    submitVideo: vi.fn(),
    getVideoStatus: vi.fn(),
    getVideoResult: vi.fn(),
  };
}

function createMockSupabase(uploadResult: {
  data: { path: string } | null;
  error: { message: string } | null;
} = { data: { path: "u1/k1/file.png" }, error: null }): {
  supabase: StorageClientLike;
  uploadMock: ReturnType<typeof vi.fn>;
  fromMock: ReturnType<typeof vi.fn>;
} {
  const uploadMock = vi.fn().mockResolvedValue(uploadResult);
  const fromMock = vi.fn().mockReturnValue({ upload: uploadMock });
  return {
    supabase: {
      storage: {
        from: fromMock,
      },
    },
    uploadMock,
    fromMock,
  };
}

describe("media pipeline (BE-23..BE-27)", () => {
  describe("BE-23: generateMediaPrompts", () => {
    it("generates validated lifestyle image & 5-8s video prompts via Wiro runner", async () => {
      const wiro: WiroPromptRunner = vi.fn().mockResolvedValue({
        lifestyleImagePrompt:
          "AeroBrew Pro Espresso Machine on a warm sunlit oak kitchen counter with morning steam",
        videoPrompt:
          "Smooth 6-second slow dolly-in around the AeroBrew Pro pouring rich espresso",
        durationSeconds: 6,
      });

      const prompts = await generateMediaPrompts(sampleProduct, wiro);

      expect(wiro).toHaveBeenCalledTimes(1);
      const callArg = vi.mocked(wiro).mock.calls[0][0];
      expect(callArg.userPrompt).toContain("AeroBrew Pro Espresso Machine");
      expect(callArg.userPrompt).toContain("15 bar");
      expect(callArg.userPrompt).toContain("lifestyleImagePrompt");
      expect(callArg.userPrompt).toContain("videoPrompt");
      expect(callArg.userPrompt).toContain("durationSeconds");
      expect(prompts).toEqual({
        lifestyleImagePrompt:
          "AeroBrew Pro Espresso Machine on a warm sunlit oak kitchen counter with morning steam",
        videoPrompt:
          "Smooth 6-second slow dolly-in around the AeroBrew Pro pouring rich espresso",
        durationSeconds: 6,
      });
    });

    it("supports optional storyboard and preserveFeatures in mediaPromptsSchema and passes referenceImageUrl when provided", async () => {
      const wiro: WiroPromptRunner = vi.fn().mockResolvedValue({
        lifestyleImagePrompt: "Sunlit counter shot",
        videoPrompt: "Slow orbit around machine",
        durationSeconds: 6,
        storyboard: ["Wide shot", "Close-up crema pour"],
        preserveFeatures: ["Brushed steel body", "Dual gauge"],
      });

      const prompts = await generateMediaPrompts(
        sampleProduct,
        wiro,
        "https://cdn.example.com/products/aerobrew-pro.jpg",
      );

      expect(wiro).toHaveBeenCalledWith(
        expect.objectContaining({
          referenceImageUrl:
            "https://cdn.example.com/products/aerobrew-pro.jpg",
        }),
      );
      expect(prompts.storyboard).toEqual(["Wide shot", "Close-up crema pour"]);
      expect(prompts.preserveFeatures).toEqual([
        "Brushed steel body",
        "Dual gauge",
      ]);
    });

    it("rejects out-of-range video duration from Wiro output", async () => {
      const wiro: WiroPromptRunner = vi.fn().mockResolvedValue({
        lifestyleImagePrompt: "Nice lifestyle photo",
        videoPrompt: "Nice video prompt",
        durationSeconds: 15,
      });

      await expect(
        generateMediaPrompts(sampleProduct, wiro),
      ).rejects.toMatchObject({
        name: "MediaPipelineError",
        code: "INVALID_PROMPTS",
      });
    });

    it("wraps Wiro runner errors in MediaPipelineError", async () => {
      const wiro: WiroPromptRunner = vi
        .fn()
        .mockRejectedValue(new Error("Wiro timeout"));

      await expect(
        generateMediaPrompts(sampleProduct, wiro),
      ).rejects.toMatchObject({
        name: "MediaPipelineError",
        code: "PROMPT_GENERATION_FAILED",
      });
    });
  });

  describe("BE-24: generateLifestyleImage", () => {
    it("generates a lifestyle image from the product's real photo via falClient", async () => {
      const falClient = createMockFalClient();
      vi.mocked(falClient.generateImage).mockResolvedValueOnce({
        imageUrl: "https://fal.media/files/lifestyle.png",
        contentType: "image/png",
        requestId: "fal-img-1",
      });

      const result = await generateLifestyleImage({
        product: sampleProduct,
        prompt: "Sunlit kitchen counter lifestyle shot",
        falClient,
      });

      expect(falClient.generateImage).toHaveBeenCalledWith({
        prompt: "Sunlit kitchen counter lifestyle shot",
        imageUrl: "https://cdn.example.com/products/aerobrew-pro.jpg",
        strength: undefined,
        timeoutMs: undefined,
      });
      expect(result).toEqual({
        imageUrl: "https://fal.media/files/lifestyle.png",
        contentType: "image/png",
        requestId: "fal-img-1",
      });
    });

    it("throws MISSING_SOURCE_IMAGE if product has no imageUrls", async () => {
      const falClient = createMockFalClient();
      const noImgProduct: ProductIdentity = { ...sampleProduct, imageUrls: [] };

      await expect(
        generateLifestyleImage({
          product: noImgProduct,
          prompt: "Lifestyle shot",
          falClient,
        }),
      ).rejects.toMatchObject({
        name: "MediaPipelineError",
        code: "MISSING_SOURCE_IMAGE",
      });
    });

    it("blocks unsafe internal source image URLs via url-guard", async () => {
      const falClient = createMockFalClient();
      const badProduct: ProductIdentity = {
        ...sampleProduct,
        imageUrls: ["http://127.0.0.1/secret.png"],
      };

      await expect(
        generateLifestyleImage({
          product: badProduct,
          prompt: "Lifestyle shot",
          falClient,
        }),
      ).rejects.toThrow(/Blocked/i);
      expect(falClient.generateImage).not.toHaveBeenCalled();
    });

    it("skips small banner/icon images (<300x300) and picks the first suitable product photo", async () => {
      const makePngHeader = (width: number, height: number): Uint8Array => {
        const buf = new Uint8Array(24);
        buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
        const view = new DataView(buf.buffer);
        view.setUint32(16, width, false);
        view.setUint32(20, height, false);
        return buf;
      };

      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(Buffer.from(makePngHeader(640, 64)), { status: 200 }),
        )
        .mockResolvedValueOnce(
          new Response(Buffer.from(makePngHeader(800, 800)), { status: 200 }),
        );

      const falClient = createMockFalClient();
      vi.mocked(falClient.generateImage).mockResolvedValueOnce({
        imageUrl: "https://fal.media/files/lifestyle.png",
        contentType: "image/png",
        requestId: "img-99",
      });

      const multiImgProduct: ProductIdentity = {
        ...sampleProduct,
        imageUrls: [
          "https://cdn.example.com/banner-640x64.png",
          "https://cdn.example.com/main-800x800.png",
        ],
      };

      await generateLifestyleImage({
        product: multiImgProduct,
        prompt: "Lifestyle shot",
        falClient,
        fetchFn: fetchFn as unknown as typeof fetch,
      });

      expect(falClient.generateImage).toHaveBeenCalledWith(
        expect.objectContaining({
          imageUrl: "https://cdn.example.com/main-800x800.png",
        }),
      );
    });

    it("falls back to the first valid external image URL when all header probes fail or timeout", async () => {
      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce(new Response("Forbidden", { status: 403 }))
        .mockRejectedValueOnce(new Error("AbortError: timeout"));

      const falClient = createMockFalClient();
      vi.mocked(falClient.generateImage).mockResolvedValueOnce({
        imageUrl: "https://fal.media/files/lifestyle.png",
        contentType: "image/png",
        requestId: "img-fallback",
      });

      const cdnBlockedProduct: ProductIdentity = {
        ...sampleProduct,
        imageUrls: [
          "http://127.0.0.1/internal.png",
          "https://cdn.example.com/product-1.jpg",
          "https://cdn.example.com/product-2.jpg",
        ],
      };

      await generateLifestyleImage({
        product: cdnBlockedProduct,
        prompt: "Lifestyle shot",
        falClient,
        fetchFn: fetchFn as unknown as typeof fetch,
      });

      expect(falClient.generateImage).toHaveBeenCalledWith(
        expect.objectContaining({
          imageUrl: "https://cdn.example.com/product-1.jpg",
        }),
      );
    });
  });

  describe("BE-25: startVideoGeneration", () => {
    it("submits async 5-8s video generation and returns requestId + processing status", async () => {
      const falClient = createMockFalClient();
      vi.mocked(falClient.submitVideo).mockResolvedValueOnce({
        requestId: "vid-req-42",
        model: "fal-ai/kling-video/v2/master/image-to-video",
        status: "pending",
      });

      const result = await startVideoGeneration({
        imageUrl: "https://fal.media/files/lifestyle.png",
        prompt: "Slow 6s camera orbit",
        durationSeconds: 6,
        falClient,
      });

      expect(falClient.submitVideo).toHaveBeenCalledWith({
        imageUrl: "https://fal.media/files/lifestyle.png",
        prompt: "Slow 6s camera orbit",
        durationSeconds: 6,
        model: undefined,
        webhookUrl: undefined,
      });
      expect(result).toEqual({
        requestId: "vid-req-42",
        model: "fal-ai/kling-video/v2/master/image-to-video",
        status: "processing",
      });
    });

    it("rejects unsafe imageUrl before calling falClient", async () => {
      const falClient = createMockFalClient();

      await expect(
        startVideoGeneration({
          imageUrl: "http://169.254.169.254/latest/meta-data",
          prompt: "Orbit",
          falClient,
        }),
      ).rejects.toThrow(/Blocked/i);
      expect(falClient.submitVideo).not.toHaveBeenCalled();
    });
  });

  describe("BE-26: pollVideoGeneration", () => {
    it("polls until COMPLETED and returns videoUrl", async () => {
      const falClient = createMockFalClient();
      vi.mocked(falClient.getVideoStatus)
        .mockResolvedValueOnce({
          requestId: "vid-1",
          model: "m",
          rawStatus: "IN_QUEUE",
          status: "pending",
        })
        .mockResolvedValueOnce({
          requestId: "vid-1",
          model: "m",
          rawStatus: "IN_PROGRESS",
          status: "processing",
        })
        .mockResolvedValueOnce({
          requestId: "vid-1",
          model: "m",
          rawStatus: "COMPLETED",
          status: "ready",
        });
      vi.mocked(falClient.getVideoResult).mockResolvedValueOnce({
        videoUrl: "https://fal.media/files/vid-1.mp4",
        contentType: "video/mp4",
        requestId: "vid-1",
      });

      const sleep = vi.fn().mockResolvedValue(undefined);
      let time = 0;
      const now = () => {
        time += 1000;
        return time;
      };

      const outcome = await pollVideoGeneration({
        requestId: "vid-1",
        falClient,
        pollIntervalMs: 500,
        timeoutMs: 60_000,
        sleep,
        now,
      });

      expect(outcome).toEqual({
        status: "ready",
        requestId: "vid-1",
        videoUrl: "https://fal.media/files/vid-1.mp4",
        contentType: "video/mp4",
      });
      expect(falClient.getVideoStatus).toHaveBeenCalledTimes(3);
      expect(sleep).toHaveBeenCalledTimes(2);
    });

    it("returns failed outcome when fal reports failed status", async () => {
      const falClient = createMockFalClient();
      vi.mocked(falClient.getVideoStatus).mockResolvedValueOnce({
        requestId: "vid-fail",
        model: "m",
        rawStatus: "FAILED",
        status: "failed",
      });

      const outcome = await pollVideoGeneration({
        requestId: "vid-fail",
        falClient,
        sleep: vi.fn().mockResolvedValue(undefined),
      });

      expect(outcome).toMatchObject({
        status: "failed",
        requestId: "vid-fail",
        reason: "FAILED",
      });
      expect(falClient.getVideoResult).not.toHaveBeenCalled();
    });

    it("returns TIMEOUT outcome when timeoutMs is exceeded", async () => {
      const falClient = createMockFalClient();
      vi.mocked(falClient.getVideoStatus).mockResolvedValue({
        requestId: "vid-slow",
        model: "m",
        rawStatus: "IN_PROGRESS",
        status: "processing",
      });

      let currentTime = 0;
      const sleep = vi.fn().mockImplementation(async (ms: number) => {
        currentTime += ms;
      });
      const now = () => currentTime;

      const outcome = await pollVideoGeneration({
        requestId: "vid-slow",
        falClient,
        pollIntervalMs: 1000,
        timeoutMs: 2500,
        sleep,
        now,
      });

      expect(outcome).toMatchObject({
        status: "failed",
        requestId: "vid-slow",
        reason: "TIMEOUT",
      });
    });

    it("returns ABORTED outcome when AbortSignal is already aborted", async () => {
      const falClient = createMockFalClient();
      const controller = new AbortController();
      controller.abort();

      const outcome = await pollVideoGeneration({
        requestId: "vid-abort",
        falClient,
        signal: controller.signal,
      });

      expect(outcome).toMatchObject({
        status: "failed",
        requestId: "vid-abort",
        reason: "ABORTED",
      });
      expect(falClient.getVideoStatus).not.toHaveBeenCalled();
    });
  });

  describe("BE-27: buildMediaStoragePath & saveMediaToStorage", () => {
    it("builds <userId>/<kitId>/<filename> and rejects path traversal", () => {
      expect(
        buildMediaStoragePath("user-1", "kit-2", "lifestyle.png"),
      ).toBe("user-1/kit-2/lifestyle.png");

      expect(() =>
        buildMediaStoragePath("../evil", "kit-2", "lifestyle.png"),
      ).toThrowError(MediaPipelineError);
      expect(() =>
        buildMediaStoragePath("user-1", "kit/2", "lifestyle.png"),
      ).toThrowError(MediaPipelineError);
      expect(() =>
        buildMediaStoragePath("user-1", "kit-2", "  "),
      ).toThrowError(MediaPipelineError);
    });

    it("downloads media bytes and uploads to Supabase private bucket sales-kits", async () => {
      const bytes = new Uint8Array([137, 80, 78, 71, 13, 10]);
      const fetchFn = vi.fn().mockResolvedValue(
        new Response(bytes, {
          status: 200,
          headers: { "content-type": "image/png" },
        }),
      );
      const { supabase, fromMock, uploadMock } = createMockSupabase({
        data: { path: "user-1/kit-9/lifestyle.png" },
        error: null,
      });

      const saved = await saveMediaToStorage({
        url: "https://fal.media/files/lifestyle.png",
        userId: "user-1",
        kitId: "kit-9",
        filename: "lifestyle.png",
        supabase,
        fetchFn,
      });

      expect(fromMock).toHaveBeenCalledWith(SALES_KITS_BUCKET);
      expect(uploadMock).toHaveBeenCalledWith(
        "user-1/kit-9/lifestyle.png",
        expect.any(Uint8Array),
        {
          contentType: "image/png",
          upsert: true,
        },
      );
      expect(saved).toEqual({
        bucket: "sales-kits",
        path: "user-1/kit-9/lifestyle.png",
        contentType: "image/png",
        size: bytes.byteLength,
      });
    });

    it("throws MediaPipelineError when download fails or exceeds maxBytes", async () => {
      const { supabase } = createMockSupabase();
      const failedFetch = vi
        .fn()
        .mockResolvedValue(new Response("Not Found", { status: 404 }));

      await expect(
        saveMediaToStorage({
          url: "https://fal.media/files/missing.png",
          userId: "user-1",
          kitId: "kit-9",
          filename: "lifestyle.png",
          supabase,
          fetchFn: failedFetch,
        }),
      ).rejects.toMatchObject({
        name: "MediaPipelineError",
        code: "DOWNLOAD_FAILED",
      });

      const bigFetch = vi.fn().mockResolvedValue(
        new Response(new Uint8Array(100), {
          status: 200,
          headers: { "content-type": "image/png" },
        }),
      );
      await expect(
        saveMediaToStorage({
          url: "https://fal.media/files/big.png",
          userId: "user-1",
          kitId: "kit-9",
          filename: "lifestyle.png",
          supabase,
          fetchFn: bigFetch,
          maxBytes: 10,
        }),
      ).rejects.toMatchObject({
        name: "MediaPipelineError",
        code: "MEDIA_TOO_LARGE",
      });
    });

    it("throws MediaPipelineError when Supabase upload returns an error", async () => {
      const { supabase } = createMockSupabase({
        data: null,
        error: { message: "Bucket policy denied" },
      });
      const fetchFn = vi.fn().mockResolvedValue(
        new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { "content-type": "video/mp4" },
        }),
      );

      await expect(
        saveMediaToStorage({
          url: "https://fal.media/files/video.mp4",
          userId: "user-1",
          kitId: "kit-9",
          filename: "showcase.mp4",
          supabase,
          fetchFn,
        }),
      ).rejects.toMatchObject({
        name: "MediaPipelineError",
        code: "STORAGE_UPLOAD_FAILED",
      });
    });
  });

  describe("runMediaPipeline (end-to-end orchestration)", () => {
    it("runs prompts -> lifestyle image -> storage -> async video submit (non-blocking)", async () => {
      const wiro: WiroPromptRunner = vi.fn().mockResolvedValue({
        lifestyleImagePrompt: "Sunlit counter shot",
        videoPrompt: "Slow orbit around machine",
        durationSeconds: 7,
      });
      const falClient = createMockFalClient();
      vi.mocked(falClient.generateImage).mockResolvedValueOnce({
        imageUrl: "https://fal.media/files/lifestyle.png",
        contentType: "image/png",
        requestId: "img-1",
      });
      vi.mocked(falClient.submitVideo).mockResolvedValueOnce({
        requestId: "vid-async-1",
        model: "fal-ai/kling-video/v2/master/image-to-video",
        status: "pending",
      });

      const { supabase } = createMockSupabase({
        data: { path: "u1/k1/lifestyle.png" },
        error: null,
      });
      const fetchFn = vi.fn().mockResolvedValue(
        new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 200,
          headers: { "content-type": "image/png" },
        }),
      );

      const assets = await runMediaPipeline({
        product: sampleProduct,
        userId: "u1",
        kitId: "k1",
        wiro,
        falClient,
        supabase,
        fetchFn,
      });

      expect(() => mediaAssetsSchema.parse(assets)).not.toThrow();
      expect(assets).toEqual({
        lifestyleImageUrl: "https://fal.media/files/lifestyle.png",
        lifestyleImagePath: "u1/k1/lifestyle.png",
        videoPosterPath: "u1/k1/lifestyle.png",
        videoPosterUrl: "https://fal.media/files/lifestyle.png",
        videoRequestId: "vid-async-1",
        videoUrl: null,
        videoPath: null,
        status: "processing",
      });
    });

    it("preserves lifestyle image and videoPosterPath when video submission fails", async () => {
      const wiro: WiroPromptRunner = vi.fn().mockResolvedValue({
        lifestyleImagePrompt: "Sunlit counter shot",
        videoPrompt: "Slow orbit around machine",
        durationSeconds: 6,
      });
      const falClient = createMockFalClient();
      vi.mocked(falClient.generateImage).mockResolvedValueOnce({
        imageUrl: "https://fal.media/files/lifestyle.jpg",
        contentType: "image/jpeg",
        requestId: "img-1",
      });
      vi.mocked(falClient.submitVideo).mockRejectedValueOnce(
        new Error("fal.ai queue quota exceeded"),
      );

      const { supabase } = createMockSupabase({
        data: { path: "u1/k1/lifestyle.jpg" },
        error: null,
      });
      const fetchFn = vi.fn().mockResolvedValue(
        new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 200,
          headers: { "content-type": "image/jpeg" },
        }),
      );

      const assets = await runMediaPipeline({
        product: sampleProduct,
        userId: "u1",
        kitId: "k1",
        wiro,
        falClient,
        supabase,
        fetchFn,
      });

      expect(() => mediaAssetsSchema.parse(assets)).not.toThrow();
      expect(assets).toEqual({
        lifestyleImageUrl: "https://fal.media/files/lifestyle.jpg",
        lifestyleImagePath: "u1/k1/lifestyle.jpg",
        videoPosterPath: "u1/k1/lifestyle.jpg",
        videoPosterUrl: "https://fal.media/files/lifestyle.jpg",
        videoRequestId: null,
        videoUrl: null,
        videoPath: null,
        error: "fal.ai queue quota exceeded",
        status: "failed",
      });
    });

    it("awaits video completion and saves video bytes when awaitVideo is true", async () => {
      const wiro: WiroPromptRunner = vi.fn().mockResolvedValue({
        lifestyleImagePrompt: "Sunlit counter shot",
        videoPrompt: "Slow orbit around machine",
        durationSeconds: 5,
      });
      const falClient = createMockFalClient();
      vi.mocked(falClient.generateImage).mockResolvedValueOnce({
        imageUrl: "https://fal.media/files/lifestyle.png",
        contentType: "image/png",
        requestId: "img-1",
      });
      vi.mocked(falClient.submitVideo).mockResolvedValueOnce({
        requestId: "vid-sync-1",
        model: "m",
        status: "pending",
      });
      vi.mocked(falClient.getVideoStatus).mockResolvedValueOnce({
        requestId: "vid-sync-1",
        model: "m",
        rawStatus: "COMPLETED",
        status: "ready",
      });
      vi.mocked(falClient.getVideoResult).mockResolvedValueOnce({
        videoUrl: "https://fal.media/files/showcase.mp4",
        contentType: "video/mp4",
        requestId: "vid-sync-1",
      });

      const { supabase, uploadMock } = createMockSupabase();
      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(new Uint8Array([1, 2]), {
            status: 200,
            headers: { "content-type": "image/png" },
          }),
        )
        .mockResolvedValueOnce(
          new Response(new Uint8Array([3, 4, 5]), {
            status: 200,
            headers: { "content-type": "video/mp4" },
          }),
        );

      const assets = await runMediaPipeline({
        product: sampleProduct,
        userId: "u1",
        kitId: "k1",
        wiro,
        falClient,
        supabase,
        fetchFn,
        awaitVideo: true,
        pollOptions: { sleep: vi.fn().mockResolvedValue(undefined) },
      });

      expect(() => mediaAssetsSchema.parse(assets)).not.toThrow();
      expect(uploadMock).toHaveBeenCalledTimes(2);
      expect(assets).toEqual({
        lifestyleImageUrl: "https://fal.media/files/lifestyle.png",
        lifestyleImagePath: "u1/k1/lifestyle.png",
        videoPosterPath: "u1/k1/lifestyle.png",
        videoPosterUrl: "https://fal.media/files/lifestyle.png",
        videoRequestId: "vid-sync-1",
        videoUrl: "https://fal.media/files/showcase.mp4",
        videoPath: "u1/k1/showcase.mp4",
        status: "ready",
      });
    });

    it("passes referenceImageUrl to wiro and triggers 1 corrective regeneration when creativeQc detects deformation", async () => {
      const wiro: WiroPromptRunner = vi.fn().mockResolvedValue({
        lifestyleImagePrompt: "Espresso machine on sunlit counter",
        videoPrompt: "Slow orbit around machine",
        durationSeconds: 6,
      });
      const falClient = createMockFalClient();
      vi.mocked(falClient.generateImage)
        .mockResolvedValueOnce({
          imageUrl: "https://fal.media/files/deformed.png",
          contentType: "image/png",
          requestId: "img-bad",
        })
        .mockResolvedValueOnce({
          imageUrl: "https://fal.media/files/fixed.png",
          contentType: "image/png",
          requestId: "img-good",
        });
      vi.mocked(falClient.submitVideo).mockResolvedValueOnce({
        requestId: "vid-qc-1",
        model: "minimax/h3-max-turbo/image-to-video",
        status: "pending",
      });

      const creativeQc = vi.fn().mockResolvedValueOnce({
        passed: false,
        deformationDetected: true,
        misleadingFeatureDetected: false,
        issues: ["Pressure gauge is warped"],
      });

      const { supabase } = createMockSupabase();
      const fetchFn = vi.fn().mockResolvedValue(
        new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { "content-type": "image/png" },
        }),
      );

      const assets = await runMediaPipeline({
        product: sampleProduct,
        userId: "u1",
        kitId: "k1",
        wiro,
        falClient,
        supabase,
        fetchFn,
        creativeQc,
      });

      expect(wiro).toHaveBeenCalledWith(
        expect.objectContaining({
          referenceImageUrl:
            "https://cdn.example.com/products/aerobrew-pro.jpg",
        }),
      );
      expect(creativeQc).toHaveBeenCalledTimes(1);
      expect(creativeQc).toHaveBeenCalledWith({
        product: sampleProduct,
        referenceImageUrl:
          "https://cdn.example.com/products/aerobrew-pro.jpg",
        generatedImageUrl: "https://fal.media/files/deformed.png",
      });
      expect(falClient.generateImage).toHaveBeenCalledTimes(2);
      const secondPrompt =
        vi.mocked(falClient.generateImage).mock.calls[1][0].prompt;
      expect(secondPrompt).toContain("Espresso machine on sunlit counter");
      expect(secondPrompt).toContain("Pressure gauge is warped");
      expect(secondPrompt.toLowerCase()).toContain("deformation");
      expect(falClient.submitVideo).toHaveBeenCalledWith(
        expect.objectContaining({
          imageUrl: "https://fal.media/files/fixed.png",
        }),
      );
      expect(assets.lifestyleImageUrl).toBe(
        "https://fal.media/files/fixed.png",
      );
    });

    it("does not regenerate when creativeQc passes and degrades gracefully if creativeQc throws", async () => {
      const wiro: WiroPromptRunner = vi.fn().mockResolvedValue({
        lifestyleImagePrompt: "Espresso machine on counter",
        videoPrompt: "Slow orbit",
        durationSeconds: 6,
      });
      const falClient = createMockFalClient();
      vi.mocked(falClient.generateImage).mockResolvedValue({
        imageUrl: "https://fal.media/files/lifestyle.png",
        contentType: "image/png",
        requestId: "img-1",
      });
      vi.mocked(falClient.submitVideo).mockResolvedValue({
        requestId: "vid-1",
        model: "minimax/h3-max-turbo/image-to-video",
        status: "pending",
      });
      const { supabase } = createMockSupabase();
      const fetchFn = vi.fn().mockImplementation(async () =>
        new Response(new Uint8Array([1, 2]), {
          status: 200,
          headers: { "content-type": "image/png" },
        }),
      );

      const creativeQcPass = vi.fn().mockResolvedValue({
        passed: true,
        deformationDetected: false,
        misleadingFeatureDetected: false,
        issues: [],
      });

      await runMediaPipeline({
        product: sampleProduct,
        userId: "u1",
        kitId: "k1",
        wiro,
        falClient,
        supabase,
        fetchFn,
        creativeQc: creativeQcPass,
      });
      expect(falClient.generateImage).toHaveBeenCalledTimes(1);

      const creativeQcThrow = vi
        .fn()
        .mockRejectedValue(new Error("QC service unavailable"));
      const assets = await runMediaPipeline({
        product: sampleProduct,
        userId: "u1",
        kitId: "k1",
        wiro,
        falClient,
        supabase,
        fetchFn,
        creativeQc: creativeQcThrow,
      });
      expect(falClient.generateImage).toHaveBeenCalledTimes(2);
      expect(assets.lifestyleImageUrl).toBe(
        "https://fal.media/files/lifestyle.png",
      );
    });
  });

  describe("syncPendingVideoMedia", () => {
    const baseKit = {
      id: "k1",
      user_id: "u1",
      payload: {
        media: {
          lifestyleImageUrl: "https://fal.media/files/lifestyle.png",
          lifestyleImagePath: "u1/k1/lifestyle.png",
          videoRequestId: "vid-req-99",
          videoUrl: null,
          videoPath: null,
          status: "processing",
        },
      },
    };

    it("returns { updated: false } when media is not processing or has no videoRequestId", async () => {
      const falClient = createMockFalClient();

      await expect(
        syncPendingVideoMedia(
          {
            id: "k1",
            user_id: "u1",
            payload: { media: { status: "ready", videoRequestId: "vid-1" } },
          },
          { falClient },
        ),
      ).resolves.toEqual({ updated: false });

      await expect(
        syncPendingVideoMedia(
          {
            id: "k1",
            user_id: "u1",
            payload: { media: { status: "processing", videoRequestId: null } },
          },
          { falClient },
        ),
      ).resolves.toEqual({ updated: false });

      expect(falClient.getVideoStatus).not.toHaveBeenCalled();
    });

    it("returns { updated: false } when video is still processing", async () => {
      const falClient = createMockFalClient();
      vi.mocked(falClient.getVideoStatus).mockResolvedValueOnce({
        requestId: "vid-req-99",
        model: "fal-ai/ltx-video/image-to-video",
        rawStatus: "IN_PROGRESS",
        status: "processing",
      });

      const result = await syncPendingVideoMedia(baseKit, { falClient });

      expect(falClient.getVideoStatus).toHaveBeenCalledWith({
        requestId: "vid-req-99",
        model: undefined,
      });
      expect(result).toEqual({ updated: false });
      expect(falClient.getVideoResult).not.toHaveBeenCalled();
    });

    it("downloads video, saves to Storage, and returns ready media when completed", async () => {
      const falClient = createMockFalClient();
      vi.mocked(falClient.getVideoStatus).mockResolvedValueOnce({
        requestId: "vid-req-99",
        model: "fal-ai/ltx-video/image-to-video",
        rawStatus: "COMPLETED",
        status: "ready",
      });
      vi.mocked(falClient.getVideoResult).mockResolvedValueOnce({
        videoUrl: "https://fal.media/files/showcase.mp4",
        contentType: "video/mp4",
        requestId: "vid-req-99",
      });

      const { supabase, uploadMock } = createMockSupabase();
      const fetchFn = vi.fn().mockResolvedValueOnce(
        new Response(new Uint8Array([1, 2, 3, 4]), {
          status: 200,
          headers: { "content-type": "video/mp4" },
        }),
      );

      const result = await syncPendingVideoMedia(baseKit, {
        falClient,
        supabase,
        fetchFn,
      });

      expect(uploadMock).toHaveBeenCalledWith(
        "u1/k1/showcase.mp4",
        expect.any(Uint8Array),
        { contentType: "video/mp4", upsert: true },
      );
      expect(result).toEqual({
        updated: true,
        media: {
          lifestyleImageUrl: "https://fal.media/files/lifestyle.png",
          lifestyleImagePath: "u1/k1/lifestyle.png",
          videoPosterPath: "u1/k1/lifestyle.png",
          videoPosterUrl: "https://fal.media/files/lifestyle.png",
          videoRequestId: "vid-req-99",
          videoUrl: "https://fal.media/files/showcase.mp4",
          videoPath: "u1/k1/showcase.mp4",
          status: "ready",
          error: null,
        },
      });
    });

    it("returns failed media with sanitized error when fal reports failed status", async () => {
      const falClient = createMockFalClient();
      vi.mocked(falClient.getVideoStatus).mockResolvedValueOnce({
        requestId: "vid-req-99",
        model: "fal-ai/ltx-video/image-to-video",
        rawStatus: "FAILED",
        status: "failed",
      });

      const result = await syncPendingVideoMedia(baseKit, { falClient });

      expect(result).toEqual({
        updated: true,
        media: {
          lifestyleImageUrl: "https://fal.media/files/lifestyle.png",
          lifestyleImagePath: "u1/k1/lifestyle.png",
          videoPosterPath: "u1/k1/lifestyle.png",
          videoPosterUrl: "https://fal.media/files/lifestyle.png",
          videoRequestId: "vid-req-99",
          videoUrl: null,
          videoPath: null,
          status: "failed",
          error: "Video generation failed with status: FAILED",
        },
      });
      expect(falClient.getVideoResult).not.toHaveBeenCalled();
    });

    it("returns failed media with sanitized error when getVideoResult or storage upload throws", async () => {
      const falClient = createMockFalClient();
      vi.mocked(falClient.getVideoStatus).mockResolvedValueOnce({
        requestId: "vid-req-99",
        model: "fal-ai/ltx-video/image-to-video",
        rawStatus: "COMPLETED",
        status: "ready",
      });
      vi.mocked(falClient.getVideoResult).mockRejectedValueOnce(
        new Error("fal.ai video result returned no video URL"),
      );

      const resultFromResultError = await syncPendingVideoMedia(baseKit, {
        falClient,
      });

      expect(resultFromResultError).toEqual({
        updated: true,
        media: {
          lifestyleImageUrl: "https://fal.media/files/lifestyle.png",
          lifestyleImagePath: "u1/k1/lifestyle.png",
          videoPosterPath: "u1/k1/lifestyle.png",
          videoPosterUrl: "https://fal.media/files/lifestyle.png",
          videoRequestId: "vid-req-99",
          videoUrl: null,
          videoPath: null,
          status: "failed",
          error: "fal.ai video result returned no video URL",
        },
      });

      vi.mocked(falClient.getVideoStatus).mockResolvedValueOnce({
        requestId: "vid-req-99",
        model: "fal-ai/ltx-video/image-to-video",
        rawStatus: "COMPLETED",
        status: "ready",
      });
      vi.mocked(falClient.getVideoResult).mockResolvedValueOnce({
        videoUrl: "https://fal.media/files/showcase.mp4",
        contentType: "video/mp4",
        requestId: "vid-req-99",
      });
      const { supabase } = createMockSupabase({
        data: null,
        error: { message: "Bucket quota exceeded" },
      });
      const fetchFn = vi.fn().mockResolvedValueOnce(
        new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { "content-type": "video/mp4" },
        }),
      );

      const resultFromUploadError = await syncPendingVideoMedia(baseKit, {
        falClient,
        supabase,
        fetchFn,
      });

      expect(resultFromUploadError).toEqual({
        updated: true,
        media: {
          lifestyleImageUrl: "https://fal.media/files/lifestyle.png",
          lifestyleImagePath: "u1/k1/lifestyle.png",
          videoPosterPath: "u1/k1/lifestyle.png",
          videoPosterUrl: "https://fal.media/files/lifestyle.png",
          videoRequestId: "vid-req-99",
          videoUrl: null,
          videoPath: null,
          status: "failed",
          error: "Supabase storage upload failed: Bucket quota exceeded",
        },
      });
    });
  });
});
