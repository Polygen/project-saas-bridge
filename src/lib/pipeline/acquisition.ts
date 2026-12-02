import { z } from "zod";
import {
  createScrapeDoClient,
  isHtmlDataSufficient,
  ScrapeDoError,
  type AmazonStructuredProduct,
  type GoogleShoppingResult,
  type ScrapeDoClient,
  type ScrapePageOptions,
} from "@/lib/clients/scrape-do";
import { createWiroClient, type WiroClient } from "@/lib/clients/wiro";
import {
  cleanHtml,
  extractReviewsAndFaqsFromNetworkJson,
  redactPii,
  type CleanHtmlOptions,
  type CleanedPage,
} from "@/lib/pipeline/html-cleaner";
import {
  competitorListingSchema,
  productIdentitySchema,
} from "@/lib/schemas/sales-kit";
import {
  assertSafeExternalUrl,
  isSafeExternalUrl,
} from "@/lib/security/url-guard";
import type { CompetitorListing, ProductIdentity } from "@/types/sales-kit";

const DEFAULT_MAX_COMPETITORS = 5;
const MIN_VERIFIED_SELLERS = 2;
const MAX_COMPETITOR_HTML_SCRAPES = 3;
const ACQUISITION_DEADLINE_MS = 70_000;
const DEFAULT_CONCURRENCY = 3;
const DEFAULT_ANALYZE_CONCURRENCY = 4;
const MAX_SEARCH_CANDIDATES = 20;
const IGNORED_SEARCH_DOMAINS = [
  "duckduckgo.com",
  "brave.com",
  "brave.app",
  "hackerone.com",
  "google.com",
  "bing.com",
  "yahoo.com",
  "yandex.com",
  "yandex.com.tr",
  "w3.org",
  "schema.org",
  "facebook.com",
  "instagram.com",
  "twitter.com",
  "x.com",
  "youtube.com",
  "tiktok.com",
  "linkedin.com",
  "pinterest.com",
  "wikipedia.org",
];

export interface AcquisitionDeps {
  scrapeClient?: ScrapeDoClient;
  wiroClient?: WiroClient;
}

export interface ScrapedPage {
  url: string;
  html: string;
  cleaned: CleanedPage;
  recoveredFrom404?: boolean;
  usedAmazonPlugin?: boolean;
  networkJson?: unknown[];
}

export interface ScrapedCompetitorPage {
  url: string;
  cleaned: CleanedPage;
  networkJson?: unknown[];
}

export interface CompetitorScrapeFailure {
  url: string;
  error: string;
}

export interface ScrapeCompetitorsResult {
  pages: ScrapedCompetitorPage[];
  failures: CompetitorScrapeFailure[];
}

export interface VariantMatchResult {
  isSameProduct: boolean;
  variantMatch: boolean;
  reason?: string;
}

export interface AcquisitionOptions {
  maxCompetitors?: number;
  concurrency?: number;
  scrapeOptions?: ScrapePageOptions;
  cleanOptions?: Omit<CleanHtmlOptions, "sourceUrl">;
  signal?: AbortSignal;
  onProductIdentified?: (product: ProductIdentity) => void;
}

export interface AcquisitionMetrics {
  durationMs: number;
  totalCredits: number;
  sellerCount: number;
  reviewCount: number;
  questionCount: number;
  recoveredFrom404: boolean;
  usedAmazonPlugin: boolean;
  usedShoppingProductApi: boolean;
}

export interface AcquisitionResult {
  product: ProductIdentity;
  competitors: CompetitorListing[];
  failedCompetitors: CompetitorScrapeFailure[];
  verifiedSourceUrls: string[];
  hasMinimumSources: boolean;
  primaryReviews?: string[];
  primaryQuestions?: string[];
  acquisitionMetrics?: AcquisitionMetrics;
}

export interface AnalyzedCompetitorPage {
  isSameProduct: boolean;
  variantMatch: boolean;
  title: string;
  price: number | null;
  currency: string;
  inStock: boolean;
  reviews: string[];
  questions: string[];
}

const extractedIdentitySchema = productIdentitySchema.omit({
  sourceUrl: true,
});

const competitorUrlsResponseSchema = z.object({
  urls: z.array(z.string().trim()).default([]),
});

const variantMatchSchema = z.object({
  isSameProduct: z.boolean(),
  variantMatch: z.boolean(),
  reason: z.string().trim().optional(),
});

const rawCompetitorListingSchema = competitorListingSchema.omit({
  sourceUrl: true,
  variantMatch: true,
});

const analyzedCompetitorPageSchema = z.object({
  isSameProduct: z.boolean(),
  variantMatch: z.boolean(),
  title: z.string().trim().default(""),
  price: z.number().nonnegative().nullable().default(null),
  currency: z.string().trim().min(1).default("TRY"),
  inStock: z.boolean().default(true),
  reviews: z.array(z.string().trim().min(1)).default([]),
  questions: z.array(z.string().trim().min(1)).default([]),
});

function getScrapeClient(deps?: AcquisitionDeps): ScrapeDoClient {
  return deps?.scrapeClient ?? createScrapeDoClient();
}

function resolveOptionalScrapeClient(
  deps?: AcquisitionDeps,
): ScrapeDoClient | null {
  if (deps?.scrapeClient) return deps.scrapeClient;
  if (process.env.SCRAPE_DO_API_KEY?.trim()) return createScrapeDoClient();
  return null;
}

function isIgnoredSearchDomain(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (/(?:^|\.)google\.[a-z.]+$/i.test(lower)) {
    return true;
  }
  return IGNORED_SEARCH_DOMAINS.some(
    (domain) => lower === domain || lower.endsWith(`.${domain}`),
  );
}

function shortenProductNameForSearch(rawName: string): string {
  const trimmed = rawName.trim();
  const commaParts = trimmed.split(/\s*,\s*/);
  const base =
    commaParts.length > 1 && commaParts[0].split(/\s+/).length >= 2
      ? commaParts[0]
      : trimmed;
  const words = base.split(/\s+/).filter(Boolean);
  const cleanedWords =
    words.length > 3 ? words.filter((w) => !w.includes("/")) : words;
  const finalWords = cleanedWords.length >= 2 ? cleanedWords : words;
  return finalWords.slice(0, 6).join(" ");
}

function buildCompetitorSearchQuery(product: ProductIdentity): string {
  const parts: string[] = [];
  const brand = product.brand?.trim();
  const name = shortenProductNameForSearch(product.name);
  if (brand && !name.toLowerCase().includes(brand.toLowerCase())) {
    parts.push(brand);
  }
  parts.push(name, "fiyat");
  return parts.join(" ");
}

function buildBraveFallbackQuery(product: ProductIdentity): string {
  const base = buildCompetitorSearchQuery(product).replace(/\s+fiyat$/, "");
  const host = new URL(assertSafeExternalUrl(product.sourceUrl).toString())
    .hostname;
  const isTurkish =
    host.endsWith(".tr") ||
    host.includes("trendyol") ||
    host.includes("hepsiburada") ||
    host.includes("n11");
  return isTurkish ? `${base} trendyol hepsiburada` : `${base} price`;
}

function filterCandidateUrls(
  rawUrls: string[],
  normalizedSourceUrl: string,
): string[] {
  const seen = new Set<string>([normalizedSourceUrl]);
  const candidates: string[] = [];

  for (const candidateUrl of rawUrls) {
    if (candidates.length >= MAX_SEARCH_CANDIDATES) break;
    if (!isSafeExternalUrl(candidateUrl)) continue;

    const parsedCandidate = new URL(candidateUrl);
    if (isIgnoredSearchDomain(parsedCandidate.hostname)) continue;
    if (
      /\.(?:css|js|png|jpe?g|gif|svg|ico|webp|woff2?|pdf)$/i.test(
        parsedCandidate.pathname,
      )
    ) {
      continue;
    }

    const normalized = parsedCandidate.toString();
    if (seen.has(normalized)) continue;

    seen.add(normalized);
    candidates.push(normalized);
  }

  return candidates;
}

function extractSearchCandidateUrls(
  html: string,
  normalizedSourceUrl: string,
): string[] {
  const rawMatches: string[] = [
    ...[...html.matchAll(/href=["']([^"']+)["']/gi)].map((m) => m[1]),
    ...[...html.matchAll(/url:"(https?:\/\/[^"]+)"/gi)].map((m) => m[1]),
  ];

  const resolvedUrls: string[] = [];
  for (const rawMatch of rawMatches) {
    let rawHref = rawMatch.replace(/&amp;/g, "&").trim();
    if (!rawHref || rawHref.startsWith("#")) continue;
    if (rawHref.startsWith("//")) rawHref = `https:${rawHref}`;

    try {
      const parsed = new URL(rawHref);
      if (
        parsed.hostname === "duckduckgo.com" ||
        parsed.hostname.endsWith(".duckduckgo.com")
      ) {
        const uddg = parsed.searchParams.get("uddg");
        if (!uddg) continue;
        resolvedUrls.push(uddg);
      } else {
        resolvedUrls.push(rawHref);
      }
    } catch {
      continue;
    }
  }

  return filterCandidateUrls(resolvedUrls, normalizedSourceUrl);
}

function extractSlugTokensFromPathname(pathname: string): string {
  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    // keep raw pathname if malformed percent-encoding
  }
  const withoutExt = decoded.replace(/\.(?:html?|aspx?|php|jsp)$/i, "");
  const segments = withoutExt
    .split("/")
    .map((s) => s.trim())
    .filter(Boolean)
    .filter((s) => !/^(?:p|dp|gp|product|urun|u|_|r-p\d+)$/i.test(s))
    .filter((s) => !/^\d+$/.test(s) || /^\d{4,6}$/.test(s));

  return segments
    .join(" ")
    .replace(/[-_]+/g, " ")
    .replace(/\b(?:p|pm|r)\s+\d+\b/gi, " ")
    .replace(/\b\d{7,}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const AMAZON_ASIN_PATTERN = /\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i;

const CURRENCY_SYMBOL_MAP: Record<string, string> = {
  TL: "TRY",
  "₺": "TRY",
  TRY: "TRY",
  $: "USD",
  USD: "USD",
  "€": "EUR",
  EUR: "EUR",
  "£": "GBP",
  GBP: "GBP",
};

function normalizeCurrencyCode(raw: unknown, fallback = "TRY"): string {
  if (typeof raw !== "string") return fallback;
  const trimmed = raw.trim();
  if (!trimmed) return fallback;
  return (
    CURRENCY_SYMBOL_MAP[trimmed.toUpperCase()] ??
    CURRENCY_SYMBOL_MAP[trimmed] ??
    trimmed.toUpperCase()
  );
}

function parseNumericPrice(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  if (typeof raw !== "string") return null;
  const cleaned = raw.replace(/[^\d.,]/g, "").trim();
  if (!cleaned) return null;

  const lastDot = cleaned.lastIndexOf(".");
  const lastComma = cleaned.lastIndexOf(",");
  let normalized = cleaned;

  if (lastDot !== -1 && lastComma !== -1) {
    normalized =
      lastComma > lastDot
        ? cleaned.replace(/\./g, "").replace(",", ".")
        : cleaned.replace(/,/g, "");
  } else if (lastComma !== -1) {
    const decimals = cleaned.length - lastComma - 1;
    normalized =
      decimals <= 2 ? cleaned.replace(",", ".") : cleaned.replace(/,/g, "");
  }

  const parsed = Number(normalized);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function extractAmazonAsin(
  url: string,
): { asin: string; geoCode: string } | null {
  const parsed = new URL(url);
  if (!/(?:^|\.)amazon\.[a-z.]+$/i.test(parsed.hostname)) {
    return null;
  }
  const match = parsed.pathname.match(AMAZON_ASIN_PATTERN);
  if (!match) return null;

  const host = parsed.hostname.toLowerCase();
  const geoCode = host.endsWith(".com.tr")
    ? "tr"
    : host.endsWith(".de")
      ? "de"
      : host.endsWith(".co.uk")
        ? "uk"
        : host.endsWith(".fr")
          ? "fr"
          : host.endsWith(".it")
            ? "it"
            : host.endsWith(".es")
              ? "es"
              : host.endsWith(".com")
                ? "us"
                : "tr";

  return { asin: match[1].toUpperCase(), geoCode };
}

function synthesizeAmazonCleanedPage(
  amazon: AmazonStructuredProduct,
  geoCode: string,
  maxTextLength = 12_000,
): CleanedPage {
  let redactedCount = 0;
  const redact = (value: string): string => {
    const res = redactPii(value);
    redactedCount += res.count;
    return res.text.trim();
  };

  const title = redact(amazon.title);
  const brand = amazon.brand ? redact(amazon.brand) : undefined;
  const specsEntries = Object.entries(amazon.specs ?? {})
    .map(([k, v]) => `${redact(k)}: ${redact(v)}`)
    .filter(Boolean);
  const extractedReviews = (amazon.reviews ?? [])
    .map((r) => redact(r))
    .filter(Boolean)
    .slice(0, 25);
  const extractedQuestions = (amazon.questions ?? [])
    .map((q) => redact(q))
    .filter(Boolean)
    .slice(0, 25);
  const imageUrls = Array.from(
    new Set((amazon.images ?? []).filter((u) => isSafeExternalUrl(u))),
  ).slice(0, 20);

  const price = parseNumericPrice(amazon.price);
  const currency = normalizeCurrencyCode(
    amazon.currency,
    geoCode === "tr" ? "TRY" : "USD",
  );

  const textParts = [
    title,
    brand ? `Brand: ${brand}` : "",
    price !== null ? `Price: ${price} ${currency}` : "",
    `InStock: ${amazon.inStock}`,
    ...specsEntries,
    ...extractedReviews.map((r) => `Review: ${r}`),
    ...extractedQuestions.map((q) => `Question: ${q}`),
  ].filter(Boolean);

  const text = textParts.join("\n").slice(0, maxTextLength);
  const metaDescription = [brand, ...specsEntries.slice(0, 4)]
    .filter(Boolean)
    .join(" | ")
    .slice(0, 300);

  return {
    title,
    metaDescription,
    headings: title ? [title] : [],
    text,
    imageUrls,
    redactedCount,
    structuredData: {
      ...(price !== null ? { price } : {}),
      currency,
      inStock: amazon.inStock,
      ...(brand ? { brand } : {}),
    },
    extractedReviews,
    extractedQuestions,
    dataCompleteness: {
      hasTitle: title.length > 0,
      hasPrice: price !== null,
      hasImages: imageUrls.length > 0,
      hasReviews: extractedReviews.length > 0,
      hasQuestions: extractedQuestions.length > 0,
    },
  };
}

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, "");
}

function normalizeForTokenMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/ı/g, "i")
    .replace(/ğ/g, "g")
    .replace(/ü/g, "u")
    .replace(/ş/g, "s")
    .replace(/ö/g, "o")
    .replace(/ç/g, "c")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function extractMeaningfulSlugTokens(slugTokens: string): string[] {
  return normalizeForTokenMatch(slugTokens)
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z0-9]/g, ""))
    .filter((t) => t.length >= 3);
}

function doesPageMatchSlugTokens(
  cleaned: CleanedPage,
  meaningfulTokens: string[],
): boolean {
  if (meaningfulTokens.length === 0) return true;
  const haystack = normalizeForTokenMatch(`${cleaned.title} ${cleaned.text}`);
  const haystackCompact = haystack.replace(/\s+/g, "");

  const distinctiveTokens = meaningfulTokens.filter((tok) => /\d/.test(tok));
  if (
    distinctiveTokens.some(
      (tok) => haystack.includes(tok) || haystackCompact.includes(tok),
    )
  ) {
    return true;
  }

  let matchedSlugCount = 0;
  for (const tok of meaningfulTokens) {
    if (
      haystack.includes(tok) ||
      (tok.length >= 8 && haystackCompact.includes(tok))
    ) {
      matchedSlugCount += 1;
    }
  }

  const requiredMatches = meaningfulTokens.length >= 2 ? 2 : 1;
  return matchedSlugCount >= requiredMatches;
}

async function recoverCanonicalUrlsOn404(
  safeUrl: string,
  scrapeClient: ScrapeDoClient,
  signal?: AbortSignal,
): Promise<{ candidates: string[]; meaningfulTokens: string[] }> {
  if (typeof scrapeClient.searchGoogle !== "function") {
    return { candidates: [], meaningfulTokens: [] };
  }

  const parsed = new URL(safeUrl);
  const slugTokens = extractSlugTokensFromPathname(parsed.pathname);
  if (!slugTokens) {
    return { candidates: [], meaningfulTokens: [] };
  }

  const meaningfulTokens = extractMeaningfulSlugTokens(slugTokens);
  const targetHost = normalizeHost(parsed.hostname);
  const candidates: string[] = [];
  const seen = new Set<string>([safeUrl]);

  try {
    const siteQuery = `site:${parsed.hostname} ${slugTokens}`;
    const siteResults = await scrapeClient.searchGoogle(siteQuery, { signal });

    for (const result of siteResults) {
      if (!isSafeExternalUrl(result.url)) continue;
      const candidate = new URL(result.url);
      if (normalizeHost(candidate.hostname) !== targetHost) continue;
      const normalized = candidate.toString();
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      candidates.push(normalized);
    }

    if (candidates.length === 0) {
      const broadQuery = /\bfiyat\b/i.test(slugTokens)
        ? slugTokens
        : `${slugTokens} fiyat`;
      const broadResults = await scrapeClient.searchGoogle(broadQuery, {
        signal,
      });

      const sameHost: string[] = [];
      const otherHost: string[] = [];
      for (const result of broadResults) {
        if (!isSafeExternalUrl(result.url)) continue;
        const candidate = new URL(result.url);
        if (isIgnoredSearchDomain(candidate.hostname)) continue;
        const normalized = candidate.toString();
        if (seen.has(normalized)) continue;
        seen.add(normalized);
        if (normalizeHost(candidate.hostname) === targetHost) {
          sameHost.push(normalized);
        } else {
          otherHost.push(normalized);
        }
      }
      candidates.push(...sameHost, ...otherHost);
    }
  } catch {
    return { candidates: [], meaningfulTokens };
  }

  return { candidates: candidates.slice(0, 3), meaningfulTokens };
}

function getWiroClient(deps?: AcquisitionDeps): WiroClient {
  return deps?.wiroClient ?? createWiroClient();
}

function formatCleanedPageForPrompt(cleaned: CleanedPage): string {
  const sections = [
    `Title: ${cleaned.title}`,
    `Meta: ${cleaned.metaDescription}`,
    `Headings: ${cleaned.headings.join(" | ")}`,
    `Images: ${cleaned.imageUrls.slice(0, 10).join(", ")}`,
  ];
  if (cleaned.structuredData && Object.keys(cleaned.structuredData).length > 0) {
    sections.push(`StructuredData: ${JSON.stringify(cleaned.structuredData)}`);
  }
  if (cleaned.extractedReviews && cleaned.extractedReviews.length > 0) {
    sections.push(
      `ExtractedReviews: ${JSON.stringify(cleaned.extractedReviews.slice(0, 10))}`,
    );
  }
  if (cleaned.extractedQuestions && cleaned.extractedQuestions.length > 0) {
    sections.push(
      `ExtractedQuestions: ${JSON.stringify(cleaned.extractedQuestions.slice(0, 10))}`,
    );
  }
  sections.push(`Content:\n${cleaned.text}`);
  return sections.join("\n");
}

// BE-09: Live product page fetch using Scrape.do client (validated via url-guard)
export async function fetchProductPage(
  sourceUrl: string,
  deps?: AcquisitionDeps,
  options?: {
    scrapeOptions?: ScrapePageOptions;
    cleanOptions?: Omit<CleanHtmlOptions, "sourceUrl">;
    signal?: AbortSignal;
  },
): Promise<ScrapedPage> {
  const safeUrl = assertSafeExternalUrl(sourceUrl).toString();
  const scrapeClient = getScrapeClient(deps);
  const signal = options?.scrapeOptions?.signal ?? options?.signal;

  // SD-10: Amazon PDP structured plugin fast path (COST: 1)
  const amazonInfo = extractAmazonAsin(safeUrl);
  if (amazonInfo && typeof scrapeClient.scrapeAmazonProduct === "function") {
    try {
      const amazonProduct = await scrapeClient.scrapeAmazonProduct(
        amazonInfo.asin,
        { geoCode: amazonInfo.geoCode, signal },
      );
      if (amazonProduct && amazonProduct.title.trim().length > 0) {
        const cleaned = synthesizeAmazonCleanedPage(
          amazonProduct,
          amazonInfo.geoCode,
          options?.cleanOptions?.maxTextLength,
        );
        return {
          url: safeUrl,
          html: "",
          cleaned,
          usedAmazonPlugin: true,
          recoveredFrom404: false,
        };
      }
    } catch (err) {
      if (signal?.aborted) {
        throw err;
      }
      // Fall back to standard HTML scrape
    }
  }

  const effectiveScrapeOptions: ScrapePageOptions = {
    isSufficient: isHtmlDataSufficient,
    ...options?.scrapeOptions,
    signal,
  };

  let targetUrl = safeUrl;
  let scraped;
  let recoveredFrom404 = false;

  try {
    scraped = await scrapeClient.scrape(safeUrl, effectiveScrapeOptions);
  } catch (err) {
    const isNotFound =
      err instanceof ScrapeDoError &&
      (err.code === "NOT_FOUND_404" ||
        (err.code === "HTTP_ERROR" && err.status === 404));
    if (!isNotFound) {
      throw err;
    }

    const { candidates, meaningfulTokens } = await recoverCanonicalUrlsOn404(
      safeUrl,
      scrapeClient,
      signal,
    );

    let verifiedResult: {
      url: string;
      scraped: Awaited<ReturnType<ScrapeDoClient["scrape"]>>;
      cleaned: CleanedPage;
    } | null = null;

    for (const candidateUrl of candidates) {
      try {
        const candidateScraped = await scrapeClient.scrape(
          candidateUrl,
          effectiveScrapeOptions,
        );
        const candidateCleaned = cleanHtml(candidateScraped.html, {
          ...options?.cleanOptions,
          sourceUrl: candidateUrl,
        });
        if (doesPageMatchSlugTokens(candidateCleaned, meaningfulTokens)) {
          verifiedResult = {
            url: candidateUrl,
            scraped: candidateScraped,
            cleaned: candidateCleaned,
          };
          break;
        }
      } catch {
        continue;
      }
    }

    if (!verifiedResult) {
      throw err;
    }

    targetUrl = verifiedResult.url;
    scraped = verifiedResult.scraped;
    recoveredFrom404 = true;

    return {
      url: targetUrl,
      html: scraped.html,
      cleaned: verifiedResult.cleaned,
      recoveredFrom404,
      usedAmazonPlugin: false,
      networkJson: scraped.networkJson,
    };
  }

  const cleaned = cleanHtml(scraped.html, {
    ...options?.cleanOptions,
    sourceUrl: targetUrl,
  });

  return {
    url: targetUrl,
    html: scraped.html,
    cleaned,
    recoveredFrom404,
    usedAmazonPlugin: false,
    networkJson: scraped.networkJson,
  };
}

// BE-11: Extract ProductIdentity & product photo URLs via Wiro
export async function extractProductIdentity(
  cleaned: CleanedPage,
  sourceUrl: string,
  deps?: AcquisitionDeps,
): Promise<ProductIdentity> {
  const safeUrl = assertSafeExternalUrl(sourceUrl).toString();
  const wiroClient = getWiroClient(deps);

  const prompt = [
    "Extract the structured e-commerce product identity from the cleaned product page below.",
    'Return JSON with keys: "name" (string), "brand" (string|null), "category" (string|null), "sku" (string|null), "variants" (string[]), "imageUrls" (string[]), "specs" (Record<string,string>).',
    "",
    formatCleanedPageForPrompt(cleaned),
  ].join("\n");

  const extracted = await wiroClient.generateJson(
    prompt,
    extractedIdentitySchema,
  );

  const mergedImages = Array.from(
    new Set([...extracted.imageUrls, ...cleaned.imageUrls]),
  ).filter((url) => isSafeExternalUrl(url));

  const sd = cleaned.structuredData;
  const mergedSpecs: Record<string, string> = { ...extracted.specs };
  if (sd) {
    if (typeof sd.price === "number" && Number.isFinite(sd.price)) {
      mergedSpecs.price = String(sd.price);
    }
    if (sd.currency) {
      mergedSpecs.currency = normalizeCurrencyCode(sd.currency);
    }
    if (typeof sd.inStock === "boolean") {
      mergedSpecs.inStock = String(sd.inStock);
    }
  }

  return productIdentitySchema.parse({
    ...extracted,
    brand: extracted.brand || sd?.brand || null,
    sku: extracted.sku || sd?.sku || null,
    specs: mergedSpecs,
    imageUrls: mergedImages,
    sourceUrl: safeUrl,
  });
}

export interface CompetitorDiscoveryResult {
  urls: string[];
  directOffers: CompetitorListing[];
  usedShoppingProductApi: boolean;
}

function unwrapGoogleRedirectUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (/(?:^|\.)google\.[a-z.]+$/i.test(parsed.hostname)) {
      const target =
        parsed.searchParams.get("q") ?? parsed.searchParams.get("url");
      if (target && /^https?:\/\//i.test(target)) {
        return target;
      }
    }
  } catch {
    // ignore malformed URL
  }
  return rawUrl;
}

function canonicalSellerKey(urlStr: string): string {
  const parsed = new URL(urlStr);
  return `${normalizeHost(parsed.hostname)}${parsed.pathname}${parsed.search}`;
}

function buildSimplifiedFallbackQuery(product: ProductIdentity): string {
  const brand = product.brand?.trim() ?? "";
  const cleanWords = product.name
    .replace(/[()[\],|]/g, " ")
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2);
  const shortModel = cleanWords.slice(0, 3).join(" ");
  if (brand && !shortModel.toLowerCase().includes(brand.toLowerCase())) {
    return `${brand} ${shortModel}`.trim();
  }
  return shortModel;
}

function selectTopShoppingCatalogItem(
  items: GoogleShoppingResult[],
  product: ProductIdentity,
): GoogleShoppingResult | null {
  const withCatalog = items.filter(
    (item) =>
      item.productId || item.catalogId || item.productToken || item.productApiUrl,
  );
  if (withCatalog.length === 0) return null;

  const productTokens = extractMeaningfulSlugTokens(
    `${product.brand ?? ""} ${shortenProductNameForSearch(product.name)}`,
  );
  const brandNorm = product.brand ? normalizeForTokenMatch(product.brand) : "";
  const primaryPrice = parseNumericPrice(product.specs?.price);

  let bestItem = withCatalog[0];
  let bestScore = -Infinity;

  for (const item of withCatalog) {
    const titleNorm = normalizeForTokenMatch(item.title);
    let score = 0;

    for (const tok of productTokens) {
      if (titleNorm.includes(tok)) {
        score += 2;
      }
    }

    if (brandNorm && titleNorm.includes(brandNorm)) {
      score += 4;
    }

    if (item.catalogId) {
      score += 1;
    }

    if (
      primaryPrice !== null &&
      primaryPrice > 0 &&
      typeof item.extractedPrice === "number" &&
      Number.isFinite(item.extractedPrice) &&
      item.extractedPrice > 0
    ) {
      const ratio = item.extractedPrice / primaryPrice;
      if (ratio >= MIN_OUTLIER_PRICE_RATIO && ratio <= MAX_OUTLIER_PRICE_RATIO) {
        score += 5;
      } else {
        score -= 10;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }

  return bestItem;
}

function redactStrings(values: string[], limit = 25): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    const trimmed = val.trim();
    if (!trimmed) continue;
    const cleaned = redactPii(trimmed).text.trim();
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= limit) break;
  }
  return out;
}

// SD-03: Real Seller Discovery & Deduplication (Shopping Product API + Google Search)
export async function discoverCompetitorOffers(
  product: ProductIdentity,
  deps?: AcquisitionDeps,
  options?: {
    maxCompetitors?: number;
    signal?: AbortSignal;
    queryOverride?: string;
    excludeUrls?: Iterable<string>;
  },
): Promise<CompetitorDiscoveryResult> {
  const maxCompetitors = options?.maxCompetitors ?? DEFAULT_MAX_COMPETITORS;
  const wiroClient = getWiroClient(deps);
  const normalizedSource = assertSafeExternalUrl(product.sourceUrl).toString();
  const sourceCanonicalKey = canonicalSellerKey(normalizedSource);

  const seenCanonical = new Set<string>([sourceCanonicalKey]);
  if (options?.excludeUrls) {
    for (const u of options.excludeUrls) {
      try {
        seenCanonical.add(canonicalSellerKey(u));
      } catch {
        // ignore invalid exclude URL
      }
    }
  }

  let candidateUrls: string[] = [];
  const directOffers: CompetitorListing[] = [];
  let usedShoppingProductApi = false;

  if (options?.signal?.aborted || maxCompetitors <= 0) {
    return {
      urls: [],
      directOffers,
      usedShoppingProductApi,
    };
  }

  const scrapeClient = resolveOptionalScrapeClient(deps);
  if (scrapeClient) {
    const query = options?.queryOverride ?? buildCompetitorSearchQuery(product);
    const hasShopping = typeof scrapeClient.searchGoogleShopping === "function";
    const hasGoogleSearch = typeof scrapeClient.searchGoogle === "function";

    if (hasShopping || hasGoogleSearch) {
      const shoppingQuery = query.replace(/\s+fiyat$/, "");
      const [shoppingOutcome, searchOutcome] = await Promise.allSettled([
        hasShopping
          ? scrapeClient.searchGoogleShopping!(shoppingQuery, {
              signal: options?.signal,
            })
          : Promise.resolve([]),
        hasGoogleSearch
          ? scrapeClient.searchGoogle!(query, {
              signal: options?.signal,
            })
          : Promise.resolve([]),
      ]);

      const pluginUrls: string[] = [];

      if (shoppingOutcome.status === "fulfilled") {
        const shoppingItems = shoppingOutcome.value;
        for (const item of shoppingItems) {
          pluginUrls.push(unwrapGoogleRedirectUrl(item.url));
        }

        const topCatalogItem = selectTopShoppingCatalogItem(
          shoppingItems,
          product,
        );
        if (
          topCatalogItem &&
          typeof scrapeClient.getGoogleShoppingProduct === "function" &&
          !options?.signal?.aborted
        ) {
          try {
            const shoppingProduct =
              await scrapeClient.getGoogleShoppingProduct({
                productId:
                  topCatalogItem.productId ?? topCatalogItem.catalogId,
                productToken: topCatalogItem.productToken,
                productApiUrl: topCatalogItem.productApiUrl,
                signal: options?.signal,
              });
            usedShoppingProductApi = true;

            const shoppingReviews = redactStrings(
              shoppingProduct.reviews ?? [],
            );

            for (const seller of shoppingProduct.sellers ?? []) {
              if (directOffers.length >= maxCompetitors) break;
              const unwrapped = unwrapGoogleRedirectUrl(seller.url);
              if (!isSafeExternalUrl(unwrapped)) continue;
              const parsed = new URL(unwrapped);
              if (isIgnoredSearchDomain(parsed.hostname)) continue;

              const normalizedUrl = parsed.toString();
              const key = canonicalSellerKey(normalizedUrl);
              if (seenCanonical.has(key)) continue;

              const price = parseNumericPrice(seller.price);
              if (price === null) continue;

              seenCanonical.add(key);
              directOffers.push(
                competitorListingSchema.parse({
                  sourceUrl: normalizedUrl,
                  title:
                    shoppingProduct.title?.trim() ||
                    `${product.name} - ${seller.merchant}`,
                  price,
                  currency: normalizeCurrencyCode(seller.currency, "TRY"),
                  inStock: seller.inStock,
                  variantMatch: true,
                  reviews: directOffers.length === 0 ? shoppingReviews : [],
                  questions: [],
                }),
              );
            }
          } catch {
            // Fall back to regular search URLs if Shopping Product API fails
          }
        }

        // Also extract direct merchant listings from shopping_results[] when item.link is a safe external non-Google URL with valid extractedPrice
        for (const item of shoppingItems) {
          if (directOffers.length >= maxCompetitors) break;
          if (!item.link) continue;
          const unwrappedLink = unwrapGoogleRedirectUrl(item.link);
          if (!isSafeExternalUrl(unwrappedLink)) continue;
          const parsed = new URL(unwrappedLink);
          if (isIgnoredSearchDomain(parsed.hostname)) continue;

          const price =
            typeof item.extractedPrice === "number" &&
            Number.isFinite(item.extractedPrice) &&
            item.extractedPrice > 0
              ? item.extractedPrice
              : null;
          if (price === null) continue;

          const normalizedUrl = parsed.toString();
          const key = canonicalSellerKey(normalizedUrl);
          if (seenCanonical.has(key)) continue;

          seenCanonical.add(key);
          directOffers.push(
            competitorListingSchema.parse({
              sourceUrl: normalizedUrl,
              title:
                item.title?.trim() ||
                (item.merchant
                  ? `${product.name} - ${item.merchant}`
                  : product.name),
              price,
              currency: normalizeCurrencyCode(item.currency, "TRY"),
              inStock: true,
              variantMatch: true,
              reviews: [],
              questions: [],
            }),
          );
        }
      }

      if (searchOutcome.status === "fulfilled") {
        for (const item of searchOutcome.value) {
          pluginUrls.push(unwrapGoogleRedirectUrl(item.url));
        }
      }

      candidateUrls = filterCandidateUrls(pluginUrls, normalizedSource).filter(
        (u) => !seenCanonical.has(canonicalSellerKey(u)),
      );
    }

    if (
      candidateUrls.length === 0 &&
      directOffers.length === 0 &&
      !options?.signal?.aborted
    ) {
      try {
        const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
        const searchResult = await scrapeClient.scrape(searchUrl, {
          signal: options?.signal,
        });
        candidateUrls = extractSearchCandidateUrls(
          searchResult.html,
          normalizedSource,
        ).filter((u) => !seenCanonical.has(canonicalSellerKey(u)));
      } catch {
        candidateUrls = [];
      }
    }

    if (
      candidateUrls.length === 0 &&
      directOffers.length === 0 &&
      !options?.signal?.aborted
    ) {
      try {
        const braveQuery = buildBraveFallbackQuery(product);
        const braveUrl = `https://search.brave.com/search?q=${encodeURIComponent(braveQuery)}`;
        const braveResult = await scrapeClient.scrape(braveUrl, {
          signal: options?.signal,
        });
        candidateUrls = extractSearchCandidateUrls(
          braveResult.html,
          normalizedSource,
        ).filter((u) => !seenCanonical.has(canonicalSellerKey(u)));
      } catch {
        candidateUrls = [];
      }
    }
  }

  if (
    directOffers.length >= maxCompetitors ||
    options?.signal?.aborted ||
    candidateUrls.length === 0
  ) {
    return {
      urls: [],
      directOffers: directOffers.slice(0, maxCompetitors),
      usedShoppingProductApi,
    };
  }

  const remainingNeeded = maxCompetitors - directOffers.length;
  const candidateSet = new Set(candidateUrls);

  const productPayload = JSON.stringify({
    name: product.name,
    brand: product.brand,
    category: product.category,
    sku: product.sku,
    variants: product.variants,
    sourceUrl: product.sourceUrl,
  });

  const prompt = [
    `Select up to ${remainingNeeded} direct competitor e-commerce product listing URLs from the Candidate URLs below selling the same product (include different colors or editions of the same model; exclude category, search, or country-selector pages).`,
    'Return JSON with key: "urls" (string[] of full https:// product page URLs).',
    `Product: ${productPayload}`,
    `Candidate URLs:\n${candidateUrls.map((url) => `- ${url}`).join("\n")}`,
  ].join("\n");

  const response = await wiroClient.generateJson(
    prompt,
    competitorUrlsResponseSchema,
  );

  const seen = new Set<string>(seenCanonical);
  const safeUrls: string[] = [];

  for (const rawUrl of response.urls) {
    if (safeUrls.length >= remainingNeeded) break;
    if (!isSafeExternalUrl(rawUrl)) continue;

    const normalized = new URL(rawUrl).toString();
    if (!candidateSet.has(normalized)) continue;
    const key = canonicalSellerKey(normalized);
    if (seen.has(key)) continue;

    seen.add(key);
    safeUrls.push(normalized);
  }

  if (safeUrls.length === 0) {
    const nonUtility = candidateUrls.filter(
      (u) =>
        !/\/(?:select-country|login|register|cart|checkout|siparislerim|cuzdanim|sepetim|hesabim|favorilerim|gunun-firsati-teklifi)\b/i.test(
          u,
        ),
    );
    const productTokens = [
      ...(product.brand ? [product.brand] : []),
      ...shortenProductNameForSearch(product.name).split(/\s+/),
    ]
      .map((t) => t.toLowerCase().replace(/[^a-z0-9]/g, ""))
      .filter((t) => t.length >= 3);

    const productLike = nonUtility.filter(
      (u) =>
        /(?:-p-\d+|\/dp\/|-pm-|\.html|\/p\/)/i.test(u) ||
        productTokens.some((tok) => u.toLowerCase().includes(tok)),
    );
    const ordered = [
      ...productLike.filter((u) => /(?:-p-\d+|\/dp\/|-pm-|\.html)/i.test(u)),
      ...productLike.filter((u) => !/(?:-p-\d+|\/dp\/|-pm-|\.html)/i.test(u)),
    ];
    return {
      urls: ordered.slice(0, remainingNeeded),
      directOffers,
      usedShoppingProductApi,
    };
  }

  return {
    urls: safeUrls,
    directOffers,
    usedShoppingProductApi,
  };
}

// BE-12: Identify competitor URLs/sources via search-backed discovery + Wiro
export async function identifyCompetitorUrls(
  product: ProductIdentity,
  deps?: AcquisitionDeps,
  options?: { maxCompetitors?: number; signal?: AbortSignal },
): Promise<string[]> {
  const discovery = await discoverCompetitorOffers(product, deps, options);
  const maxCompetitors = options?.maxCompetitors ?? DEFAULT_MAX_COMPETITORS;
  const combined = [
    ...discovery.directOffers.map((offer) => offer.sourceUrl),
    ...discovery.urls,
  ];
  return Array.from(new Set(combined)).slice(0, maxCompetitors);
}

// BE-13: Parallel competitor scraping via Scrape.do (Promise.allSettled + concurrency limit)
export async function scrapeCompetitors(
  urls: string[],
  deps?: AcquisitionDeps,
  options?: {
    concurrency?: number;
    scrapeOptions?: ScrapePageOptions;
    cleanOptions?: Omit<CleanHtmlOptions, "sourceUrl">;
    signal?: AbortSignal;
  },
): Promise<ScrapeCompetitorsResult> {
  const concurrency = Math.max(1, options?.concurrency ?? DEFAULT_CONCURRENCY);
  const scrapeClient = getScrapeClient(deps);
  const effectiveScrapeOptions: ScrapePageOptions = {
    isSufficient: isHtmlDataSufficient,
    ...options?.scrapeOptions,
    signal: options?.scrapeOptions?.signal ?? options?.signal,
  };

  const pages: ScrapedCompetitorPage[] = [];
  const failures: CompetitorScrapeFailure[] = [];

  for (let i = 0; i < urls.length; i += concurrency) {
    const batch = urls.slice(i, i + concurrency);
    const settled = await Promise.allSettled(
      batch.map(async (rawUrl): Promise<ScrapedCompetitorPage> => {
        const safeUrl = assertSafeExternalUrl(rawUrl).toString();
        const scraped = await scrapeClient.scrape(
          safeUrl,
          effectiveScrapeOptions,
        );
        const cleaned = cleanHtml(scraped.html, {
          ...options?.cleanOptions,
          sourceUrl: safeUrl,
        });
        return { url: safeUrl, cleaned, networkJson: scraped.networkJson };
      }),
    );

    settled.forEach((outcome, index) => {
      if (outcome.status === "fulfilled") {
        pages.push(outcome.value);
      } else {
        const reason = outcome.reason;
        failures.push({
          url: batch[index],
          error: reason instanceof Error ? reason.message : String(reason),
        });
      }
    });
  }

  return { pages, failures };
}

// BE-14: Same-product & variant matching via Wiro
export async function matchCompetitorVariant(
  product: ProductIdentity,
  competitorPage: ScrapedCompetitorPage,
  deps?: AcquisitionDeps,
): Promise<VariantMatchResult> {
  const wiroClient = getWiroClient(deps);

  const prompt = [
    "Determine whether the competitor page below lists the same base product model as the target product, and whether the exact variant (size, color, capacity, edition) matches.",
    "Set isSameProduct=false if the competitor page is a different model, a different numeric model/set code, or an accessory, case, cable, spare part, or unrelated bundle.",
    "Set isSameProduct=true only if it is the same base product model; set variantMatch=false if the exact variant (size, color, capacity, edition) differs or cannot be confirmed.",
    'Return JSON with keys: "isSameProduct" (boolean), "variantMatch" (boolean), "reason" (optional string).',
    `Target Product: ${JSON.stringify({
      name: product.name,
      brand: product.brand,
      sku: product.sku,
      variants: product.variants,
      specs: product.specs,
    })}`,
    "",
    `Competitor URL: ${competitorPage.url}`,
    formatCleanedPageForPrompt(competitorPage.cleaned),
  ].join("\n");

  return wiroClient.generateJson(prompt, variantMatchSchema);
}

// BE-15: Structure prices, stock, reviews, and Q&A into CompetitorListing[] validated by Zod
export async function structureCompetitorListing(
  product: ProductIdentity,
  competitorPage: ScrapedCompetitorPage,
  variantMatch: boolean,
  deps?: AcquisitionDeps,
): Promise<CompetitorListing> {
  const wiroClient = getWiroClient(deps);

  const prompt = [
    `Extract structured competitor listing data for "${product.name}" from the cleaned page below.`,
    'Return JSON with keys: "title" (string), "price" (number|null), "currency" (string, e.g. "TRY" or "USD"), "inStock" (boolean), "reviews" (string[]), "questions" (string[]).',
    "",
    `Competitor URL: ${competitorPage.url}`,
    formatCleanedPageForPrompt(competitorPage.cleaned),
  ].join("\n");

  const raw = await wiroClient.generateJson(prompt, rawCompetitorListingSchema);

  return competitorListingSchema.parse({
    ...raw,
    sourceUrl: competitorPage.url,
    variantMatch,
  });
}

// BE-49: Combined single-call competitor matching and structured listing extraction
export async function analyzeCompetitorPage(
  product: ProductIdentity,
  competitorPage: ScrapedCompetitorPage,
  deps?: AcquisitionDeps,
): Promise<AnalyzedCompetitorPage> {
  const wiroClient = getWiroClient(deps);

  const prompt = [
    "Determine whether the competitor page below lists the same base product model as the target product, whether the exact variant (size, color, capacity, edition) matches, and extract structured listing data.",
    "Set isSameProduct=false if the competitor page is a different model, a different numeric model/set code, or an accessory, case, cable, spare part, or unrelated bundle.",
    "Set isSameProduct=true only if it is the same base product model; set variantMatch=false if the exact variant (size, color, capacity, edition) differs or cannot be confirmed.",
    'Return JSON with keys: "isSameProduct" (boolean), "variantMatch" (boolean), "title" (string), "price" (number|null), "currency" (string, e.g. "TRY" or "USD"), "inStock" (boolean), "reviews" (string[]), "questions" (string[]).',
    `Target Product: ${JSON.stringify({
      name: product.name,
      brand: product.brand,
      sku: product.sku,
      variants: product.variants,
      specs: product.specs,
    })}`,
    "",
    `Competitor URL: ${competitorPage.url}`,
    formatCleanedPageForPrompt(competitorPage.cleaned),
  ].join("\n");

  return wiroClient.generateJson(prompt, analyzedCompetitorPageSchema);
}

function mergeCompetitorListingDeterministically(
  product: ProductIdentity,
  page: ScrapedCompetitorPage,
  analyzed: AnalyzedCompetitorPage,
): CompetitorListing {
  const networkExtracted = extractReviewsAndFaqsFromNetworkJson(
    page.networkJson ?? [],
  );
  const structuredPrice = page.cleaned.structuredData?.price;
  const price =
    typeof structuredPrice === "number" && structuredPrice > 0
      ? structuredPrice
      : analyzed.price;
  const currency =
    page.cleaned.structuredData?.currency ?? analyzed.currency ?? "TRY";
  const inStock =
    page.cleaned.structuredData?.inStock ?? analyzed.inStock;

  const reviews = Array.from(
    new Set([
      ...(page.cleaned.extractedReviews ?? []),
      ...networkExtracted.reviews,
      ...analyzed.reviews,
    ]),
  )
    .map((r) => r.trim())
    .filter(Boolean)
    .slice(0, 25);

  const questions = Array.from(
    new Set([
      ...(page.cleaned.extractedQuestions ?? []),
      ...networkExtracted.questions,
      ...analyzed.questions,
    ]),
  )
    .map((q) => q.trim())
    .filter(Boolean)
    .slice(0, 25);

  return competitorListingSchema.parse({
    sourceUrl: page.url,
    title: analyzed.title || page.cleaned.title || product.name,
    price,
    currency,
    inStock,
    variantMatch: analyzed.variantMatch,
    reviews,
    questions,
  });
}

async function scrapeAndAnalyzeCompetitors(
  urls: string[],
  product: ProductIdentity,
  deps: AcquisitionDeps | undefined,
  options: AcquisitionOptions | undefined,
  competitors: CompetitorListing[],
  failedCompetitors: CompetitorScrapeFailure[],
  maxCompetitors: number,
  startTime: number,
): Promise<void> {
  if (
    urls.length === 0 ||
    competitors.length >= maxCompetitors ||
    options?.signal?.aborted
  ) {
    return;
  }

  const maxToScrape = Math.min(
    MAX_COMPETITOR_HTML_SCRAPES,
    maxCompetitors - competitors.length,
  );
  const cappedUrls = urls.slice(0, maxToScrape);

  const concurrency = Math.max(1, options?.concurrency ?? DEFAULT_CONCURRENCY);
  const analyzeConcurrency = Math.min(
    DEFAULT_ANALYZE_CONCURRENCY,
    Math.max(1, options?.concurrency ?? DEFAULT_ANALYZE_CONCURRENCY),
  );

  for (let i = 0; i < cappedUrls.length; i += concurrency) {
    if (competitors.length >= maxCompetitors) break;
    if (options?.signal?.aborted) break;
    if (Date.now() - startTime >= ACQUISITION_DEADLINE_MS) break;

    const batchUrls = cappedUrls.slice(i, i + concurrency);
    const { pages, failures } = await scrapeCompetitors(batchUrls, deps, {
      concurrency,
      scrapeOptions: options?.scrapeOptions,
      cleanOptions: options?.cleanOptions,
      signal: options?.signal,
    });
    failedCompetitors.push(...failures);

    for (let j = 0; j < pages.length; j += analyzeConcurrency) {
      if (competitors.length >= maxCompetitors) break;
      if (options?.signal?.aborted) break;
      if (Date.now() - startTime >= ACQUISITION_DEADLINE_MS) break;

      const analyzeBatch = pages.slice(j, j + analyzeConcurrency);
      const settled = await Promise.allSettled(
        analyzeBatch.map(async (page): Promise<CompetitorListing | null> => {
          const analyzed = await analyzeCompetitorPage(product, page, deps);
          if (!analyzed.isSameProduct) {
            return null;
          }
          return mergeCompetitorListingDeterministically(product, page, analyzed);
        }),
      );

      settled.forEach((outcome, index) => {
        if (competitors.length >= maxCompetitors) return;
        if (outcome.status === "fulfilled") {
          if (outcome.value) {
            competitors.push(outcome.value);
          }
        } else {
          const reason = outcome.reason;
          failedCompetitors.push({
            url: analyzeBatch[index].url,
            error: reason instanceof Error ? reason.message : String(reason),
          });
        }
      });
    }
  }
}

const MIN_OUTLIER_PRICE_RATIO = 0.35;
const MAX_OUTLIER_PRICE_RATIO = 3.0;

/**
 * Filters out competitor listings whose numeric price is an extreme outlier
 * relative to the primary product price (e.g., fake replicas < 0.35x or bundles > 3.0x).
 */
export function filterOutlierCompetitors(
  competitors: CompetitorListing[],
  product: ProductIdentity,
): CompetitorListing[] {
  const primaryPrice = parseNumericPrice(product.specs?.price);
  if (primaryPrice === null || primaryPrice <= 0) {
    return competitors;
  }

  const minPrice = primaryPrice * MIN_OUTLIER_PRICE_RATIO;
  const maxPrice = primaryPrice * MAX_OUTLIER_PRICE_RATIO;

  return competitors.filter((competitor) => {
    if (
      typeof competitor.price !== "number" ||
      !Number.isFinite(competitor.price)
    ) {
      return true;
    }
    return competitor.price >= minPrice && competitor.price <= maxPrice;
  });
}

export async function runAcquisition(
  sourceUrl: string,
  deps?: AcquisitionDeps,
  options?: AcquisitionOptions,
): Promise<AcquisitionResult> {
  const startTime = Date.now();
  const scrapeClient = resolveOptionalScrapeClient(deps);
  const startCredits = scrapeClient?.getSpentCredits?.() ?? 0;
  const maxCompetitors = options?.maxCompetitors ?? DEFAULT_MAX_COMPETITORS;

  const productPage = await fetchProductPage(sourceUrl, deps, {
    scrapeOptions: options?.scrapeOptions,
    cleanOptions: options?.cleanOptions,
    signal: options?.signal,
  });

  const product = await extractProductIdentity(
    productPage.cleaned,
    productPage.url,
    deps,
  );
  options?.onProductIdentified?.(product);

  const discovery = await discoverCompetitorOffers(product, deps, {
    maxCompetitors,
    signal: options?.signal,
  });

  const competitors: CompetitorListing[] = [
    ...discovery.directOffers.slice(0, maxCompetitors),
  ];
  const failedCompetitors: CompetitorScrapeFailure[] = [];

  await scrapeAndAnalyzeCompetitors(
    discovery.urls,
    product,
    deps,
    options,
    competitors,
    failedCompetitors,
    maxCompetitors,
    startTime,
  );

  // SD-14: Adaptive re-discovery if round 1 yields < 2 verified sellers
  if (
    filterOutlierCompetitors(competitors, product).length <
      MIN_VERIFIED_SELLERS &&
    !options?.signal?.aborted &&
    Date.now() - startTime < ACQUISITION_DEADLINE_MS - 4_000
  ) {
    const fallbackQuery = buildSimplifiedFallbackQuery(product);
    if (fallbackQuery) {
      const triedUrls = [
        ...competitors.map((c) => c.sourceUrl),
        ...discovery.urls,
        ...failedCompetitors.map((f) => f.url),
      ];
      const round2 = await discoverCompetitorOffers(product, deps, {
        maxCompetitors,
        signal: options?.signal,
        queryOverride: fallbackQuery,
        excludeUrls: triedUrls,
      });

      for (const offer of round2.directOffers) {
        if (competitors.length >= maxCompetitors) break;
        competitors.push(offer);
      }

      await scrapeAndAnalyzeCompetitors(
        round2.urls,
        product,
        deps,
        options,
        competitors,
        failedCompetitors,
        maxCompetitors,
        startTime,
      );
    }
  }

  const filteredCompetitors = filterOutlierCompetitors(competitors, product);

  const verifiedSourceUrls = Array.from(
    new Set([
      product.sourceUrl,
      ...filteredCompetitors.map((c) => c.sourceUrl),
    ]),
  );
  const hasMinimumSources = verifiedSourceUrls.length >= 2;

  const productNetExtracted = extractReviewsAndFaqsFromNetworkJson(
    productPage.networkJson ?? [],
  );
  const primaryReviews = Array.from(
    new Set<string>([
      ...(productPage.cleaned.extractedReviews ?? []),
      ...productNetExtracted.reviews,
    ]),
  );
  const primaryQuestions = Array.from(
    new Set<string>([
      ...(productPage.cleaned.extractedQuestions ?? []),
      ...productNetExtracted.questions,
    ]),
  );
  const allReviews = new Set<string>([
    ...primaryReviews,
    ...filteredCompetitors.flatMap((c) => c.reviews),
  ]);
  const allQuestions = new Set<string>([
    ...primaryQuestions,
    ...filteredCompetitors.flatMap((c) => c.questions),
  ]);
  const endCredits = scrapeClient?.getSpentCredits?.() ?? 0;

  return {
    product,
    competitors: filteredCompetitors,
    failedCompetitors,
    verifiedSourceUrls,
    hasMinimumSources,
    primaryReviews,
    primaryQuestions,
    acquisitionMetrics: {
      durationMs: Date.now() - startTime,
      totalCredits: Math.max(0, endCredits - startCredits),
      sellerCount: filteredCompetitors.length,
      reviewCount: allReviews.size,
      questionCount: allQuestions.size,
      recoveredFrom404: Boolean(productPage.recoveredFrom404),
      usedAmazonPlugin: Boolean(productPage.usedAmazonPlugin),
      usedShoppingProductApi: discovery.usedShoppingProductApi,
    },
  };
}
