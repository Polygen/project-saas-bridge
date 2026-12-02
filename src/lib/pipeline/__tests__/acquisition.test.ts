import { describe, expect, it, vi } from "vitest";
import { ScrapeDoError, type ScrapeDoClient } from "@/lib/clients/scrape-do";
import type { WiroClient } from "@/lib/clients/wiro";
import {
  analyzeCompetitorPage,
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
