import type { SalesKitData, SourceRef } from "@/types/sales-kit";
import { getKit, saveKit, updateKit } from "@/lib/store";
import {
  detectSiteName,
  discoverTurkishProductUrls,
  scrapeWithScrapeDo,
  type ScrapedPage,
} from "@/lib/services/scrape-do";
import {
  buildMarketSummary,
  extractMarketListingsWithWiro,
  extractProductIdentityWithWiro,
  generateActionsAndCopyWithWiro,
  synthesizeCustomerVoiceWithWiro,
} from "@/lib/services/wiro";
import {
  generateProductVideoWithFal,
  generateUsageImageWithFal,
} from "@/lib/services/fal";

export interface PipelineInput {
  jobId: string;
  url?: string;
  productQuery?: string;
}

export function createInitialKit(input: PipelineInput): SalesKitData {
  const now = new Date().toISOString();
  const initialName = input.productQuery?.trim() || "Ürün taranıyor...";
  const initialUrl = input.url?.trim() || "";
  const initialSite = initialUrl ? detectSiteName(initialUrl) : "Canlı Arama";

  return {
    id: input.jobId,
    status: "queued",
    createdAt: now,
    product: {
      name: initialName,
      brand: "",
      variantLock: "Varyant doğrulanıyor...",
      originalUrl: initialUrl,
      originalSite: initialSite,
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
    errors: {},
  };
}

function recordModuleError(jobId: string, moduleKey: string, err: unknown): void {
  const message =
    err instanceof Error ? err.message : "Beklenmeyen bir hata oluştu.";
  updateKit(
    jobId,
    (k) => ({
      ...k,
      errors: { ...(k.errors || {}), [moduleKey]: message },
    }),
    "module_error",
    `${moduleKey}: ${message}`
  );
}

/**
 * Ana Satış Kiti Ajan Hattı
 * Adım 1 (Kimlik & Varyant Kilidi) biter bitmez:
 *  - Hat A (Medya — Fal.ai) arka planda hemen başlar
 *  - Hat B (Pazar + Müşteri Sesi + Karar & Metin — Scrape.do + Wiro) paralel çalışır
 */
export async function runSalesKitPipeline(input: PipelineInput): Promise<void> {
  const { jobId } = input;
  const existing = getKit(jobId);
  if (!existing) {
    saveKit(createInitialKit(input));
  }

  let primaryUrl = input.url?.trim() || "";
  let primaryPage: ScrapedPage | null = null;

  // =========================================================================
  // ADIM 1: ÜRÜN KİMLİĞİ VE VARYANT KİLİDİ
  // =========================================================================
  try {
    updateKit(jobId, (k) => ({ ...k, status: "identity" }));

    if (!primaryUrl && input.productQuery?.trim()) {
      const discovered = await discoverTurkishProductUrls(
        input.productQuery.trim()
      );
      if (discovered.length > 0) {
        primaryUrl = discovered[0];
      } else {
        throw new Error(
          "Ürün adıyla eşleşen canlı e-ticaret sayfası bulunamadı. Lütfen doğrudan ürün linkini yapıştırın."
        );
      }
    }

    if (!primaryUrl) {
      throw new Error("Geçerli bir ürün linki veya ürün adı girilmedi.");
    }

    primaryPage = await scrapeWithScrapeDo(primaryUrl, { render: true });
    const identity = await extractProductIdentityWithWiro(primaryPage);

    const primarySource: SourceRef = {
      id: "src-1",
      siteName: primaryPage.siteName,
      url: primaryPage.url,
      dataType: "product",
      fetchedAt: primaryPage.fetchedAt,
    };

    updateKit(
      jobId,
      (k) => ({
        ...k,
        status: "market",
        product: {
          name: identity.name,
          brand: identity.brand,
          variantLock: identity.variantLock,
          originalUrl: primaryPage!.url,
          originalSite: primaryPage!.siteName,
          originalImageUrl: identity.originalImageUrl,
          primaryPrice: identity.primaryPrice,
          inStock: identity.inStock,
        },
        sources: [primarySource],
      }),
      "identity",
      "Ürün kimliği ve varyant kilidi doğrulandı."
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Ürün sayfası analiz edilemedi.";
    updateKit(
      jobId,
      (k) => ({
        ...k,
        status: "failed",
        errors: { ...(k.errors || {}), identity: message },
        media: {
          ...k.media,
          imageStatus: "failed",
          videoStatus: "failed",
        },
      }),
      "failed",
      message
    );
    return;
  }

  const lockedKit = getKit(jobId);
  if (!lockedKit || !primaryPage) return;

  // =========================================================================
  // PARALEL TETİKLEME (KRİTİK): HAT A (MEDYA) + HAT B (PAZAR & MÜŞTERİ SESİ)
  // =========================================================================

  // --- HAT A: FAL.AI GÖRSEL & VİDEO STÜDYOSU (ASENKRON) ---
  const mediaBranch = (async () => {
    let referenceForVideo = lockedKit.product.originalImageUrl;

    // 1. Kullanım Görseli
    try {
      updateKit(jobId, (k) => ({
        ...k,
        media: { ...k.media, imageStatus: "generating" },
      }));

      const { imageUrl } = await generateUsageImageWithFal(lockedKit.product);
      referenceForVideo = imageUrl;

      updateKit(
        jobId,
        (k) => ({
          ...k,
          media: {
            ...k.media,
            imageStatus: "ready",
            usageImageUrl: imageUrl,
            videoCoverUrl: imageUrl,
          },
        }),
        "image_ready",
        "Gerçek üründen kullanım görseli hazırlandı."
      );
    } catch (err) {
      updateKit(jobId, (k) => ({
        ...k,
        media: { ...k.media, imageStatus: "failed" },
      }));
      recordModuleError(jobId, "image", err);
    }

    // 2. 5–8 Saniyelik Ürün Videosu
    try {
      if (!referenceForVideo) {
        throw new Error("Video üretimi için referans görsel bulunamadı.");
      }

      updateKit(
        jobId,
        (k) => ({
          ...k,
          media: {
            ...k.media,
            videoStatus: "generating",
            videoProgress: 5,
            videoCoverUrl: k.media.videoCoverUrl || referenceForVideo,
          },
        }),
        "video_progress",
        "5–8 sn ürün videosu kuyruğa alındı."
      );

      const { videoUrl, durationSec } = await generateProductVideoWithFal(
        referenceForVideo,
        lockedKit.product,
        (progress) => {
          updateKit(
            jobId,
            (k) => ({
              ...k,
              media: {
                ...k.media,
                videoStatus: "generating",
                videoProgress: progress,
              },
            }),
            "video_progress"
          );
        }
      );

      updateKit(
        jobId,
        (k) => ({
          ...k,
          media: {
            ...k.media,
            videoStatus: "ready",
            videoProgress: 100,
            videoUrl,
            videoDurationSec: durationSec,
          },
        }),
        "video_ready",
        "Ürün kullanım videosu hazır."
      );
    } catch (err) {
      updateKit(jobId, (k) => ({
        ...k,
        media: { ...k.media, videoStatus: "failed" },
      }));
      recordModuleError(jobId, "video", err);
    }
  })();

  // --- HAT B: PAZAR + MÜŞTERİ SESİ + KARAR & SATIŞ METNİ ---
  const intelligenceBranch = (async () => {
    const allPagesWithIds: Array<{ sourceId: string; page: ScrapedPage }> = [
      { sourceId: "src-1", page: primaryPage! },
    ];
    const competitorPages: ScrapedPage[] = [];

    // Adım 2: Pazar ve Stok Taraması
    try {
      let excludeHost = "";
      try {
        excludeHost = new URL(lockedKit.product.originalUrl).hostname;
      } catch {
        // ignore
      }

      const searchQuery = `${lockedKit.product.name} ${lockedKit.product.variantLock}`.trim();
      const competitorUrls = await discoverTurkishProductUrls(
        searchQuery,
        excludeHost
      );

      const scrapedResults = await Promise.allSettled(
        competitorUrls.slice(0, 4).map((u) =>
          scrapeWithScrapeDo(u, { render: true, timeoutMs: 22000 })
        )
      );

      const newSources: SourceRef[] = [];
      let srcCounter = 2;

      for (const settled of scrapedResults) {
        if (settled.status === "fulfilled") {
          const page = settled.value;
          const sid = `src-${srcCounter++}`;
          competitorPages.push(page);
          allPagesWithIds.push({ sourceId: sid, page });
          newSources.push({
            id: sid,
            siteName: page.siteName,
            url: page.url,
            dataType: "price_stock",
            fetchedAt: page.fetchedAt,
          });
        }
      }

      const listings = await extractMarketListingsWithWiro(
        lockedKit.product,
        competitorPages
      );
      const marketSummary = buildMarketSummary(
        listings,
        lockedKit.product.primaryPrice
      );

      updateKit(
        jobId,
        (k) => ({
          ...k,
          status: "voice",
          market: marketSummary,
          sources: [...k.sources, ...newSources],
        }),
        "market",
        "Pazar ve stok taraması tamamlandı."
      );
    } catch (err) {
      recordModuleError(jobId, "market", err);
      updateKit(jobId, (k) => ({ ...k, status: "voice" }));
    }

    // Adım 3: Müşteri Sesi Sentezi (KVKK Uyumlu)
    try {
      const voice = await synthesizeCustomerVoiceWithWiro(
        lockedKit.product,
        allPagesWithIds
      );

      updateKit(
        jobId,
        (k) => ({
          ...k,
          status: "copy",
          customerVoice: voice,
        }),
        "voice",
        "KVKK uyumlu müşteri sesi sentezi tamamlandı."
      );
    } catch (err) {
      recordModuleError(jobId, "voice", err);
      updateKit(jobId, (k) => ({ ...k, status: "copy" }));
    }

    // Adım 4: Öncelikli 3 Aksiyon + Satış Metni
    try {
      const latest = getKit(jobId)!;
      const synthesis = await generateActionsAndCopyWithWiro(
        latest.product,
        latest.market,
        latest.customerVoice,
        latest.sources
      );

      updateKit(
        jobId,
        (k) => ({
          ...k,
          status:
            k.media.imageStatus === "ready" && k.media.videoStatus === "ready"
              ? "completed"
              : "media",
          priorityActions: synthesis.priorityActions,
          salesCopy: synthesis.salesCopy,
          media: {
            ...k.media,
            imageRationale: synthesis.imageRationale,
            videoRationale: synthesis.videoRationale,
          },
        }),
        "actions_and_copy",
        "Öncelikli ticari aksiyonlar ve satış metni hazırlandı."
      );
    } catch (err) {
      recordModuleError(jobId, "copy", err);
      updateKit(jobId, (k) => ({ ...k, status: "media" }));
    }
  })();

  await Promise.allSettled([mediaBranch, intelligenceBranch]);

  updateKit(
    jobId,
    (k) => ({
      ...k,
      status: "completed",
    }),
    "completed",
    "Satış kiti tamamlandı."
  );
}
