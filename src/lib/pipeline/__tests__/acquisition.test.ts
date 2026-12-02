import { describe, expect, it, vi } from "vitest";
import { ScrapeDoError, type ScrapeDoClient } from "@/lib/clients/scrape-do";
import type { WiroClient } from "@/lib/clients/wiro";
import {
  analyzeCompetitorPage,
  discoverCompetitorOffers,
  extractProductIdentity,
  fetchProductPage,
  filterOutlierCompetitors,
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

  it("recovers canonical URL on same hostname via searchGoogle when scrape throws 404", async () => {
    const brokenUrl =
      "https://www.vatanbilgisayar.com/jbl-flip6-bluetooth-hoparlorsiyah.html";
    const canonicalUrl =
      "https://www.vatanbilgisayar.com/jbl-flip-6-bluetooth-hoparlor-siyah.html";

    const scrapeMock = vi
      .fn()
      .mockRejectedValueOnce(
        new ScrapeDoError("HTTP 404", "HTTP_ERROR", {
          status: 404,
          url: brokenUrl,
        }),
      )
      .mockResolvedValueOnce({
        url: canonicalUrl,
        html: "<html><head><title>JBL Flip 6</title></head><body><h1>JBL Flip 6</h1></body></html>",
        status: 200,
      });

    const searchGoogleMock = vi.fn().mockResolvedValue([
      {
        title: "Other site",
        url: "https://www.trendyol.com/jbl-flip-6",
      },
      {
        title: "JBL Flip 6 Vatan",
        url: canonicalUrl,
      },
    ]);

    const scrapeClient: ScrapeDoClient = {
      scrape: scrapeMock,
      searchGoogle: searchGoogleMock,
    };

    const result = await fetchProductPage(brokenUrl, { scrapeClient });
    expect(searchGoogleMock).toHaveBeenCalledTimes(1);
    const [query] = searchGoogleMock.mock.calls[0];
    expect(query).toContain("jbl flip6 bluetooth hoparlorsiyah");
    expect(query).toContain("site:www.vatanbilgisayar.com");
    expect(scrapeMock).toHaveBeenCalledTimes(2);
    expect(result.url).toBe(canonicalUrl);
    expect(result.cleaned.title).toBe("JBL Flip 6");
  });

  it("rethrows 404 when searchGoogle finds no same-host canonical URL", async () => {
    const brokenUrl = "https://www.decathlon.com.tr/p/yoga-mati-5-mm-kahverengi/_/R-p360462";
    const scrapeClient: ScrapeDoClient = {
      scrape: vi.fn().mockRejectedValue(
        new ScrapeDoError("HTTP 404", "HTTP_ERROR", {
          status: 404,
          url: brokenUrl,
        }),
      ),
      searchGoogle: vi.fn().mockResolvedValue([
        { title: "Other", url: "https://other.example.com/yoga-mat" },
      ]),
    };

    await expect(
      fetchProductPage(brokenUrl, { scrapeClient }),
    ).rejects.toMatchObject({
      code: "HTTP_ERROR",
      status: 404,
    });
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

describe("BE-12 & BE-45: identifyCompetitorUrls", () => {
  it("filters unsafe URLs and unverified Wiro URLs, deduplicates, excludes sourceUrl, and enforces maxCompetitors", async () => {
    const scrapeClient = createMockScrapeClient(
      vi.fn().mockResolvedValue({
        url: "https://html.duckduckgo.com/html/?q=test",
        html: `<html><body>
          <a href="https://shop.example.com/p/1">Original</a>
          <a href="https://comp-a.example.com/aerorun">Comp A</a>
          <a href="https://comp-b.example.com/aerorun">Comp B</a>
          <a href="https://comp-c.example.com/aerorun">Comp C</a>
        </body></html>`,
        status: 200,
      }),
    );

    const wiroClient = createMockWiroClient(
      vi.fn().mockResolvedValue({
        urls: [
          "https://shop.example.com/p/1",
          "http://127.0.0.1/internal",
          "http://169.254.169.254/latest/meta-data",
          "https://fabricated-by-wiro.example.com/aerorun",
          "https://comp-a.example.com/aerorun",
          "https://comp-a.example.com/aerorun",
          "https://comp-b.example.com/aerorun",
          "https://comp-c.example.com/aerorun",
        ],
      }),
    );

    const urls = await identifyCompetitorUrls(
      sampleProduct,
      { scrapeClient, wiroClient },
      { maxCompetitors: 2 },
    );

    expect(urls).toEqual([
      "https://comp-a.example.com/aerorun",
      "https://comp-b.example.com/aerorun",
    ]);
  });

  it("extracts and filters search candidates via scrapeClient and passes them to Wiro", async () => {
    const ddgHtml = `
      <html><body>
        <a class="result__a" href="//duckduckgo.com/l/?uddg=${encodeURIComponent("https://comp-a.example.com/aerorun-pro")}&rut=abc">Comp A</a>
        <a class="result__a" href="https://comp-b.example.com/aerorun-pro">Comp B</a>
        <a class="result__a" href="https://shop.example.com/p/1">Original</a>
        <a class="result__a" href="http://127.0.0.1/internal">Localhost</a>
        <a class="result__a" href="http://169.254.169.254/latest">Metadata</a>
        <a class="result__a" href="https://www.google.com/search?q=aerorun">Google</a>
        <a class="result__a" href="https://www.youtube.com/watch?v=123">YouTube</a>
        <a class="result__a" href="https://duckduckgo.com/settings">DDG Settings</a>
      </body></html>
    `;

    const scrapeClient = createMockScrapeClient(
      vi.fn().mockResolvedValue({
        url: "https://html.duckduckgo.com/html/?q=Aero%20AeroRun%20Pro%20fiyat",
        html: ddgHtml,
        status: 200,
      }),
    );

    const generateJson = vi.fn().mockResolvedValue({
      urls: [
        "https://comp-a.example.com/aerorun-pro",
        "https://comp-b.example.com/aerorun-pro",
      ],
    });
    const wiroClient = createMockWiroClient(generateJson);

    const urls = await identifyCompetitorUrls(
      sampleProduct,
      { scrapeClient, wiroClient },
      { maxCompetitors: 5 },
    );

    expect(scrapeClient.scrape).toHaveBeenCalledTimes(1);
    const searchUrl = String(
      (scrapeClient.scrape as ReturnType<typeof vi.fn>).mock.calls[0][0],
    );
    expect(searchUrl).toContain("https://html.duckduckgo.com/html/?q=");
    expect(decodeURIComponent(searchUrl)).toContain("Aero");
    expect(decodeURIComponent(searchUrl)).toContain("AeroRun Pro");
    expect(decodeURIComponent(searchUrl)).toContain("fiyat");

    const wiroPrompt = String(generateJson.mock.calls[0][0]);
    expect(wiroPrompt).toContain("https://comp-a.example.com/aerorun-pro");
    expect(wiroPrompt).toContain("https://comp-b.example.com/aerorun-pro");
    expect(wiroPrompt).not.toContain("127.0.0.1");
    expect(wiroPrompt).not.toContain("169.254.169.254");
    expect(wiroPrompt).not.toContain("google.com");
    expect(wiroPrompt).not.toContain("youtube.com");

    expect(urls).toEqual([
      "https://comp-a.example.com/aerorun-pro",
      "https://comp-b.example.com/aerorun-pro",
    ]);
  });

  it("returns [] without calling Wiro when search scraping fails (BE-45)", async () => {
    const scrapeClient = createMockScrapeClient(
      vi.fn().mockRejectedValue(new Error("Search blocked 403")),
    );
    const generateJson = vi.fn();
    const wiroClient = createMockWiroClient(generateJson);

    const urls = await identifyCompetitorUrls(sampleProduct, {
      scrapeClient,
      wiroClient,
    });

    expect(urls).toEqual([]);
    expect(generateJson).not.toHaveBeenCalled();
  });

  it("returns [] without calling Wiro when search returns no candidate URLs (BE-45)", async () => {
    const scrapeClient = createMockScrapeClient(
      vi.fn().mockResolvedValue({
        url: "https://html.duckduckgo.com/html/?q=test",
        html: "<html><body><p>No results found</p></body></html>",
        status: 200,
      }),
    );
    const generateJson = vi.fn();
    const wiroClient = createMockWiroClient(generateJson);

    const urls = await identifyCompetitorUrls(sampleProduct, {
      scrapeClient,
      wiroClient,
    });

    expect(urls).toEqual([]);
    expect(generateJson).not.toHaveBeenCalled();
  });

  it("falls back to Brave Search and shortens noisy product names when DuckDuckGo yields no candidates", async () => {
    const noisyProduct: ProductIdentity = {
      ...sampleProduct,
      name: "Logitech MX Master 3S Performans Kablosuz Mouse, 8.000 DPI, Sessiz, Ergonomik, Ultra Hızlı Kaydırma, Siyah",
      brand: "Logitech",
      sourceUrl: "https://www.amazon.com.tr/dp/B07W5JKHFZ",
    };

    const braveHtml = `
      <html><body>
        <a href="https://status.brave.app/">Brave Status</a>
        <a href="https://hackerone.com/brave">HackerOne</a>
        <a href="https://www.trendyol.com/logitech/mx-master-3s-p-320233639">Trendyol</a>
        <a href="https://www.hepsiburada.com/logitech-mx-master-3s-p-123">Hepsiburada</a>
      </body></html>
    `;

    const scrapeMock = vi
      .fn()
      .mockResolvedValueOnce({
        url: "https://html.duckduckgo.com/html/",
        html: "<html><body><div>anomaly challenge</div></body></html>",
        status: 200,
      })
      .mockResolvedValueOnce({
        url: "https://search.brave.com/search",
        html: braveHtml,
        status: 200,
      });

    const scrapeClient = createMockScrapeClient(scrapeMock);
    const generateJson = vi.fn().mockResolvedValue({
      urls: [
        "https://www.trendyol.com/logitech/mx-master-3s-p-320233639",
        "https://www.hepsiburada.com/logitech-mx-master-3s-p-123",
      ],
    });
    const wiroClient = createMockWiroClient(generateJson);

    const urls = await identifyCompetitorUrls(
      noisyProduct,
      { scrapeClient, wiroClient },
      { maxCompetitors: 5 },
    );

    expect(scrapeMock).toHaveBeenCalledTimes(2);
    const ddgUrl = decodeURIComponent(String(scrapeMock.mock.calls[0][0]));
    expect(ddgUrl).not.toContain("Ultra Hızlı Kaydırma");

    const braveUrl = String(scrapeMock.mock.calls[1][0]);
    expect(braveUrl).toContain("https://search.brave.com/search?q=");

    const wiroPrompt = String(generateJson.mock.calls[0][0]);
    expect(wiroPrompt).toContain(
      "https://www.trendyol.com/logitech/mx-master-3s-p-320233639",
    );
    expect(wiroPrompt).not.toContain("status.brave.app");
    expect(wiroPrompt).not.toContain("hackerone.com");
    expect(urls).toEqual([
      "https://www.trendyol.com/logitech/mx-master-3s-p-320233639",
      "https://www.hepsiburada.com/logitech-mx-master-3s-p-123",
    ]);
  });

  it("falls back to filtered search candidates if Wiro returns empty urls despite non-empty candidates", async () => {
    const scrapeClient = createMockScrapeClient(
      vi.fn().mockResolvedValue({
        url: "https://html.duckduckgo.com/html/?q=test",
        html: `<html><body>
          <a href="https://comp-a.example.com/en/select-country">Country</a>
          <a href="https://comp-a.example.com/category">Category</a>
          <a href="https://comp-a.example.com/item-p-1">Comp A</a>
          <a href="https://comp-b.example.com/item-p-2">Comp B</a>
        </body></html>`,
        status: 200,
      }),
    );
    const wiroClient = createMockWiroClient(
      vi.fn().mockResolvedValue({ urls: [] }),
    );

    const urls = await identifyCompetitorUrls(
      sampleProduct,
      { scrapeClient, wiroClient },
      { maxCompetitors: 2 },
    );

    expect(urls).toEqual([
      "https://comp-a.example.com/item-p-1",
      "https://comp-b.example.com/item-p-2",
    ]);
  });

  it("prefers Google Shopping + Google Search plugins in parallel and skips DDG/Brave when candidates exist", async () => {
    const scrapeMock = vi.fn();
    const searchGoogleShopping = vi.fn().mockResolvedValue([
      {
        title: "AeroRun Pro - Trendyol",
        url: "https://www.trendyol.com/aero/aerorun-pro-p-1",
        price: "3.199 TL",
        source: "Trendyol",
      },
      {
        title: "Unsafe",
        url: "http://127.0.0.1/bad",
      },
    ]);
    const searchGoogle = vi.fn().mockResolvedValue([
      {
        title: "AeroRun Pro - Hepsiburada",
        url: "https://www.hepsiburada.com/aerorun-pro-pm-2",
      },
    ]);

    const scrapeClient: ScrapeDoClient = {
      scrape: scrapeMock,
      searchGoogleShopping,
      searchGoogle,
    };

    const generateJson = vi.fn().mockResolvedValue({
      urls: [
        "https://www.trendyol.com/aero/aerorun-pro-p-1",
        "https://www.hepsiburada.com/aerorun-pro-pm-2",
        "https://invented-by-wiro.example.com/fake",
      ],
    });
    const wiroClient = createMockWiroClient(generateJson);

    const urls = await identifyCompetitorUrls(
      sampleProduct,
      { scrapeClient, wiroClient },
      { maxCompetitors: 5 },
    );

    expect(searchGoogleShopping).toHaveBeenCalledTimes(1);
    expect(searchGoogle).toHaveBeenCalledTimes(1);
    expect(scrapeMock).not.toHaveBeenCalled();
    expect(urls).toEqual([
      "https://www.trendyol.com/aero/aerorun-pro-p-1",
      "https://www.hepsiburada.com/aerorun-pro-pm-2",
    ]);
  });

  it("falls back to DuckDuckGo when both Google Shopping and Google Search return 0 candidates", async () => {
    const scrapeMock = vi.fn().mockResolvedValue({
      url: "https://html.duckduckgo.com/html/",
      html: `<html><body><a href="https://comp-ddg.example.com/p-1">Comp DDG</a></body></html>`,
      status: 200,
    });
    const scrapeClient: ScrapeDoClient = {
      scrape: scrapeMock,
      searchGoogleShopping: vi.fn().mockResolvedValue([]),
      searchGoogle: vi.fn().mockResolvedValue([]),
    };
    const wiroClient = createMockWiroClient(
      vi.fn().mockResolvedValue({
        urls: ["https://comp-ddg.example.com/p-1"],
      }),
    );

    const urls = await identifyCompetitorUrls(sampleProduct, {
      scrapeClient,
      wiroClient,
    });

    expect(scrapeMock).toHaveBeenCalledTimes(1);
    expect(urls).toEqual(["https://comp-ddg.example.com/p-1"]);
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
  it("analyzes competitor page in a single combined Wiro call (BE-49)", async () => {
    const wiroClient = createMockWiroClient(
      vi.fn().mockResolvedValue({
        isSameProduct: true,
        variantMatch: false,
        title: "AeroRun Pro Blue 42",
        price: 3050,
        currency: "TRY",
        inStock: true,
        reviews: ["Light and fast"],
        questions: ["True to size?"],
      }),
    );

    const analyzed = await analyzeCompetitorPage(
      sampleProduct,
      { url: "https://comp-a.example.com/aerorun", cleaned: sampleCleaned },
      { wiroClient },
    );

    expect(analyzed).toEqual({
      isSameProduct: true,
      variantMatch: false,
      title: "AeroRun Pro Blue 42",
      price: 3050,
      currency: "TRY",
      inStock: true,
      reviews: ["Light and fast"],
      questions: ["True to size?"],
    });
  });
});

describe("runAcquisition end-to-end", () => {
  it("runs full M02 acquisition pipeline with parallel combined analysis, onProductIdentified, and verifiedSourceUrls", async () => {
    const scrapeClient = createMockScrapeClient(async (url: string) => {
      if (url.includes("duckduckgo.com")) {
        return {
          url,
          html: `<html><body>
            <a href="https://comp-ok.example.com/p">Comp OK</a>
            <a href="https://comp-wrong.example.com/p">Comp Wrong</a>
            <a href="https://comp-down.example.com/p">Comp Down</a>
          </body></html>`,
          status: 200,
        };
      }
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
      // 3. BE-49 combined analyzeCompetitorPage for comp-ok
      .mockResolvedValueOnce({
        isSameProduct: true,
        variantMatch: true,
        title: "AeroRun Pro 42",
        price: 3100,
        currency: "TRY",
        inStock: true,
        reviews: ["Great grip"],
        questions: ["True to size?"],
      })
      // 4. BE-49 combined analyzeCompetitorPage for comp-wrong (not same product -> filtered out)
      .mockResolvedValueOnce({
        isSameProduct: false,
        variantMatch: false,
      });

    const wiroClient = createMockWiroClient(generateJson);
    const onProductIdentified = vi.fn();

    const result = await runAcquisition(
      "https://shop.example.com/p/1",
      { scrapeClient, wiroClient },
      { concurrency: 2, onProductIdentified },
    );

    expect(onProductIdentified).toHaveBeenCalledTimes(1);
    expect(onProductIdentified).toHaveBeenCalledWith(result.product);
    expect(result.product.name).toBe("AeroRun Pro");
    expect(result.competitors).toHaveLength(1);
    expect(result.competitors[0].sourceUrl).toBe(
      "https://comp-ok.example.com/p",
    );
    expect(result.competitors[0].price).toBe(3100);
    expect(result.failedCompetitors).toEqual([
      { url: "https://comp-down.example.com/p", error: "Timeout" },
    ]);
    expect(result.verifiedSourceUrls).toEqual([
      "https://shop.example.com/p/1",
      "https://comp-ok.example.com/p",
    ]);
    expect(result.hasMinimumSources).toBe(true);
  });

  it("sets hasMinimumSources=false when no competitors are verified (BE-46)", async () => {
    const scrapeClient = createMockScrapeClient(async (url: string) => {
      if (url.includes("duckduckgo.com") || url.includes("brave.com")) {
        return {
          url,
          html: "<html><body>No results</body></html>",
          status: 200,
        };
      }
      return {
        url,
        html: "<html><head><title>AeroRun</title></head><body><h1>AeroRun</h1></body></html>",
        status: 200,
      };
    });

    const wiroClient = createMockWiroClient(
      vi.fn().mockResolvedValueOnce({
        name: "AeroRun Pro",
        brand: "Aero",
        category: "Shoes",
        sku: "AR-42",
        variants: ["42"],
        imageUrls: [],
        specs: {},
      }),
    );

    const result = await runAcquisition("https://shop.example.com/p/1", {
      scrapeClient,
      wiroClient,
    });

    expect(result.competitors).toEqual([]);
    expect(result.verifiedSourceUrls).toEqual(["https://shop.example.com/p/1"]);
    expect(result.hasMinimumSources).toBe(false);
  });

  it("passes AbortSignal through AcquisitionOptions into scrapeClient calls", async () => {
    const controller = new AbortController();
    const scrapeMock = vi.fn().mockResolvedValue({
      url: "https://shop.example.com/p/1",
      html: "<html><head><title>AeroRun</title></head><body><h1>AeroRun</h1></body></html>",
      status: 200,
    });
    const searchGoogleShopping = vi.fn().mockResolvedValue([]);
    const searchGoogle = vi.fn().mockResolvedValue([]);
    const scrapeClient: ScrapeDoClient = {
      scrape: scrapeMock,
      searchGoogleShopping,
      searchGoogle,
    };
    const wiroClient = createMockWiroClient(
      vi.fn().mockResolvedValueOnce({
        name: "AeroRun Pro",
        brand: "Aero",
        category: "Shoes",
        sku: "AR-42",
        variants: ["42"],
        imageUrls: [],
        specs: {},
      }),
    );

    await runAcquisition(
      "https://shop.example.com/p/1",
      { scrapeClient, wiroClient },
      { signal: controller.signal },
    );

    expect(scrapeMock.mock.calls[0][1]?.signal).toBe(controller.signal);
    expect(searchGoogleShopping.mock.calls[0][1]?.signal).toBe(
      controller.signal,
    );
    expect(searchGoogle.mock.calls[0][1]?.signal).toBe(controller.signal);
  });
});

describe("SD-03..SD-15: Scrape.do acquisition optimizations", () => {
  it("SD-10: uses scrapeAmazonProduct fast path for Amazon URLs with KVKK redaction and skips HTML scrape", async () => {
    const scrapeMock = vi.fn();
    const scrapeAmazonProduct = vi.fn().mockResolvedValue({
      title: "Logitech MX Master 3S",
      brand: "Logitech",
      price: "4.299,00 TL",
      currency: "TL",
      inStock: true,
      images: ["https://m.media-amazon.com/images/I/1.jpg"],
      specs: { Bağlantı: "Bluetooth" },
      reviews: ["Harika fare, bana test@example.com adresinden ulaşabilirsiniz."],
      questions: ["Mac uyumlu mu?"],
      costCredits: 1,
    });
    const scrapeClient: ScrapeDoClient = {
      scrape: scrapeMock,
      scrapeAmazonProduct,
    };

    const result = await fetchProductPage(
      "https://www.amazon.com.tr/Logitech-MX-Master-3S/dp/B07W5JKHFZ",
      { scrapeClient },
    );

    expect(scrapeAmazonProduct).toHaveBeenCalledWith("B07W5JKHFZ", {
      geoCode: "tr",
      signal: undefined,
    });
    expect(scrapeMock).not.toHaveBeenCalled();
    expect(result.usedAmazonPlugin).toBe(true);
    expect(result.cleaned.structuredData?.price).toBe(4299);
    expect(result.cleaned.structuredData?.currency).toBe("TRY");
    expect(result.cleaned.extractedReviews?.[0]).toContain("[REDACTED_EMAIL]");
    expect(result.cleaned.redactedCount).toBeGreaterThanOrEqual(1);
  });

  it("SD-10: falls back to scrapeClient.scrape when scrapeAmazonProduct returns null", async () => {
    const scrapeMock = vi.fn().mockResolvedValue({
      url: "https://www.amazon.com.tr/dp/B09DGPF71X",
      html: "<html><head><title>Oral-B Pro 3 3500</title></head><body><h1>Oral-B Pro 3 3500</h1></body></html>",
      status: 200,
    });
    const scrapeAmazonProduct = vi.fn().mockResolvedValue(null);
    const scrapeClient: ScrapeDoClient = {
      scrape: scrapeMock,
      scrapeAmazonProduct,
    };

    const result = await fetchProductPage(
      "https://www.amazon.com.tr/dp/B09DGPF71X",
      { scrapeClient },
    );

    expect(scrapeAmazonProduct).toHaveBeenCalledTimes(1);
    expect(scrapeMock).toHaveBeenCalledTimes(1);
    expect(result.usedAmazonPlugin).toBe(false);
    expect(result.cleaned.title).toBe("Oral-B Pro 3 3500");
  });

  it("SD-11: recovers on NOT_FOUND_404 with broad fallback query and rejects unverified pages", async () => {
    const brokenUrl = "https://www.arzum.com.tr/minio-turk-kahmaksorgul-2peu";
    const unrelatedUrl = "https://www.arzum.com.tr/hakkimizda";
    const verifiedUrl = "https://www.arzum.com.tr/ok004-okka-minio-turk-kahve-makinesi";

    const scrapeMock = vi
      .fn()
      .mockRejectedValueOnce(
        new ScrapeDoError("Not found", "NOT_FOUND_404", {
          status: 404,
          url: brokenUrl,
        }),
      )
      .mockResolvedValueOnce({
        url: unrelatedUrl,
        html: "<html><head><title>Hakkımızda</title></head><body><h1>Kurumsal Bilgi</h1></body></html>",
        status: 200,
      })
      .mockResolvedValueOnce({
        url: verifiedUrl,
        html: "<html><head><title>Arzum Okka Minio Türk Kahve Makinesi</title></head><body><h1>Arzum Okka Minio</h1></body></html>",
        status: 200,
      });

    const searchGoogle = vi
      .fn()
      // site: query returns 0 results
      .mockResolvedValueOnce([])
      // broad query without site: returns unrelated first, then verified
      .mockResolvedValueOnce([
        { title: "Hakkımızda", url: unrelatedUrl },
        { title: "Arzum Okka Minio", url: verifiedUrl },
      ]);

    const scrapeClient: ScrapeDoClient = {
      scrape: scrapeMock,
      searchGoogle,
    };

    const result = await fetchProductPage(brokenUrl, { scrapeClient });

    expect(searchGoogle).toHaveBeenCalledTimes(2);
    expect(searchGoogle.mock.calls[0][0]).toContain("site:www.arzum.com.tr");
    expect(searchGoogle.mock.calls[1][0]).not.toContain("site:");
    expect(result.url).toBe(verifiedUrl);
    expect(result.recoveredFrom404).toBe(true);
  });

  it("SD-03: discovers real sellers via getGoogleShoppingProduct stores[], unwraps google redirects, and deduplicates", async () => {
    const searchGoogleShopping = vi.fn().mockResolvedValue([
      {
        title: "AeroRun Pro",
        url: "https://www.google.com/shopping/product/123",
        productId: "123",
      },
    ]);
    const getGoogleShoppingProduct = vi.fn().mockResolvedValue({
      title: "AeroRun Pro",
      sellers: [
        {
          merchant: "Self",
          url: "https://shop.example.com/p/1",
          price: 3299,
          currency: "TRY",
          inStock: true,
        },
        {
          merchant: "Seller A",
          url: "https://www.google.com/url?q=https://www.seller-a.com/aerorun-pro",
          price: "3.150,00 TL",
          currency: "TL",
          inStock: true,
        },
        {
          merchant: "Seller A Duplicate Host",
          url: "https://seller-a.com/aerorun-pro",
          price: 3150,
          currency: "TRY",
          inStock: true,
        },
        {
          merchant: "Seller B",
          url: "https://www.seller-b.com/aerorun",
          price: 3400,
          currency: "TRY",
          inStock: false,
        },
      ],
      reviews: ["Çok rahat ayakkabı, iletişim: 05321234567"],
      specs: {},
    });
    const searchGoogle = vi.fn().mockResolvedValue([
      { title: "Seller A", url: "https://www.seller-a.com/aerorun-pro" },
      { title: "Seller C", url: "https://www.seller-c.com/aerorun-pro" },
    ]);

    const scrapeClient: ScrapeDoClient = {
      scrape: vi.fn(),
      searchGoogleShopping,
      getGoogleShoppingProduct,
      searchGoogle,
    };
    const wiroClient = createMockWiroClient(
      vi.fn().mockResolvedValue({
        urls: ["https://www.seller-c.com/aerorun-pro"],
      }),
    );

    const discovery = await discoverCompetitorOffers(
      sampleProduct,
      { scrapeClient, wiroClient },
      { maxCompetitors: 5 },
    );

    expect(discovery.usedShoppingProductApi).toBe(true);
    expect(discovery.directOffers).toHaveLength(2);
    expect(discovery.directOffers.map((o) => o.sourceUrl)).toEqual([
      "https://www.seller-a.com/aerorun-pro",
      "https://www.seller-b.com/aerorun",
    ]);
    expect(discovery.directOffers[0].price).toBe(3150);
    expect(discovery.directOffers[0].currency).toBe("TRY");
    expect(discovery.directOffers[0].reviews[0]).toContain("[REDACTED_PHONE]");
    expect(discovery.directOffers[1].inStock).toBe(false);
    // Seller A was already in directOffers, so only Seller C remains for HTML scrape
    expect(discovery.urls).toEqual(["https://www.seller-c.com/aerorun-pro"]);
  });

  it("SD-12 & SD-14 & SD-15: merges deterministic structuredData/networkJson, runs adaptive re-discovery when <2 sellers, and populates acquisitionMetrics", async () => {
    let spentCredits = 0;
    const scrapeMock = vi
      .fn()
      // 1. Main product page
      .mockImplementationOnce(async () => {
        spentCredits += 1;
        return {
          url: "https://shop.example.com/p/1",
          html: "<html><head><title>AeroRun Pro</title></head><body><h1>AeroRun Pro</h1></body></html>",
          status: 200,
          networkJson: [{ reviewBody: "Ürün çok kaliteli" }],
        };
      })
      // 2. Round 1 competitor (not same product -> 0 sellers after round 1!)
      .mockImplementationOnce(async () => {
        spentCredits += 1;
        return {
          url: "https://comp1.example.com/other",
          html: "<html><head><title>Other Shoe</title></head><body><h1>Other Shoe</h1></body></html>",
          status: 200,
        };
      })
      // 3. Round 2 adaptive re-discovery competitors
      .mockImplementationOnce(async () => {
        spentCredits += 1;
        return {
          url: "https://comp2.example.com/aerorun",
          html: `<html><head><title>AeroRun Pro</title><script type="application/ld+json">${JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Product",
            name: "AeroRun Pro",
            offers: {
              price: "2999.00",
              priceCurrency: "TRY",
              availability: "https://schema.org/InStock",
            },
          })}</script></head><body><h1>AeroRun Pro</h1></body></html>`,
          status: 200,
          networkJson: [
            {
              reviewBody: "Fiyat performans harika",
              questionText: "Kalıbı dar mı?",
            },
          ],
        };
      })
      .mockImplementationOnce(async () => {
        spentCredits += 1;
        return {
          url: "https://comp3.example.com/aerorun",
          html: "<html><head><title>AeroRun Pro</title></head><body><h1>AeroRun Pro</h1></body></html>",
          status: 200,
        };
      });

    const searchGoogleShopping = vi.fn().mockResolvedValue([]);
    const searchGoogle = vi
      .fn()
      // Round 1 search
      .mockResolvedValueOnce([
        { title: "Other Shoe", url: "https://comp1.example.com/other" },
      ])
      // Round 2 adaptive fallback search
      .mockResolvedValueOnce([
        { title: "AeroRun Pro 2", url: "https://comp2.example.com/aerorun" },
        { title: "AeroRun Pro 3", url: "https://comp3.example.com/aerorun" },
      ]);

    const scrapeClient: ScrapeDoClient = {
      scrape: scrapeMock,
      searchGoogleShopping,
      searchGoogle,
      getSpentCredits: () => spentCredits,
    };

    const wiroClient = createMockWiroClient(
      vi
        .fn()
        // 1. extractProductIdentity
        .mockResolvedValueOnce({
          name: "AeroRun Pro",
          brand: "Aero",
          category: "Shoes",
          sku: "AR-42",
          variants: ["42"],
          imageUrls: [],
          specs: {},
        })
        // 2. Round 1 URL selection
        .mockResolvedValueOnce({
          urls: ["https://comp1.example.com/other"],
        })
        // 3. Round 1 analyze (not same product -> triggers adaptive round 2!)
        .mockResolvedValueOnce({
          isSameProduct: false,
          variantMatch: false,
          title: "Other Shoe",
          price: 999,
          currency: "TRY",
          inStock: true,
          reviews: [],
          questions: [],
        })
        // 4. Round 2 URL selection
        .mockResolvedValueOnce({
          urls: [
            "https://comp2.example.com/aerorun",
            "https://comp3.example.com/aerorun",
          ],
        })
        // 5. Round 2 analyze comp2 (Wiro hallucinates price 5000, deterministic structuredData 2999 must win!)
        .mockResolvedValueOnce({
          isSameProduct: true,
          variantMatch: true,
          title: "AeroRun Pro",
          price: 5000,
          currency: "USD",
          inStock: false,
          reviews: [],
          questions: [],
        })
        // 6. Round 2 analyze comp3
        .mockResolvedValueOnce({
          isSameProduct: true,
          variantMatch: true,
          title: "AeroRun Pro",
          price: 3100,
          currency: "TRY",
          inStock: true,
          reviews: ["Güzel"],
          questions: [],
        }),
    );

    const result = await runAcquisition("https://shop.example.com/p/1", {
      scrapeClient,
      wiroClient,
    });

    expect(searchGoogle).toHaveBeenCalledTimes(2);
    expect(result.competitors).toHaveLength(2);
    // Deterministic structuredData overrides hallucinated Wiro price/currency/inStock
    expect(result.competitors[0].price).toBe(2999);
    expect(result.competitors[0].currency).toBe("TRY");
    expect(result.competitors[0].inStock).toBe(true);
    expect(result.competitors[0].reviews).toContain("Fiyat performans harika");
    expect(result.competitors[0].questions).toContain("Kalıbı dar mı?");

    expect(result.hasMinimumSources).toBe(true);
    expect(result.acquisitionMetrics).toBeDefined();
    expect(result.acquisitionMetrics?.totalCredits).toBe(4);
    expect(result.acquisitionMetrics?.sellerCount).toBe(2);
    expect(result.acquisitionMetrics?.reviewCount).toBe(3);
    expect(result.acquisitionMetrics?.questionCount).toBe(1);
    expect(result.acquisitionMetrics?.recoveredFrom404).toBe(false);
    expect(result.acquisitionMetrics?.usedAmazonPlugin).toBe(false);
    expect(result.acquisitionMetrics?.usedShoppingProductApi).toBe(false);
  });

  it("SD-14: exits early and skips HTML competitor scraping when Shopping Product API already returns maxCompetitors sellers", async () => {
    const scrapeMock = vi.fn().mockResolvedValueOnce({
      url: "https://shop.example.com/p/1",
      html: "<html><head><title>AeroRun Pro</title></head><body><h1>AeroRun Pro</h1></body></html>",
      status: 200,
    });
    const searchGoogleShopping = vi.fn().mockResolvedValue([
      {
        title: "AeroRun Pro",
        url: "https://www.google.com/shopping/product/1",
        productId: "1",
      },
    ]);
    const getGoogleShoppingProduct = vi.fn().mockResolvedValue({
      title: "AeroRun Pro",
      sellers: [
        { merchant: "S1", url: "https://s1.example.com/p", price: 100, currency: "TRY", inStock: true },
        { merchant: "S2", url: "https://s2.example.com/p", price: 110, currency: "TRY", inStock: true },
        { merchant: "S3", url: "https://s3.example.com/p", price: 120, currency: "TRY", inStock: true },
        { merchant: "S4", url: "https://s4.example.com/p", price: 130, currency: "TRY", inStock: true },
        { merchant: "S5", url: "https://s5.example.com/p", price: 140, currency: "TRY", inStock: true },
      ],
      reviews: ["Harika"],
      specs: {},
    });
    const searchGoogle = vi.fn().mockResolvedValue([
      { title: "Extra", url: "https://extra.example.com/p" },
    ]);

    const scrapeClient: ScrapeDoClient = {
      scrape: scrapeMock,
      searchGoogleShopping,
      getGoogleShoppingProduct,
      searchGoogle,
    };
    const wiroClient = createMockWiroClient(
      vi
        .fn()
        .mockResolvedValueOnce({
          name: "AeroRun Pro",
          brand: "Aero",
          category: "Shoes",
          sku: "AR-42",
          variants: ["42"],
          imageUrls: [],
          specs: {},
        })
        .mockResolvedValueOnce({ urls: ["https://extra.example.com/p"] }),
    );

    const result = await runAcquisition(
      "https://shop.example.com/p/1",
      { scrapeClient, wiroClient },
      { maxCompetitors: 5 },
    );

    // Only main product page was scraped; competitor HTML scraping skipped!
    expect(scrapeMock).toHaveBeenCalledTimes(1);
    expect(result.competitors).toHaveLength(5);
    expect(result.acquisitionMetrics?.usedShoppingProductApi).toBe(true);
    expect(result.acquisitionMetrics?.sellerCount).toBe(5);
  });

  it("404 recovery: recovers glued-slug LEGO URL via numeric model code and broad '<tokens> fiyat' query", async () => {
    const brokenUrl =
      "https://www.example-toys.com/legoclassic-yaratici-yapim-kutusu-10698";
    const unrelatedUrl = "https://www.other-shop.com/lego-duplo-10913";
    const verifiedUrl =
      "https://www.toyzzshop.com/lego-classic-yaratici-yapim-kutusu-10698";

    const scrapeMock = vi
      .fn()
      .mockRejectedValueOnce(
        new ScrapeDoError("Not found", "NOT_FOUND_404", {
          status: 404,
          url: brokenUrl,
        }),
      )
      .mockResolvedValueOnce({
        url: unrelatedUrl,
        html: "<html><head><title>LEGO Duplo 10913</title></head><body><h1>LEGO Duplo 10913</h1></body></html>",
        status: 200,
      })
      .mockResolvedValueOnce({
        url: verifiedUrl,
        html: "<html><head><title>LEGO Classic Yaratıcı Yapım Kutusu 10698</title></head><body><h1>LEGO Classic 10698</h1></body></html>",
        status: 200,
      });

    const searchGoogle = vi
      .fn()
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { title: "LEGO Duplo 10913", url: unrelatedUrl },
        { title: "LEGO Classic 10698", url: verifiedUrl },
      ]);

    const scrapeClient: ScrapeDoClient = {
      scrape: scrapeMock,
      searchGoogle,
    };

    const result = await fetchProductPage(brokenUrl, { scrapeClient });

    expect(searchGoogle).toHaveBeenCalledTimes(2);
    expect(searchGoogle.mock.calls[0][0]).toBe(
      "site:www.example-toys.com legoclassic yaratici yapim kutusu 10698",
    );
    expect(searchGoogle.mock.calls[1][0]).toBe(
      "legoclassic yaratici yapim kutusu 10698 fiyat",
    );
    expect(result.url).toBe(verifiedUrl);
    expect(result.recoveredFrom404).toBe(true);
  });

  it("SD-03: extracts direct merchant listings from shopping_results[] item.link + extractedPrice and exits early at maxCompetitors", async () => {
    const searchGoogleShopping = vi.fn().mockResolvedValue([
      {
        title: "AeroRun Pro - Self",
        url: "https://www.google.com/shopping/product/1",
        link: "https://shop.example.com/p/1",
        extractedPrice: 3299,
        currency: "TRY",
      },
      {
        title: "AeroRun Pro - Google Link Ignored",
        url: "https://www.google.com/shopping/product/2",
        link: "https://www.google.com/aclk?sa=l",
        extractedPrice: 3100,
        currency: "TRY",
      },
      {
        title: "AeroRun Pro - Seller 1",
        url: "https://www.google.com/shopping/product/3",
        link: "https://www.merchant1.com/aerorun-pro",
        extractedPrice: 3199,
        currency: "TL",
      },
      {
        title: "AeroRun Pro - Seller 1 Duplicate",
        url: "https://www.google.com/shopping/product/4",
        link: "https://merchant1.com/aerorun-pro",
        extractedPrice: 3199,
        currency: "TRY",
      },
      {
        title: "AeroRun Pro - Seller 2",
        url: "https://www.google.com/shopping/product/5",
        link: "https://www.merchant2.com/aerorun-pro",
        extractedPrice: 3250,
        currency: "TRY",
      },
      {
        title: "AeroRun Pro - Seller 3",
        url: "https://www.google.com/shopping/product/6",
        link: "https://www.merchant3.com/aerorun-pro",
        extractedPrice: 3300,
        currency: "TRY",
      },
      {
        title: "AeroRun Pro - Seller 4",
        url: "https://www.google.com/shopping/product/7",
        link: "https://www.merchant4.com/aerorun-pro",
        extractedPrice: 3350,
        currency: "TRY",
      },
      {
        title: "AeroRun Pro - Seller 5",
        url: "https://www.google.com/shopping/product/8",
        link: "https://www.merchant5.com/aerorun-pro",
        extractedPrice: 3400,
        currency: "TRY",
      },
    ]);

    const scrapeClient: ScrapeDoClient = {
      scrape: vi.fn(),
      searchGoogleShopping,
      searchGoogle: vi.fn().mockResolvedValue([]),
    };
    const wiroGenerateJson = vi.fn();
    const wiroClient = createMockWiroClient(wiroGenerateJson);

    const discovery = await discoverCompetitorOffers(
      sampleProduct,
      { scrapeClient, wiroClient },
      { maxCompetitors: 5 },
    );

    expect(discovery.directOffers).toHaveLength(5);
    expect(discovery.directOffers.map((o) => o.sourceUrl)).toEqual([
      "https://www.merchant1.com/aerorun-pro",
      "https://www.merchant2.com/aerorun-pro",
      "https://www.merchant3.com/aerorun-pro",
      "https://www.merchant4.com/aerorun-pro",
      "https://www.merchant5.com/aerorun-pro",
    ]);
    expect(discovery.directOffers[0].currency).toBe("TRY");
    expect(discovery.urls).toEqual([]);
    expect(wiroGenerateJson).not.toHaveBeenCalled();
  });

  it("early exit: aborts discoverCompetitorOffers immediately when signal is aborted and caps HTML scrapes at 3", async () => {
    const controller = new AbortController();
    controller.abort();

    const searchGoogleShopping = vi.fn();
    const abortedDiscovery = await discoverCompetitorOffers(
      sampleProduct,
      {
        scrapeClient: {
          scrape: vi.fn(),
          searchGoogleShopping,
        },
        wiroClient: createMockWiroClient(vi.fn()),
      },
      { signal: controller.signal },
    );
    expect(abortedDiscovery.directOffers).toEqual([]);
    expect(abortedDiscovery.urls).toEqual([]);
    expect(searchGoogleShopping).not.toHaveBeenCalled();

    const scrapeMock = vi.fn().mockImplementation(async (url: string) => ({
      url,
      html: "<html><head><title>AeroRun Pro</title></head><body><h1>AeroRun Pro</h1></body></html>",
      status: 200,
    }));
    const candidateUrls = [
      "https://c1.example.com/p",
      "https://c2.example.com/p",
      "https://c3.example.com/p",
      "https://c4.example.com/p",
      "https://c5.example.com/p",
    ];

    const wiroClient = createMockWiroClient(
      vi
        .fn()
        .mockResolvedValueOnce({
          name: "AeroRun Pro",
          brand: "Aero",
          category: "Shoes",
          sku: "AR-42",
          variants: ["42"],
          imageUrls: [],
          specs: {},
        })
        .mockResolvedValueOnce({ urls: candidateUrls })
        .mockResolvedValue({
          isSameProduct: true,
          variantMatch: true,
          title: "AeroRun Pro",
          price: 3200,
          currency: "TRY",
          inStock: true,
          reviews: [],
          questions: [],
        }),
    );

    const result = await runAcquisition(
      "https://shop.example.com/p/1",
      {
        scrapeClient: {
          scrape: scrapeMock,
          searchGoogleShopping: vi.fn().mockResolvedValue([]),
          searchGoogle: vi
            .fn()
            .mockResolvedValue(candidateUrls.map((url) => ({ title: "AeroRun", url }))),
        },
        wiroClient,
      },
      { maxCompetitors: 5 },
    );

    // 1 main product scrape + at most 3 competitor HTML scrapes = 4 total
    expect(scrapeMock).toHaveBeenCalledTimes(4);
    expect(result.competitors).toHaveLength(3);
  });

  it("extractProductIdentity passes structuredData, extractedReviews, and extractedQuestions into prompt and preserves deterministic structuredData", async () => {
    const generateJson = vi.fn().mockResolvedValue({
      name: "AeroRun Pro",
      brand: null,
      category: "Running Shoes",
      sku: null,
      variants: ["Black / 42"],
      imageUrls: [],
      specs: { weight: "240g" },
    });

    const richCleaned: CleanedPage = {
      ...sampleCleaned,
      structuredData: {
        price: 3299,
        currency: "TL",
        inStock: true,
        brand: "Aero",
        sku: "AR-42-BLK",
      },
      extractedReviews: ["Çok rahat ayakkabı"],
      extractedQuestions: ["Su geçirmez mi?"],
    };

    const product = await extractProductIdentity(
      richCleaned,
      "https://shop.example.com/p/1",
      { wiroClient: createMockWiroClient(generateJson) },
    );

    const [prompt] = generateJson.mock.calls[0];
    expect(prompt).toContain("StructuredData:");
    expect(prompt).toContain("3299");
    expect(prompt).toContain("ExtractedReviews:");
    expect(prompt).toContain("ExtractedQuestions:");
    expect(product.brand).toBe("Aero");
    expect(product.sku).toBe("AR-42-BLK");
    expect(product.specs.price).toBe("3299");
    expect(product.specs.currency).toBe("TRY");
    expect(product.specs.inStock).toBe("true");
  });

  it("filterOutlierCompetitors drops replica/accessory price outliers (< 0.35x or > 3.0x) and keeps valid or null prices", () => {
    const airpods: ProductIdentity = {
      ...sampleProduct,
      name: "Apple AirPods Pro 2",
      specs: { price: "15300" },
      sourceUrl: "https://shop.example.com/airpods-pro-2",
    };

    const filtered = filterOutlierCompetitors(
      [
        {
          sourceUrl: "https://ciceksepeti.com/fake-clone",
          title: "AirPods Pro 2 Clone",
          price: 859,
          currency: "TRY",
          inStock: true,
          variantMatch: true,
          reviews: [],
          questions: [],
        },
        {
          sourceUrl: "https://comp-a.com/airpods",
          title: "Apple AirPods Pro 2",
          price: 14999,
          currency: "TRY",
          inStock: true,
          variantMatch: true,
          reviews: [],
          questions: [],
        },
        {
          sourceUrl: "https://comp-b.com/overpriced",
          title: "Apple AirPods Pro 2 Bundle",
          price: 49000,
          currency: "TRY",
          inStock: true,
          variantMatch: true,
          reviews: [],
          questions: [],
        },
        {
          sourceUrl: "https://comp-c.com/no-price",
          title: "Apple AirPods Pro 2",
          price: null,
          currency: "TRY",
          inStock: true,
          variantMatch: true,
          reviews: ["Harika ses"],
          questions: [],
        },
      ],
      airpods,
    );

    expect(filtered.map((c) => c.sourceUrl)).toEqual([
      "https://comp-a.com/airpods",
      "https://comp-c.com/no-price",
    ]);
  });

  it("filterOutlierCompetitors keeps all competitors when primary product price is missing or non-positive", () => {
    const noPriceProduct: ProductIdentity = {
      ...sampleProduct,
      specs: {},
    };
    const listings = [
      {
        sourceUrl: "https://comp-a.com/1",
        title: "Item",
        price: 100,
        currency: "TRY",
        inStock: true,
        variantMatch: true,
        reviews: [],
        questions: [],
      },
    ];

    expect(filterOutlierCompetitors(listings, noPriceProduct)).toHaveLength(1);
  });

  it("runAcquisition populates primaryReviews and primaryQuestions and filters outlier competitors", async () => {
    const scrapeMock = vi.fn().mockResolvedValueOnce({
      url: "https://shop.example.com/airpods-pro-2",
      status: 200,
      html: `
        <html><head><title>Apple AirPods Pro 2</title></head><body>
          <script type="application/ld+json">${JSON.stringify({
            "@type": "Product",
            name: "Apple AirPods Pro 2",
            brand: "Apple",
            offers: { price: 15300, priceCurrency: "TRY" },
            review: [
              {
                "@type": "Review",
                reviewBody: "Aktif gürültü engelleme mükemmel çalışıyor.",
              },
            ],
          })}</script>
          <script type="application/ld+json">${JSON.stringify({
            "@type": "FAQPage",
            mainEntity: [
              {
                "@type": "Question",
                name: "MagSafe şarj kutusu dahil mi?",
              },
            ],
          })}</script>
        </body></html>
      `,
    });

    const wiroClient = createMockWiroClient(
      vi.fn().mockResolvedValueOnce({
        name: "Apple AirPods Pro 2",
        brand: "Apple",
        category: "Kulaklık",
        sku: null,
        variants: ["Beyaz"],
        imageUrls: ["https://cdn.example.com/airpods.jpg"],
        specs: { price: "15300" },
      }),
    );

    const result = await runAcquisition(
      "https://shop.example.com/airpods-pro-2",
      {
        scrapeClient: {
          scrape: scrapeMock,
          searchGoogleShopping: vi.fn().mockResolvedValue([
            {
              title: "AirPods Pro 2 Clone",
              url: "https://www.google.com/shopping/product/1",
              link: "https://ciceksepeti.com/fake-clone",
              extractedPrice: 859,
              currency: "TRY",
              source: "Ciceksepeti",
            },
            {
              title: "Apple AirPods Pro 2",
              url: "https://www.google.com/shopping/product/2",
              link: "https://hepsiburada.com/airpods-pro-2",
              extractedPrice: 14900,
              currency: "TRY",
              source: "Hepsiburada",
            },
          ]),
          searchGoogle: vi.fn().mockResolvedValue([]),
        },
        wiroClient,
      },
      { maxCompetitors: 5 },
    );

    expect(result.primaryReviews).toEqual([
      "Aktif gürültü engelleme mükemmel çalışıyor.",
    ]);
    expect(result.primaryQuestions).toEqual(["MagSafe şarj kutusu dahil mi?"]);
    expect(result.competitors.map((c) => c.price)).toEqual([14900]);
    expect(result.verifiedSourceUrls).not.toContain(
      "https://ciceksepeti.com/fake-clone",
    );
  });
});
