import { describe, expect, it, vi } from "vitest";
import {
  ScrapeDoError,
  createScrapeDoClient,
  isHtmlDataSufficient,
  scrapePage,
} from "@/lib/clients/scrape-do";
import { UrlGuardError } from "@/lib/security/url-guard";

describe("Scrape.do client", () => {
  it("throws MISSING_API_KEY when apiKey and env SCRAPE_DO_API_KEY are absent", async () => {
    const prev = process.env.SCRAPE_DO_API_KEY;
    delete process.env.SCRAPE_DO_API_KEY;
    try {
      const client = createScrapeDoClient({ fetchFn: vi.fn() });
      await expect(
        client.scrape("https://example.com/product"),
      ).rejects.toMatchObject({
        name: "ScrapeDoError",
        code: "MISSING_API_KEY",
      });
    } finally {
      if (prev !== undefined) process.env.SCRAPE_DO_API_KEY = prev;
    }
  });

  it("blocks unsafe SSRF URLs before calling fetch", async () => {
    const fetchFn = vi.fn();
    const client = createScrapeDoClient({
      apiKey: "test-token",
      fetchFn,
    });

    await expect(
      client.scrape("http://127.0.0.1/admin"),
    ).rejects.toBeInstanceOf(UrlGuardError);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("encodes token, url, and optional params and returns html", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      new Response("<html><body><h1>Shoe</h1></body></html>", {
        status: 200,
        headers: { "content-type": "text/html" },
      }),
    );

    const client = createScrapeDoClient({
      apiKey: "secret-key-123",
      fetchFn,
    });

    const result = await client.scrape(
      "https://shop.example.com/p/123?color=red&size=42",
      { render: true, superProxy: true, geoCode: "tr" },
    );

    expect(result).toEqual({
      url: "https://shop.example.com/p/123?color=red&size=42",
      html: "<html><body><h1>Shoe</h1></body></html>",
      status: 200,
      escalationTier: "super_render",
    });

    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchFn.mock.calls[0];
    const parsed = new URL(String(calledUrl));
    expect(parsed.origin).toBe("https://api.scrape.do");
    expect(parsed.searchParams.get("token")).toBe("secret-key-123");
    expect(parsed.searchParams.get("url")).toBe(
      "https://shop.example.com/p/123?color=red&size=42",
    );
    expect(parsed.searchParams.get("render")).toBe("true");
    expect(parsed.searchParams.get("super")).toBe("true");
    expect(parsed.searchParams.get("geoCode")).toBe("tr");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("throws CONCURRENCY_429 on repeated 429 without leaking API key or escalating", async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = vi.fn().mockImplementation(() =>
        Promise.resolve(new Response("Rate limit exceeded", { status: 429 })),
      );
      const client = createScrapeDoClient({
        apiKey: "super-secret-token",
        fetchFn,
      });

      const promise = client.scrape("https://example.com/item");
      const caughtPromise = promise.catch((err) => err);
      await vi.runAllTimersAsync();
      const caught = await caughtPromise;

      expect(caught).toBeInstanceOf(ScrapeDoError);
      const err = caught as ScrapeDoError;
      expect(err.code).toBe("CONCURRENCY_429");
      expect(err.status).toBe(429);
      expect(err.message).not.toContain("super-secret-token");
      expect(fetchFn).toHaveBeenCalledTimes(3);
      for (const [calledUrl] of fetchFn.mock.calls) {
        const parsed = new URL(String(calledUrl));
        expect(parsed.searchParams.has("super")).toBe(false);
        expect(parsed.searchParams.has("render")).toBe(false);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("throws TIMEOUT ScrapeDoError when request exceeds timeoutMs", async () => {
    const fetchFn = vi.fn().mockImplementation(
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const abortErr = new Error("Aborted");
            abortErr.name = "AbortError";
            reject(abortErr);
          });
        }),
    );

    const client = createScrapeDoClient({
      apiKey: "test-token",
      timeoutMs: 25,
      fetchFn,
    });

    await expect(
      client.scrape("https://example.com/slow"),
    ).rejects.toMatchObject({
      name: "ScrapeDoError",
      code: "TIMEOUT",
    });
  });

  it("wraps unexpected network errors as NETWORK_ERROR without leaking key", async () => {
    const fetchFn = vi
      .fn()
      .mockRejectedValue(new Error("ECONNRESET for secret-token-xyz"));

    const client = createScrapeDoClient({
      apiKey: "secret-token-xyz",
      fetchFn,
    });

    let caught: unknown;
    try {
      await client.scrape("https://example.com/down");
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ScrapeDoError);
    const err = caught as ScrapeDoError;
    expect(err.code).toBe("NETWORK_ERROR");
    expect(err.message).not.toContain("secret-token-xyz");
  });

  it("supports convenience scrapePage helper", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(new Response("<p>ok</p>", { status: 200 }));

    const result = await scrapePage("https://example.com/quick", {
      apiKey: "tok",
      fetchFn,
    });

    expect(result.html).toBe("<p>ok</p>");
  });

  it("uses fast path (1 call, no super/render) when default request succeeds", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(new Response("<html>fast</html>", { status: 200 }));

    const client = createScrapeDoClient({
      apiKey: "fast-token",
      fetchFn,
    });

    const result = await client.scrape("https://example.com/fast");
    expect(result.html).toBe("<html>fast</html>");
    expect(fetchFn).toHaveBeenCalledTimes(1);

    const calledUrl = new URL(String(fetchFn.mock.calls[0][0]));
    expect(calledUrl.searchParams.has("super")).toBe(false);
    expect(calledUrl.searchParams.has("render")).toBe(false);
  });

  it("falls back to super=true&geoCode=tr when default request returns 502", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response("Bad Gateway", { status: 502 }))
      .mockResolvedValueOnce(
        new Response("<html>super ok</html>", { status: 200 }),
      );

    const client = createScrapeDoClient({
      apiKey: "fallback-token",
      fetchFn,
    });

    const result = await client.scrape("https://www.decathlon.com.tr/p/test");
    expect(result.html).toBe("<html>super ok</html>");
    expect(result.escalationTier).toBe("super");
    expect(fetchFn).toHaveBeenCalledTimes(2);

    const firstUrl = new URL(String(fetchFn.mock.calls[0][0]));
    const secondUrl = new URL(String(fetchFn.mock.calls[1][0]));
    expect(firstUrl.searchParams.has("super")).toBe(false);
    expect(secondUrl.searchParams.get("super")).toBe("true");
    expect(secondUrl.searchParams.get("geoCode")).toBe("tr");
    expect(secondUrl.searchParams.has("render")).toBe(false);
  });

  it("escalates directly to super=true&render=true&geoCode=tr on HTTP 400 (skipping non-render tier)", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response("Bad Request", { status: 400 }))
      .mockResolvedValueOnce(
        new Response("<html>rendered ok</html>", { status: 200 }),
      );

    const client = createScrapeDoClient({
      apiKey: "direct-render-token",
      fetchFn,
    });

    const result = await client.scrape("https://www.decathlon.com.tr/p/test");
    expect(result.html).toBe("<html>rendered ok</html>");
    expect(result.escalationTier).toBe("super_render");
    expect(fetchFn).toHaveBeenCalledTimes(2);

    const secondUrl = new URL(String(fetchFn.mock.calls[1][0]));
    expect(secondUrl.searchParams.get("super")).toBe("true");
    expect(secondUrl.searchParams.get("render")).toBe("true");
    expect(secondUrl.searchParams.get("geoCode")).toBe("tr");
  });

  it("falls back to super=true&render=true when super=true also fails with retryable status", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(new Response("Bad Gateway", { status: 502 }))
      .mockResolvedValueOnce(new Response("Forbidden", { status: 403 }))
      .mockResolvedValueOnce(
        new Response("<html>rendered ok</html>", { status: 200 }),
      );

    const client = createScrapeDoClient({
      apiKey: "render-token",
      fetchFn,
    });

    const result = await client.scrape("https://www.hepsiburada.com/p/test");
    expect(result.html).toBe("<html>rendered ok</html>");
    expect(fetchFn).toHaveBeenCalledTimes(3);

    const thirdUrl = new URL(String(fetchFn.mock.calls[2][0]));
    expect(thirdUrl.searchParams.get("super")).toBe("true");
    expect(thirdUrl.searchParams.get("render")).toBe("true");
  });

  it("falls back to super=true on timeout/AbortError", async () => {
    const fetchFn = vi
      .fn()
      .mockImplementationOnce((_url: string, init?: RequestInit) => {
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const abortErr = new Error("Aborted");
            abortErr.name = "AbortError";
            reject(abortErr);
          });
        });
      })
      .mockResolvedValueOnce(
        new Response("<html>recovered</html>", { status: 200 }),
      );

    const client = createScrapeDoClient({
      apiKey: "timeout-token",
      timeoutMs: 25,
      fetchFn,
    });

    const result = await client.scrape("https://example.com/slow-waf");
    expect(result.html).toBe("<html>recovered</html>");
    expect(fetchFn).toHaveBeenCalledTimes(2);
    const secondUrl = new URL(String(fetchFn.mock.calls[1][0]));
    expect(secondUrl.searchParams.get("super")).toBe("true");
  });

  it("does not retry non-retryable HTTP status like 404", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValue(new Response("Not Found", { status: 404 }));

    const client = createScrapeDoClient({
      apiKey: "test-token",
      fetchFn,
    });

    await expect(
      client.scrape("https://example.com/missing"),
    ).rejects.toMatchObject({
      name: "ScrapeDoError",
      code: "NOT_FOUND_404",
      status: 404,
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("parses Scrape.do-Request-Cost header into costCredits", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      new Response("<html><body><h1>Product</h1></body></html>", {
        status: 200,
        headers: { "Scrape.do-Request-Cost": "10" },
      }),
    );

    const client = createScrapeDoClient({ apiKey: "tok", fetchFn });
    const result = await client.scrape("https://example.com/item");
    expect(result.costCredits).toBe(10);
    expect(result.escalationTier).toBe("default");
  });

  it("stops retrying immediately when external AbortSignal aborts", async () => {
    const externalController = new AbortController();
    const fetchFn = vi.fn().mockImplementation(
      (_url: string, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const abortErr = new Error("Aborted");
            abortErr.name = "AbortError";
            reject(abortErr);
          });
        }),
    );

    const client = createScrapeDoClient({
      apiKey: "tok",
      timeoutMs: 5_000,
      fetchFn,
    });

    setTimeout(() => externalController.abort(), 10);

    await expect(
      client.scrape("https://example.com/slow", {
        signal: externalController.signal,
      }),
    ).rejects.toMatchObject({
      name: "ScrapeDoError",
      code: "TIMEOUT",
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("escalates directly to super_render when isSufficient returns false (data-deficiency)", async () => {
    const richHtml = `<html><head><title>Real Product</title></head><body><h1>Real Product</h1><p>${"Detail ".repeat(100)}</p></body></html>`;
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("<html><head><title>Shop</title></head><body><div id='app'></div></body></html>", {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(richHtml, {
          status: 200,
          headers: { "Scrape.do-Request-Cost": "25" },
        }),
      );

    const client = createScrapeDoClient({ apiKey: "tok", fetchFn });
    const result = await client.scrape("https://example.com/spa", {
      isSufficient: isHtmlDataSufficient,
    });

    expect(fetchFn).toHaveBeenCalledTimes(2);
    const secondUrl = new URL(String(fetchFn.mock.calls[1][0]));
    expect(secondUrl.searchParams.get("super")).toBe("true");
    expect(secondUrl.searchParams.get("render")).toBe("true");
    expect(secondUrl.searchParams.get("geoCode")).toBe("tr");
    expect(result.escalationTier).toBe("super_render");
    expect(result.costCredits).toBe(25);
    expect(result.html).toBe(richHtml);
  });

  describe("isHtmlDataSufficient", () => {
    it("flags empty JS shells, bot challenges, and missing title/h1/og:title", () => {
      expect(isHtmlDataSufficient("<html><body><div id='root'></div></body></html>")).toBe(false);
      expect(
        isHtmlDataSufficient(
          `<html><head><title>Just a moment...</title></head><body>${"x".repeat(600)}</body></html>`,
        ),
      ).toBe(false);
      expect(
        isHtmlDataSufficient(
          `<html><head><title>Cloudflare</title></head><body>cf-browser-verification ${"x".repeat(600)}</body></html>`,
        ),
      ).toBe(false);
      expect(
        isHtmlDataSufficient(`<html><body><p>${"valid text ".repeat(70)}</p></body></html>`),
      ).toBe(false);
      expect(
        isHtmlDataSufficient(
          `<html><head><title>Nike Air</title></head><body><h1>Nike Air</h1><p>${"Product spec ".repeat(60)}</p></body></html>`,
        ),
      ).toBe(true);
    });
  });

  describe("Google Shopping & Search plugins", () => {
    it("queries Scrape.do Google Shopping plugin and normalizes results", async () => {
      const fetchFn = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            shopping_results: [
              {
                title: "JBL Flip 6",
                link: "https://www.trendyol.com/jbl/flip-6-p-123",
                price: "3.499 TL",
                source: "Trendyol",
                rating: 4.8,
                reviews: 120,
              },
              {
                title: "Unsafe",
                link: "http://127.0.0.1/bad",
              },
            ],
          }),
          { status: 200 },
        ),
      );

      const client = createScrapeDoClient({ apiKey: "plug-tok", fetchFn });
      const results = await client.searchGoogleShopping!("JBL Flip 6");

      expect(fetchFn).toHaveBeenCalledTimes(1);
      const calledUrl = new URL(String(fetchFn.mock.calls[0][0]));
      expect(calledUrl.pathname).toBe("/plugin/google/shopping");
      expect(calledUrl.searchParams.get("token")).toBe("plug-tok");
      expect(calledUrl.searchParams.get("q")).toBe("JBL Flip 6");
      expect(calledUrl.searchParams.get("gl")).toBe("tr");
      expect(calledUrl.searchParams.get("hl")).toBe("tr");
      expect(calledUrl.searchParams.get("google_domain")).toBe("google.com.tr");
      expect(calledUrl.searchParams.get("currency")).toBe("TRY");

      expect(results).toEqual([
        {
          title: "JBL Flip 6",
          url: "https://www.trendyol.com/jbl/flip-6-p-123",
          link: "https://www.trendyol.com/jbl/flip-6-p-123",
          price: "3.499 TL",
          merchant: "Trendyol",
          source: "Trendyol",
          rating: 4.8,
          reviews: 120,
          reviewsCount: 120,
        },
      ]);
    });

    it("preserves Shopping catalogId, productId, productToken, productApiUrl, extractedPrice, currency", async () => {
      const fetchFn = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            shopping_results: [
              {
                title: "Logitech MX Master 3S",
                product_id: "2914389001736987673",
                catalog_id: "2914389001736987673",
                immersive_product_page_token: "tok-abc-123",
                serpapi_product_api: "https://api.scrape.do/plugin/google/shopping/product?id=1",
                product_link: "https://www.google.com/search?ibp=oshop&q=mx",
                source: "Amazon.com.tr",
                price: "₺4.299,00",
                extracted_price: 4299,
                currency: "TRY",
                rating: 4.9,
                reviews: 450,
              },
            ],
          }),
          { status: 200, headers: { "Scrape.do-Request-Cost": "10" } },
        ),
      );

      const client = createScrapeDoClient({ apiKey: "plug-tok", fetchFn });
      const results = await client.searchGoogleShopping!("Logitech MX Master 3S");

      expect(results).toEqual([
        {
          title: "Logitech MX Master 3S",
          url: "https://www.google.com/search?ibp=oshop&q=mx",
          link: "https://www.google.com/search?ibp=oshop&q=mx",
          productId: "2914389001736987673",
          catalogId: "2914389001736987673",
          productToken: "tok-abc-123",
          productApiUrl: "https://api.scrape.do/plugin/google/shopping/product?id=1",
          merchant: "Amazon.com.tr",
          source: "Amazon.com.tr",
          price: "₺4.299,00",
          extractedPrice: 4299,
          currency: "TRY",
          rating: 4.9,
          reviews: 450,
          reviewsCount: 450,
        },
      ]);
      expect(client.getSpentCredits!()).toBe(10);
    });

    it("fetches Google Shopping Product sellers, reviews, and specs", async () => {
      const fetchFn = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            product_results: {
              title: "Logitech MX Master 3S",
              stores: [
                {
                  name: "Amazon.com.tr",
                  link: "https://www.amazon.com.tr/dp/B07W5JKHFZ",
                  price: "₺4.299,00",
                  extracted_price: 4299,
                  shipping: "Ücretsiz teslimat",
                  displayed_details: ["Online stokta", "Ücretsiz teslimat"],
                },
                {
                  name: "Bad Merchant",
                  link: "http://127.0.0.1/ssrf",
                  price: "₺1,00",
                },
              ],
              reviews: [{ body: "Great ergonomic mouse" }],
              specs: { DPI: "8000", Weight: "141g" },
            },
          }),
          { status: 200, headers: { "Scrape.do-Request-Cost": "10" } },
        ),
      );

      const client = createScrapeDoClient({ apiKey: "plug-tok", fetchFn });
      const product = await client.getGoogleShoppingProduct!({
        productId: "2914389001736987673",
        productToken: "tok-abc-123",
      });

      const calledUrl = new URL(String(fetchFn.mock.calls[0][0]));
      expect(calledUrl.pathname).toBe("/plugin/google/shopping/product");
      expect(calledUrl.searchParams.get("product_id")).toBe("2914389001736987673");
      expect(calledUrl.searchParams.get("product_token")).toBe("tok-abc-123");
      expect(product).toEqual({
        title: "Logitech MX Master 3S",
        sellers: [
          {
            merchant: "Amazon.com.tr",
            url: "https://www.amazon.com.tr/dp/B07W5JKHFZ",
            price: 4299,
            currency: "TRY",
            inStock: true,
            shipping: "Ücretsiz teslimat",
          },
        ],
        reviews: ["Great ergonomic mouse"],
        specs: { DPI: "8000", Weight: "141g" },
        costCredits: 10,
      });
    });

    it("extracts Amazon structured product and returns null gracefully on non-200", async () => {
      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              asin: "B07W5JKHFZ",
              brand: "Logitech",
              name: "Logitech MX Master 3S",
              price: 4299,
              currency: "TRY",
              in_stock: true,
              images: [{ url: "https://m.media-amazon.com/images/I/512V4kRs2iL.jpg" }],
              technical_details: [{ name: "DPI", value: "8000" }],
              reviews: [{ body: "Silent clicks!" }],
              questions: [{ question: "Does it work on Mac?" }],
            }),
            { status: 200, headers: { "Scrape.do-Request-Cost": "1" } },
          ),
        )
        .mockResolvedValueOnce(new Response("Unavailable", { status: 503 }));

      const client = createScrapeDoClient({ apiKey: "amz-tok", fetchFn });
      const ok = await client.scrapeAmazonProduct!("B07W5JKHFZ", { geoCode: "tr" });
      expect(ok).toEqual({
        title: "Logitech MX Master 3S",
        brand: "Logitech",
        price: 4299,
        currency: "TRY",
        inStock: true,
        images: ["https://m.media-amazon.com/images/I/512V4kRs2iL.jpg"],
        specs: { DPI: "8000" },
        reviews: ["Silent clicks!"],
        questions: ["Does it work on Mac?"],
        costCredits: 1,
      });

      const fallback = await client.scrapeAmazonProduct!("B07W5JKHFZ");
      expect(fallback).toBeNull();
    });

    it("queries Scrape.do Google Search plugin and normalizes organic results", async () => {
      const fetchFn = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            organic_results: [
              {
                title: "JBL Flip 6 - Vatan",
                link: "https://www.vatanbilgisayar.com/jbl-flip-6.html",
                snippet: "JBL Flip 6 Bluetooth Hoparlör",
              },
            ],
          }),
          { status: 200 },
        ),
      );

      const client = createScrapeDoClient({ apiKey: "plug-tok", fetchFn });
      const results = await client.searchGoogle!("jbl flip6 site:vatanbilgisayar.com");

      const calledUrl = new URL(String(fetchFn.mock.calls[0][0]));
      expect(calledUrl.pathname).toBe("/plugin/google/search");
      expect(calledUrl.searchParams.get("q")).toBe("jbl flip6 site:vatanbilgisayar.com");
      expect(calledUrl.searchParams.get("gl")).toBe("tr");
      expect(calledUrl.searchParams.get("hl")).toBe("tr");
      expect(calledUrl.searchParams.get("google_domain")).toBe("google.com.tr");

      expect(results).toEqual([
        {
          title: "JBL Flip 6 - Vatan",
          url: "https://www.vatanbilgisayar.com/jbl-flip-6.html",
          snippet: "JBL Flip 6 Bluetooth Hoparlör",
        },
      ]);
    });
  });

  describe("Error classification, returnJSON, wait options & credit budget", () => {
    it("retries 429 on the same tier and succeeds without escalating to super/render", async () => {
      vi.useFakeTimers();
      try {
        const fetchFn = vi
          .fn()
          .mockResolvedValueOnce(new Response("Too Many Requests", { status: 429 }))
          .mockResolvedValueOnce(new Response("<html>ok</html>", { status: 200 }));

        const client = createScrapeDoClient({ apiKey: "tok", fetchFn });
        const promise = client.scrape("https://example.com/item");
        await vi.runAllTimersAsync();
        const result = await promise;

        expect(result.html).toBe("<html>ok</html>");
        expect(result.escalationTier).toBe("default");
        expect(fetchFn).toHaveBeenCalledTimes(2);
        const secondUrl = new URL(String(fetchFn.mock.calls[1][0]));
        expect(secondUrl.searchParams.has("super")).toBe(false);
        expect(secondUrl.searchParams.has("render")).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it("classifies persistent 403/520..524 across all tiers as WAF_BLOCK", async () => {
      const fetchFn = vi
        .fn()
        .mockResolvedValue(new Response("Cloudflare block", { status: 520 }));

      const client = createScrapeDoClient({ apiKey: "tok", fetchFn });
      await expect(client.scrape("https://example.com/waf")).rejects.toMatchObject({
        name: "ScrapeDoError",
        code: "WAF_BLOCK",
        status: 520,
      });
      expect(fetchFn).toHaveBeenCalledTimes(3);
    });

    it("throws JS_SHELL_EMPTY when super_render still fails isSufficient", async () => {
      const fetchFn = vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response("<html><body><div id='app'></div></body></html>", {
            status: 200,
          }),
        ),
      );

      const client = createScrapeDoClient({ apiKey: "tok", fetchFn });
      await expect(
        client.scrape("https://example.com/spa", {
          isSufficient: isHtmlDataSufficient,
        }),
      ).rejects.toMatchObject({
        name: "ScrapeDoError",
        code: "JS_SHELL_EMPTY",
        status: 200,
      });
      expect(fetchFn).toHaveBeenCalledTimes(2);
    });

    it("passes returnJSON=true, waitSelector, customWait only when render=true and extracts networkJson", async () => {
      const fetchFn = vi
        .fn()
        .mockResolvedValueOnce(new Response("<html><div id='app'></div></html>", { status: 200 }))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              content: "<html><head><title>Loaded</title></head><body><h1>Loaded</h1></body></html>",
              networkRequests: [{ url: "https://api.example.com/price", price: 1999 }],
            }),
            {
              status: 200,
              headers: {
                "content-type": "application/json",
                "Scrape.do-Request-Cost": "25",
              },
            },
          ),
        );

      const client = createScrapeDoClient({ apiKey: "tok", fetchFn });
      const result = await client.scrape("https://example.com/spa", {
        isSufficient: () => false,
        returnJSON: true,
        waitSelector: ".price",
        customWait: 1500,
      }).catch(() => null);

      // Because isSufficient always returns false here, test with a stateful check instead:
      expect(result).toBeNull();
      const firstUrl = new URL(String(fetchFn.mock.calls[0][0]));
      expect(firstUrl.searchParams.has("returnJSON")).toBe(false);
      expect(firstUrl.searchParams.has("waitSelector")).toBe(false);
      expect(firstUrl.searchParams.has("customWait")).toBe(false);

      const secondUrl = new URL(String(fetchFn.mock.calls[1][0]));
      expect(secondUrl.searchParams.get("render")).toBe("true");
      expect(secondUrl.searchParams.get("returnJSON")).toBe("true");
      expect(secondUrl.searchParams.get("waitSelector")).toBe(".price");
      expect(secondUrl.searchParams.get("customWait")).toBe("1500");

      const directFetch = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            content: "<html><body><h1>Direct</h1></body></html>",
            networkRequests: [{ api: "product", stock: true }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      );
      const directClient = createScrapeDoClient({ apiKey: "tok", fetchFn: directFetch });
      const directResult = await directClient.scrape("https://example.com/spa", {
        render: true,
        returnJSON: true,
      });
      expect(directResult.html).toBe("<html><body><h1>Direct</h1></body></html>");
      expect(directResult.networkJson).toEqual([{ api: "product", stock: true }]);
    });

    it("tracks spent credits and throws BUDGET_EXCEEDED before exceeding maxCredits", async () => {
      const fetchFn = vi.fn().mockResolvedValue(
        new Response("<html>ok</html>", {
          status: 200,
          headers: { "Scrape.do-Request-Cost": "10" },
        }),
      );

      const client = createScrapeDoClient({
        apiKey: "tok",
        maxCredits: 10,
        fetchFn,
      });

      await client.scrape("https://example.com/1");
      expect(client.getSpentCredits!()).toBe(10);

      await expect(client.scrape("https://example.com/2")).rejects.toMatchObject({
        name: "ScrapeDoError",
        code: "BUDGET_EXCEEDED",
      });
      expect(fetchFn).toHaveBeenCalledTimes(1);
    });
  });
});
