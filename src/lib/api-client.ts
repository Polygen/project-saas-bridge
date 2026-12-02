"use client";

import { createBrowserClient } from "@supabase/ssr";
import { subscribeToSalesKitProgress } from "@/lib/supabase/realtime";
import { DEMO_SAMPLE_KIT_ID, getSampleSalesKit } from "@/lib/sample-kit";
import type {
  PublicSalesKit,
  SalesKit,
  SalesKitPayload,
} from "@/types/sales-kit";
import type {
  MarketListing,
  PipelineStage as FrontendStage,
  PriorityAction,
  SalesKitData,
  SignalItem,
  SourceRef,
  StreamEventPayload,
} from "@/types/frontend-kit";

export interface QuotaResponse {
  used: number;
  limit: number;
  remaining: number;
  bypassed: boolean;
}

export interface AnalyzeResponse {
  jobId: string;
  kitUrl: string;
  quota: QuotaResponse;
}

const DAILY_LIMIT = 10;

export function detectPlatformFromInput(raw: string): string | null {
  const s = raw.toLowerCase();
  if (s.includes("hepsiburada.com")) return "Hepsiburada";
  if (s.includes("trendyol.com")) return "Trendyol";
  if (s.includes("amazon.com.tr")) return "Amazon TR";
  if (s.includes("mediamarkt.com.tr")) return "MediaMarkt";
  if (s.includes("vatanbilgisayar.com")) return "Vatan";
  if (s.includes("teknosa.com")) return "Teknosa";
  if (s.includes("n11.com")) return "n11";
  if (s.includes("petlebi.com")) return "Petlebi";
  if (s.includes("kitapyurdu.com")) return "Kitapyurdu";
  if (s.includes("decathlon.com.tr")) return "Decathlon";
  if (s.includes("ciceksepeti.com")) return "ÇiçekSepeti";
  if (/^https?:\/\/[^/\s]+\.[^/\s]+/i.test(raw.trim())) return "Web Mağazası";
  return null;
}

function siteNameFromUrl(url: string): string {
  const known = detectPlatformFromInput(url);
  if (known && known !== "Web Mağazası") return known;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "Web Mağazası";
  }
}

function mapStage(
  status: SalesKit["status"],
  payload: SalesKitPayload
): FrontendStage {
  if (status === "failed" || payload.stage === "failed") return "failed";
  if (status === "ready" || payload.stage === "ready") return "completed";
  if (payload.stage === "generating_media") return "media";
  if (payload.stage === "analyzing") {
    return payload.insights && payload.insights.length > 0 ? "voice" : "market";
  }
  if (payload.stage === "acquiring") {
    return payload.product ? "market" : "identity";
  }
  return "queued";
}

function isPraiseCategory(category: string): boolean {
  return /praise|olumlu|artı|beğen|positive|strength|güçlü/i.test(category);
}

function isComplaintCategory(category: string): boolean {
  return /complaint|olumsuz|eksi|şikayet|negative|risk|pain|sorun/i.test(
    category
  );
}

function isFaqCategory(category: string): boolean {
  return /faq|soru|question|sss|q&a/i.test(category);
}

/**
 * Maps canonical backend SalesKit / PublicSalesKit into frontend SalesKitData.
 */
export function mapSalesKitToFrontend(
  kit: SalesKit | PublicSalesKit
): SalesKitData {
  const payload = (kit.payload ?? {}) as SalesKitPayload;
  const fetchedAt = kit.updated_at || kit.created_at;
  const primaryUrl = payload.product?.sourceUrl || kit.source_url || "";

  const urlToSource = new Map<string, SourceRef>();
  const registerSource = (
    url: string | undefined | null,
    dataType: SourceRef["dataType"]
  ): string | null => {
    if (!url) return null;
    const existing = urlToSource.get(url);
    if (existing) return existing.id;
    const id = `src-${urlToSource.size + 1}`;
    urlToSource.set(url, {
      id,
      siteName: siteNameFromUrl(url),
      url,
      dataType,
      fetchedAt,
    });
    return id;
  };

  if (primaryUrl) registerSource(primaryUrl, "product");
  for (const url of payload.verifiedSourceUrls ?? []) {
    registerSource(url, "price_stock");
  }
  for (const comp of payload.competitors ?? []) {
    registerSource(comp.sourceUrl, "price_stock");
  }
  for (const url of payload.pricing?.sourceUrls ?? []) {
    registerSource(url, "price_stock");
  }
  for (const ins of payload.insights ?? []) {
    for (const url of ins.sourceUrls ?? []) {
      registerSource(url, "reviews");
    }
  }
  for (const faq of payload.copy?.faqAnswers ?? []) {
    for (const url of faq.sourceUrls ?? []) {
      registerSource(url, "qa");
    }
  }

  const mapUrls = (urls: string[] | undefined, fallbackType: SourceRef["dataType"]): string[] => {
    const ids: string[] = [];
    for (const u of urls ?? []) {
      const id = registerSource(u, fallbackType);
      if (id && !ids.includes(id)) ids.push(id);
    }
    return ids;
  };

  const competitors = payload.competitors ?? [];
  const primaryCompetitor = competitors.find((c) => c.sourceUrl === primaryUrl);
  const rawSpecPrice = Number(
    String(payload.product?.specs?.price ?? "").replace(/[^\d.]/g, "")
  );
  const productSpecPrice =
    Number.isFinite(rawSpecPrice) && rawSpecPrice > 0 ? rawSpecPrice : null;

  const pricedListings: MarketListing[] = competitors
    .filter(
      (c): c is typeof c & { price: number } =>
        typeof c.price === "number" && Number.isFinite(c.price) && c.price > 0
    )
    .map((c) => ({
      siteName: siteNameFromUrl(c.sourceUrl),
      variantMatched:
        payload.product?.variants?.[0] || c.title.slice(0, 42) || "Standart",
      price: c.price,
      currency: "TRY",
      inStock: c.inStock ?? true,
      url: c.sourceUrl,
      isPrimarySource: c.sourceUrl === primaryUrl,
    }));

  if (
    productSpecPrice !== null &&
    primaryUrl &&
    !pricedListings.some((l) => l.isPrimarySource)
  ) {
    pricedListings.unshift({
      siteName: siteNameFromUrl(primaryUrl),
      variantMatched:
        payload.product?.variants?.[0] ||
        payload.product?.name?.slice(0, 42) ||
        "Standart",
      price: productSpecPrice,
      currency: "TRY",
      inStock: payload.product?.specs?.inStock !== "false",
      url: primaryUrl,
      isPrimarySource: true,
    });
  }

  const primaryPrice =
    primaryCompetitor?.price ??
    productSpecPrice ??
    (payload.pricing?.medianPrice && payload.pricing.medianPrice > 0
      ? payload.pricing.medianPrice
      : null);

  const formatPositionLabel = (raw: string | undefined, listingCount: number): string => {
    const norm = (raw ?? "").trim().toLowerCase();
    if (norm === "budget") return "Rekabetçi / Uygun Fiyat";
    if (norm === "mid-market") return "Pazar Ortalaması";
    if (norm === "premium") return "Premium Segment";
    if (!norm || norm === "insufficient_data" || norm === "unknown") {
      return listingCount > 0 ? "Tek Kaynak Fiyatı" : "Fiyat Verisi Bekleniyor";
    }
    return raw!;
  };

  const market =
    pricedListings.length > 0 ||
    (payload.pricing && payload.pricing.medianPrice > 0)
      ? (() => {
          const prices = pricedListings.map((l) => l.price);
          const hasPricingNumbers =
            payload.pricing &&
            payload.pricing.medianPrice > 0 &&
            payload.pricing.maxPrice > 0;
          const minPrice = hasPricingNumbers
            ? Math.min(payload.pricing!.minPrice, ...(prices.length ? prices : [payload.pricing!.minPrice]))
            : prices.length
              ? Math.min(...prices)
              : 0;
          const maxPrice = hasPricingNumbers
            ? Math.max(payload.pricing!.maxPrice, ...(prices.length ? prices : [payload.pricing!.maxPrice]))
            : prices.length
              ? Math.max(...prices)
              : 0;
          const sortedPrices = [...prices].sort((a, b) => a - b);
          const medianPrice = hasPricingNumbers
            ? payload.pricing!.medianPrice
            : sortedPrices.length
              ? sortedPrices[Math.floor(sortedPrices.length / 2)]
              : 0;
          const percentilePosition =
            maxPrice > minPrice && primaryPrice !== null
              ? Math.max(
                  0,
                  Math.min(
                    100,
                    Math.round(
                      ((primaryPrice - minPrice) / (maxPrice - minPrice)) * 100
                    )
                  )
                )
              : 50;
          return {
            minPrice,
            maxPrice,
            medianPrice,
            percentilePosition,
            positionLabel: formatPositionLabel(
              payload.pricing?.marketPosition,
              pricedListings.length
            ),
            listings: pricedListings,
          };
        })()
      : null;

  const mappedStatus = mapStage(kit.status, payload);
  const isKitTerminal = mappedStatus === "completed" || mappedStatus === "failed";

  const insights = payload.insights ?? [];
  const praisedRaw = insights.filter((i) => isPraiseCategory(i.category));
  const complaintsRaw = insights.filter((i) => isComplaintCategory(i.category));
  const faqInsightsRaw = insights.filter((i) => isFaqCategory(i.category));
  const fallbackPraised =
    praisedRaw.length > 0
      ? praisedRaw
      : insights.filter(
          (i) => !isComplaintCategory(i.category) && !isFaqCategory(i.category)
        );

  const toSignal = (item: (typeof insights)[number]): SignalItem => ({
    title: item.text,
    summary:
      item.evidence && item.evidence.length > 0
        ? item.evidence.join(" • ")
        : `${item.count} kaynakta öne çıkan müşteri sinyali`,
    sourceIds: mapUrls(item.sourceUrls, "reviews"),
  });

  const praised = fallbackPraised.slice(0, 3).map(toSignal);
  const complaints = complaintsRaw.slice(0, 3).map(toSignal);
  const copyFaqs = (payload.copy?.faqAnswers ?? []).map((f) => ({
    question: f.question,
    answer: f.answer,
    sourceIds: mapUrls(f.sourceUrls, "qa"),
  }));
  const insightFaqs = faqInsightsRaw.map((f) => ({
    question: f.text,
    answer:
      f.evidence && f.evidence.length > 0
        ? f.evidence.join(" • ")
        : "Doğrulanmış müşteri geri bildirimlerinden derlenen yanıt.",
    sourceIds: mapUrls(f.sourceUrls, "qa"),
  }));
  const combinedFaqs = copyFaqs.length > 0 ? copyFaqs : insightFaqs;
  const topQuestions = combinedFaqs.map((f) => ({
    question: f.question,
    sourceIds: f.sourceIds,
  }));

  const customerVoice =
    praised.length > 0 ||
    complaints.length > 0 ||
    topQuestions.length > 0 ||
    isKitTerminal
      ? { praised, complaints, topQuestions }
      : null;

  const priorityActions: PriorityAction[] = [];
  if (market) {
    priorityActions.push({
      rank: 1,
      category: "Fiyat Konumu",
      title: market.positionLabel,
      rationale: `Medyan pazar fiyatı ${Math.round(market.medianPrice)} TL (${market.listings.length} satıcı tarandı).`,
      sourceIds: mapUrls(payload.pricing?.sourceUrls, "price_stock"),
    });
  }
  if (complaints[0]) {
    priorityActions.push({
      rank: (priorityActions.length + 1) as 1 | 2 | 3,
      category: "Ürün Riski",
      title: complaints[0].title,
      rationale: complaints[0].summary,
      sourceIds: complaints[0].sourceIds,
    });
  }
  if (praised[0]) {
    priorityActions.push({
      rank: (priorityActions.length + 1) as 1 | 2 | 3,
      category: "Güven Sinyali",
      title: praised[0].title,
      rationale: praised[0].summary,
      sourceIds: praised[0].sourceIds,
    });
  }

  const salesCopy =
    payload.copy || isKitTerminal
      ? (() => {
          const productName = payload.product?.name || kit.title || "Ürün";
          const productBrand = payload.product?.brand || "";
          const variantText = payload.product?.variants?.slice(0, 2).join(" ");
          const fallbackTitle = [productBrand, productName, variantText]
            .filter(Boolean)
            .join(" ")
            .trim();
          const optimizedTitle =
            payload.copy?.salesTitle?.trim() || fallbackTitle;

          const shortDescription =
            payload.copy?.description?.trim() ||
            `${fallbackTitle}, doğrulanmış kullanıcı deneyimleri ve pazar verileri ışığında öne çıkan özellikleriyle günlük kullanımda yüksek performans sunar.`;

          const INTERNAL_SPEC_KEYS = new Set(["price", "instock", "currency"]);
          const specsEntries = Object.entries(payload.product?.specs ?? {})
            .filter(([k]) => !INTERNAL_SPEC_KEYS.has(k.toLowerCase()))
            .slice(0, 4)
            .map(([k, v]) => `${k}: ${v}`);
          const sentences = shortDescription
            .split(/(?<=[.!?])\s+/)
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, 4);
          const praiseBullets = praised.map((p) => p.title);
          const bulletHighlights = Array.from(
            new Set([
              ...specsEntries,
              ...(specsEntries.length < 3 ? praiseBullets : []),
              ...sentences,
            ])
          ).slice(0, 4);

          const firstFaq = combinedFaqs[0];
          const titleRationale = payload.pricing?.marketPosition
            ? `${payload.pricing.marketPosition} konumu ve müşteri arama niyetine göre optimize edildi.`
            : "Pazar ve müşteri içgörülerine göre optimize edildi.";

          return {
            optimizedTitle,
            titleRationale,
            shortDescription,
            bulletHighlights,
            descriptionRationale:
              "Doğrulanmış ürün verisi ve müşteri beklentileriyle üretildi.",
            topFaqQuestion:
              firstFaq?.question ||
              "Ürün teknik özellikleri ve garanti kapsamı nedir?",
            topFaqAnswer:
              firstFaq?.answer ||
              "Ürün sayfasındaki doğrulanmış teknik özellikler ve standart distribütör garanti koşulları geçerlidir.",
            faqRationale: "Müşteri sorularından derlenen öncelikli yanıt.",
          };
        })()
      : null;

  const mediaPayload = payload.media;
  const imageStatus: SalesKitData["media"]["imageStatus"] =
    mediaPayload?.lifestyleImageUrl
      ? "ready"
      : mediaPayload?.status === "failed"
        ? "failed"
        : mediaPayload?.status === "processing"
          ? "generating"
          : "pending";
  const videoStatus: SalesKitData["media"]["videoStatus"] =
    mediaPayload?.videoUrl
      ? "ready"
      : mediaPayload?.status === "failed"
        ? "failed"
        : mediaPayload?.status === "processing"
          ? "generating"
          : "pending";

  const errors: Record<string, string> = {};
  if (payload.error) errors.pipeline = payload.error;
  if (mediaPayload?.error) errors.media = mediaPayload.error;

  const variantLock =
    payload.product?.variants?.slice(0, 3).join(" · ") ||
    payload.product?.category ||
    payload.product?.sku ||
    "Standart";

  return {
    id: kit.id,
    shareToken: kit.share_token,
    status: mappedStatus,
    createdAt: kit.created_at,
    product: {
      name: payload.product?.name || kit.title || "Ürün Analizi",
      brand: payload.product?.brand || "",
      variantLock,
      originalUrl: primaryUrl,
      originalSite: primaryUrl
        ? siteNameFromUrl(primaryUrl)
        : "Web Mağazası",
      originalImageUrl: payload.product?.imageUrls?.[0] || "",
      primaryPrice,
      inStock: primaryCompetitor?.inStock ?? true,
    },
    market,
    customerVoice,
    priorityActions: priorityActions.slice(0, 3),
    salesCopy,
    media: {
      imageStatus,
      usageImageUrl: mediaPayload?.lifestyleImageUrl ?? null,
      imageRationale: mediaPayload?.lifestyleImageUrl
        ? "Ürün görselinden üretilen yaşam alanı görseli."
        : null,
      videoStatus,
      videoProgress:
        videoStatus === "ready"
          ? 100
          : videoStatus === "generating"
            ? Math.max(15, payload.progress ?? 60)
            : 0,
      videoUrl: mediaPayload?.videoUrl ?? null,
      videoCoverUrl:
        mediaPayload?.videoPosterUrl ??
        mediaPayload?.lifestyleImageUrl ??
        null,
      videoDurationSec: mediaPayload?.videoUrl ? 6 : null,
      videoRationale: mediaPayload?.videoUrl
        ? "Ürün tanıtımı için otomatik üretilen kısa video."
        : null,
    },
    sources: Array.from(urlToSource.values()),
    ...(Object.keys(errors).length > 0 ? { errors } : {}),
  };
}

export async function ensureAnonymousSession(): Promise<void> {
  await fetch("/api/auth/anonymous", {
    method: "POST",
    credentials: "include",
  });
}

export async function fetchQuota(demoKey?: string | null): Promise<QuotaResponse> {
  void ensureAnonymousSession().catch(() => {});
  return {
    used: 0,
    limit: DAILY_LIMIT,
    remaining: DAILY_LIMIT,
    bypassed: Boolean(demoKey),
  };
}

export async function analyzeProduct(
  sourceUrl: string,
  title?: string
): Promise<SalesKitData> {
  await ensureAnonymousSession();
  const res = await fetch("/api/kits", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      source_url: sourceUrl,
      ...(title ? { title } : {}),
    }),
  });
  const body = (await res.json().catch(() => ({}))) as
    | SalesKit
    | { error?: string };
  if (!res.ok) {
    const errMsg =
      "error" in body && typeof body.error === "string"
        ? body.error
        : "Analiz başlatılamadı. Lütfen tekrar deneyin.";
    throw new Error(errMsg);
  }
  return mapSalesKitToFrontend(body as SalesKit);
}

export async function startAnalysis(
  input: { url?: string; productQuery?: string },
  demoKey?: string | null
): Promise<AnalyzeResponse> {
  const url = input.url?.trim();
  if (!url) {
    throw new Error(
      "Lütfen analiz etmek istediğiniz ürünün tam web adresini (https://...) girin."
    );
  }
  const kit = await analyzeProduct(url);
  return {
    jobId: kit.id,
    kitUrl: `/kit/${kit.id}`,
    quota: {
      used: 1,
      limit: DAILY_LIMIT,
      remaining: DAILY_LIMIT - 1,
      bypassed: Boolean(demoKey),
    },
  };
}

export async function getKit(id: string): Promise<SalesKitData | null> {
  if (id === DEMO_SAMPLE_KIT_ID) {
    return getSampleSalesKit();
  }
  const res = await fetch(`/api/kits/${encodeURIComponent(id)}`, {
    credentials: "include",
    cache: "no-store",
  });
  if (!res.ok) return null;
  const raw = (await res.json()) as SalesKit;
  return mapSalesKitToFrontend(raw);
}

export const fetchKit = getKit;

export async function getPublicKit(token: string): Promise<SalesKitData | null> {
  const res = await fetch(`/api/public/kits/${encodeURIComponent(token)}`, {
    cache: "no-store",
  });
  if (!res.ok) return null;
  const raw = (await res.json()) as PublicSalesKit;
  return mapSalesKitToFrontend(raw);
}

export function subscribeToKit(
  id: string,
  onUpdate: (kit: SalesKitData) => void
): () => void {
  if (id === DEMO_SAMPLE_KIT_ID) {
    onUpdate(getSampleSalesKit());
    return () => {};
  }

  let closed = false;
  let lastStage: FrontendStage | null = null;
  let lastVideoStatus: SalesKitData["media"]["videoStatus"] | null = null;

  const emit = (mapped: SalesKitData) => {
    if (closed) return;
    lastStage = mapped.status;
    lastVideoStatus = mapped.media.videoStatus;
    onUpdate(mapped);
  };

  let unsubRealtime: (() => void) | null = null;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (supabaseUrl && supabaseKey) {
    const supabase = createBrowserClient(supabaseUrl, supabaseKey);
    unsubRealtime = subscribeToSalesKitProgress(
      supabase,
      id,
      async (updatedKit) => {
        if (closed) return;
        const mapped = mapSalesKitToFrontend(updatedKit);
        emit(mapped);
        if (updatedKit.status === "ready" || updatedKit.status === "failed") {
          const fresh = await getKit(id);
          if (fresh) emit(fresh);
        }
      }
    );
  }

  // Polling fallback for environments without Realtime or pending video sync
  const pollTimer = setInterval(async () => {
    if (closed) return;
    if (lastStage === "failed") return;
    if (lastStage === "completed" && lastVideoStatus !== "generating") {
      clearInterval(pollTimer);
      return;
    }
    const fresh = await getKit(id);
    if (fresh) emit(fresh);
  }, 3500);

  return () => {
    closed = true;
    clearInterval(pollTimer);
    if (unsubRealtime) unsubRealtime();
  };
}

export function subscribeToKitStream(
  id: string,
  onEvent: (event: StreamEventPayload) => void
): () => void {
  return subscribeToKit(id, (kit) => {
    onEvent({
      type:
        kit.status === "completed"
          ? "completed"
          : kit.status === "failed"
            ? "failed"
            : "snapshot",
      stage: kit.status,
      kit,
      timestamp: new Date().toISOString(),
    });
  });
}

export async function retryKitModule(
  _id: string,
  _module: "image" | "video" | "full"
): Promise<void> {
  void _id;
  void _module;
}

export async function downloadKitPdf(
  id: string,
  productName?: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`/api/kits/${encodeURIComponent(id)}/pdf`, {
      credentials: "include",
    });
    if (!res.ok) {
      return {
        ok: false,
        error: "PDF indirilirken sunucu yanıt vermedi. Lütfen tekrar deneyin.",
      };
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safeName = (productName || id)
      .toLowerCase()
      .replace(/[^a-z0-9çğıöşü]+/gi, "-")
      .slice(0, 48);
    a.download = `sales-kit-${safeName}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    return { ok: true };
  } catch {
    return {
      ok: false,
      error: "PDF indirilirken bağlantı hatası oluştu. Lütfen tekrar deneyin.",
    };
  }
}
