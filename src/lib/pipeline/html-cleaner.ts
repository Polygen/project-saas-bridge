import { load, type CheerioAPI } from "cheerio";

const DEFAULT_MAX_TEXT_LENGTH = 12_000;
const MAX_IMAGES = 20;
const MAX_EXTRACTED_ITEMS = 25;
const MAX_EXTRACTED_ITEM_LENGTH = 1_000;
const MAX_JSON_WALK_DEPTH = 20;

const STRIP_SELECTOR = [
  "script",
  "style",
  "noscript",
  "nav",
  "footer",
  "svg",
  "iframe",
  "canvas",
  "template",
  '[aria-hidden="true"]',
].join(", ");

const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
const IBAN_PATTERN = /\bTR\d{2}(?:[ -]?\d){20,24}\b/gi;
const CARD_CANDIDATE_PATTERN = /\b(?:\d[ -]?){13,19}\b/g;
const PHONE_PATTERN =
  /(?:\+90[\s.-]?0?5\d{2}[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}|\b05\d{2}[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}\b|\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3}[\s.-]?\d{2,4}(?:[\s.-]?\d{2})?)/g;
const TC_LIKE_ID_PATTERN = /\b[1-9]\d{10}\b/g;

const REVIEW_KEYS = new Set(["reviewbody", "comment", "reviewtext", "yorum"]);
const QUESTION_KEYS = new Set(["question", "questiontext", "soru"]);
const HYDRATION_ASSIGNMENT_PATTERN =
  /(?:window\.)?__(?:NEXT_DATA|INITIAL_STATE|[A-Z0-9_]*STATE)__\s*=\s*/g;

const CURRENCY_MAP: Record<string, string> = {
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

export interface CleanHtmlOptions {
  sourceUrl?: string;
  maxTextLength?: number;
}

export interface StructuredProductData {
  price?: number;
  currency?: string;
  inStock?: boolean;
  sku?: string;
  brand?: string;
  rating?: number;
  reviewCount?: number;
}

export interface DataCompleteness {
  hasTitle: boolean;
  hasPrice: boolean;
  hasImages: boolean;
  hasReviews: boolean;
  hasQuestions: boolean;
}

export interface CleanedPage {
  title: string;
  metaDescription: string;
  headings: string[];
  text: string;
  imageUrls: string[];
  redactedCount: number;
  structuredData?: StructuredProductData;
  extractedReviews?: string[];
  extractedQuestions?: string[];
  dataCompleteness?: DataCompleteness;
}

function passesLuhn(digits: string): boolean {
  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let digit = Number(digits[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

export function redactPii(input: string): { text: string; count: number } {
  let count = 0;

  let text = input.replace(EMAIL_PATTERN, () => {
    count += 1;
    return "[REDACTED_EMAIL]";
  });

  text = text.replace(IBAN_PATTERN, () => {
    count += 1;
    return "[REDACTED_IBAN]";
  });

  text = text.replace(CARD_CANDIDATE_PATTERN, (match) => {
    const digits = match.replace(/\D/g, "");
    if (digits.length >= 13 && digits.length <= 19 && passesLuhn(digits)) {
      count += 1;
      return "[REDACTED_CARD]";
    }
    return match;
  });

  text = text.replace(PHONE_PATTERN, () => {
    count += 1;
    return "[REDACTED_PHONE]";
  });

  text = text.replace(TC_LIKE_ID_PATTERN, () => {
    count += 1;
    return "[REDACTED_ID]";
  });

  return { text, count };
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function resolveProductImageUrl(
  raw: string | undefined,
  baseUrl?: string,
): string | null {
  const trimmed = raw?.trim();
  if (!trimmed || trimmed.startsWith("data:") || trimmed.startsWith("blob:")) {
    return null;
  }

  let resolved: URL;
  try {
    resolved = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
  } catch {
    return null;
  }

  if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
    return null;
  }

  if (/\.svg(\?|$)/i.test(resolved.pathname)) {
    return null;
  }

  return resolved.toString();
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeCurrency(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  return CURRENCY_MAP[trimmed.toUpperCase()] ?? CURRENCY_MAP[trimmed] ?? trimmed.toUpperCase();
}

function parseNumericValue(raw: unknown): number | undefined {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw >= 0 ? raw : undefined;
  }
  if (typeof raw !== "string") return undefined;

  const cleaned = raw.replace(/[^\d.,]/g, "").trim();
  if (!cleaned) return undefined;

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
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function parseAvailability(raw: unknown): boolean | undefined {
  if (typeof raw === "boolean") return raw;
  if (typeof raw !== "string") return undefined;
  const lower = raw.toLowerCase();
  if (lower.includes("instock") || lower.includes("in_stock")) return true;
  if (
    lower.includes("outofstock") ||
    lower.includes("out_of_stock") ||
    lower.includes("soldout") ||
    lower.includes("discontinued")
  ) {
    return false;
  }
  return undefined;
}

function addRedactedUniqueItem(
  target: Set<string>,
  raw: string,
  maxItems = MAX_EXTRACTED_ITEMS,
): number {
  if (target.size >= maxItems) return 0;
  const normalized = normalizeWhitespace(raw);
  if (!normalized) return 0;
  const capped =
    normalized.length > MAX_EXTRACTED_ITEM_LENGTH
      ? normalized.slice(0, MAX_EXTRACTED_ITEM_LENGTH).trimEnd()
      : normalized;
  const { text, count } = redactPii(capped);
  if (text) target.add(text);
  return count;
}

function walkJsonForReviewsAndFaqs(
  node: unknown,
  reviewSet: Set<string>,
  questionSet: Set<string>,
  seen: WeakSet<object>,
  depth = 0,
): number {
  if (depth > MAX_JSON_WALK_DEPTH || node === null || typeof node !== "object") {
    return 0;
  }
  if (seen.has(node)) return 0;
  seen.add(node);

  let redactedCount = 0;

  if (Array.isArray(node)) {
    for (const item of node) {
      if (
        reviewSet.size >= MAX_EXTRACTED_ITEMS &&
        questionSet.size >= MAX_EXTRACTED_ITEMS
      ) {
        break;
      }
      redactedCount += walkJsonForReviewsAndFaqs(
        item,
        reviewSet,
        questionSet,
        seen,
        depth + 1,
      );
    }
    return redactedCount;
  }

  for (const [key, value] of Object.entries(node)) {
    const lowerKey = key.toLowerCase();
    if (typeof value === "string") {
      if (REVIEW_KEYS.has(lowerKey)) {
        redactedCount += addRedactedUniqueItem(reviewSet, value);
      } else if (QUESTION_KEYS.has(lowerKey)) {
        redactedCount += addRedactedUniqueItem(questionSet, value);
      }
    } else if (value !== null && typeof value === "object") {
      redactedCount += walkJsonForReviewsAndFaqs(
        value,
        reviewSet,
        questionSet,
        seen,
        depth + 1,
      );
    }
  }

  return redactedCount;
}

/**
 * Recursively discovers review and FAQ strings from generic network JSON payloads,
 * deduplicates, caps length/count, and applies KVKK PII redaction.
 */
export function extractReviewsAndFaqsFromNetworkJson(payloads: unknown[]): {
  reviews: string[];
  questions: string[];
} {
  const reviewSet = new Set<string>();
  const questionSet = new Set<string>();
  const seen = new WeakSet<object>();

  for (const payload of payloads) {
    walkJsonForReviewsAndFaqs(payload, reviewSet, questionSet, seen);
  }

  return {
    reviews: Array.from(reviewSet),
    questions: Array.from(questionSet),
  };
}

function flattenJsonLdNodes(input: unknown): Record<string, unknown>[] {
  const nodes: Record<string, unknown>[] = [];
  const stack: unknown[] = [input];

  while (stack.length > 0) {
    const current = stack.pop();
    if (Array.isArray(current)) {
      for (let i = current.length - 1; i >= 0; i--) {
        stack.push(current[i]);
      }
    } else if (isPlainObject(current)) {
      if (Array.isArray(current["@graph"])) {
        for (let i = current["@graph"].length - 1; i >= 0; i--) {
          stack.push(current["@graph"][i]);
        }
      }
      nodes.push(current);
    }
  }

  return nodes;
}

function hasSchemaType(node: Record<string, unknown>, targetType: string): boolean {
  const rawType = node["@type"];
  const types = Array.isArray(rawType) ? rawType : [rawType];
  const lowerTarget = targetType.toLowerCase();

  return types.some((t) => {
    if (typeof t !== "string") return false;
    const normalized = t.split(/[/:]/).pop()?.toLowerCase() ?? "";
    return normalized === lowerTarget;
  });
}

function extractImageValues(
  raw: unknown,
  addImage: (url?: string) => void,
): void {
  const items = Array.isArray(raw) ? raw : [raw];
  for (const item of items) {
    if (typeof item === "string") {
      addImage(item);
    } else if (isPlainObject(item)) {
      const url = item.url ?? item.contentUrl;
      if (typeof url === "string") addImage(url);
    }
  }
}

function applyOfferFields(
  offer: unknown,
  target: StructuredProductData,
): void {
  const offers = Array.isArray(offer) ? offer : [offer];
  for (const item of offers) {
    if (!isPlainObject(item)) continue;
    if (target.price === undefined) {
      target.price = parseNumericValue(item.price ?? item.lowPrice);
    }
    if (target.currency === undefined) {
      target.currency = normalizeCurrency(item.priceCurrency);
    }
    if (target.inStock === undefined) {
      target.inStock = parseAvailability(item.availability);
    }
  }
}

function applyRatingFields(
  ratingObj: unknown,
  target: StructuredProductData,
): void {
  if (!isPlainObject(ratingObj)) return;
  if (target.rating === undefined) {
    target.rating = parseNumericValue(ratingObj.ratingValue);
  }
  if (target.reviewCount === undefined) {
    target.reviewCount = parseNumericValue(
      ratingObj.reviewCount ?? ratingObj.ratingCount,
    );
  }
}

function extractJsonLdData(
  $: CheerioAPI,
  addImage: (raw?: string) => void,
): {
  structured: StructuredProductData;
  reviews: Set<string>;
  questions: Set<string>;
  redactedCount: number;
} {
  const structured: StructuredProductData = {};
  const reviews = new Set<string>();
  const questions = new Set<string>();
  let redactedCount = 0;

  $('script[type="application/ld+json"]').each((_idx, el) => {
    const raw = $(el).text().trim();
    if (!raw) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }

    for (const node of flattenJsonLdNodes(parsed)) {
      if (hasSchemaType(node, "Product")) {
        if (structured.sku === undefined && node.sku != null) {
          const sku = String(node.sku).trim();
          if (sku) structured.sku = sku;
        }
        if (structured.brand === undefined) {
          const rawBrand = isPlainObject(node.brand)
            ? node.brand.name
            : node.brand;
          if (typeof rawBrand === "string" && rawBrand.trim()) {
            structured.brand = normalizeWhitespace(rawBrand);
          }
        }
        extractImageValues(node.image, addImage);
        applyOfferFields(node.offers, structured);
        applyRatingFields(node.aggregateRating, structured);

        const embeddedReviews = Array.isArray(node.review)
          ? node.review
          : [node.review];
        for (const rev of embeddedReviews) {
          if (!isPlainObject(rev)) continue;
          const body = rev.reviewBody ?? rev.description;
          if (typeof body === "string") {
            redactedCount += addRedactedUniqueItem(reviews, body);
          }
        }
      } else if (
        hasSchemaType(node, "Offer") ||
        hasSchemaType(node, "AggregateOffer")
      ) {
        applyOfferFields(node, structured);
      } else if (hasSchemaType(node, "AggregateRating")) {
        applyRatingFields(node, structured);
      } else if (hasSchemaType(node, "Review")) {
        const body = node.reviewBody ?? node.description;
        if (typeof body === "string") {
          redactedCount += addRedactedUniqueItem(reviews, body);
        }
      } else if (hasSchemaType(node, "FAQPage")) {
        const entities = Array.isArray(node.mainEntity)
          ? node.mainEntity
          : [node.mainEntity];
        for (const entity of entities) {
          if (!isPlainObject(entity)) continue;
          const qRaw = entity.name ?? entity.text;
          const qText = typeof qRaw === "string" ? normalizeWhitespace(qRaw) : "";
          const ansObj = Array.isArray(entity.acceptedAnswer)
            ? entity.acceptedAnswer[0]
            : entity.acceptedAnswer;
          const aText =
            isPlainObject(ansObj) && typeof ansObj.text === "string"
              ? normalizeWhitespace(ansObj.text)
              : "";

          const combined =
            qText && aText ? `${qText} — ${aText}` : qText || aText;
          if (combined) {
            redactedCount += addRedactedUniqueItem(questions, combined);
          }
        }
      }
    }
  });

  return { structured, reviews, questions, redactedCount };
}

function extractBalancedJsonObject(
  source: string,
  openBraceIndex: number,
): string | null {
  if (source[openBraceIndex] !== "{") return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = openBraceIndex; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      depth += 1;
    } else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        return source.slice(openBraceIndex, i + 1);
      }
    }
  }

  return null;
}

function extractEmbeddedStatePayloads($: CheerioAPI): unknown[] {
  const payloads: unknown[] = [];

  $("script").each((_idx, el) => {
    const node = $(el);
    const type = (node.attr("type") ?? "").toLowerCase();
    if (type === "application/ld+json") return;

    const raw = node.text().trim();
    if (!raw) return;

    const id = node.attr("id") ?? "";
    if (id === "__NEXT_DATA__" || type === "application/json") {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") payloads.push(parsed);
      } catch {
        // Ignore malformed JSON script blocks
      }
      return;
    }

    HYDRATION_ASSIGNMENT_PATTERN.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = HYDRATION_ASSIGNMENT_PATTERN.exec(raw)) !== null) {
      const braceIdx = raw.indexOf("{", match.index + match[0].length);
      if (braceIdx === -1) continue;
      const jsonSlice = extractBalancedJsonObject(raw, braceIdx);
      if (!jsonSlice) continue;
      try {
        const parsed = JSON.parse(jsonSlice);
        if (parsed && typeof parsed === "object") payloads.push(parsed);
      } catch {
        // Ignore non-JSON JS object literals
      }
    }
  });

  return payloads;
}

function walkHydrationPayloads(
  node: unknown,
  structured: StructuredProductData,
  addImage: (raw?: string) => void,
  seen: WeakSet<object>,
  depth = 0,
): void {
  if (depth > MAX_JSON_WALK_DEPTH || node === null || typeof node !== "object") {
    return;
  }
  if (seen.has(node)) return;
  seen.add(node);

  if (Array.isArray(node)) {
    for (const item of node) {
      walkHydrationPayloads(item, structured, addImage, seen, depth + 1);
    }
    return;
  }

  for (const [key, value] of Object.entries(node)) {
    const lowerKey = key.toLowerCase();

    if (
      structured.price === undefined &&
      (lowerKey === "price" ||
        lowerKey === "sellingprice" ||
        lowerKey === "discountedprice" ||
        lowerKey === "currentprice" ||
        lowerKey === "lowprice")
    ) {
      structured.price = parseNumericValue(value);
    } else if (
      structured.currency === undefined &&
      (lowerKey === "currency" ||
        lowerKey === "pricecurrency" ||
        lowerKey === "currencycode")
    ) {
      structured.currency = normalizeCurrency(value);
    } else if (
      structured.inStock === undefined &&
      (lowerKey === "instock" ||
        lowerKey === "isinstock" ||
        lowerKey === "available" ||
        lowerKey === "availability")
    ) {
      structured.inStock = parseAvailability(value);
    } else if (
      lowerKey === "image" ||
      lowerKey === "images" ||
      lowerKey === "imageurl" ||
      lowerKey === "imageurls"
    ) {
      extractImageValues(value, addImage);
    }

    if (value !== null && typeof value === "object") {
      walkHydrationPayloads(value, structured, addImage, seen, depth + 1);
    }
  }
}

function mergeStructuredData(
  primary: StructuredProductData,
  fallback: StructuredProductData,
): StructuredProductData | undefined {
  const merged: StructuredProductData = {};
  const keys: (keyof StructuredProductData)[] = [
    "price",
    "currency",
    "inStock",
    "sku",
    "brand",
    "rating",
    "reviewCount",
  ];

  for (const key of keys) {
    const val = primary[key] ?? fallback[key];
    if (val !== undefined) {
      (merged as Record<string, unknown>)[key] = val;
    }
  }

  return Object.keys(merged).length > 0 ? merged : undefined;
}

export function cleanHtml(
  html: string,
  options: CleanHtmlOptions = {},
): CleanedPage {
  const maxTextLength = options.maxTextLength ?? DEFAULT_MAX_TEXT_LENGTH;
  const $ = load(html);

  const rawTitle = normalizeWhitespace(
    $("title").first().text() ||
      $('meta[property="og:title"]').attr("content") ||
      "",
  );
  const rawMeta = normalizeWhitespace(
    $('meta[name="description"]').attr("content") ||
      $('meta[property="og:description"]').attr("content") ||
      "",
  );

  const imageSet = new Set<string>();
  const addImage = (raw?: string) => {
    if (imageSet.size >= MAX_IMAGES) return;
    const url = resolveProductImageUrl(raw, options.sourceUrl);
    if (url) imageSet.add(url);
  };

  addImage($('meta[property="og:image"]').attr("content"));

  // Preserve JSON-LD & embedded hydration JSON BEFORE stripping <script> tags
  const jsonLd = extractJsonLdData($, addImage);
  const hydrationPayloads = extractEmbeddedStatePayloads($);
  const hydrationStructured: StructuredProductData = {};
  const seenHydration = new WeakSet<object>();
  for (const payload of hydrationPayloads) {
    walkHydrationPayloads(payload, hydrationStructured, addImage, seenHydration);
  }

  const reviewSet = jsonLd.reviews;
  const questionSet = jsonLd.questions;
  const seenReviews = new WeakSet<object>();
  let redactedCount = jsonLd.redactedCount;

  for (const payload of hydrationPayloads) {
    redactedCount += walkJsonForReviewsAndFaqs(
      payload,
      reviewSet,
      questionSet,
      seenReviews,
    );
  }

  $(STRIP_SELECTOR).remove();

  $("img").each((_idx, el) => {
    const node = $(el);
    addImage(
      node.attr("src") || node.attr("data-src") || node.attr("data-original"),
    );
  });

  const rawHeadings: string[] = [];
  $("h1, h2, h3").each((_idx, el) => {
    const heading = normalizeWhitespace($(el).text());
    if (heading) rawHeadings.push(heading);
  });

  const contentRoot = $("main").length > 0 ? $("main") : $("body");
  const rawText = normalizeWhitespace(contentRoot.text());

  const titleRes = redactPii(rawTitle);
  redactedCount += titleRes.count;

  const metaRes = redactPii(rawMeta);
  redactedCount += metaRes.count;

  const headings = rawHeadings.map((h) => {
    const res = redactPii(h);
    redactedCount += res.count;
    return res.text;
  });

  const textRes = redactPii(rawText);
  redactedCount += textRes.count;

  const truncatedText =
    textRes.text.length > maxTextLength
      ? textRes.text.slice(0, maxTextLength).trimEnd()
      : textRes.text;

  const structuredData = mergeStructuredData(
    jsonLd.structured,
    hydrationStructured,
  );
  const extractedReviews = Array.from(reviewSet);
  const extractedQuestions = Array.from(questionSet);
  const imageUrls = Array.from(imageSet);

  const dataCompleteness: DataCompleteness = {
    hasTitle: titleRes.text.length > 0,
    hasPrice:
      typeof structuredData?.price === "number" &&
      Number.isFinite(structuredData.price),
    hasImages: imageUrls.length > 0,
    hasReviews: extractedReviews.length > 0,
    hasQuestions: extractedQuestions.length > 0,
  };

  return {
    title: titleRes.text,
    metaDescription: metaRes.text,
    headings,
    text: truncatedText,
    imageUrls,
    redactedCount,
    ...(structuredData ? { structuredData } : {}),
    ...(extractedReviews.length > 0 ? { extractedReviews } : {}),
    ...(extractedQuestions.length > 0 ? { extractedQuestions } : {}),
    dataCompleteness,
  };
}
