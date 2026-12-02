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

  it("handles empty competitors and null prices gracefully with insufficient_data", () => {
    expect(calculatePricingAnalysis([])).toEqual({
      minPrice: 0,
      maxPrice: 0,
      medianPrice: 0,
      currency: "TRY",
      marketPosition: "insufficient_data",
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
      marketPosition: "insufficient_data",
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

describe("groundInsightsWithSources (BE-20 & BE-47)", () => {
  it("filters out hallucinated or ineligible URLs and drops insights with zero valid eligible sources", () => {
    const competitors: CompetitorListing[] = [
      makeCompetitor({
        sourceUrl: "https://comp-1.com/p",
        reviews: ["Sessiz çalışıyor"],
        questions: [],
      }),
      makeCompetitor({
        sourceUrl: "https://comp-2.com/p",
        reviews: [],
        questions: ["Garanti var mı?"],
      }),
    ];

    const insights: InsightItem[] = [
      {
        text: "Sessiz çalışıyor",
        category: "praise",
        count: 2,
        sourceUrls: [
          "https://comp-1.com/p",
          "https://comp-2.com/p",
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
      {
        text: "Garanti var mı?",
        category: "faq",
        count: 1,
        sourceUrls: ["https://comp-1.com/p"],
      },
    ];

    const grounded = groundInsightsWithSources(insights, competitors);

    expect(grounded).toHaveLength(1);
    expect(grounded[0]?.text).toBe("Sessiz çalışıyor");
    expect(grounded[0]?.sourceUrls).toEqual(["https://comp-1.com/p"]);
  });

  it("drops all insights when no competitors exist", () => {
    const insights: InsightItem[] = [
      {
        text: "Sessiz çalışıyor",
        category: "praise",
        count: 1,
        sourceUrls: ["https://hallucinated.example.com/fake"],
      },
    ];

    const grounded = groundInsightsWithSources(insights, []);
    expect(grounded).toEqual([]);
  });
});

describe("generateSalesCopy (BE-21 & BE-48)", () => {
  it("generates and Zod-validates salesTitle, description, and forces faqAnswers=[] when faqs is empty", async () => {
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
    expect(String(generateJson.mock.calls[0][0])).toContain(
      "Never invent specs, warranty, price, or reviews",
    );
    expect(result).toEqual({
      salesTitle: mockCopy.salesTitle,
      description: mockCopy.description,
      faqAnswers: [],
    });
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
    expect(result.dataQuality).toEqual({
      verifiedSourceCount: 3,
      hasMinimumSources: true,
      hasPricing: true,
      hasReviews: true,
      hasQuestions: true,
    });
  });

  it("skips insight Wiro calls when reviews and questions are empty and reports dataQuality (BE-48)", async () => {
    const generateJson = vi.fn().mockResolvedValueOnce({
      salesTitle: "BrewMaster Akıllı Kahve Makinesi Pro",
      description: "1450W güç ve 1.5L kapasite.",
      faqAnswers: [
        {
          question: "Garanti?",
          answer: "Uydurma cevap",
          sourceUrls: ["https://fake.com/1"],
        },
      ],
    });

    const result = await runIntelligencePipeline({
      product: baseProduct,
      competitors: [],
      wiro: { generateJson },
    });

    expect(generateJson).toHaveBeenCalledTimes(1);
    expect(result.pricing.marketPosition).toBe("insufficient_data");
    expect(result.insights).toEqual([]);
    expect(result.copy.faqAnswers).toEqual([]);
    expect(result.dataQuality).toEqual({
      verifiedSourceCount: 1,
      hasMinimumSources: false,
      hasPricing: false,
      hasReviews: false,
      hasQuestions: false,
    });
  });

  it("uses WIRO_WORKFLOWS.sales in 1 DAG call when wiro.runWorkflow is available and reviews/questions exist", async () => {
    const competitors: CompetitorListing[] = [
      makeCompetitor({
        sourceUrl: "https://comp-a.com/1",
        price: 2000,
        reviews: ["Hızlı demliyor", "Kapağı gevşek"],
        questions: ["Su haznesi çıkıyor mu?"],
      }),
    ];

    const runWorkflow = vi.fn().mockResolvedValueOnce({
      praises: [
        {
          text: "Hızlı demliyor",
          category: "praise",
          count: 1,
          sourceUrls: ["s://comp-a.com/1", "https://hallucinated.com/x"],
          evidence: "Hızlı demliyor",
        },
      ],
      complaints: [
        {
          text: "Kapağı gevşek",
          category: "complaint",
          count: 1,
          sourceUrls: ["https://comp-a.com/1"],
        },
      ],
      faqs: [
        {
          text: "Su haznesi çıkıyor mu?",
          category: "faq",
          count: 1,
          sourceUrls: ["https://comp-a.com/1"],
        },
      ],
      copy: {
        salesTitle: "BrewMaster Akıllı Kahve Makinesi Pro",
        description: "1450W gücüyle hızlı demleme.",
        faqAnswers: [
          {
            question: "Su haznesi çıkıyor mu?",
            answer: "Kullanıcılar su haznesini sormaktadır.",
            sourceUrls: ["s://comp-a.com/1", "https://fake.com/nope"],
          },
        ],
      },
    });
    const generateJson = vi.fn();

    const result = await runIntelligencePipeline({
      product: baseProduct,
      competitors,
      wiro: { generateJson, runWorkflow },
    });

    expect(runWorkflow).toHaveBeenCalledTimes(1);
    expect(runWorkflow.mock.calls[0]?.[0]).toBe(
      "sales-intelligence-workflow-2y57Y",
    );
    expect(generateJson).not.toHaveBeenCalled();
    expect(result.insights).toHaveLength(3);
    expect(result.insights[0]?.sourceUrls).toEqual(["https://comp-a.com/1"]);
    expect(result.insights[0]?.evidence).toEqual(["Hızlı demliyor"]);
    expect(result.copy.faqAnswers[0]?.sourceUrls).toEqual([
      "https://comp-a.com/1",
    ]);
  });

  it("falls back to generateJson when runWorkflow returns malformed output", async () => {
    const competitors: CompetitorListing[] = [
      makeCompetitor({
        sourceUrl: "https://comp-a.com/1",
        reviews: ["Hızlı demliyor"],
        questions: [],
      }),
    ];

    const runWorkflow = vi.fn().mockResolvedValueOnce({
      praises: "not-valid-json",
      copy: null,
    });
    const generateJson = vi
      .fn()
      .mockResolvedValueOnce([
        {
          text: "Hızlı demliyor",
          category: "praise",
          count: 1,
          sourceUrls: ["https://comp-a.com/1"],
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce({
        salesTitle: "Fallback Title",
        description: "Fallback description.",
        faqAnswers: [],
      });

    const result = await runIntelligencePipeline({
      product: baseProduct,
      competitors,
      wiro: { generateJson, runWorkflow },
    });

    expect(runWorkflow).toHaveBeenCalledTimes(1);
    expect(generateJson).toHaveBeenCalledTimes(3);
    expect(result.copy.salesTitle).toBe("Fallback Title");
    expect(result.insights).toHaveLength(1);
  });

  it("includes primaryReviews and primaryQuestions as eligible grounded sources when competitors lack reviews/questions", async () => {
    const competitors: CompetitorListing[] = [
      makeCompetitor({
        sourceUrl: "https://comp-a.com/1",
        reviews: [],
        questions: [],
      }),
    ];

    const generateJson = vi
      .fn()
      .mockResolvedValueOnce([
        {
          text: "Gürültü engelleme çok başarılı",
          category: "praise",
          count: 1,
          sourceUrls: [baseProduct.sourceUrl],
          evidence: ["ANC performansı harika"],
        },
      ])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        {
          text: "Kutu içeriği soruluyor",
          category: "faq",
          count: 1,
          sourceUrls: [baseProduct.sourceUrl],
          evidence: ["Şarj kablosu çıkıyor mu?"],
        },
      ])
      .mockResolvedValueOnce({
        salesTitle: "Akıllı Kahve Makinesi Pro - Üstün Performans",
        description: "Müşterilerin övdüğü yüksek kaliteli deneyim.",
        faqAnswers: [
          {
            question: "Şarj kablosu çıkıyor mu?",
            answer: "Evet, kutu içeriğinde yer alır.",
            sourceUrls: [baseProduct.sourceUrl],
          },
        ],
      });

    const result = await runIntelligencePipeline({
      product: baseProduct,
      competitors,
      primaryReviews: ["ANC performansı harika"],
      primaryQuestions: ["Şarj kablosu çıkıyor mu?"],
      wiro: { generateJson },
    });

    expect(result.dataQuality.hasReviews).toBe(true);
    expect(result.dataQuality.hasQuestions).toBe(true);
    expect(result.insights).toHaveLength(2);
    expect(result.insights[0]?.sourceUrls).toEqual([baseProduct.sourceUrl]);
    expect(result.insights[1]?.sourceUrls).toEqual([baseProduct.sourceUrl]);
    expect(result.copy.faqAnswers).toHaveLength(1);
    expect(result.copy.faqAnswers[0]?.sourceUrls).toEqual([
      baseProduct.sourceUrl,
    ]);
  });

  it("instructs Turkish (Türkçe) output in insight prompts and generateSalesCopy", async () => {
    const generateJson = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce({
        salesTitle: "Başlık",
        description: "Açıklama",
        faqAnswers: [],
      });

    await analyzePraises([makeCompetitor()], { generateJson }, baseProduct);
    await generateSalesCopy({
      product: baseProduct,
      pricing: {
        minPrice: 2000,
        maxPrice: 3000,
        medianPrice: 2500,
        currency: "TRY",
        marketPosition: "mid-market",
        sourceUrls: ["https://competitor-a.com/item-1"],
      },
      praises: [],
      complaints: [],
      faqs: [],
      wiro: { generateJson },
    });

    const insightPrompt = generateJson.mock.calls[0]?.[0] as string;
    const copyPrompt = generateJson.mock.calls[1]?.[0] as string;
    expect(insightPrompt).toContain("Türkçe");
    expect(copyPrompt).toContain(
      "Write ALL output fields (salesTitle, description, faqAnswers) in natural, persuasive Turkish (Türkçe).",
    );
  });
});
