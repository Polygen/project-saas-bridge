import { z } from "zod";
import { WIRO_WORKFLOWS } from "@/lib/clients/wiro";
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
  runWorkflow?: (
    slug: string,
    inputs: Record<string, unknown>,
    options?: { timeoutMs?: number; signal?: AbortSignal },
  ) => Promise<Record<string, unknown>>;
}

const localInsightItemSchema = insightItemSchema.extend({
  evidence: z.array(z.string().trim().min(1)).optional(),
});

const insightListSchema = z.array(localInsightItemSchema);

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
      marketPosition: "insufficient_data",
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
    'For each insight, include short verbatim "evidence" quotes (string[]) copied directly from the input entries.',
    "Only cite sourceUrls from the input entries that actually contain supporting reviews/questions for that insight. Return a JSON array of { text, category, count, sourceUrls, evidence }.",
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

function getEligibleSourceUrls(
  category: string,
  competitors: CompetitorListing[],
): Set<string> {
  if (category === "faq") {
    return new Set(
      competitors.filter((c) => c.questions.length > 0).map((c) => c.sourceUrl),
    );
  }
  if (category === "praise" || category === "complaint") {
    return new Set(
      competitors.filter((c) => c.reviews.length > 0).map((c) => c.sourceUrl),
    );
  }
  return new Set(competitors.map((c) => c.sourceUrl));
}

function normalizeKnownSourceUrl(
  url: string,
  eligible: Set<string>,
): string {
  if (eligible.has(url)) return url;
  if (url.startsWith("s://")) {
    const httpsCandidate = `https://${url.slice(4)}`;
    if (eligible.has(httpsCandidate)) return httpsCandidate;
    const httpCandidate = `http://${url.slice(4)}`;
    if (eligible.has(httpCandidate)) return httpCandidate;
  }
  return url;
}

/**
 * Filters out hallucinated URLs and drops any insight with zero valid eligible sourceUrls.
 */
export function groundInsightsWithSources(
  insights: InsightItem[],
  competitors: CompetitorListing[],
): InsightItem[] {
  const grounded: InsightItem[] = [];

  for (const insight of insights) {
    const eligible = getEligibleSourceUrls(insight.category, competitors);
    const validUrls = Array.from(
      new Set(
        insight.sourceUrls
          .map((url) => normalizeKnownSourceUrl(url, eligible))
          .filter((url) => eligible.has(url)),
      ),
    );

    if (validUrls.length === 0) {
      continue;
    }

    grounded.push(
      localInsightItemSchema.parse({
        ...insight,
        sourceUrls: validUrls,
      }),
    );
  }

  return grounded;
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
    "Strictly ONLY state facts present in Product, Pricing, Praises, Complaints, and FAQs below. Never invent specs, warranty, price, or reviews.",
    faqs.length === 0
      ? "FAQs is empty, so you MUST return faqAnswers: []."
      : "Address customer praises, proactively resolve complaints, and answer the extracted FAQs using only provided sourceUrls.",
    `Product: ${JSON.stringify(product)}`,
    `Pricing: ${JSON.stringify(pricing)}`,
    `Praises: ${JSON.stringify(praises)}`,
    `Complaints: ${JSON.stringify(complaints)}`,
    `FAQs: ${JSON.stringify(faqs)}`,
  ].join("\n\n");

  const raw = await wiro.generateJson(prompt, generatedCopySchema);
  return generatedCopySchema.parse({
    ...raw,
    faqAnswers: faqs.length === 0 ? [] : raw.faqAnswers,
  });
}

export interface RunIntelligencePipelineInput {
  product: ProductIdentity;
  competitors: CompetitorListing[];
  wiro: WiroJsonRunner;
}

export interface DataQuality {
  verifiedSourceCount: number;
  hasMinimumSources: boolean;
  hasPricing: boolean;
  hasReviews: boolean;
  hasQuestions: boolean;
}

export interface IntelligencePipelineResult {
  pricing: PricingAnalysis;
  insights: InsightItem[];
  copy: GeneratedCopy;
  dataQuality: DataQuality;
}

function parseJsonValue(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return JSON.parse(fenced ? fenced[1].trim() : trimmed);
}

function normalizeInsightArray(raw: unknown): unknown {
  if (!Array.isArray(raw)) return raw;
  return raw.map((item) => {
    if (!item || typeof item !== "object") return item;
    const record = item as Record<string, unknown>;
    if (typeof record.evidence === "string") {
      const trimmed = record.evidence.trim();
      return {
        ...record,
        evidence: trimmed ? [trimmed] : undefined,
      };
    }
    return record;
  });
}

async function tryRunSalesWorkflow(params: {
  product: ProductIdentity;
  pricing: PricingAnalysis;
  competitors: CompetitorListing[];
  dataQuality: DataQuality;
  wiro: WiroJsonRunner;
}): Promise<{
  rawPraises: InsightItem[];
  rawComplaints: InsightItem[];
  rawFaqs: InsightItem[];
  rawCopy: GeneratedCopy;
} | null> {
  if (!params.wiro.runWorkflow) return null;

  const reviewsPayload = params.competitors
    .map((c) => ({ sourceUrl: c.sourceUrl, items: c.reviews }))
    .filter((entry) => entry.items.length > 0);
  const questionsPayload = params.competitors
    .map((c) => ({ sourceUrl: c.sourceUrl, items: c.questions }))
    .filter((entry) => entry.items.length > 0);

  try {
    const outputs = await params.wiro.runWorkflow(WIRO_WORKFLOWS.sales, {
      product_json: JSON.stringify(params.product),
      pricing_json: JSON.stringify(params.pricing),
      reviews_json: JSON.stringify(reviewsPayload),
      questions_json: JSON.stringify(questionsPayload),
    });

    const rawPraises = params.dataQuality.hasReviews
      ? insightListSchema.parse(
          normalizeInsightArray(parseJsonValue(outputs.praises ?? [])),
        )
      : [];
    const rawComplaints = params.dataQuality.hasReviews
      ? insightListSchema.parse(
          normalizeInsightArray(parseJsonValue(outputs.complaints ?? [])),
        )
      : [];
    const rawFaqs = params.dataQuality.hasQuestions
      ? insightListSchema.parse(
          normalizeInsightArray(parseJsonValue(outputs.faqs ?? [])),
        )
      : [];
    const rawCopy = generatedCopySchema.parse(parseJsonValue(outputs.copy));

    return { rawPraises, rawComplaints, rawFaqs, rawCopy };
  } catch {
    return null;
  }
}

/**
 * Orchestrates pricing analysis, parallel insight extraction, source grounding, and sales copy generation.
 */
export async function runIntelligencePipeline({
  product,
  competitors,
  wiro,
}: RunIntelligencePipelineInput): Promise<IntelligencePipelineResult> {
  const verifiedSourceCount = new Set([
    product.sourceUrl,
    ...competitors.map((c) => c.sourceUrl),
  ]).size;
  const pricedCount = competitors.filter(
    (c) => typeof c.price === "number" && Number.isFinite(c.price) && c.price >= 0,
  ).length;
  const reviewCount = competitors.reduce(
    (sum, c) => sum + c.reviews.length,
    0,
  );
  const questionCount = competitors.reduce(
    (sum, c) => sum + c.questions.length,
    0,
  );

  const dataQuality: DataQuality = {
    verifiedSourceCount,
    hasMinimumSources: verifiedSourceCount >= 2,
    hasPricing: pricedCount > 0,
    hasReviews: reviewCount > 0,
    hasQuestions: questionCount > 0,
  };

  const pricing = calculatePricingAnalysis(competitors);

  const workflowResult =
    wiro.runWorkflow && (dataQuality.hasReviews || dataQuality.hasQuestions)
      ? await tryRunSalesWorkflow({
          product,
          pricing,
          competitors,
          dataQuality,
          wiro,
        })
      : null;

  let praises: InsightItem[];
  let complaints: InsightItem[];
  let faqs: InsightItem[];
  let rawCopy: GeneratedCopy;

  if (workflowResult) {
    praises = groundInsightsWithSources(workflowResult.rawPraises, competitors);
    complaints = groundInsightsWithSources(
      workflowResult.rawComplaints,
      competitors,
    );
    faqs = groundInsightsWithSources(workflowResult.rawFaqs, competitors);
    rawCopy = workflowResult.rawCopy;
  } else {
    const [rawPraises, rawComplaints, rawFaqs] = await Promise.all([
      dataQuality.hasReviews
        ? analyzePraises(competitors, wiro, product)
        : Promise.resolve([]),
      dataQuality.hasReviews
        ? analyzeComplaints(competitors, wiro, product)
        : Promise.resolve([]),
      dataQuality.hasQuestions
        ? extractFaqs(competitors, wiro, product)
        : Promise.resolve([]),
    ]);

    praises = groundInsightsWithSources(rawPraises, competitors);
    complaints = groundInsightsWithSources(rawComplaints, competitors);
    faqs = groundInsightsWithSources(rawFaqs, competitors);

    rawCopy = await generateSalesCopy({
      product,
      pricing,
      praises,
      complaints,
      faqs,
      wiro,
    });
  }

  const insights = [...praises, ...complaints, ...faqs];

  const validFaqSources = getEligibleSourceUrls("faq", competitors);
  const groundedFaqAnswers =
    faqs.length === 0
      ? []
      : rawCopy.faqAnswers.flatMap((faq) => {
          const validUrls = Array.from(
            new Set(
              faq.sourceUrls
                .map((url) => normalizeKnownSourceUrl(url, validFaqSources))
                .filter((url) => validFaqSources.has(url)),
            ),
          );
          return validUrls.length > 0 ? [{ ...faq, sourceUrls: validUrls }] : [];
        });

  const copy = generatedCopySchema.parse({
    ...rawCopy,
    faqAnswers: groundedFaqAnswers,
  });

  return { pricing, insights, copy, dataQuality };
}
