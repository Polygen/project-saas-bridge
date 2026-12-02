import { z } from "zod";
import {
  createScrapeDoClient,
  isHtmlDataSufficient,
  ScrapeDoError,
  type ScrapeDoClient,
  type ScrapePageOptions,
} from "@/lib/clients/scrape-do";
import { createWiroClient, type WiroClient } from "@/lib/clients/wiro";
import {
  cleanHtml,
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
}

export interface ScrapedCompetitorPage {
  url: string;
  cleaned: CleanedPage;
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

export interface AcquisitionResult {
  product: ProductIdentity;
  competitors: CompetitorListing[];
  failedCompetitors: CompetitorScrapeFailure[];
  verifiedSourceUrls: string[];
  hasMinimumSources: boolean;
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
  return words.slice(0, 6).join(" ");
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
    .filter((s) => !/^\d+$/.test(s));

  return segments
    .join(" ")
    .replace(/[-_]+/g, " ")
    .replace(/\b(?:p|pm|r)\s+\d+\b/gi, " ")
    .replace(/\b\d{6,}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, "");
}

async function recoverCanonicalUrlOn404(
  safeUrl: string,
  scrapeClient: ScrapeDoClient,
  signal?: AbortSignal,
): Promise<string | null> {
  if (typeof scrapeClient.searchGoogle !== "function") return null;

  const parsed = new URL(safeUrl);
  const slugTokens = extractSlugTokensFromPathname(parsed.pathname);
  if (!slugTokens) return null;

  try {
    const query = `${slugTokens} site:${parsed.hostname}`;
    const results = await scrapeClient.searchGoogle(query, { signal });
    const targetHost = normalizeHost(parsed.hostname);

    for (const result of results) {
      if (!isSafeExternalUrl(result.url)) continue;
      const candidate = new URL(result.url);
      if (normalizeHost(candidate.hostname) !== targetHost) continue;
      const normalized = candidate.toString();
      if (normalized === safeUrl) continue;
      return normalized;
    }
  } catch {
    return null;
  }

  return null;
}

function getWiroClient(deps?: AcquisitionDeps): WiroClient {
  return deps?.wiroClient ?? createWiroClient();
}

function formatCleanedPageForPrompt(cleaned: CleanedPage): string {
  return [
    `Title: ${cleaned.title}`,
    `Meta: ${cleaned.metaDescription}`,
    `Headings: ${cleaned.headings.join(" | ")}`,
    `Images: ${cleaned.imageUrls.slice(0, 10).join(", ")}`,
    `Content:\n${cleaned.text}`,
  ].join("\n");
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
  const effectiveScrapeOptions: ScrapePageOptions = {
    isSufficient: isHtmlDataSufficient,
    ...options?.scrapeOptions,
    signal: options?.scrapeOptions?.signal ?? options?.signal,
  };

  let targetUrl = safeUrl;
  let scraped;
  try {
    scraped = await scrapeClient.scrape(safeUrl, effectiveScrapeOptions);
  } catch (err) {
    const isNotFound =
      err instanceof ScrapeDoError &&
      err.code === "HTTP_ERROR" &&
      err.status === 404;
    if (!isNotFound) {
      throw err;
    }

    const canonicalUrl = await recoverCanonicalUrlOn404(
      safeUrl,
      scrapeClient,
      effectiveScrapeOptions.signal,
    );
    if (!canonicalUrl) {
      throw err;
    }

    targetUrl = canonicalUrl;
    scraped = await scrapeClient.scrape(canonicalUrl, effectiveScrapeOptions);
  }

  const cleaned = cleanHtml(scraped.html, {
    ...options?.cleanOptions,
    sourceUrl: targetUrl,
  });

  return {
    url: targetUrl,
    html: scraped.html,
    cleaned,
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

  return productIdentitySchema.parse({
    ...extracted,
    imageUrls: mergedImages,
    sourceUrl: safeUrl,
  });
}

// BE-12: Identify competitor URLs/sources via search-backed discovery + Wiro
export async function identifyCompetitorUrls(
  product: ProductIdentity,
  deps?: AcquisitionDeps,
  options?: { maxCompetitors?: number; signal?: AbortSignal },
): Promise<string[]> {
  const maxCompetitors = options?.maxCompetitors ?? DEFAULT_MAX_COMPETITORS;
  const wiroClient = getWiroClient(deps);
  const normalizedSource = assertSafeExternalUrl(product.sourceUrl).toString();

  let candidateUrls: string[] = [];
  const scrapeClient = resolveOptionalScrapeClient(deps);
  if (scrapeClient) {
    const query = buildCompetitorSearchQuery(product);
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
        for (const item of shoppingOutcome.value) {
          pluginUrls.push(item.url);
        }
      }
      if (searchOutcome.status === "fulfilled") {
        for (const item of searchOutcome.value) {
          pluginUrls.push(item.url);
        }
      }
      candidateUrls = filterCandidateUrls(pluginUrls, normalizedSource);
    }

    if (candidateUrls.length === 0) {
      try {
        const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
        const searchResult = await scrapeClient.scrape(searchUrl, {
          signal: options?.signal,
        });
        candidateUrls = extractSearchCandidateUrls(
          searchResult.html,
          normalizedSource,
        );
      } catch {
        candidateUrls = [];
      }
    }

    if (candidateUrls.length === 0) {
      try {
        const braveQuery = buildBraveFallbackQuery(product);
        const braveUrl = `https://search.brave.com/search?q=${encodeURIComponent(braveQuery)}`;
        const braveResult = await scrapeClient.scrape(braveUrl, {
          signal: options?.signal,
        });
        candidateUrls = extractSearchCandidateUrls(
          braveResult.html,
          normalizedSource,
        );
      } catch {
        candidateUrls = [];
      }
    }
  }

  if (candidateUrls.length === 0) {
    return [];
  }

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
    `Select up to ${maxCompetitors} direct competitor e-commerce product listing URLs from the Candidate URLs below selling the same product (include different colors or editions of the same model; exclude category, search, or country-selector pages).`,
    'Return JSON with key: "urls" (string[] of full https:// product page URLs).',
    `Product: ${productPayload}`,
    `Candidate URLs:\n${candidateUrls.map((url) => `- ${url}`).join("\n")}`,
  ].join("\n");

  const response = await wiroClient.generateJson(
    prompt,
    competitorUrlsResponseSchema,
  );

  const seen = new Set<string>([normalizedSource]);
  const safeUrls: string[] = [];

  for (const rawUrl of response.urls) {
    if (safeUrls.length >= maxCompetitors) break;
    if (!isSafeExternalUrl(rawUrl)) continue;

    const normalized = new URL(rawUrl).toString();
    if (!candidateSet.has(normalized)) continue;
    if (seen.has(normalized)) continue;

    seen.add(normalized);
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
    return ordered.slice(0, maxCompetitors);
  }

  return safeUrls;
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
        return { url: safeUrl, cleaned };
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
    "Set isSameProduct=true if it is the same product model even when color or edition differs; set variantMatch=false in that case.",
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
    "Set isSameProduct=true if it is the same product model even when color or edition differs; set variantMatch=false in that case.",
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

export async function runAcquisition(
  sourceUrl: string,
  deps?: AcquisitionDeps,
  options?: AcquisitionOptions,
): Promise<AcquisitionResult> {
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

  const competitorUrls = await identifyCompetitorUrls(product, deps, {
    maxCompetitors: options?.maxCompetitors,
    signal: options?.signal,
  });

  const { pages, failures } = await scrapeCompetitors(competitorUrls, deps, {
    concurrency: options?.concurrency,
    scrapeOptions: options?.scrapeOptions,
    cleanOptions: options?.cleanOptions,
    signal: options?.signal,
  });

  const competitors: CompetitorListing[] = [];
  const failedCompetitors: CompetitorScrapeFailure[] = [...failures];
  const analyzeConcurrency = Math.min(
    DEFAULT_ANALYZE_CONCURRENCY,
    Math.max(1, options?.concurrency ?? DEFAULT_ANALYZE_CONCURRENCY),
  );

  for (let i = 0; i < pages.length; i += analyzeConcurrency) {
    const batch = pages.slice(i, i + analyzeConcurrency);
    const settled = await Promise.allSettled(
      batch.map(async (page): Promise<CompetitorListing | null> => {
        const analyzed = await analyzeCompetitorPage(product, page, deps);
        if (!analyzed.isSameProduct) {
          return null;
        }
        return competitorListingSchema.parse({
          sourceUrl: page.url,
          title: analyzed.title || page.cleaned.title || product.name,
          price: analyzed.price,
          currency: analyzed.currency,
          inStock: analyzed.inStock,
          variantMatch: analyzed.variantMatch,
          reviews: analyzed.reviews,
          questions: analyzed.questions,
        });
      }),
    );

    settled.forEach((outcome, index) => {
      if (outcome.status === "fulfilled") {
        if (outcome.value) {
          competitors.push(outcome.value);
        }
      } else {
        const reason = outcome.reason;
        failedCompetitors.push({
          url: batch[index].url,
          error: reason instanceof Error ? reason.message : String(reason),
        });
      }
    });
  }

  const verifiedSourceUrls = Array.from(
    new Set([product.sourceUrl, ...competitors.map((c) => c.sourceUrl)]),
  );
  const hasMinimumSources = verifiedSourceUrls.length >= 2;

  return {
    product,
    competitors,
    failedCompetitors,
    verifiedSourceUrls,
    hasMinimumSources,
  };
}
