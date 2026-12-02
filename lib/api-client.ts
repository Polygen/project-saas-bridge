"use client";

import type { SalesKitData, StreamEventPayload } from "@/types/sales-kit";
import { DEMO_SAMPLE_KIT_ID, getSampleSalesKit } from "@/lib/sample-kit";

const API_BASE = (process.env.NEXT_PUBLIC_API_BASE_URL || "").replace(/\/$/, "");
const IS_LIVE_BACKEND = API_BASE.length > 0;

const SIM_STORAGE_PREFIX = "bakbence_sim_kit_";
const SIM_QUOTA_KEY = "bakbence_sim_quota_v2";
const DAILY_LIMIT = 10;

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

export function isLiveBackendConfigured(): boolean {
  return IS_LIVE_BACKEND;
}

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

function getTodayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function readLocalQuota(demoKey?: string | null): QuotaResponse {
  if (demoKey) {
    return { used: 0, limit: DAILY_LIMIT, remaining: DAILY_LIMIT, bypassed: true };
  }
  try {
    const raw = window.localStorage.getItem(SIM_QUOTA_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { date: string; used: number };
      if (parsed.date === getTodayStr()) {
        const used = Math.min(DAILY_LIMIT, Math.max(0, parsed.used));
        return {
          used,
          limit: DAILY_LIMIT,
          remaining: Math.max(0, DAILY_LIMIT - used),
          bypassed: false,
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { used: 0, limit: DAILY_LIMIT, remaining: DAILY_LIMIT, bypassed: false };
}

function writeLocalQuota(used: number): void {
  try {
    window.localStorage.setItem(
      SIM_QUOTA_KEY,
      JSON.stringify({ date: getTodayStr(), used })
    );
  } catch {
    // ignore
  }
}

function buildSimulatedTargetKit(
  jobId: string,
  input: { url?: string; productQuery?: string }
): SalesKitData {
  const base = structuredClone(getSampleSalesKit());
  const now = new Date().toISOString();
  base.id = jobId;
  base.createdAt = now;

  const rawText = `${input.url || ""} ${input.productQuery || ""}`.toLowerCase();

  if (rawText.includes("logitech") || rawText.includes("mx master")) {
    base.product = {
      name: "Logitech MX Master 3S Kablosuz Performans Mouse",
      brand: "Logitech",
      variantLock: "Grafit · 8000 DPI · Sessiz Tıklama",
      originalUrl:
        input.url || "https://www.amazon.com.tr/dp/B09HM94VDS",
      originalSite: detectPlatformFromInput(input.url || "") || "Amazon TR",
      originalImageUrl: "",
      primaryPrice: 3899,
      inStock: true,
    };
    base.market = {
      minPrice: 3649,
      maxPrice: 4399,
      medianPrice: 3999,
      percentilePosition: 33,
      positionLabel: "Pazar ortalamasının %2,5 altında",
      listings: [
        {
          siteName: "Amazon TR",
          variantMatched: "Grafit · 8000 DPI",
          price: 3649,
          currency: "TRY",
          inStock: true,
          url: "https://www.amazon.com.tr/dp/B09HM94VDS",
          isPrimarySource: true,
        },
        {
          siteName: "Hepsiburada",
          variantMatched: "Grafit · 8000 DPI",
          price: 3899,
          currency: "TRY",
          inStock: true,
          url: "https://www.hepsiburada.com/logitech-mx-master-3s-pm-HBC00002BG8A4",
        },
        {
          siteName: "MediaMarkt",
          variantMatched: "Grafit · 8000 DPI",
          price: 4149,
          currency: "TRY",
          inStock: true,
          url: "https://www.mediamarkt.com.tr/tr/product/_logitech-mx-master-3s.html",
        },
        {
          siteName: "Vatan Bilgisayar",
          variantMatched: "Grafit · 8000 DPI",
          price: 4299,
          currency: "TRY",
          inStock: false,
          url: "https://www.vatanbilgisayar.com/logitech-mx-master-3s.html",
        },
        {
          siteName: "Teknosa",
          variantMatched: "Grafit · 8000 DPI",
          price: 4399,
          currency: "TRY",
          inStock: true,
          url: "https://www.teknosa.com/logitech-mx-master-3s",
        },
      ],
    };
    base.salesCopy = {
      optimizedTitle:
        "Logitech MX Master 3S Kablosuz Mouse — 8000 DPI, %90 Daha Sessiz Tıklama, MagSpeed Kaydırma, Grafit",
      titleRationale:
        "Kullanıcıların MX Master 3 ile farkını aradığı 8000 DPI ve sessiz tıklama özellikleri başlığa taşındı.",
      shortDescription:
        "Yoğun ofis ve yazılım iş akışları için tasarlanan Logitech MX Master 3S, %90 daha sessiz tıklama mekanizması, cam yüzeyde bile çalışan 8000 DPI sensörü ve saniyede 1000 satır kaydıran MagSpeed tekerleğiyle bilek yorgunluğunu azaltır.",
      bulletHighlights: [
        "8000 DPI Darkfield sensör: Cam dahil her yüzeyde hassas takip.",
        "%90 daha sessiz tıklama: Açık ofis ve gece çalışmalarında sıfır gürültü.",
        "Logi Bolt + Bluetooth: Aynı anda 3 cihaza bağlanır, tek tuşla geçiş yapar.",
        "USB-C hızlı şarj: 1 dakikalık şarj ile 3 saat kesintisiz kullanım.",
      ],
      descriptionRationale:
        "Mac/Windows uyumluluğu ve alıcı (Logi Bolt vs Unifying) sorularını baştan yanıtlamak için kurgulandı.",
      topFaqQuestion:
        "Kutu içinden Logi Bolt USB alıcısı çıkıyor mu? MacBook ile doğrudan uyumlu mu?",
      topFaqAnswer:
        "Evet, standart sürümün kutu içeriğinde Logi Bolt USB-A alıcısı yer alır; ayrıca doğrudan Bluetooth üzerinden MacBook, Windows ve iPadOS cihazlara alıcı olmadan bağlanabilir.",
      faqRationale:
        "Alıcı kutu içeriği ve Mac sürümü farkı en sık sorulan satın alma sorusudur.",
    };
  } else if (rawText.includes("royal canin") || rawText.includes("kedi")) {
    base.product = {
      name: "Royal Canin Sterilised 37 Kısırlaştırılmış Kedi Maması 2 kg",
      brand: "Royal Canin",
      variantLock: "Sterilised 37 · 2 kg · Kısırlaştırılmış",
      originalUrl:
        input.url ||
        "https://www.trendyol.com/royal-canin/sterilised-37-kisirlastirilmis-kedi-mamasi-2-kg-p-3285626",
      originalSite: detectPlatformFromInput(input.url || "") || "Trendyol",
      originalImageUrl: "",
      primaryPrice: 949,
      inStock: true,
    };
    base.market = {
      minPrice: 889,
      maxPrice: 1090,
      medianPrice: 969,
      percentilePosition: 30,
      positionLabel: "Pazar ortalamasının %2,1 altında",
      listings: [
        {
          siteName: "Petlebi",
          variantMatched: "Sterilised 37 · 2 kg",
          price: 889,
          currency: "TRY",
          inStock: true,
          url: "https://www.petlebi.com/royal-canin-sterilised-37-2-kg",
        },
        {
          siteName: "Trendyol",
          variantMatched: "Sterilised 37 · 2 kg",
          price: 949,
          currency: "TRY",
          inStock: true,
          url: "https://www.trendyol.com/royal-canin/sterilised-37-kisirlastirilmis-kedi-mamasi-2-kg-p-3285626",
          isPrimarySource: true,
        },
        {
          siteName: "Hepsiburada",
          variantMatched: "Sterilised 37 · 2 kg",
          price: 979,
          currency: "TRY",
          inStock: true,
          url: "https://www.hepsiburada.com/royal-canin-sterilised-37-2-kg",
        },
        {
          siteName: "Amazon TR",
          variantMatched: "Sterilised 37 · 2 kg",
          price: 1090,
          currency: "TRY",
          inStock: false,
          url: "https://www.amazon.com.tr/dp/B0038JDF1Y",
        },
      ],
    };
  } else if (input.productQuery && !rawText.includes("philips")) {
    base.product.name = input.productQuery.trim();
    base.product.originalSite = "Canlı Arama";
  } else if (input.url && !rawText.includes("philips")) {
    base.product.originalUrl = input.url;
    base.product.originalSite =
      detectPlatformFromInput(input.url) || "Web Mağazası";
  }

  return base;
}

function saveSimKit(kit: SalesKitData): void {
  try {
    window.sessionStorage.setItem(
      `${SIM_STORAGE_PREFIX}${kit.id}`,
      JSON.stringify(kit)
    );
  } catch {
    // ignore
  }
}

function loadSimKit(id: string): SalesKitData | null {
  if (id === DEMO_SAMPLE_KIT_ID) {
    return getSampleSalesKit();
  }
  try {
    const raw = window.sessionStorage.getItem(`${SIM_STORAGE_PREFIX}${id}`);
    if (raw) return JSON.parse(raw) as SalesKitData;
  } catch {
    // ignore
  }
  return null;
}

export async function fetchQuota(demoKey?: string | null): Promise<QuotaResponse> {
  if (!IS_LIVE_BACKEND) {
    return readLocalQuota(demoKey);
  }
  const qs = demoKey ? `?demo_key=${encodeURIComponent(demoKey)}` : "";
  const res = await fetch(`${API_BASE}/api/quota${qs}`, {
    credentials: "include",
  });
  if (!res.ok) {
    return { used: 0, limit: DAILY_LIMIT, remaining: DAILY_LIMIT, bypassed: false };
  }
  return (await res.json()) as QuotaResponse;
}

export async function startAnalysis(
  payload: { url?: string; productQuery?: string },
  demoKey?: string | null
): Promise<AnalyzeResponse> {
  if (IS_LIVE_BACKEND) {
    const qs = demoKey ? `?demo_key=${encodeURIComponent(demoKey)}` : "";
    const res = await fetch(`${API_BASE}/api/analyze${qs}`, {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...(demoKey ? { "x-demo-bypass": demoKey } : {}),
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Analiz başlatılamadı.");
    }
    return data as AnalyzeResponse;
  }

  // Standalone Frontend Simülasyon Modu
  const currentQuota = readLocalQuota(demoKey);
  if (!currentQuota.bypassed && currentQuota.remaining <= 0) {
    throw new Error(
      `Günlük ücretsiz analiz limitinize (${DAILY_LIMIT} / ${DAILY_LIMIT}) ulaştınız. Kredi yükleyerek devam edebilirsiniz.`
    );
  }

  const nextUsed = currentQuota.bypassed ? 0 : currentQuota.used + 1;
  if (!currentQuota.bypassed) writeLocalQuota(nextUsed);

  const jobId = `sim_${Math.random().toString(36).slice(2, 10)}`;
  const target = buildSimulatedTargetKit(jobId, payload);

  // Hedef veriyi sakla, başlangıçta `queued` olarak başlat
  const initial: SalesKitData = {
    id: jobId,
    status: "queued",
    createdAt: new Date().toISOString(),
    product: {
      name: payload.productQuery?.trim() || "Ürün kimliği taranıyor...",
      brand: "",
      variantLock: "Varyant doğrulanıyor...",
      originalUrl: payload.url?.trim() || target.product.originalUrl,
      originalSite:
        detectPlatformFromInput(payload.url || "") || target.product.originalSite,
      originalImageUrl: "",
      primaryPrice: null,
      inStock: null,
    },
    market: null,
    customerVoice: null,
    priorityActions: [],
    salesCopy: null,
    media: {
      imageStatus: "pending",
      usageImageUrl: null,
      imageRationale: null,
      videoStatus: "pending",
      videoProgress: 0,
      videoUrl: null,
      videoCoverUrl: null,
      videoDurationSec: null,
      voiceoverUrl: null,
      videoRationale: null,
    },
    sources: [],
  };

  saveSimKit(initial);
  try {
    window.sessionStorage.setItem(
      `${SIM_STORAGE_PREFIX}target_${jobId}`,
      JSON.stringify(target)
    );
  } catch {
    // ignore
  }

  return {
    jobId,
    kitUrl: `/kit/${jobId}`,
    quota: {
      used: nextUsed,
      limit: DAILY_LIMIT,
      remaining: Math.max(0, DAILY_LIMIT - nextUsed),
      bypassed: currentQuota.bypassed,
    },
  };
}

export async function fetchKit(id: string): Promise<SalesKitData | null> {
  if (IS_LIVE_BACKEND) {
    const res = await fetch(`${API_BASE}/api/kit/${encodeURIComponent(id)}`, {
      cache: "no-store",
      credentials: "include",
    });
    if (!res.ok) return null;
    return (await res.json()) as SalesKitData;
  }

  return loadSimKit(id);
}

export function subscribeToKitStream(
  id: string,
  onEvent: (payload: StreamEventPayload) => void
): () => void {
  if (IS_LIVE_BACKEND) {
    const es = new EventSource(
      `${API_BASE}/api/jobs/${encodeURIComponent(id)}/stream`,
      { withCredentials: true }
    );
    const eventTypes = [
      "snapshot",
      "identity",
      "market",
      "voice",
      "actions_and_copy",
      "image_ready",
      "video_progress",
      "video_ready",
      "module_error",
      "completed",
      "failed",
    ];
    const handler = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data) as StreamEventPayload;
        if (parsed?.kit) onEvent(parsed);
      } catch {
        // ignore
      }
    };
    for (const t of eventTypes) {
      es.addEventListener(t, handler);
    }
    return () => es.close();
  }

  // Standalone Gerçekçi 9 Saniyelik Aşamalı Canlı SSE Simülasyonu
  const current = loadSimKit(id);
  if (!current || current.status === "completed") {
    if (current) {
      onEvent({
        type: "snapshot",
        stage: current.status,
        kit: current,
        timestamp: new Date().toISOString(),
      });
    }
    return () => {};
  }

  let target: SalesKitData = getSampleSalesKit();
  try {
    const rawTarget = window.sessionStorage.getItem(
      `${SIM_STORAGE_PREFIX}target_${id}`
    );
    if (rawTarget) target = JSON.parse(rawTarget) as SalesKitData;
  } catch {
    // ignore
  }

  let state: SalesKitData = structuredClone(current);
  const timers: Array<ReturnType<typeof setTimeout>> = [];

  const emit = (
    type: StreamEventPayload["type"],
    mutate: (k: SalesKitData) => SalesKitData
  ) => {
    state = mutate(structuredClone(state));
    saveSimKit(state);
    onEvent({
      type,
      stage: state.status,
      kit: state,
      timestamp: new Date().toISOString(),
    });
  };

  const schedule = (ms: number, fn: () => void) => {
    timers.push(setTimeout(fn, ms));
  };

  // Adım 1 (1.1s): Ürün Kimliği ve Varyant Kilidi -> Medya kuyruğa girer
  schedule(1100, () => {
    emit("identity", (k) => ({
      ...k,
      status: "market",
      product: target.product,
      sources: target.sources.slice(0, 1),
      media: {
        ...k.media,
        imageStatus: "generating",
        videoStatus: "generating",
        videoProgress: 8,
      },
    }));
  });

  // Adım 2 (2.7s): Pazar ve Stok Taraması
  schedule(2700, () => {
    emit("market", (k) => ({
      ...k,
      status: "voice",
      market: target.market,
      sources: target.sources,
      media: { ...k.media, videoProgress: 24 },
    }));
  });

  // Adım 3 (4.2s): Müşteri Sesi Sentezi
  schedule(4200, () => {
    emit("voice", (k) => ({
      ...k,
      status: "copy",
      customerVoice: target.customerVoice,
      media: { ...k.media, videoProgress: 42 },
    }));
  });

  // Adım 4 (5.6s): Öncelikli 3 Aksiyon + Satış Metni
  schedule(5600, () => {
    emit("actions_and_copy", (k) => ({
      ...k,
      status: "media",
      priorityActions: target.priorityActions,
      salesCopy: target.salesCopy,
      media: {
        ...k.media,
        imageRationale: target.media.imageRationale,
        videoRationale: target.media.videoRationale,
        videoProgress: 64,
      },
    }));
  });

  // Adım 5a (6.8s): Kullanım Görseli Hazır
  schedule(6800, () => {
    emit("image_ready", (k) => ({
      ...k,
      media: {
        ...k.media,
        imageStatus: "ready",
        usageImageUrl: target.media.usageImageUrl,
        videoCoverUrl: target.media.videoCoverUrl,
        videoProgress: 82,
      },
    }));
  });

  // Adım 5b (8.6s): 5–8 sn Ürün Videosu Hazır + Tamamlandı
  schedule(8600, () => {
    emit("video_ready", (k) => ({
      ...k,
      status: "completed",
      media: {
        ...target.media,
        imageStatus: "ready",
        videoStatus: "ready",
        videoProgress: 100,
      },
    }));
  });

  return () => {
    for (const t of timers) clearTimeout(t);
  };
}

export async function retryKitModule(
  id: string,
  module: "image" | "video" | "full"
): Promise<void> {
  if (IS_LIVE_BACKEND) {
    await fetch(`${API_BASE}/api/kit/${encodeURIComponent(id)}/retry`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ module }),
    });
  }
}

export async function downloadKitPdf(
  id: string,
  productName?: string
): Promise<{ ok: boolean; error?: string }> {
  const endpoint = IS_LIVE_BACKEND
    ? `${API_BASE}/api/kit/${encodeURIComponent(id)}/pdf`
    : `/api/kit/${encodeURIComponent(id)}/pdf`;

  try {
    const res = await fetch(endpoint, {
      credentials: IS_LIVE_BACKEND ? "include" : "same-origin",
    });
    if (!res.ok) {
      return {
        ok: false,
        error:
          "PDF servisi şu an yanıt vermedi. Backend bağlandığında kurumsal A4 PDF indirilebilir.",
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
    a.download = `bakbence-satis-kiti-${safeName}.pdf`;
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
