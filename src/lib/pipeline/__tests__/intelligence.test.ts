import { describe, expect, it, vi } from "vitest";
import type { z } from "zod";
import {
  analyzeComplaints,
  analyzePraises,
  calculatePricingAnalysis,
  extractFaqs,
  generateSalesCopy,
  groundInsightsWithSources,
  runIntelligencePipeline,
  type WiroJsonRunner,
} from "@/lib/pipeline/intelligence";
import type {
  CompetitorListing,
  InsightItem,
  ProductIdentity,
} from "@/types/sales-kit";

const baseProduct: ProductIdentity = {
  name: "Akıllı Kahve Makinesi Pro",
  brand: "BrewMaster",
  category: "Mutfak Aletleri",
  sku: "BM-PRO-01",
  variants: ["Siyah", "Gümüş"],
  imageUrls: ["https://example.com/product.jpg"],
  specs: { güç: "1450W", kapasite: "1.5L" },
  sourceUrl: "https://example.com/products/bm-pro-01",
};

const makeCompetitor = (
  overrides: Partial<CompetitorListing> = {},
): CompetitorListing => ({
  sourceUrl: "https://competitor-a.com/item-1",
  title: "Rakip Kahve Makinesi",
  price: 2500,
  currency: "TRY",
  inStock: true,
  variantMatch: true,
  reviews: ["Çok hızlı demliyor", "Temizliği biraz zor"],
  questions: ["Su haznesi çıkıyor mu?"],
  ...overrides,
});

describe("calculatePricingAnalysis (BE-16)", () => {
  it("computes min, max, median (odd count), currency, marketPosition, and sourceUrls", () => {
    const competitors: CompetitorListing[] = [
      makeCompetitor({
        sourceUrl: "https://a.com/1",
        price: 1000,
        currency: "TRY",
      }),
      makeCompetitor({
        sourceUrl: "https://b.com/2",
        price: 3000,
        currency: "TRY",
      }),
      makeCompetitor({
        sourceUrl: "https://c.com/3",
        price: 2000,
        currency: "TRY",
      }),
    ];

    const result = calculatePricingAnalysis(competitors);

    expect(result).toEqual({
      minPrice: 1000,
      maxPrice: 3000,
      medianPrice: 2000,
      currency: "TRY",
      marketPosition: "mid-market",
      sourceUrls: ["https://a.com/1", "https://b.com/2", "https://c.com/3"],
    });
  });

  it("computes median correctly for even count and detects budget/premium positioning", () => {
    const budgetSkew: CompetitorListing[] = [
      makeCompetitor({ sourceUrl: "https://a.com/1", price: 100 }),
      makeCompetitor({ sourceUrl: "https://b.com/2", price: 120 }),
      makeCompetitor({ sourceUrl: "https://c.com/3", price: 140 }),
      makeCompetitor({ sourceUrl: "https://d.com/4", price: 1000 }),
    ];

    const budgetResult = calculatePricingAnalysis(budgetSkew);
    expect(budgetResult.minPrice).toBe(100);
    expect(budgetResult.maxPrice).toBe(1000);
    expect(budgetResult.medianPrice).toBe(130);
    expect(budgetResult.marketPosition).toBe("budget");

    const premiumSkew: CompetitorListing[] = [
      makeCompetitor({ sourceUrl: "https://a.com/1", price: 100 }),
      makeCompetitor({ sourceUrl: "https://b.com/2", price: 880 }),
      makeCompetitor({ sourceUrl: "https://c.com/3", price: 920 }),
      makeCompetitor({ sourceUrl: "https://d.com/4", price: 1000 }),
    ];

    const premiumResult = calculatePricingAnalysis(premiumSkew);
    expect(premiumResult.medianPrice).toBe(900);
    expect(premiumResult.marketPosition).toBe("premium");
  });

  it("handles empty competitors and null prices gracefully", () => {
    expect(calculatePricingAnalysis([])).toEqual({
      minPrice: 0,
      maxPrice: 0,
      medianPrice: 0,
      currency: "TRY",
      marketPosition: "unknown",
      sourceUrls: [],
    });

    const nullPrices = [
      makeCompetitor({
        sourceUrl: "https://a.com/1",
        price: null,
        currency: "USD",
      }),
    ];
    expect(calculatePricingAnalysis(nullPrices)).toEqual({
      minPrice: 0,
      maxPrice: 0,
      medianPrice: 0,
      currency: "USD",
      marketPosition: "unknown",
      sourceUrls: [],
    });
  });

  it("ignores null prices when valid prices exist and deduplicates sourceUrls", () => {
    const competitors: CompetitorListing[] = [
      makeCompetitor({ sourceUrl: "https://a.com/1", price: null }),
      makeCompetitor({ sourceUrl: "https://b.com/2", price: 500 }),
      makeCompetitor({ sourceUrl: "https://b.com/2", price: 500 }),
    ];

    const result = calculatePricingAnalysis(competitors);
    expect(result.minPrice).toBe(500);
    expect(result.maxPrice).toBe(500);
    expect(result.medianPrice).toBe(500);
    expect(result.marketPosition).toBe("mid-market");
    expect(result.sourceUrls).toEqual(["https://b.com/2"]);
  });
});

describe("Wiro-backed insight extractors (BE-17, BE-18, BE-19)", () => {
  it("analyzePraises returns Zod-validated InsightItem[] and skips Wiro when no reviews exist", async () => {
    const emptyReviews = [makeCompetitor({ reviews: [] })];
    const generateJson = vi.fn();
    const wiro: WiroJsonRunner = { generateJson };

    const emptyResult = await analyzePraises(emptyReviews, wiro, baseProduct);
    expect(emptyResult).toEqual([]);
    expect(generateJson).not.toHaveBeenCalled();

    const mockPraises: InsightItem[] = [
      {
        text: "Hızlı demleme performansı",
        category: "praise",
        count: 4,
        sourceUrls: ["https://competitor-a.com/item-1"],
      },
    ];
    generateJson.mockImplementation(
      async <T>(_prompt: string, schema: z.ZodType<T>) =>
        schema.parse(mockPraises),
    );

    const result = await analyzePraises([makeCompetitor()], wiro, baseProduct);
    expect(generateJson).toHaveBeenCalledTimes(1);
    expect(result).toEqual(mockPraises);
  });

  it("analyzeComplaints returns Zod-validated InsightItem[] and rejects invalid Wiro output", async () => {
    const generateJson = vi.fn().mockResolvedValueOnce([
      {
        text: "Su haznesi küçük",
        category: "complaint",
        count: 2,
        sourceUrls: ["https://competitor-a.com/item-1"],
      },
    ]);
    const wiro: WiroJsonRunner = { generateJson };

    const result = await analyzeComplaints(
      [makeCompetitor()],
      wiro,
      baseProduct,
    );
    expect(result).toHaveLength(1);
    expect(result[0]?.category).toBe("complaint");

    generateJson.mockResolvedValueOnce([{ invalid: true }]);
    await expect(
      analyzeComplaints([makeCompetitor()], wiro, baseProduct),
    ).rejects.toThrow();
  });

  it("extractFaqs returns Zod-validated InsightItem[] and skips Wiro when no questions exist", async () => {
    const generateJson = vi.fn();
    const wiro: WiroJsonRunner = { generateJson };

    const emptyResult = await extractFaqs(
      [makeCompetitor({ questions: [] })],
      wiro,
    );
    expect(emptyResult).toEqual([]);
    expect(generateJson).not.toHaveBeenCalled();

    const mockFaqs: InsightItem[] = [
      {
        text: "Su haznesi çıkarılabilir mi?",
        category: "faq",
        count: 3,
        sourceUrls: ["https://competitor-a.com/item-1"],
      },
    ];
    generateJson.mockResolvedValueOnce(mockFaqs);

    const result = await extractFaqs([makeCompetitor()], wiro, baseProduct);
    expect(result).toEqual(mockFaqs);
  });
});

describe("groundInsightsWithSources (BE-20)", () => {
  it("filters out hallucinated URLs and attaches valid competitor sourceUrls", () => {
    const competitors: CompetitorListing[] = [
      makeCompetitor({ sourceUrl: "https://comp-1.com/p" }),
      makeCompetitor({ sourceUrl: "https://comp-2.com/p" }),
    ];

    const insights: InsightItem[] = [
      {
        text: "Sessiz çalışıyor",
        category: "praise",
        count: 2,
        sourceUrls: [
          "https://comp-1.com/p",
          "https://hallucinated.example.com/fake",
          "https://comp-1.com/p",
        ],
      },
      {
        text: "Kablo kısa",
        category: "complaint",
        count: 1,
        sourceUrls: ["https://completely-fake.com/x"],
      },
    ];

    const grounded = groundInsightsWithSources(insights, competitors);

    expect(grounded[0]?.sourceUrls).toEqual(["https://comp-1.com/p"]);
    expect(grounded[1]?.sourceUrls).toEqual([
      "https://comp-1.com/p",
      "https://comp-2.com/p",
    ]);
  });

  it("returns empty sourceUrls when no competitors exist", () => {
    const insights: InsightItem[] = [
      {
        text: "Sessiz çalışıyor",
        category: "praise",
        count: 1,
        sourceUrls: ["https://hallucinated.example.com/fake"],
      },
    ];

    const grounded = groundInsightsWithSources(insights, []);
    expect(grounded[0]?.sourceUrls).toEqual([]);
  });
});

describe("generateSalesCopy (BE-21)", () => {
  it("generates and Zod-validates salesTitle, description, and faqAnswers", async () => {
    const mockCopy = {
      salesTitle: "BrewMaster Pro ile Barista Kalitesinde Kahve",
      description: "1450W gücüyle saniyeler içinde sıcak kahve.",
      faqAnswers: [
        {
          question: "Su haznesi çıkıyor mu?",
          answer: "Evet, 1.5L su haznesi kolayca çıkarılıp yıkanabilir.",
          sourceUrls: ["https://competitor-a.com/item-1"],
        },
      ],
    };

    const generateJson = vi.fn().mockResolvedValueOnce(mockCopy);
    const wiro: WiroJsonRunner = { generateJson };

    const result = await generateSalesCopy({
      product: baseProduct,
      pricing: calculatePricingAnalysis([makeCompetitor()]),
      praises: [
        {
          text: "Hızlı demleme",
          category: "praise",
          count: 3,
          sourceUrls: ["https://competitor-a.com/item-1"],
        },
      ],
      complaints: [],
      faqs: [],
      wiro,
    });

    expect(generateJson).toHaveBeenCalledTimes(1);
    expect(result).toEqual(mockCopy);
  });
});

describe("runIntelligencePipeline", () => {
  it("orchestrates pricing, parallel insight analysis, source grounding, and copy generation", async () => {
    const competitors: CompetitorListing[] = [
      makeCompetitor({
        sourceUrl: "https://comp-a.com/1",
        price: 2000,
        reviews: ["Harika kahve", "Kapağı gevşek"],
        questions: ["Garanti süresi kaç yıl?"],
      }),
      makeCompetitor({
        sourceUrl: "https://comp-b.com/2",
        price: 3000,
        reviews: ["Çok sessiz"],
        questions: ["Bulaşık makinesinde yıkanır mı?"],
      }),
    ];

    const generateJson = vi
      .fn()
      .mockResolvedValueOnce([
        {
          text: "Sessiz ve hızlı",
          category: "praise",
          count: 2,
          sourceUrls: ["https://comp-a.com/1", "https://fake.com/nope"],
        },
      ])
      .mockResolvedValueOnce([
        {
          text: "Kapak gevşek",
          category: "complaint",
          count: 1,
          sourceUrls: ["https://comp-a.com/1"],
        },
      ])
      .mockResolvedValueOnce([
        {
          text: "Garanti süresi kaç yıl?",
          category: "faq",
          count: 1,
          sourceUrls: ["https://comp-a.com/1"],
        },
      ])
      .mockResolvedValueOnce({
        salesTitle: "BrewMaster Akıllı Kahve Makinesi Pro",
        description: "Sessiz ve hızlı demleme deneyimi.",
        faqAnswers: [
          {
            question: "Garanti süresi kaç yıl?",
            answer: "2 yıl resmi üretici garantilidir.",
            sourceUrls: ["https://comp-a.com/1", "https://fake.com/nope"],
          },
        ],
      });

    const result = await runIntelligencePipeline({
      product: baseProduct,
      competitors,
      wiro: { generateJson },
    });

    expect(result.pricing).toEqual({
      minPrice: 2000,
      maxPrice: 3000,
      medianPrice: 2500,
      currency: "TRY",
      marketPosition: "mid-market",
      sourceUrls: ["https://comp-a.com/1", "https://comp-b.com/2"],
    });
    expect(result.insights).toHaveLength(3);
    expect(result.insights[0]?.sourceUrls).toEqual(["https://comp-a.com/1"]);
    expect(result.copy.salesTitle).toBe(
      "BrewMaster Akıllı Kahve Makinesi Pro",
    );
    expect(result.copy.faqAnswers[0]?.sourceUrls).toEqual([
      "https://comp-a.com/1",
    ]);
  });
});
