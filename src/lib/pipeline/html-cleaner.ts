import { load } from "cheerio";

const DEFAULT_MAX_TEXT_LENGTH = 12_000;
const MAX_IMAGES = 20;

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
const CARD_CANDIDATE_PATTERN = /\b(?:\d[ -]?){13,19}\b/g;
const PHONE_PATTERN =
  /(?:\+90[\s.-]?0?5\d{2}[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}|\b05\d{2}[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}\b|\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3}[\s.-]?\d{2,4}(?:[\s.-]?\d{2})?)/g;
const TC_LIKE_ID_PATTERN = /\b[1-9]\d{10}\b/g;

export interface CleanHtmlOptions {
  sourceUrl?: string;
  maxTextLength?: number;
}

export interface CleanedPage {
  title: string;
  metaDescription: string;
  headings: string[];
  text: string;
  imageUrls: string[];
  redactedCount: number;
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

  $(STRIP_SELECTOR).remove();

  $("img").each((_idx, el) => {
    const node = $(el);
    addImage(node.attr("src") || node.attr("data-src") || node.attr("data-original"));
  });

  const rawHeadings: string[] = [];
  $("h1, h2, h3").each((_idx, el) => {
    const heading = normalizeWhitespace($(el).text());
    if (heading) rawHeadings.push(heading);
  });

  const contentRoot = $("main").length > 0 ? $("main") : $("body");
  const rawText = normalizeWhitespace(contentRoot.text());

  let redactedCount = 0;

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

  return {
    title: titleRes.text,
    metaDescription: metaRes.text,
    headings,
    text: truncatedText,
    imageUrls: Array.from(imageSet),
    redactedCount,
  };
}
