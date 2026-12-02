import { describe, expect, it, vi } from "vitest";
import type { AcquisitionResult } from "@/lib/pipeline/acquisition";
import {
  runSalesKitPipeline,
  sanitizeErrorMessage,
  type OrchestratorDeps,
} from "@/lib/pipeline/orchestrator";
import type {
  CompetitorListing,
  GeneratedCopy,
  InsightItem,
  MediaAssets,
  PipelineStage,
  PricingAnalysis,
  ProductIdentity,
  SalesKit,
} from "@/types/sales-kit";

const KIT_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const SOURCE_URL = "https://example.com/products/espresso-grinder";

const mockProduct: ProductIdentity = {
  name: "Pro Espresso Grinder",
  brand: "BrewMaster",
  category: "Kitchen",
  sku: "BM-EG-01",
  variants: ["Black", "Silver"],
  imageUrls: ["https://cdn.example.com/grinder.jpg"],
  specs: { burrs: "64mm flat" },
  sourceUrl: SOURCE_URL,
};

const mockCompetitors: CompetitorListing[] = [
  {
    sourceUrl: "https://comp1.example.com/grinder",
    title: "Comp 1 Grinder",
    price: 4999,
    currency: "TRY",
    inStock: true,
    variantMatch: true,
    reviews: ["Great grind consistency"],
    questions: ["Does it work for Turkish coffee?"],
  },
];

const mockAcquisition: AcquisitionResult = {
  product: mockProduct,
  competitors: mockCompetitors,
  failedCompetitors: [],
  verifiedSourceUrls: [SOURCE_URL, "https://comp1.example.com/grinder"],
  hasMinimumSources: true,
};

const mockDataQuality = {
  verifiedSourceCount: 2,
  hasMinimumSources: true,
  hasPricing: true,
  hasReviews: true,
  hasQuestions: true,
};

const mockPricing: PricingAnalysis = {
  minPrice: 4999,
  maxPrice: 4999,
  medianPrice: 4999,
  currency: "TRY",
  marketPosition: "mid-market",
  sourceUrls: ["https://comp1.example.com/grinder"],
};

const mockInsights: InsightItem[] = [
  {
    text: "Consistent grind quality",
    category: "praise",
    count: 1,
    sourceUrls: ["https://comp1.example.com/grinder"],
  },
];

const mockCopy: GeneratedCopy = {
  salesTitle: "Pro Espresso Grinder - Precision 64mm Flat Burrs",
  description: "Consistent espresso extraction at home.",
  faqAnswers: [
    {
      question: "Does it work for Turkish coffee?",
      answer: "Yes, with fine adjustment.",
      sourceUrls: ["https://comp1.example.com/grinder"],
    },
  ],
};

const mockMedia: MediaAssets = {
  lifestyleImageUrl: "https://fal.media/files/lifestyle.png",
  lifestyleImagePath: `${USER_ID}/${KIT_ID}/lifestyle.png`,
  videoRequestId: "req-video-1",
  videoUrl: "https://fal.media/files/showcase.mp4",
  videoPath: `${USER_ID}/${KIT_ID}/showcase.mp4`,
  status: "ready",
};

function makeKit(overrides: Partial<SalesKit> = {}): SalesKit {
  return {
    id: KIT_ID,
    user_id: USER_ID,
    title: "Pro Espresso Grinder",
    status: "processing",
    source_url: SOURCE_URL,
    payload: { stage: "queued" },
    file_path: null,
    created_at: "2026-12-02T10:00:00.000Z",
    updated_at: "2026-12-02T10:00:00.000Z",
    ...overrides,
  };
}

function createStageRecorder() {
  const stages: Array<{
    stage: PipelineStage;
    status?: string;
    payloadPatch?: Record<string, unknown>;
    error?: string | null;
  }> = [];

  let latestKit = makeKit();

  const updateStage: NonNullable<OrchestratorDeps["updateStage"]> = vi.fn(
    async (_id, stage, options) => {
      stages.push({
        stage,
        status: options?.status,
        payloadPatch: options?.payloadPatch,
        error: options?.error,
      });
      latestKit = makeKit({
        status: options?.status ?? latestKit.status,
        payload: {
          ...latestKit.payload,
          ...options?.payloadPatch,
          stage,
          ...(options?.error !== undefined ? { error: options.error } : {}),
        },
      });
      return latestKit;
    },
  );

  return { stages, updateStage };
}

describe("pipeline orchestrator (BE-29..BE-31)", () => {
  it("transitions queued -> acquiring -> analyzing -> generating_media -> ready and persists partial payloads", async () => {
    const { stages, updateStage } = createStageRecorder();

    const acquire = vi.fn().mockResolvedValue(mockAcquisition);
    const analyze = vi.fn().mockResolvedValue({
      pricing: mockPricing,
      insights: mockInsights,
      copy: mockCopy,
      dataQuality: mockDataQuality,
    });
    const generateMedia = vi.fn().mockResolvedValue(mockMedia);

    const result = await runSalesKitPipeline(
      {
        kitId: KIT_ID,
        userId: USER_ID,
        sourceUrl: SOURCE_URL,
      },
      {
        acquire,
        analyze,
        generateMedia,
        updateStage,
        wiroClient: {
          generateText: vi.fn(),
          generateJson: vi.fn(),
        },
        falClient: {} as OrchestratorDeps["falClient"],
        scrapeClient: {} as OrchestratorDeps["scrapeClient"],
        supabase: {} as OrchestratorDeps["supabase"],
      },
    );

    expect(stages.map((s) => s.stage)).toEqual([
      "queued",
      "acquiring",
      "analyzing",
      "generating_media",
      "ready",
    ]);

    expect(stages[0].payloadPatch).toEqual({
      progress: 5,
      stageMessage: "İstek sıraya alındı",
    });
    expect(stages[1].payloadPatch).toEqual({
      progress: 20,
      stageMessage: "Ürün sayfası ve rakipler taranıyor",
    });
    expect(stages[2].payloadPatch).toEqual({
      product: mockProduct,
      competitors: mockCompetitors,
      verifiedSourceUrls: mockAcquisition.verifiedSourceUrls,
      progress: 60,
      stageMessage: "Pazar ve müşteri içgörüleri analiz ediliyor",
    });
    expect(stages[3].payloadPatch).toEqual({
      pricing: mockPricing,
      insights: mockInsights,
      copy: mockCopy,
      dataQuality: mockDataQuality,
      progress: 80,
      stageMessage: "Satış metni hazır, medya tamamlanıyor",
    });
    expect(stages[4].status).toBe("ready");
    expect(stages[4].payloadPatch).toEqual({
      media: mockMedia,
      progress: 100,
      stageMessage: "Satış kiti hazır",
    });

    expect(result.status).toBe("ready");
    expect(result.payload.stage).toBe("ready");
  });

  it("runs media pipeline in parallel with intelligence pipeline once ProductIdentity is available", async () => {
    const { updateStage } = createStageRecorder();
    const events: string[] = [];

    let resolveIntel!: () => void;
    let resolveMedia!: () => void;

    const acquire = vi.fn(async () => {
      events.push("acquire:done");
      return mockAcquisition;
    });

    const analyze = vi.fn(
      () =>
        new Promise<{
          pricing: PricingAnalysis;
          insights: InsightItem[];
          copy: GeneratedCopy;
          dataQuality: typeof mockDataQuality;
        }>((resolve) => {
          events.push("intel:start");
          resolveIntel = () => {
            events.push("intel:done");
            resolve({
              pricing: mockPricing,
              insights: mockInsights,
              copy: mockCopy,
              dataQuality: mockDataQuality,
            });
          };
        }),
    );

    const generateMedia = vi.fn(
      () =>
        new Promise<MediaAssets>((resolve) => {
          events.push("media:start");
          resolveMedia = () => {
            events.push("media:done");
            resolve(mockMedia);
          };
        }),
    );

    const pipelinePromise = runSalesKitPipeline(
      { kitId: KIT_ID, userId: USER_ID, sourceUrl: SOURCE_URL },
      {
        acquire,
        analyze,
        generateMedia,
        updateStage,
        wiroClient: { generateText: vi.fn(), generateJson: vi.fn() },
        falClient: {} as OrchestratorDeps["falClient"],
        scrapeClient: {} as OrchestratorDeps["scrapeClient"],
        supabase: {} as OrchestratorDeps["supabase"],
      },
    );

    // Allow microtasks to reach both parallel starts
    await vi.waitFor(() => {
      expect(events).toContain("intel:start");
      expect(events).toContain("media:start");
    });

    // Both started before either finished
    expect(events.slice(0, 3)).toEqual([
      "acquire:done",
      "media:start",
      "intel:start",
    ]);

    resolveIntel();
    resolveMedia();

    const result = await pipelinePromise;
    expect(result.status).toBe("ready");
  });

  it("degrades gracefully when media pipeline fails without losing intelligence data", async () => {
    const { stages, updateStage } = createStageRecorder();

    const acquire = vi.fn().mockResolvedValue(mockAcquisition);
    const analyze = vi.fn().mockResolvedValue({
      pricing: mockPricing,
      insights: mockInsights,
      copy: mockCopy,
      dataQuality: mockDataQuality,
    });
    const generateMedia = vi
      .fn()
      .mockRejectedValue(
        new Error("fal.ai failed with Authorization: Key fal_secret_999"),
      );

    const result = await runSalesKitPipeline(
      { kitId: KIT_ID, userId: USER_ID, sourceUrl: SOURCE_URL },
      {
        acquire,
        analyze,
        generateMedia,
        updateStage,
        wiroClient: { generateText: vi.fn(), generateJson: vi.fn() },
        falClient: {} as OrchestratorDeps["falClient"],
        scrapeClient: {} as OrchestratorDeps["scrapeClient"],
        supabase: {} as OrchestratorDeps["supabase"],
      },
    );

    expect(result.status).toBe("ready");
    const finalStage = stages[stages.length - 1];
    expect(finalStage.stage).toBe("ready");
    expect(finalStage.status).toBe("ready");
    expect(finalStage.payloadPatch?.media).toEqual({ status: "failed" });
    expect(finalStage.payloadPatch?.mediaError).toBeTypeOf("string");
    expect(String(finalStage.payloadPatch?.mediaError)).not.toContain(
      "fal_secret_999",
    );
    expect(result.payload.pricing).toEqual(mockPricing);
    expect(result.payload.copy).toEqual(mockCopy);
  });

  it("degrades gracefully when FAL_KEY is missing during media client initialization", async () => {
    const originalFalKey = process.env.FAL_KEY;
    delete process.env.FAL_KEY;
    const { stages, updateStage } = createStageRecorder();

    const acquire = vi.fn().mockResolvedValue(mockAcquisition);
    const analyze = vi.fn().mockResolvedValue({
      pricing: mockPricing,
      insights: mockInsights,
      copy: mockCopy,
      dataQuality: mockDataQuality,
    });

    try {
      const result = await runSalesKitPipeline(
        { kitId: KIT_ID, userId: USER_ID, sourceUrl: SOURCE_URL },
        {
          acquire,
          analyze,
          updateStage,
          wiroClient: { generateText: vi.fn(), generateJson: vi.fn() },
          scrapeClient: {} as OrchestratorDeps["scrapeClient"],
          supabase: {} as OrchestratorDeps["supabase"],
        },
      );

      expect(result.status).toBe("ready");
      const finalStage = stages[stages.length - 1];
      expect(finalStage.stage).toBe("ready");
      expect(finalStage.payloadPatch?.media).toEqual({ status: "failed" });
      expect(finalStage.payloadPatch?.mediaError).toBeTypeOf("string");
      expect(result.payload.pricing).toEqual(mockPricing);
      expect(result.payload.copy).toEqual(mockCopy);
    } finally {
      if (originalFalKey !== undefined) {
        process.env.FAL_KEY = originalFalKey;
      }
    }
  });

  it("transitions to failed and sanitizes secrets when acquisition fails", async () => {
    process.env.SCRAPE_DO_API_KEY = "super-secret-scrape-token-xyz";
    const { stages, updateStage } = createStageRecorder();

    const acquire = vi
      .fn()
      .mockRejectedValue(
        new Error(
          "Scrape failed with super-secret-scrape-token-xyz and Bearer abc123secret",
        ),
      );

    const result = await runSalesKitPipeline(
      { kitId: KIT_ID, userId: USER_ID, sourceUrl: SOURCE_URL },
      {
        acquire,
        updateStage,
        wiroClient: { generateText: vi.fn(), generateJson: vi.fn() },
        falClient: {} as OrchestratorDeps["falClient"],
        scrapeClient: {} as OrchestratorDeps["scrapeClient"],
        supabase: {} as OrchestratorDeps["supabase"],
      },
    );

    expect(result.status).toBe("failed");
    const last = stages[stages.length - 1];
    expect(last.stage).toBe("failed");
    expect(last.status).toBe("failed");
    expect(last.error).not.toContain("super-secret-scrape-token-xyz");
    expect(last.error).not.toContain("abc123secret");
    expect(last.error).toContain("[REDACTED]");

    delete process.env.SCRAPE_DO_API_KEY;
  });

  it("transitions to failed when intelligence pipeline fails while preserving acquired product", async () => {
    const { stages, updateStage } = createStageRecorder();

    const acquire = vi.fn().mockResolvedValue(mockAcquisition);
    const analyze = vi
      .fn()
      .mockRejectedValue(new Error("Wiro timeout x-api-key: wiro_key_secret"));
    const generateMedia = vi.fn().mockResolvedValue(mockMedia);

    const result = await runSalesKitPipeline(
      { kitId: KIT_ID, userId: USER_ID, sourceUrl: SOURCE_URL },
      {
        acquire,
        analyze,
        generateMedia,
        updateStage,
        wiroClient: { generateText: vi.fn(), generateJson: vi.fn() },
        falClient: {} as OrchestratorDeps["falClient"],
        scrapeClient: {} as OrchestratorDeps["scrapeClient"],
        supabase: {} as OrchestratorDeps["supabase"],
      },
    );

    expect(result.status).toBe("failed");
    const last = stages[stages.length - 1];
    expect(last.stage).toBe("failed");
    expect(last.status).toBe("failed");
    expect(last.error).not.toContain("wiro_key_secret");
    expect(result.payload.product).toEqual(mockProduct);
  });

  it("starts media pipeline immediately when onProductIdentified fires during acquisition (BE-50 & BE-44)", async () => {
    const { stages, updateStage } = createStageRecorder();
    const events: string[] = [];

    let resolveAcquire!: (value: AcquisitionResult) => void;
    let resolveMedia!: (value: MediaAssets) => void;

    const acquire = vi.fn(
      (_url: string, _deps?: unknown, options?: { onProductIdentified?: (p: ProductIdentity) => void }) =>
        new Promise<AcquisitionResult>((resolve) => {
          events.push("acquire:start");
          options?.onProductIdentified?.(mockProduct);
          resolveAcquire = (val) => {
            events.push("acquire:done");
            resolve(val);
          };
        }),
    );

    const analyze = vi.fn(async () => {
      events.push("intel:start");
      return {
        pricing: mockPricing,
        insights: mockInsights,
        copy: mockCopy,
        dataQuality: mockDataQuality,
      };
    });

    const generateMedia = vi.fn(
      () =>
        new Promise<MediaAssets>((resolve) => {
          events.push("media:start");
          resolveMedia = (val) => {
            events.push("media:done");
            resolve(val);
          };
        }),
    );

    const pipelinePromise = runSalesKitPipeline(
      { kitId: KIT_ID, userId: USER_ID, sourceUrl: SOURCE_URL },
      {
        acquire,
        analyze,
        generateMedia,
        updateStage,
        wiroClient: { generateText: vi.fn(), generateJson: vi.fn() },
        falClient: {} as OrchestratorDeps["falClient"],
        scrapeClient: {} as OrchestratorDeps["scrapeClient"],
        supabase: {} as OrchestratorDeps["supabase"],
      },
    );

    await vi.waitFor(() => {
      expect(events).toContain("media:start");
    });

    // Media started BEFORE acquire finished and BEFORE intel started
    expect(events).toEqual(["acquire:start", "media:start"]);
    expect(generateMedia).toHaveBeenCalledTimes(1);

    resolveAcquire(mockAcquisition);
    await vi.waitFor(() => {
      expect(events).toContain("intel:start");
    });

    resolveMedia(mockMedia);
    const result = await pipelinePromise;

    expect(result.status).toBe("ready");
    expect(generateMedia).toHaveBeenCalledTimes(1);

    const identifiedStage = stages.find(
      (s) => s.stage === "acquiring" && s.payloadPatch?.progress === 35,
    );
    expect(identifiedStage?.payloadPatch).toEqual({
      product: mockProduct,
      progress: 35,
      stageMessage: "Ürün kimliği çıkarıldı, medya ve rakip analizi başladı",
    });
  });

  describe("sanitizeErrorMessage", () => {
    it("redacts Bearer tokens, key-value secrets, and truncates long messages", () => {
      const msg = sanitizeErrorMessage(
        new Error(
          `Auth failed: Bearer tok_12345 api_key=mysecretkey123 ${"a".repeat(600)}`,
        ),
      );
      expect(msg).not.toContain("tok_12345");
      expect(msg).not.toContain("mysecretkey123");
      expect(msg).toContain("[REDACTED]");
      expect(msg.length).toBeLessThanOrEqual(503);
    });
  });
});
