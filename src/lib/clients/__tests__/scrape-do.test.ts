import { describe, expect, it, vi } from "vitest";
import {
  ScrapeDoError,
  createScrapeDoClient,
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

  it("throws ScrapeDoError on non-2xx HTTP status without leaking API key", async () => {
    const fetchFn = vi.fn().mockResolvedValue(
      new Response("Rate limit exceeded", { status: 429 }),
    );
    const client = createScrapeDoClient({
      apiKey: "super-secret-token",
      fetchFn,
    });

    let caught: unknown;
    try {
      await client.scrape("https://example.com/item");
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(ScrapeDoError);
    const err = caught as ScrapeDoError;
    expect(err.code).toBe("HTTP_ERROR");
    expect(err.status).toBe(429);
    expect(err.message).not.toContain("super-secret-token");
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
});
