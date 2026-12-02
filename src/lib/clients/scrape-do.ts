import { assertSafeExternalUrl, isSafeExternalUrl } from "@/lib/security/url-guard";

const DEFAULT_BASE_URL = "https://api.scrape.do/";
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_GEO_CODE = "tr";
const MAX_429_RETRIES = 2;
const BACKOFF_429_BASE_MS = [500, 1200] as const;
const BACKOFF_429_JITTER_MS = 200;

export type ScrapeDoErrorCode =
  | "MISSING_API_KEY"
  | "CONCURRENCY_429"
  | "WAF_BLOCK"
  | "JS_SHELL_EMPTY"
  | "NOT_FOUND_404"
  | "HTTP_ERROR"
  | "TIMEOUT"
  | "NETWORK_ERROR"
  | "BUDGET_EXCEEDED";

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
  maxCredits?: number;
  fetchFn?: typeof fetch;
}

export interface ScrapePageOptions {
  render?: boolean;
  superProxy?: boolean;
  geoCode?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  isSufficient?: (html: string) => boolean;
  waitSelector?: string;
  customWait?: number;
  returnJSON?: boolean;
}

export interface ScrapeResult {
  url: string;
  html: string;
  status: number;
  costCredits?: number;
  escalationTier?: EscalationTier;
  networkJson?: unknown[];
}

export interface GoogleShoppingResult {
  title: string;
  url: string;
  link?: string;
  productId?: string;
  catalogId?: string;
  productToken?: string;
  productApiUrl?: string;
  merchant?: string;
  source?: string;
  price?: string | number;
  extractedPrice?: number;
  currency?: string;
  rating?: number;
  reviews?: number;
  reviewsCount?: number;
}

export interface GoogleShoppingSeller {
  merchant: string;
  url: string;
  price?: string | number;
  currency?: string;
  inStock: boolean;
  shipping?: string;
}

export interface GoogleShoppingProductResult {
  title: string;
  sellers: GoogleShoppingSeller[];
  reviews: string[];
  specs: Record<string, string>;
  costCredits?: number;
}

export interface GoogleShoppingProductOptions {
  productId?: string;
  productToken?: string;
  productApiUrl?: string;
  gl?: string;
  hl?: string;
  currency?: string;
  signal?: AbortSignal;
}

export interface AmazonStructuredProduct {
  title: string;
  brand?: string;
  price?: string | number;
  currency?: string;
  inStock: boolean;
  images: string[];
  specs: Record<string, string>;
  reviews: string[];
  questions: string[];
  costCredits?: number;
}

export interface AmazonProductOptions {
  geoCode?: string;
  signal?: AbortSignal;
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
  getGoogleShoppingProduct?(
    params: GoogleShoppingProductOptions,
  ): Promise<GoogleShoppingProductResult>;
  searchGoogle?(
    query: string,
    options?: GoogleSearchOptions,
  ): Promise<GoogleSearchResult[]>;
  scrapeAmazonProduct?(
    asin: string,
    options?: AmazonProductOptions,
  ): Promise<AmazonStructuredProduct | null>;
  getSpentCredits?(): number;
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

const WAF_BLOCK_STATUSES = new Set([403, 502, 503]);

function redactSecret(text: string, secret: string): string {
  if (!secret) return text;
  return text.split(secret).join("[REDACTED]");
}

function isDirectRenderStatus(status?: number): boolean {
  return status === 400;
}

function isWafBlockStatus(status?: number): boolean {
  if (status === undefined) return false;
  return WAF_BLOCK_STATUSES.has(status) || (status >= 520 && status <= 524);
}

function classifyHttpStatus(status: number): ScrapeDoErrorCode {
  if (status === 429) return "CONCURRENCY_429";
  if (status === 404) return "NOT_FOUND_404";
  if (isWafBlockStatus(status)) return "WAF_BLOCK";
  return "HTTP_ERROR";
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

function sleepWithSignal(
  ms: number,
  signal?: AbortSignal,
  url?: string,
): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(
      new ScrapeDoError("Scrape.do request aborted by caller", "TIMEOUT", {
        url,
      }),
    );
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(
        new ScrapeDoError("Scrape.do request aborted by caller", "TIMEOUT", {
          url,
        }),
      );
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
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

function parseReturnJsonBody(rawText: string): {
  html: string;
  networkJson?: unknown[];
} {
  try {
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { html: rawText };
    }
    const html =
      typeof parsed.content === "string"
        ? parsed.content
        : typeof parsed.html === "string"
          ? parsed.html
          : rawText;
    const rawNetwork =
      parsed.networkRequests ??
      parsed.networkJson ??
      parsed.requests ??
      parsed.network;
    const networkJson = Array.isArray(rawNetwork) ? rawNetwork : undefined;
    return { html, networkJson };
  } catch {
    return { html: rawText };
  }
}

async function executeScrapeAttempt(params: {
  baseUrl: string;
  apiKey: string;
  safeUrl: string;
  options: ScrapePageOptions;
  defaultTimeoutMs: number;
  fetchFn: typeof fetch;
  onCost?: (credits: number) => void;
}): Promise<ScrapeResult> {
  const {
    baseUrl,
    apiKey,
    safeUrl,
    options,
    defaultTimeoutMs,
    fetchFn,
    onCost,
  } = params;

  const endpoint = new URL(baseUrl);
  endpoint.searchParams.set("token", apiKey);
  endpoint.searchParams.set("url", safeUrl);
  if (options.render) {
    endpoint.searchParams.set("render", "true");
    if (options.returnJSON) endpoint.searchParams.set("returnJSON", "true");
    if (options.waitSelector) {
      endpoint.searchParams.set("waitSelector", options.waitSelector);
    }
    if (options.customWait !== undefined) {
      endpoint.searchParams.set("customWait", String(options.customWait));
    }
  }
  if (options.superProxy) endpoint.searchParams.set("super", "true");
  if (options.geoCode) endpoint.searchParams.set("geoCode", options.geoCode);

  const isDefaultTier = !options.superProxy && !options.render;
  const timeoutMs =
    options.timeoutMs ??
    (isDefaultTier ? Math.min(defaultTimeoutMs, 12_000) : defaultTimeoutMs);
  const { controller, cleanup } = createLinkedAbortController(
    timeoutMs,
    options.signal,
  );

  try {
    const response = await fetchFn(endpoint.toString(), {
      method: "GET",
      signal: controller.signal,
    });

    const costCredits = parseCostCredits(response.headers);
    if (costCredits !== undefined) {
      onCost?.(costCredits);
    }

    if (!response.ok) {
      throw new ScrapeDoError(
        `Scrape.do request failed with HTTP ${response.status}`,
        classifyHttpStatus(response.status),
        { status: response.status, url: safeUrl },
      );
    }

    const rawText = await response.text();
    let html = rawText;
    let networkJson: unknown[] | undefined;

    if (options.render && options.returnJSON) {
      const contentType = response.headers.get("content-type") ?? "";
      if (
        contentType.includes("application/json") ||
        rawText.trimStart().startsWith("{")
      ) {
        const extracted = parseReturnJsonBody(rawText);
        html = extracted.html;
        networkJson = extracted.networkJson;
      }
    }

    const result: ScrapeResult = {
      url: safeUrl,
      html,
      status: response.status,
      escalationTier: getEscalationTier(options),
    };
    if (costCredits !== undefined) {
      result.costCredits = costCredits;
    }
    if (networkJson !== undefined) {
      result.networkJson = networkJson;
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
  onCost?: (credits: number) => void;
}): Promise<{ payload: unknown; costCredits?: number }> {
  const { endpoint, apiKey, timeoutMs, signal, fetchFn, onCost } = params;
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
    const costCredits = parseCostCredits(response.headers);
    if (costCredits !== undefined) {
      onCost?.(costCredits);
    }
    if (!response.ok) {
      throw new ScrapeDoError(
        `Scrape.do plugin request failed with HTTP ${response.status}`,
        classifyHttpStatus(response.status),
        { status: response.status, url: redactSecret(targetUrl, apiKey) },
      );
    }
    const payload = await response.json();
    return { payload, costCredits };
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

function parseOptionalString(val: unknown): string | undefined {
  return typeof val === "string" && val.trim() ? val.trim() : undefined;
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

    const title = parseOptionalString(item.title);
    if (!title) continue;

    const normalizedUrl = new URL(rawUrl).toString();
    const entry: GoogleShoppingResult = {
      title,
      url: normalizedUrl,
      link: normalizedUrl,
    };

    const productId = parseOptionalString(item.product_id ?? item.productId);
    if (productId) entry.productId = productId;

    const catalogId = parseOptionalString(item.catalog_id ?? item.catalogId);
    if (catalogId) entry.catalogId = catalogId;

    const productToken = parseOptionalString(
      item.immersive_product_page_token ??
        item.product_token ??
        item.productToken,
    );
    if (productToken) entry.productToken = productToken;

    const productApiUrl = parseOptionalString(
      item.serpapi_product_api ?? item.product_api_url ?? item.offers_link,
    );
    if (productApiUrl) entry.productApiUrl = productApiUrl;

    if (typeof item.price === "string" || typeof item.price === "number") {
      entry.price = item.price;
    } else if (typeof item.extracted_price === "number") {
      entry.price = item.extracted_price;
    }

    const extractedPrice = parseOptionalNumber(
      item.extracted_price ?? item.extractedPrice,
    );
    if (extractedPrice !== undefined) entry.extractedPrice = extractedPrice;

    const currency = parseOptionalString(item.currency);
    if (currency) entry.currency = currency;

    const merchant = parseOptionalString(
      item.merchant ?? item.source ?? item.seller,
    );
    if (merchant) {
      entry.merchant = merchant;
      entry.source = merchant;
    }

    const rating = parseOptionalNumber(item.rating);
    if (rating !== undefined) entry.rating = rating;

    const reviewsCount = parseOptionalNumber(
      item.reviews_count ?? item.reviewsCount ?? item.reviews,
    );
    if (reviewsCount !== undefined) {
      entry.reviews = reviewsCount;
      entry.reviewsCount = reviewsCount;
    }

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

    const title = parseOptionalString(item.title);
    if (!title) continue;

    const entry: GoogleSearchResult = {
      title,
      url: new URL(rawUrl).toString(),
    };
    const snippet = parseOptionalString(item.snippet ?? item.description);
    if (snippet) entry.snippet = snippet;
    parsed.push(entry);
  }
  return parsed;
}

function extractSpecsRecord(raw: unknown): Record<string, string> {
  const specs: Record<string, string> = {};
  if (!raw) return specs;

  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      const key = parseOptionalString(item.name ?? item.key ?? item.title);
      const val = parseOptionalString(item.value ?? item.val);
      if (key && val) specs[key] = val;
    }
    return specs;
  }

  if (typeof raw === "object") {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === "string" && v.trim()) {
        specs[k] = v.trim();
      } else if (typeof v === "number" || typeof v === "boolean") {
        specs[k] = String(v);
      }
    }
  }
  return specs;
}

function extractTextList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry === "string" && entry.trim()) {
      out.push(entry.trim());
    } else if (entry && typeof entry === "object") {
      const obj = entry as Record<string, unknown>;
      const text = parseOptionalString(
        obj.body ?? obj.text ?? obj.review ?? obj.comment ?? obj.question ?? obj.title,
      );
      if (text) out.push(text);
    }
  }
  return out;
}

function parseGoogleShoppingProduct(
  payload: unknown,
  defaultCurrency: string,
  costCredits?: number,
): GoogleShoppingProductResult {
  const root =
    payload && typeof payload === "object"
      ? (payload as Record<string, unknown>)
      : {};
  const productResults =
    root.product_results && typeof root.product_results === "object"
      ? (root.product_results as Record<string, unknown>)
      : root;

  const title = parseOptionalString(productResults.title ?? root.title) ?? "";

  const rawStores = extractArrayField(productResults, ["stores", "sellers"]);
  const sellersSource =
    rawStores.length > 0
      ? rawStores
      : extractArrayField(root.sellers_results ?? root, [
          "online_sellers",
          "stores",
          "sellers",
        ]);

  const sellers: GoogleShoppingSeller[] = [];
  for (const raw of sellersSource) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const rawUrl = item.link ?? item.url;
    if (typeof rawUrl !== "string" || !isSafeExternalUrl(rawUrl)) continue;

    const merchant =
      parseOptionalString(item.name ?? item.merchant ?? item.seller) ??
      "Unknown";
    const details = Array.isArray(item.displayed_details)
      ? item.displayed_details.map((d) => String(d).toLowerCase())
      : [];
    const outOfStock =
      item.in_stock === false ||
      details.some(
        (d) =>
          d.includes("stokta yok") ||
          d.includes("tükendi") ||
          d.includes("out of stock"),
      );

    const seller: GoogleShoppingSeller = {
      merchant,
      url: new URL(rawUrl).toString(),
      inStock: !outOfStock,
    };
    if (typeof item.extracted_price === "number") {
      seller.price = item.extracted_price;
    } else if (typeof item.price === "string" || typeof item.price === "number") {
      seller.price = item.price;
    }
    seller.currency = parseOptionalString(item.currency) ?? defaultCurrency;
    const shipping = parseOptionalString(item.shipping);
    if (shipping) seller.shipping = shipping;
    sellers.push(seller);
  }

  const reviews = extractTextList(
    productResults.reviews ??
      (root.reviews_results as Record<string, unknown> | undefined)?.reviews ??
      root.reviews,
  );
  const specs = extractSpecsRecord(
    productResults.specs ??
      root.specs_results ??
      productResults.about_the_product,
  );

  const result: GoogleShoppingProductResult = {
    title,
    sellers,
    reviews,
    specs,
  };
  if (costCredits !== undefined) result.costCredits = costCredits;
  return result;
}

function parseAmazonStructuredProduct(
  payload: unknown,
  costCredits?: number,
): AmazonStructuredProduct | null {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return null;
  }
  const data = payload as Record<string, unknown>;
  const title = parseOptionalString(data.name ?? data.title);
  if (!title) return null;

  const images: string[] = [];
  if (Array.isArray(data.images)) {
    for (const img of data.images) {
      if (typeof img === "string" && isSafeExternalUrl(img)) {
        images.push(img);
      } else if (img && typeof img === "object") {
        const url = parseOptionalString((img as Record<string, unknown>).url);
        if (url && isSafeExternalUrl(url)) images.push(url);
      }
    }
  }

  const altPrices = Array.isArray(data.alternative_prices)
    ? (data.alternative_prices as Array<Record<string, unknown>>)
    : [];
  const rawPrice = data.price ?? data.list_price ?? altPrices[0]?.price;

  const result: AmazonStructuredProduct = {
    title,
    inStock: Boolean(data.in_stock ?? data.inStock ?? false),
    images,
    specs: extractSpecsRecord(
      data.technical_details ?? data.specs ?? data.product_information,
    ),
    reviews: extractTextList(data.reviews ?? data.top_reviews),
    questions: extractTextList(data.questions),
  };

  const brand = parseOptionalString(data.brand);
  if (brand) result.brand = brand;

  if (typeof rawPrice === "string" || typeof rawPrice === "number") {
    result.price = rawPrice;
  }

  const currency = parseOptionalString(data.currency);
  if (currency) result.currency = currency;

  if (costCredits !== undefined) result.costCredits = costCredits;
  return result;
}

export function createScrapeDoClient(
  clientOptions: ScrapeDoClientOptions = {},
): ScrapeDoClient {
  const baseUrl = clientOptions.baseUrl ?? DEFAULT_BASE_URL;
  const defaultTimeoutMs = clientOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxCredits = clientOptions.maxCredits;
  const fetchFn = clientOptions.fetchFn ?? globalThis.fetch;
  let spentCredits = 0;

  const assertBudget = (targetUrl: string) => {
    if (maxCredits !== undefined && spentCredits >= maxCredits) {
      throw new ScrapeDoError(
        `Scrape.do credit budget exceeded (${spentCredits}/${maxCredits})`,
        "BUDGET_EXCEEDED",
        { url: targetUrl },
      );
    }
  };

  const recordCost = (credits: number) => {
    spentCredits += credits;
  };

  return {
    getSpentCredits(): number {
      return spentCredits;
    },

    async scrape(
      targetUrl: string,
      options: ScrapePageOptions = {},
    ): Promise<ScrapeResult> {
      const apiKey = resolveApiKey(clientOptions, targetUrl);
      const safeUrl = assertSafeExternalUrl(targetUrl).toString();

      let currentOptions: ScrapePageOptions | null = { ...options };
      let concurrency429Retries = 0;

      while (currentOptions) {
        if (options.signal?.aborted) {
          throw new ScrapeDoError(
            "Scrape.do request aborted by caller",
            "TIMEOUT",
            { url: safeUrl },
          );
        }

        assertBudget(safeUrl);

        try {
          const result = await executeScrapeAttempt({
            baseUrl,
            apiKey,
            safeUrl,
            options: currentOptions,
            defaultTimeoutMs,
            fetchFn,
            onCost: recordCost,
          });

          if (options.isSufficient && !options.isSufficient(result.html)) {
            const nextOptions = getNextEscalationOptions(
              currentOptions,
              "direct_render",
            );
            if (nextOptions) {
              currentOptions = nextOptions;
              concurrency429Retries = 0;
              continue;
            }
            throw new ScrapeDoError(
              "Scraped HTML failed sufficiency check (empty JS shell or challenge)",
              "JS_SHELL_EMPTY",
              { status: result.status, url: safeUrl },
            );
          }

          return result;
        } catch (err) {
          if (options.signal?.aborted) {
            throw err;
          }
          if (!(err instanceof ScrapeDoError)) {
            throw err;
          }

          if (err.code === "NOT_FOUND_404") {
            throw err;
          }

          if (err.code === "CONCURRENCY_429") {
            if (concurrency429Retries < MAX_429_RETRIES) {
              const baseDelay =
                BACKOFF_429_BASE_MS[concurrency429Retries] ??
                BACKOFF_429_BASE_MS[BACKOFF_429_BASE_MS.length - 1];
              const jitter = Math.floor(Math.random() * BACKOFF_429_JITTER_MS);
              concurrency429Retries += 1;
              await sleepWithSignal(baseDelay + jitter, options.signal, safeUrl);
              continue;
            }
            throw err;
          }

          if (err.code === "HTTP_ERROR" && isDirectRenderStatus(err.status)) {
            const nextOptions = getNextEscalationOptions(
              currentOptions,
              "direct_render",
            );
            if (nextOptions) {
              currentOptions = nextOptions;
              concurrency429Retries = 0;
              continue;
            }
            throw err;
          }

          if (err.code === "TIMEOUT" || err.code === "WAF_BLOCK") {
            const nextOptions = getNextEscalationOptions(
              currentOptions,
              "super_retry",
            );
            if (nextOptions) {
              currentOptions = nextOptions;
              concurrency429Retries = 0;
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
      assertBudget(endpoint.toString());

      endpoint.searchParams.set("token", apiKey);
      endpoint.searchParams.set("q", query);
      endpoint.searchParams.set("gl", options.gl ?? "tr");
      endpoint.searchParams.set("hl", options.hl ?? "tr");
      endpoint.searchParams.set("google_domain", "google.com.tr");
      endpoint.searchParams.set("currency", options.currency ?? "TRY");

      const { payload } = await fetchPluginJson({
        endpoint,
        apiKey,
        timeoutMs: Math.min(defaultTimeoutMs, 15_000),
        signal: options.signal,
        fetchFn,
        onCost: recordCost,
      });
      return parseGoogleShoppingResults(payload);
    },

    async getGoogleShoppingProduct(
      params: GoogleShoppingProductOptions,
    ): Promise<GoogleShoppingProductResult> {
      const endpoint = new URL("/plugin/google/shopping/product", baseUrl);
      const apiKey = resolveApiKey(clientOptions, endpoint.toString());
      assertBudget(endpoint.toString());

      const currency = params.currency ?? "TRY";
      endpoint.searchParams.set("token", apiKey);
      endpoint.searchParams.set("gl", params.gl ?? "tr");
      endpoint.searchParams.set("hl", params.hl ?? "tr");
      endpoint.searchParams.set("currency", currency);
      if (params.productId) {
        endpoint.searchParams.set("product_id", params.productId);
      }
      if (params.productToken) {
        endpoint.searchParams.set("product_token", params.productToken);
      }
      if (params.productApiUrl && !params.productId && !params.productToken) {
        endpoint.searchParams.set("product_api_url", params.productApiUrl);
      }

      const { payload, costCredits } = await fetchPluginJson({
        endpoint,
        apiKey,
        timeoutMs: defaultTimeoutMs,
        signal: params.signal,
        fetchFn,
        onCost: recordCost,
      });
      return parseGoogleShoppingProduct(payload, currency, costCredits);
    },

    async searchGoogle(
      query: string,
      options: GoogleSearchOptions = {},
    ): Promise<GoogleSearchResult[]> {
      const endpoint = new URL("/plugin/google/search", baseUrl);
      const apiKey = resolveApiKey(clientOptions, endpoint.toString());
      assertBudget(endpoint.toString());

      endpoint.searchParams.set("token", apiKey);
      endpoint.searchParams.set("q", query);
      endpoint.searchParams.set("gl", options.gl ?? "tr");
      endpoint.searchParams.set("hl", options.hl ?? "tr");
      endpoint.searchParams.set("google_domain", "google.com.tr");

      const { payload } = await fetchPluginJson({
        endpoint,
        apiKey,
        timeoutMs: Math.min(defaultTimeoutMs, 15_000),
        signal: options.signal,
        fetchFn,
        onCost: recordCost,
      });
      return parseGoogleSearchResults(payload);
    },

    async scrapeAmazonProduct(
      asin: string,
      options: AmazonProductOptions = {},
    ): Promise<AmazonStructuredProduct | null> {
      const endpoint = new URL("/plugin/amazon/pdp", baseUrl);
      const apiKey = resolveApiKey(clientOptions, endpoint.toString());
      assertBudget(endpoint.toString());

      endpoint.searchParams.set("token", apiKey);
      endpoint.searchParams.set("asin", asin);
      endpoint.searchParams.set("geocode", options.geoCode ?? DEFAULT_GEO_CODE);

      try {
        const { payload, costCredits } = await fetchPluginJson({
          endpoint,
          apiKey,
          timeoutMs: defaultTimeoutMs,
          signal: options.signal,
          fetchFn,
          onCost: recordCost,
        });
        return parseAmazonStructuredProduct(payload, costCredits);
      } catch (err) {
        if (options.signal?.aborted) {
          throw err;
        }
        return null;
      }
    },
  };
}

export async function scrapePage(
  url: string,
  options: ScrapePageOptions & ScrapeDoClientOptions = {},
): Promise<ScrapeResult> {
  const {
    apiKey,
    baseUrl,
    fetchFn,
    timeoutMs,
    maxCredits,
    ...pageOptions
  } = options;
  const client = createScrapeDoClient({
    apiKey,
    baseUrl,
    fetchFn,
    timeoutMs,
    maxCredits,
  });
  return client.scrape(url, pageOptions);
}
