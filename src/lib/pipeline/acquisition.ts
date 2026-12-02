import { z } from "zod";
import {
  createScrapeDoClient,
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
}

export interface AcquisitionResult {
  product: ProductIdentity;
  competitors: CompetitorListing[];
  failedCompetitors: CompetitorScrapeFailure[];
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

function getScrapeClient(deps?: AcquisitionDeps): ScrapeDoClient {
  return deps?.scrapeClient ?? createScrapeDoClient();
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
  },
): Promise<ScrapedPage> {
  const safeUrl = assertSafeExternalUrl(sourceUrl).toString();
  const scrapeClient = getScrapeClient(deps);
  const scraped = await scrapeClient.scrape(safeUrl, options?.scrapeOptions);
  const cleaned = cleanHtml(scraped.html, {
    ...options?.cleanOptions,
    sourceUrl: safeUrl,
  });

  return {
    url: safeUrl,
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

// BE-12: Identify competitor URLs/sources via Wiro
export async function identifyCompetitorUrls(
  product: ProductIdentity,
  deps?: AcquisitionDeps,
  options?: { maxCompetitors?: number },
): Promise<string[]> {
  const maxCompetitors = options?.maxCompetitors ?? DEFAULT_MAX_COMPETITORS;
  const wiroClient = getWiroClient(deps);

  const prompt = [
    "Identify direct competitor e-commerce product listing URLs selling the same product.",
    'Return JSON with key: "urls" (string[] of full https:// product page URLs).',
    `Product: ${JSON.stringify({
      name: product.name,
      brand: product.brand,
      category: product.category,
      sku: product.sku,
      variants: product.variants,
      sourceUrl: product.sourceUrl,
    })}`,
  ].join("\n");

  const response = await wiroClient.generateJson(
    prompt,
    competitorUrlsResponseSchema,
  );

  const normalizedSource = assertSafeExternalUrl(product.sourceUrl).toString();
  const seen = new Set<string>([normalizedSource]);
  const safeUrls: string[] = [];

  for (const rawUrl of response.urls) {
    if (safeUrls.length >= maxCompetitors) break;
    if (!isSafeExternalUrl(rawUrl)) continue;

    const normalized = new URL(rawUrl).toString();
    if (seen.has(normalized)) continue;

    seen.add(normalized);
    safeUrls.push(normalized);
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
  },
): Promise<ScrapeCompetitorsResult> {
  const concurrency = Math.max(1, options?.concurrency ?? DEFAULT_CONCURRENCY);
  const scrapeClient = getScrapeClient(deps);

  const pages: ScrapedCompetitorPage[] = [];
  const failures: CompetitorScrapeFailure[] = [];

  for (let i = 0; i < urls.length; i += concurrency) {
    const batch = urls.slice(i, i + concurrency);
    const settled = await Promise.allSettled(
      batch.map(async (rawUrl): Promise<ScrapedCompetitorPage> => {
        const safeUrl = assertSafeExternalUrl(rawUrl).toString();
        const scraped = await scrapeClient.scrape(
          safeUrl,
          options?.scrapeOptions,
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
    "Determine whether the competitor page below lists the same product as the target product, and whether the variant (size, color, capacity, model) matches.",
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

export async function runAcquisition(
  sourceUrl: string,
  deps?: AcquisitionDeps,
  options?: AcquisitionOptions,
): Promise<AcquisitionResult> {
  const productPage = await fetchProductPage(sourceUrl, deps, {
    scrapeOptions: options?.scrapeOptions,
    cleanOptions: options?.cleanOptions,
  });

  const product = await extractProductIdentity(
    productPage.cleaned,
    productPage.url,
    deps,
  );

  const competitorUrls = await identifyCompetitorUrls(product, deps, {
    maxCompetitors: options?.maxCompetitors,
  });

  const { pages, failures } = await scrapeCompetitors(competitorUrls, deps, {
    concurrency: options?.concurrency,
    scrapeOptions: options?.scrapeOptions,
    cleanOptions: options?.cleanOptions,
  });

  const competitors: CompetitorListing[] = [];
  const failedCompetitors: CompetitorScrapeFailure[] = [...failures];

  for (const page of pages) {
    try {
      const match = await matchCompetitorVariant(product, page, deps);
      if (!match.isSameProduct) {
        continue;
      }

      const listing = await structureCompetitorListing(
        product,
        page,
        match.variantMatch,
        deps,
      );
      competitors.push(listing);
    } catch (err) {
      failedCompetitors.push({
        url: page.url,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return {
    product,
    competitors,
    failedCompetitors,
  };
}
