import * as cheerio from "cheerio";
import { sanitizeKvkkText } from "@/lib/kvkk";

export interface ScrapedPage {
  url: string;
  siteName: string;
  title: string;
  description: string;
  images: string[];
  jsonLd: string[];
  cleanText: string;
  fetchedAt: string;
}

const KNOWN_SITES: Array<[RegExp, string]> = [
  [/trendyol\.com/i, "Trendyol"],
  [/hepsiburada\.com/i, "Hepsiburada"],
  [/amazon\.com\.tr/i, "Amazon TR"],
  [/mediamarkt\.com\.tr/i, "MediaMarkt"],
  [/vatanbilgisayar\.com/i, "Vatan Bilgisayar"],
  [/teknosa\.com/i, "Teknosa"],
  [/n11\.com/i, "n11"],
  [/petlebi\.com/i, "Petlebi"],
  [/ciceksepeti\.com/i, "ÇiçekSepeti"],
  [/pazarama\.com/i, "Pazarama"],
  [/akakce\.com/i, "Akakçe"],
  [/cimri\.com/i, "Cimri"],
  [/idefix\.com/i, "idefix"],
  [/migros\.com\.tr/i, "Migros"],
  [/koctas\.com\.tr/i, "Koçtaş"],
];

export function detectSiteName(urlStr: string): string {
  try {
    const host = new URL(urlStr).hostname.replace(/^www\./i, "");
    for (const [pattern, name] of KNOWN_SITES) {
      if (pattern.test(host)) return name;
    }
    const base = host.split(".")[0] || host;
    return base.charAt(0).toUpperCase() + base.slice(1);
  } catch {
    return "Web Mağazası";
  }
}

export async function scrapeWithScrapeDo(
  targetUrl: string,
  options?: { render?: boolean; timeoutMs?: number }
): Promise<ScrapedPage> {
  const apiKey = process.env.SCRAPE_DO_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "SCRAPE_DO_API_KEY tanımlı değil. Canlı sayfa taraması için .env.local dosyasına ekleyin."
    );
  }

  const render = options?.render ?? true;
  const timeoutMs = options?.timeoutMs ?? 25000;

  const params = new URLSearchParams({
    token: apiKey,
    url: targetUrl,
    super: "true",
    geoCode: "tr",
    ...(render ? { render: "true" } : {}),
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let html = "";
  try {
    const res = await fetch(`https://api.scrape.do/?${params.toString()}`, {
      method: "GET",
      signal: controller.signal,
      headers: {
        Accept: "text/html,application/xhtml+xml",
      },
    });
    if (!res.ok) {
      throw new Error(`Scrape.do HTTP ${res.status} (${detectSiteName(targetUrl)})`);
    }
    html = await res.text();
  } finally {
    clearTimeout(timer);
  }

  const $ = cheerio.load(html);

  const jsonLd: string[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).text().trim();
    if (raw && raw.length < 25000) {
      jsonLd.push(raw);
    }
  });

  const title =
    $('meta[property="og:title"]').attr("content")?.trim() ||
    $("title").text().trim() ||
    $("h1").first().text().trim() ||
    "";

  const description =
    $('meta[property="og:description"]').attr("content")?.trim() ||
    $('meta[name="description"]').attr("content")?.trim() ||
    "";

  const images = new Set<string>();
  const ogImg = $('meta[property="og:image"]').attr("content")?.trim();
  if (ogImg && ogImg.startsWith("http")) images.add(ogImg);

  // Extract JSON-LD images if available
  for (const block of jsonLd) {
    try {
      const parsed = JSON.parse(block) as Record<string, unknown>;
      const imgField = parsed.image;
      if (typeof imgField === "string" && imgField.startsWith("http")) {
        images.add(imgField);
      } else if (Array.isArray(imgField)) {
        for (const item of imgField.slice(0, 3)) {
          if (typeof item === "string" && item.startsWith("http")) {
            images.add(item);
          }
        }
      }
    } catch {
      // ignore invalid JSON-LD
    }
  }

  $("img").each((_, el) => {
    if (images.size >= 8) return;
    const src = $(el).attr("src") || $(el).attr("data-src") || "";
    if (
      src.startsWith("http") &&
      !/logo|icon|sprite|badge|flag|banner|pixel/i.test(src)
    ) {
      images.add(src);
    }
  });

  // Remove noise elements before extracting readable text
  $(
    "script, style, noscript, svg, iframe, header nav, footer, .cookie, #cookie"
  ).remove();

  const rawText = $("body")
    .text()
    .replace(/\s+/g, " ")
    .trim();

  // KVKK sanitize before sending any text to LLM
  const cleanText = sanitizeKvkkText(rawText).slice(0, 14000);

  return {
    url: targetUrl,
    siteName: detectSiteName(targetUrl),
    title: sanitizeKvkkText(title),
    description: sanitizeKvkkText(description),
    images: Array.from(images),
    jsonLd: jsonLd.slice(0, 4),
    cleanText,
    fetchedAt: new Date().toISOString(),
  };
}

/**
 * Verilen ürün adı + varyant sorgusu için Türk e-ticaret sitelerindeki
 * ilgili ürün linklerini keşfeder.
 */
export async function discoverTurkishProductUrls(
  query: string,
  excludeHost?: string
): Promise<string[]> {
  const apiKey = process.env.SCRAPE_DO_API_KEY?.trim();
  if (!apiKey) return [];

  const searchUrl = `https://www.google.com.tr/search?q=${encodeURIComponent(
    `${query} fiyat yorum site:trendyol.com OR site:hepsiburada.com OR site:amazon.com.tr OR site:mediamarkt.com.tr OR site:vatanbilgisayar.com OR site:teknosa.com OR site:petlebi.com`
  )}&hl=tr&gl=tr&num=12`;

  try {
    const params = new URLSearchParams({
      token: apiKey,
      url: searchUrl,
      super: "true",
      geoCode: "tr",
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);
    let html = "";
    try {
      const res = await fetch(`https://api.scrape.do/?${params.toString()}`, {
        signal: controller.signal,
      });
      if (!res.ok) return [];
      html = await res.text();
    } finally {
      clearTimeout(timer);
    }

    const $ = cheerio.load(html);
    const urls: string[] = [];
    const seenHosts = new Set<string>();
    if (excludeHost) seenHosts.add(excludeHost.replace(/^www\./i, "").toLowerCase());

    $("a[href]").each((_, el) => {
      const href = $(el).attr("href") || "";
      let candidate = "";
      if (href.startsWith("/url?q=")) {
        try {
          candidate = decodeURIComponent(href.slice(7).split("&")[0] || "");
        } catch {
          candidate = "";
        }
      } else if (href.startsWith("http")) {
        candidate = href;
      }

      if (!candidate.startsWith("http")) return;
      try {
        const parsed = new URL(candidate);
        const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
        const isKnownEcommerce = KNOWN_SITES.some(([re]) => re.test(host));
        if (!isKnownEcommerce) return;
        if (seenHosts.has(host)) return;
        if (/\/sr\?|\/arama|\/search/i.test(parsed.pathname + parsed.search)) return;

        seenHosts.add(host);
        urls.push(candidate);
      } catch {
        // invalid URL
      }
    });

    return urls.slice(0, 5);
  } catch (err) {
    console.warn("[bakbence:scrape-do] URL discovery warning:", err);
    return [];
  }
}
