import { describe, expect, it, vi } from "vitest";
import type { ScrapeDoClient } from "@/lib/clients/scrape-do";
import type { WiroClient } from "@/lib/clients/wiro";
import {
  extractProductIdentity,
  fetchProductPage,
  identifyCompetitorUrls,
  matchCompetitorVariant,
  runAcquisition,
  scrapeCompetitors,
  structureCompetitorListing,
} from "@/lib/pipeline/acquisition";
import type { CleanedPage } from "@/lib/pipeline/html-cleaner";
import { UrlGuardError } from "@/lib/security/url-guard";
import type { ProductIdentity } from "@/types/sales-kit";

function createMockScrapeClient(
  impl?: ScrapeDoClient["scrape"],
): ScrapeDoClient {
  return {
    scrape:
      impl ??
      vi.fn().mockResolvedValue({
        url: "https://shop.example.com/p/1",
        html: "<html><head><title>AeroRun</title></head><body><main><h1>AeroRun</h1><p>3299 TL</p><img src='https://cdn.example.com/1.jpg' /></main></body></html>",
        status: 200,
      }),
  };
}

function createMockWiroClient(
  generateJsonImpl: WiroClient["generateJson"],
): WiroClient {
  return {
    generateText: vi.fn().mockResolvedValue(""),
    generateJson: generateJsonImpl,
  };
}

const sampleProduct: ProductIdentity = {
  name: "AeroRun Pro",
  brand: "Aero",
  category: "Running Shoes",
  sku: "AR-42-BLK",
  variants: ["Black / 42"],
  imageUrls: ["https://cdn.example.com/1.jpg"],
  specs: { weight: "240g" },
  sourceUrl: "https://shop.example.com/p/1",
};

const sampleCleaned: CleanedPage = {
  title: "AeroRun Pro | Shop",
  metaDescription: "Pro running shoe",
  headings: ["AeroRun Pro"],
  text: "AeroRun Pro 3299 TL weight 240g",
  imageUrls: ["https://cdn.example.com/1.jpg", "https://cdn.example.com/2.jpg"],
  redactedCount: 0,
};

describe("BE-09: fetchProductPage", () => {
  it("blocks unsafe URLs via url-guard before scraping", async () => {
    const scrapeClient = createMockScrapeClient();
    await expect(
      fetchProductPage("http://localhost:3000/secret", { scrapeClient }),
    ).rejects.toBeInstanceOf(UrlGuardError);
    expect(scrapeClient.scrape).not.toHaveBeenCalled();
  });

  it("scrapes and cleans a valid product page", async () => {
    const scrapeClient = createMockScrapeClient();
    const result = await fetchProductPage("https://shop.example.com/p/1", {
      scrapeClient,
    });

    expect(result.url).toBe("https://shop.example.com/p/1");
    expect(result.cleaned.title).toBe("AeroRun");
    expect(result.cleaned.imageUrls).toEqual(["https://cdn.example.com/1.jpg"]);
  });
});

describe("BE-11: extractProductIdentity", () => {
  it("extracts ProductIdentity via Wiro and merges cleaned photo URLs", async () => {
    const wiroClient = createMockWiroClient(
      vi.fn().mockResolvedValue({
        name: "AeroRun Pro",
        brand: "Aero",
        category: "Running Shoes",
        sku: "AR-42-BLK",
        variants: ["Black / 42"],
        imageUrls: ["https://cdn.example.com/1.jpg"],
        specs: { weight: "240g" },
      }),
    );

    const product = await extractProductIdentity(
      sampleCleaned,
      "https://shop.example.com/p/1",
      { wiroClient },
    );

    expect(product.name).toBe("AeroRun Pro");
    expect(product.sourceUrl).toBe("https://shop.example.com/p/1");
    expect(product.imageUrls).toEqual([
      "https://cdn.example.com/1.jpg",
      "https://cdn.example.com/2.jpg",
    ]);
  });
});

describe("BE-12: identifyCompetitorUrls", () => {
  it("filters unsafe URLs, deduplicates, excludes sourceUrl, and enforces maxCompetitors", async () => {
    const wiroClient = createMockWiroClient(
      vi.fn().mockResolvedValue({
        urls: [
          "https://shop.example.com/p/1",
          "http://127.0.0.1/internal",
          "http://169.254.169.254/latest/meta-data",
          "https://comp-a.example.com/aerorun",
          "https://comp-a.example.com/aerorun",
          "https://comp-b.example.com/aerorun",
          "https://comp-c.example.com/aerorun",
        ],
      }),
    );

    const urls = await identifyCompetitorUrls(
      sampleProduct,
      { wiroClient },
      { maxCompetitors: 2 },
    );

    expect(urls).toEqual([
      "https://comp-a.example.com/aerorun",
      "https://comp-b.example.com/aerorun",
    ]);
  });
});

describe("BE-13: scrapeCompetitors", () => {
  it("respects concurrency limit and degrades gracefully on single competitor failure", async () => {
    let active = 0;
    let maxActive = 0;

    const scrapeClient = createMockScrapeClient(async (url: string) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 15));
      active -= 1;

      if (url.includes("comp-bad")) {
        throw new Error("503 Service Unavailable");
      }

      return {
        url,
        html: `<html><head><title>${url}</title></head><body><main><p>Listing ${url}</p></main></body></html>`,
        status: 200,
      };
    });

    const result = await scrapeCompetitors(
      [
        "https://comp-1.example.com/a",
        "https://comp-bad.example.com/b",
        "https://comp-2.example.com/c",
        "https://comp-3.example.com/d",
      ],
      { scrapeClient },
      { concurrency: 2 },
    );

    expect(maxActive).toBeLessThanOrEqual(2);
    expect(result.pages).toHaveLength(3);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0].url).toBe("https://comp-bad.example.com/b");
    expect(result.failures[0].error).toContain("503");
  });
});

describe("BE-14 & BE-15: matchCompetitorVariant & structureCompetitorListing", () => {
  it("matches variant via Wiro", async () => {
    const wiroClient = createMockWiroClient(
      vi.fn().mockResolvedValue({
        isSameProduct: true,
        variantMatch: false,
        reason: "Different color (Blue vs Black)",
      }),
    );

    const match = await matchCompetitorVariant(
      sampleProduct,
      { url: "https://comp-a.example.com/aerorun", cleaned: sampleCleaned },
      { wiroClient },
    );

    expect(match).toEqual({
      isSameProduct: true,
      variantMatch: false,
      reason: "Different color (Blue vs Black)",
    });
  });

  it("structures CompetitorListing validated by Zod", async () => {
    const wiroClient = createMockWiroClient(
      vi.fn().mockResolvedValue({
        title: "AeroRun Pro Black 42",
        price: 3150,
        currency: "TRY",
        inStock: true,
        reviews: ["Very comfortable", "Runs true to size"],
        questions: ["Is it waterproof?"],
      }),
    );

    const listing = await structureCompetitorListing(
      sampleProduct,
      { url: "https://comp-a.example.com/aerorun", cleaned: sampleCleaned },
      true,
      { wiroClient },
    );

    expect(listing).toEqual({
      sourceUrl: "https://comp-a.example.com/aerorun",
      title: "AeroRun Pro Black 42",
      price: 3150,
      currency: "TRY",
      inStock: true,
      variantMatch: true,
      reviews: ["Very comfortable", "Runs true to size"],
      questions: ["Is it waterproof?"],
    });
  });
});

describe("runAcquisition end-to-end", () => {
  it("runs full M02 acquisition pipeline with graceful degradation and product filtering", async () => {
    const scrapeClient = createMockScrapeClient(async (url: string) => {
      if (url.includes("comp-down")) {
        throw new Error("Timeout");
      }
      return {
        url,
        html: `<html><head><title>Page ${url}</title></head><body><main><h1>AeroRun Pro</h1><p>Price 3100 TL</p></main></body></html>`,
        status: 200,
      };
    });

    const generateJson = vi
      .fn()
      // 1. BE-11: extractProductIdentity
      .mockResolvedValueOnce({
        name: "AeroRun Pro",
        brand: "Aero",
        category: "Shoes",
        sku: "AR-42",
        variants: ["42"],
        imageUrls: ["https://cdn.example.com/shoe.jpg"],
        specs: { weight: "240g" },
      })
      // 2. BE-12: identifyCompetitorUrls
      .mockResolvedValueOnce({
        urls: [
          "https://comp-ok.example.com/p",
          "https://comp-wrong.example.com/p",
          "https://comp-down.example.com/p",
        ],
      })
      // 3. BE-14 for comp-ok
      .mockResolvedValueOnce({
        isSameProduct: true,
        variantMatch: true,
      })
      // 4. BE-15 for comp-ok
      .mockResolvedValueOnce({
        title: "AeroRun Pro 42",
        price: 3100,
        currency: "TRY",
        inStock: true,
        reviews: ["Great grip"],
        questions: ["True to size?"],
      })
      // 5. BE-14 for comp-wrong (not same product -> filtered out)
      .mockResolvedValueOnce({
        isSameProduct: false,
        variantMatch: false,
      });

    const wiroClient = createMockWiroClient(generateJson);

    const result = await runAcquisition(
      "https://shop.example.com/p/1",
      { scrapeClient, wiroClient },
      { concurrency: 2 },
    );

    expect(result.product.name).toBe("AeroRun Pro");
    expect(result.competitors).toHaveLength(1);
    expect(result.competitors[0].sourceUrl).toBe(
      "https://comp-ok.example.com/p",
    );
    expect(result.competitors[0].price).toBe(3100);
    expect(result.failedCompetitors).toEqual([
      { url: "https://comp-down.example.com/p", error: "Timeout" },
    ]);
  });
});
