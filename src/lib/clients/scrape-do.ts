import { assertSafeExternalUrl, isSafeExternalUrl } from "@/lib/security/url-guard";

const DEFAULT_BASE_URL = "https://api.scrape.do/";
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_GEO_CODE = "tr";

export type ScrapeDoErrorCode =
  | "MISSING_API_KEY"
  | "HTTP_ERROR"
  | "TIMEOUT"
  | "NETWORK_ERROR";

export type EscalationTier = "default" | "super" | "super_render";

export class ScrapeDoError extends Error {
  readonly code: ScrapeDoErrorCode;
  readonly status?: number;
  readonly url?: string;

  constructor(
    message: string,
    code: ScrapeDoErrorCode,
    options?: { status?: number; url?: string; cause?: unknown },
  ) {
    super(message, { cause: options?.cause });
    this.name = "ScrapeDoError";
    this.code = code;
    this.status = options?.status;
    this.url = options?.url;
  }
}

export interface ScrapeDoClientOptions {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

export interface ScrapePageOptions {
  render?: boolean;
  superProxy?: boolean;
  geoCode?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  isSufficient?: (html: string) => boolean;
}

export interface ScrapeResult {
  url: string;
  html: string;
  status: number;
  costCredits?: number;
  escalationTier?: EscalationTier;
}

export interface GoogleShoppingResult {
  title: string;
  url: string;
  price?: string | number;
  source?: string;
  rating?: number;
  reviews?: number;
}

export interface GoogleSearchResult {
  title: string;
  url: string;
  snippet?: string;
}

export interface GoogleShoppingOptions {
  gl?: string;
  hl?: string;
  currency?: string;
  signal?: AbortSignal;
}

export interface GoogleSearchOptions {
  gl?: string;
  hl?: string;
  signal?: AbortSignal;
}

export interface ScrapeDoClient {
  scrape(url: string, options?: ScrapePageOptions): Promise<ScrapeResult>;
  searchGoogleShopping?(
    query: string,
    options?: GoogleShoppingOptions,
  ): Promise<GoogleShoppingResult[]>;
  searchGoogle?(
    query: string,
    options?: GoogleSearchOptions,
  ): Promise<GoogleSearchResult[]>;
}

const BOT_CHALLENGE_MARKERS = [
  "cf-browser-verification",
  "attention required! | cloudflare",
  "just a moment...",
  "enable javascript and cookies",
];

/**
 * Checks whether scraped HTML looks like a real product page rather than an
 * empty JS shell or bot-challenge interstitial.
 */
export function isHtmlDataSufficient(html: string): boolean {
  if (!html) return false;
  const lower = html.toLowerCase();
  if (BOT_CHALLENGE_MARKERS.some((marker) => lower.includes(marker))) {
    return false;
  }

  const hasTitleOrHeading =
    /<title[\s>]/i.test(html) ||
    /<h1[\s>]/i.test(html) ||
    /og:title/i.test(html);
  if (!hasTitleOrHeading) {
    return false;
  }

  const visibleText = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return visibleText.length >= 500;
}

const RETRYABLE_SUPER_STATUSES = new Set([403, 429, 502, 503]);

function redactSecret(text: string, secret: string): string {
  if (!secret) return text;
  return text.split(secret).join("[REDACTED]");
}

function isDirectRenderStatus(status?: number): boolean {
  return status === 400;
}

function isSuperRetryableStatus(status?: number): boolean {
  if (status === undefined) return false;
  return (
    RETRYABLE_SUPER_STATUSES.has(status) || (status >= 520 && status <= 524)
  );
}

function getEscalationTier(options: ScrapePageOptions): EscalationTier {
  if (options.render) return "super_render";
  if (options.superProxy) return "super";
  return "default";
}

function parseCostCredits(headers: Headers): number | undefined {
  const raw = headers.get("Scrape.do-Request-Cost");
  if (!raw) return undefined;
  const parsed = Number(raw.trim());
  return Number.isFinite(parsed) ? parsed : undefined;
}

function createLinkedAbortController(
  timeoutMs: number,
  externalSignal?: AbortSignal,
): { controller: AbortController; cleanup: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason);
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener("abort", onExternalAbort, { once: true });
    }
  }

  return {
    controller,
    cleanup: () => {
      clearTimeout(timer);
      externalSignal?.removeEventListener("abort", onExternalAbort);
    },
  };
}

function getNextEscalationOptions(
  current: ScrapePageOptions,
  reason: "super_retry" | "direct_render",
): ScrapePageOptions | null {
  const geoCode = current.geoCode ?? DEFAULT_GEO_CODE;
  if (reason === "direct_render") {
    if (current.render && current.superProxy) return null;
    return { ...current, superProxy: true, render: true, geoCode };
  }
  if (!current.superProxy) {
    return { ...current, superProxy: true, geoCode };
  }
  if (!current.render) {
    return { ...current, superProxy: true, render: true, geoCode };
  }
  return null;
}

async function executeScrapeAttempt(params: {
  baseUrl: string;
  apiKey: string;
  safeUrl: string;
  options: ScrapePageOptions;
  defaultTimeoutMs: number;
  fetchFn: typeof fetch;
}): Promise<ScrapeResult> {
  const { baseUrl, apiKey, safeUrl, options, defaultTimeoutMs, fetchFn } =
    params;

  const endpoint = new URL(baseUrl);
  endpoint.searchParams.set("token", apiKey);
  endpoint.searchParams.set("url", safeUrl);
  if (options.render) endpoint.searchParams.set("render", "true");
  if (options.superProxy) endpoint.searchParams.set("super", "true");
  if (options.geoCode) endpoint.searchParams.set("geoCode", options.geoCode);

  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;
  const { controller, cleanup } = createLinkedAbortController(
    timeoutMs,
    options.signal,
  );

  try {
    const response = await fetchFn(endpoint.toString(), {
      method: "GET",
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new ScrapeDoError(
        `Scrape.do request failed with HTTP ${response.status}`,
        "HTTP_ERROR",
        { status: response.status, url: safeUrl },
      );
    }

    const html = await response.text();
    const costCredits = parseCostCredits(response.headers);
    const result: ScrapeResult = {
      url: safeUrl,
      html,
      status: response.status,
      escalationTier: getEscalationTier(options),
    };
    if (costCredits !== undefined) {
      result.costCredits = costCredits;
    }
    return result;
  } catch (err) {
    if (err instanceof ScrapeDoError) {
      throw err;
    }
    if (err instanceof Error && err.name === "AbortError") {
      throw new ScrapeDoError(
        options.signal?.aborted
          ? "Scrape.do request aborted by caller"
          : `Scrape.do request timed out after ${timeoutMs}ms`,
        "TIMEOUT",
        { url: safeUrl, cause: err },
      );
    }
    const rawMessage = err instanceof Error ? err.message : String(err);
    throw new ScrapeDoError(
      `Scrape.do network error: ${redactSecret(rawMessage, apiKey)}`,
      "NETWORK_ERROR",
      { url: safeUrl, cause: err },
    );
  } finally {
    cleanup();
  }
}

function resolveApiKey(
  clientOptions: ScrapeDoClientOptions,
  targetUrl: string,
): string {
  const apiKey = (
    clientOptions.apiKey ?? process.env.SCRAPE_DO_API_KEY ?? ""
  ).trim();

  if (!apiKey) {
    throw new ScrapeDoError(
      "SCRAPE_DO_API_KEY is not configured",
      "MISSING_API_KEY",
      { url: targetUrl },
    );
  }
  return apiKey;
}

async function fetchPluginJson(params: {
  endpoint: URL;
  apiKey: string;
  timeoutMs: number;
  signal?: AbortSignal;
  fetchFn: typeof fetch;
}): Promise<unknown> {
  const { endpoint, apiKey, timeoutMs, signal, fetchFn } = params;
  const targetUrl = endpoint.toString();
  const { controller, cleanup } = createLinkedAbortController(
    timeoutMs,
    signal,
  );

  try {
    const response = await fetchFn(targetUrl, {
      method: "GET",
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new ScrapeDoError(
        `Scrape.do plugin request failed with HTTP ${response.status}`,
        "HTTP_ERROR",
        { status: response.status, url: redactSecret(targetUrl, apiKey) },
      );
    }
    return await response.json();
  } catch (err) {
    if (err instanceof ScrapeDoError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new ScrapeDoError(
        signal?.aborted
          ? "Scrape.do plugin request aborted by caller"
          : `Scrape.do plugin request timed out after ${timeoutMs}ms`,
        "TIMEOUT",
        { url: redactSecret(targetUrl, apiKey), cause: err },
      );
    }
    const rawMessage = err instanceof Error ? err.message : String(err);
    throw new ScrapeDoError(
      `Scrape.do plugin network error: ${redactSecret(rawMessage, apiKey)}`,
      "NETWORK_ERROR",
      { url: redactSecret(targetUrl, apiKey), cause: err },
    );
  } finally {
    cleanup();
  }
}

function extractArrayField(payload: unknown, keys: string[]): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== "object") return [];
  const record = payload as Record<string, unknown>;
  for (const key of keys) {
    if (Array.isArray(record[key])) {
      return record[key] as unknown[];
    }
  }
  return [];
}

function parseOptionalNumber(val: unknown): number | undefined {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const cleaned = val.replace(/[^\d.]/g, "");
    if (!cleaned) return undefined;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function parseGoogleShoppingResults(payload: unknown): GoogleShoppingResult[] {
  const rawItems = extractArrayField(payload, [
    "shopping_results",
    "shoppingResults",
    "results",
    "items",
    "products",
  ]);

  const parsed: GoogleShoppingResult[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const rawUrl = item.link ?? item.url ?? item.product_link;
    if (typeof rawUrl !== "string" || !isSafeExternalUrl(rawUrl)) continue;

    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!title) continue;

    const entry: GoogleShoppingResult = {
      title,
      url: new URL(rawUrl).toString(),
    };
    if (typeof item.price === "string" || typeof item.price === "number") {
      entry.price = item.price;
    } else if (typeof item.extracted_price === "number") {
      entry.price = item.extracted_price;
    }
    const source = item.source ?? item.merchant ?? item.seller;
    if (typeof source === "string" && source.trim()) {
      entry.source = source.trim();
    }
    const rating = parseOptionalNumber(item.rating);
    if (rating !== undefined) entry.rating = rating;
    const reviews = parseOptionalNumber(item.reviews ?? item.reviews_count);
    if (reviews !== undefined) entry.reviews = reviews;

    parsed.push(entry);
  }
  return parsed;
}

function parseGoogleSearchResults(payload: unknown): GoogleSearchResult[] {
  const rawItems = extractArrayField(payload, [
    "organic_results",
    "organicResults",
    "results",
    "items",
  ]);

  const parsed: GoogleSearchResult[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const rawUrl = item.link ?? item.url;
    if (typeof rawUrl !== "string" || !isSafeExternalUrl(rawUrl)) continue;

    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!title) continue;

    const entry: GoogleSearchResult = {
      title,
      url: new URL(rawUrl).toString(),
    };
    const snippet = item.snippet ?? item.description;
    if (typeof snippet === "string" && snippet.trim()) {
      entry.snippet = snippet.trim();
    }
    parsed.push(entry);
  }
  return parsed;
}

export function createScrapeDoClient(
  clientOptions: ScrapeDoClientOptions = {},
): ScrapeDoClient {
  const baseUrl = clientOptions.baseUrl ?? DEFAULT_BASE_URL;
  const defaultTimeoutMs = clientOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchFn = clientOptions.fetchFn ?? globalThis.fetch;

  return {
    async scrape(
      targetUrl: string,
      options: ScrapePageOptions = {},
    ): Promise<ScrapeResult> {
      const apiKey = resolveApiKey(clientOptions, targetUrl);
      const safeUrl = assertSafeExternalUrl(targetUrl).toString();

      let currentOptions: ScrapePageOptions | null = { ...options };

      while (currentOptions) {
        if (options.signal?.aborted) {
          throw new ScrapeDoError(
            "Scrape.do request aborted by caller",
            "TIMEOUT",
            { url: safeUrl },
          );
        }

        try {
          const result = await executeScrapeAttempt({
            baseUrl,
            apiKey,
            safeUrl,
            options: currentOptions,
            defaultTimeoutMs,
            fetchFn,
          });

          if (options.isSufficient && !options.isSufficient(result.html)) {
            const nextOptions = getNextEscalationOptions(
              currentOptions,
              "direct_render",
            );
            if (nextOptions) {
              currentOptions = nextOptions;
              continue;
            }
          }

          return result;
        } catch (err) {
          if (options.signal?.aborted) {
            throw err;
          }
          if (!(err instanceof ScrapeDoError)) {
            throw err;
          }

          if (err.code === "HTTP_ERROR" && isDirectRenderStatus(err.status)) {
            const nextOptions = getNextEscalationOptions(
              currentOptions,
              "direct_render",
            );
            if (nextOptions) {
              currentOptions = nextOptions;
              continue;
            }
            throw err;
          }

          const shouldSuperRetry =
            err.code === "TIMEOUT" ||
            (err.code === "HTTP_ERROR" && isSuperRetryableStatus(err.status));

          if (shouldSuperRetry) {
            const nextOptions = getNextEscalationOptions(
              currentOptions,
              "super_retry",
            );
            if (nextOptions) {
              currentOptions = nextOptions;
              continue;
            }
          }

          throw err;
        }
      }

      throw new ScrapeDoError("Scrape.do request failed", "NETWORK_ERROR", {
        url: safeUrl,
      });
    },

    async searchGoogleShopping(
      query: string,
      options: GoogleShoppingOptions = {},
    ): Promise<GoogleShoppingResult[]> {
      const endpoint = new URL("/plugin/google/shopping", baseUrl);
      const apiKey = resolveApiKey(clientOptions, endpoint.toString());
      endpoint.searchParams.set("token", apiKey);
      endpoint.searchParams.set("q", query);
      endpoint.searchParams.set("gl", options.gl ?? "tr");
      endpoint.searchParams.set("hl", options.hl ?? "tr");
      endpoint.searchParams.set("google_domain", "google.com.tr");
      endpoint.searchParams.set("currency", options.currency ?? "TRY");

      const payload = await fetchPluginJson({
        endpoint,
        apiKey,
        timeoutMs: defaultTimeoutMs,
        signal: options.signal,
        fetchFn,
      });
      return parseGoogleShoppingResults(payload);
    },

    async searchGoogle(
      query: string,
      options: GoogleSearchOptions = {},
    ): Promise<GoogleSearchResult[]> {
      const endpoint = new URL("/plugin/google/search", baseUrl);
      const apiKey = resolveApiKey(clientOptions, endpoint.toString());
      endpoint.searchParams.set("token", apiKey);
      endpoint.searchParams.set("q", query);
      endpoint.searchParams.set("gl", options.gl ?? "tr");
      endpoint.searchParams.set("hl", options.hl ?? "tr");
      endpoint.searchParams.set("google_domain", "google.com.tr");

      const payload = await fetchPluginJson({
        endpoint,
        apiKey,
        timeoutMs: defaultTimeoutMs,
        signal: options.signal,
        fetchFn,
      });
      return parseGoogleSearchResults(payload);
    },
  };
}

export async function scrapePage(
  url: string,
  options: ScrapePageOptions & ScrapeDoClientOptions = {},
): Promise<ScrapeResult> {
  const { apiKey, baseUrl, fetchFn, timeoutMs, ...pageOptions } = options;
  const client = createScrapeDoClient({
    apiKey,
    baseUrl,
    fetchFn,
    timeoutMs,
  });
  return client.scrape(url, pageOptions);
}
