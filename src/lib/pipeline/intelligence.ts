import { z } from "zod";
import {
  generatedCopySchema,
  insightItemSchema,
  pricingAnalysisSchema,
} from "@/lib/schemas/sales-kit";
import type {
  CompetitorListing,
  GeneratedCopy,
  InsightItem,
  PricingAnalysis,
  ProductIdentity,
} from "@/types/sales-kit";

/**
 * Decoupled JSON generation interface for Wiro or any compatible LLM runner.
 */
export interface WiroJsonRunner {
  generateJson<T>(prompt: string, schema: z.ZodType<T>): Promise<T>;
}

const insightListSchema = z.array(insightItemSchema);

function pickPrimaryCurrency(listings: CompetitorListing[]): string {
  const counts = new Map<string, number>();
  for (const item of listings) {
    const code = item.currency.trim();
    if (!code) continue;
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }

  let best = "TRY";
  let bestCount = 0;
  for (const [code, count] of counts) {
    if (count > bestCount) {
      best = code;
      bestCount = count;
    }
  }
  return best;
}

function classifyMarketPosition(
  minPrice: number,
  maxPrice: number,
  medianPrice: number,
): "budget" | "mid-market" | "premium" {
  if (maxPrice <= minPrice) return "mid-market";
  const ratio = (medianPrice - minPrice) / (maxPrice - minPrice);
  if (ratio < 0.33) return "budget";
  if (ratio > 0.67) return "premium";
  return "mid-market";
}

/**
 * Computes deterministic pricing statistics and market positioning from competitor listings.
 */
export function calculatePricingAnalysis(
  competitors: CompetitorListing[],
): PricingAnalysis {
  const priced = competitors.filter(
    (c): c is CompetitorListing & { price: number } =>
      typeof c.price === "number" && Number.isFinite(c.price) && c.price >= 0,
  );

  if (priced.length === 0) {
    return pricingAnalysisSchema.parse({
      minPrice: 0,
      maxPrice: 0,
      medianPrice: 0,
      currency: pickPrimaryCurrency(competitors),
      marketPosition: "unknown",
      sourceUrls: [],
    });
  }

  const sorted = priced.map((c) => c.price).sort((a, b) => a - b);
  const minPrice = sorted[0];
  const maxPrice = sorted[sorted.length - 1];
  const mid = Math.floor(sorted.length / 2);
  const medianPrice =
    sorted.length % 2 === 1
      ? sorted[mid]
      : (sorted[mid - 1] + sorted[mid]) / 2;

  return pricingAnalysisSchema.parse({
    minPrice,
    maxPrice,
    medianPrice,
    currency: pickPrimaryCurrency(priced),
    marketPosition: classifyMarketPosition(minPrice, maxPrice, medianPrice),
    sourceUrls: Array.from(new Set(priced.map((c) => c.sourceUrl))),
  });
}

type InsightKind = "praise" | "complaint" | "faq";

const INSIGHT_INSTRUCTIONS: Record<InsightKind, string> = {
  praise:
    'Extract recurring customer praises/strengths from the competitor reviews. Set category to "praise".',
  complaint:
    'Extract recurring customer complaints/pain points from the competitor reviews. Set category to "complaint".',
  faq: 'Extract the most frequent customer questions from the competitor Q&A entries. Set category to "faq".',
};

async function extractInsights(
  kind: InsightKind,
  competitors: CompetitorListing[],
  wiro: WiroJsonRunner,
  product?: ProductIdentity,
): Promise<InsightItem[]> {
  const field = kind === "faq" ? "questions" : "reviews";
  const sources = competitors
    .map((c) => ({
      sourceUrl: c.sourceUrl,
      items: c[field],
    }))
    .filter((entry) => entry.items.length > 0);

  if (sources.length === 0) {
    return [];
  }

  const productContext = product
    ? `Product: ${product.name}${product.brand ? ` (${product.brand})` : ""}`
    : "Product: Unspecified";

  const prompt = [
    INSIGHT_INSTRUCTIONS[kind],
    "Only cite sourceUrls present in the input data. Return a JSON array of { text, category, count, sourceUrls }.",
    productContext,
    `Competitor ${field}: ${JSON.stringify(sources)}`,
  ].join("\n\n");

  const raw = await wiro.generateJson(prompt, insightListSchema);
  return insightListSchema.parse(raw);
}

/**
 * Analyzes customer praises from competitor reviews via Wiro.
 */
export async function analyzePraises(
  competitors: CompetitorListing[],
  wiro: WiroJsonRunner,
  product?: ProductIdentity,
): Promise<InsightItem[]> {
  return extractInsights("praise", competitors, wiro, product);
}

/**
 * Analyzes customer complaints from competitor reviews via Wiro.
 */
export async function analyzeComplaints(
  competitors: CompetitorListing[],
  wiro: WiroJsonRunner,
  product?: ProductIdentity,
): Promise<InsightItem[]> {
  return extractInsights("complaint", competitors, wiro, product);
}

/**
 * Extracts frequent customer questions from competitor Q&A via Wiro.
 */
export async function extractFaqs(
  competitors: CompetitorListing[],
  wiro: WiroJsonRunner,
  product?: ProductIdentity,
): Promise<InsightItem[]> {
  return extractInsights("faq", competitors, wiro, product);
}

function filterValidSourceUrls(
  urls: string[],
  validUrls: Set<string>,
  fallbackUrls: string[],
): string[] {
  const valid = Array.from(new Set(urls.filter((url) => validUrls.has(url))));
  return valid.length > 0 ? valid : fallbackUrls;
}

/**
 * Filters out hallucinated URLs and ensures every insight links to valid competitor sourceUrls.
 */
export function groundInsightsWithSources(
  insights: InsightItem[],
  competitors: CompetitorListing[],
): InsightItem[] {
  const validList = Array.from(new Set(competitors.map((c) => c.sourceUrl)));
  const validSet = new Set(validList);

  return insights.map((insight) =>
    insightItemSchema.parse({
      ...insight,
      sourceUrls: filterValidSourceUrls(insight.sourceUrls, validSet, validList),
    }),
  );
}

export interface GenerateSalesCopyInput {
  product: ProductIdentity;
  pricing: PricingAnalysis;
  praises: InsightItem[];
  complaints: InsightItem[];
  faqs: InsightItem[];
  wiro: WiroJsonRunner;
}

/**
 * Generates conversion-focused salesTitle, description, and faqAnswers via Wiro.
 */
export async function generateSalesCopy({
  product,
  pricing,
  praises,
  complaints,
  faqs,
  wiro,
}: GenerateSalesCopyInput): Promise<GeneratedCopy> {
  const prompt = [
    "Generate high-converting e-commerce sales copy as JSON matching { salesTitle, description, faqAnswers: [{ question, answer, sourceUrls }] }.",
    "Address customer praises, proactively resolve complaints, and answer the extracted FAQs using only provided sourceUrls.",
    `Product: ${JSON.stringify(product)}`,
    `Pricing: ${JSON.stringify(pricing)}`,
    `Praises: ${JSON.stringify(praises)}`,
    `Complaints: ${JSON.stringify(complaints)}`,
    `FAQs: ${JSON.stringify(faqs)}`,
  ].join("\n\n");

  const raw = await wiro.generateJson(prompt, generatedCopySchema);
  return generatedCopySchema.parse(raw);
}

export interface RunIntelligencePipelineInput {
  product: ProductIdentity;
  competitors: CompetitorListing[];
  wiro: WiroJsonRunner;
}

export interface IntelligencePipelineResult {
  pricing: PricingAnalysis;
  insights: InsightItem[];
  copy: GeneratedCopy;
}

/**
 * Orchestrates pricing analysis, parallel insight extraction, source grounding, and sales copy generation.
 */
export async function runIntelligencePipeline({
  product,
  competitors,
  wiro,
}: RunIntelligencePipelineInput): Promise<IntelligencePipelineResult> {
  const pricing = calculatePricingAnalysis(competitors);

  const [rawPraises, rawComplaints, rawFaqs] = await Promise.all([
    analyzePraises(competitors, wiro, product),
    analyzeComplaints(competitors, wiro, product),
    extractFaqs(competitors, wiro, product),
  ]);

  const praises = groundInsightsWithSources(rawPraises, competitors);
  const complaints = groundInsightsWithSources(rawComplaints, competitors);
  const faqs = groundInsightsWithSources(rawFaqs, competitors);
  const insights = [...praises, ...complaints, ...faqs];

  const rawCopy = await generateSalesCopy({
    product,
    pricing,
    praises,
    complaints,
    faqs,
    wiro,
  });

  const validList = Array.from(new Set(competitors.map((c) => c.sourceUrl)));
  const validSet = new Set(validList);
  const copy = generatedCopySchema.parse({
    ...rawCopy,
    faqAnswers: rawCopy.faqAnswers.map((faq) => ({
      ...faq,
      sourceUrls: filterValidSourceUrls(faq.sourceUrls, validSet, validList),
    })),
  });

  return { pricing, insights, copy };
}
