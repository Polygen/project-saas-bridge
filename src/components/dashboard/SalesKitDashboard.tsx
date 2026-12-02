"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  AlertCircle,
  Download,
  Play,
  RefreshCw,
  Volume2,
  VolumeX,
} from "lucide-react";
import type { SalesKitData } from "@/types/frontend-kit";
import { DEMO_SAMPLE_KIT_ID, getSampleSalesKit } from "@/lib/sample-kit";
import {
  fetchKit,
  retryKitModule,
  subscribeToKitStream,
} from "@/lib/api-client";
import { Navbar } from "@/components/Navbar";
import { BrandLogo } from "@/components/BrandLogo";
import { ProductImage } from "@/components/ProductImage";
import { LiveScanOrchestrator } from "@/components/dashboard/LiveScanOrchestrator";
import { SourceInspectorDrawer } from "@/components/dashboard/SourceInspectorDrawer";
import { MarketCard } from "@/components/dashboard/MarketCard";
import { MediaStudioCard } from "@/components/dashboard/MediaStudioCard";
import {
  CustomerVoiceView,
  formatSourceChipLabel,
} from "@/components/dashboard/CustomerVoiceView";
import { PdpPreviewView } from "@/components/dashboard/PdpPreviewView";
import {
  formatMedianRelationTr,
  formatTryInline,
} from "@/components/dashboard/PriceDotAxis";

type WorkspaceTab = "overview" | "market" | "voice" | "pdp" | "full";
type HeroMediaMode = "usage" | "video" | "original";

interface SalesKitDashboardProps {
  kitId: string;
  initialKit?: SalesKitData;
}

const DATA_TYPE_LABELS: Record<string, string> = {
  product: "Ürün Sayfası",
  price_stock: "Fiyat & Stok",
  reviews: "Müşteri Yorumları",
  qa: "Soru & Cevap",
};

function formatDateTr(iso: string): string {
  try {
    return new Intl.DateTimeFormat("tr-TR", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function SalesKitDashboard({ kitId, initialKit }: SalesKitDashboardProps) {
  const tabBarRef = useRef<HTMLDivElement>(null);

  const [kit, setKit] = useState<SalesKitData | null>(() =>
    initialKit ?? (kitId === DEMO_SAMPLE_KIT_ID ? getSampleSalesKit() : null)
  );
  const [loadingInitial, setLoadingInitial] = useState(
    !initialKit && kitId !== DEMO_SAMPLE_KIT_ID
  );
  const [notFoundState, setNotFoundState] = useState(false);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>("overview");
  const [highlightFaqOnPdp, setHighlightFaqOnPdp] = useState(false);
  const [heroMediaMode, setHeroMediaMode] = useState<HeroMediaMode>("usage");
  const [heroVideoVariant, setHeroVideoVariant] = useState<"sales" | "raw">(
    "sales"
  );
  const [heroVideoMuted, setHeroVideoMuted] = useState(true);
  const [isDocked, setIsDocked] = useState(false);

  // Source Drawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerSourceIds, setDrawerSourceIds] = useState<string[]>([]);
  const [drawerContext, setDrawerContext] = useState<string | null>(null);

  // Scroll >= 140px olunca üst Navbar'a ürün özetini yerleştir
  useEffect(() => {
    const onScroll = () => {
      setIsDocked(window.scrollY >= 140);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (initialKit) return;
    let active = true;
    let unsubscribe: (() => void) | null = null;

    async function init() {
      const loaded = await fetchKit(kitId);
      if (!active) return;

      if (!loaded) {
        setNotFoundState(true);
        setLoadingInitial(false);
        return;
      }

      setKit(loaded);
      setLoadingInitial(false);

      const needsStream =
        loaded.status !== "completed" ||
        loaded.media.imageStatus === "generating" ||
        loaded.media.videoStatus === "generating";

      if (needsStream && loaded.status !== "failed") {
        unsubscribe = subscribeToKitStream(kitId, (payload) => {
          if (!active) return;
          if (payload?.kit) setKit(payload.kit);
        });
      }
    }

    void init();

    return () => {
      active = false;
      if (unsubscribe) unsubscribe();
    };
  }, [kitId, initialKit]);

  const scrollToTabContent = () => {
    const el = tabBarRef.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - 58;
    window.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  };

  const handleSelectTab = (tabId: WorkspaceTab, targetElementId?: string) => {
    setActiveTab(tabId);
    if (tabId !== "pdp") setHighlightFaqOnPdp(false);

    setTimeout(() => {
      if (targetElementId) {
        const target = document.getElementById(targetElementId);
        if (target) {
          target.scrollIntoView({ behavior: "smooth", block: "start" });
          return;
        }
      }
      scrollToTabContent();
    }, 45);
  };

  const openSourcesDrawer = (
    sourceIds: string[] = [],
    contextLabel?: string
  ) => {
    setDrawerSourceIds(sourceIds);
    setDrawerContext(contextLabel || null);
    setDrawerOpen(true);
  };

  const handlePlayVideoInline = () => {
    if (kit?.media.videoStatus === "ready" && kit.media.videoUrl) {
      setHeroMediaMode("video");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      handleSelectTab("overview", "medya-studyosu");
    }
  };

  const handleJumpToFaq = () => {
    setHighlightFaqOnPdp(true);
    handleSelectTab("pdp");
  };

  const handleRetryModule = async (module: "image" | "video" | "full") => {
    await retryKitModule(kitId, module);
    const updated = await fetchKit(kitId);
    if (updated) setKit(updated);
  };

  if (loadingInitial) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F8F8FA] text-center">
        <BrandLogo variant="lens-loader" height={42} />
        <p className="mt-4 text-[14px] font-medium text-[#6E6E73]">
          Satış kiti kokpiti hazırlanıyor...
        </p>
      </div>
    );
  }

  if (notFoundState || !kit) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F8F8FA] px-6 text-center text-[#111827]">
        <BrandLogo variant="navbar" height={26} />
        <h1 className="mt-7 text-[26px] font-bold tracking-[-0.03em]">
          Satış kiti bulunamadı
        </h1>
        <p className="mt-2 max-w-md text-[14.5px] text-[#6E6E73]">
          Bu bağlantı süresi dolmuş veya henüz oluşturulmamış olabilir. Yeni bir
          ürün linkiyle canlı analiz başlatabilirsiniz.
        </p>
        <div className="mt-6 flex items-center gap-3">
          <Link
            href="/"
            className="btn-brand-gradient rounded-[10px] px-5 py-2.5 text-[13.5px] font-semibold text-white"
          >
            Yeni Analiz Başlat
          </Link>
          <Link
            href={`/kit/${DEMO_SAMPLE_KIT_ID}`}
            className="apple-transition rounded-[10px] border border-black/[0.1] bg-white px-5 py-2.5 text-[13.5px] font-medium text-[#111827] hover:bg-[#F3F4F6]"
          >
            Örnek Kiti Aç
          </Link>
        </div>
      </div>
    );
  }

  const basePrice = kit.product.primaryPrice ?? kit.market?.medianPrice ?? 0;
  const inStockCount = kit.market
    ? kit.market.listings.filter((l) => l.inStock).length
    : 0;
  const totalStores = kit.market?.listings.length ?? 0;
  const rankInMarket = kit.market
    ? kit.market.listings.findIndex((l) => l.isPrimarySource) + 1 ||
      Math.max(1, Math.ceil(totalStores / 2))
    : 0;
  const medianDeltaPct =
    kit.market && kit.market.medianPrice > 0 && basePrice > 0
      ? ((basePrice - kit.market.medianPrice) / kit.market.medianPrice) * 100
      : 0;

  const isStillLoading =
    kit.status !== "completed" && kit.status !== "failed";

  const isHeroScanning =
    kit.status === "queued" ||
    kit.status === "identity" ||
    (!kit.media.usageImageUrl &&
      !kit.product.originalImageUrl &&
      isStillLoading);

  const tabs: Array<{ id: WorkspaceTab; label: string }> = [
    { id: "overview", label: "Genel Bakış" },
    { id: "market", label: "Pazar & Fiyat Simülatörü" },
    { id: "voice", label: "Müşteri Sesi" },
    { id: "pdp", label: "Satış Sayfası & Kanal Çıktısı" },
    { id: "full", label: "Tüm Rapor" },
  ];

  const renderPriorityActionsPanel = (compactList: boolean) => (
    <div id="oncelikli-aksiyonlar" className="panel h-fit scroll-mt-32 p-6">
      <div className="section-eyebrow">02 / ÖNCELİKLİ 3 TİCARİ AKSİYON</div>
      <h2 className="mt-1 text-[17px] font-semibold tracking-[-0.02em] text-[#111827]">
        İlk Müdahale Kararları
      </h2>

      {kit.priorityActions.length > 0 ? (
        <div
          className={
            compactList
              ? "animate-optical-reveal mt-4 divide-y divide-black/[0.07]"
              : "animate-optical-reveal mt-4 grid grid-cols-1 gap-4 md:grid-cols-3"
          }
        >
          {kit.priorityActions.map((action) => (
            <article
              key={action.rank}
              className={
                compactList
                  ? "py-4 first:pt-0 last:pb-0"
                  : "rounded-[12px] border border-black/[0.07] bg-[#F8F8FA] p-4"
              }
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="tabular-nums text-[12px] font-bold text-[#86868B]">
                    0{action.rank}
                  </span>
                  <span className="rounded-[6px] bg-[#F6F3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#5B21B6] uppercase">
                    {action.category}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    openSourcesDrawer(action.sourceIds, action.title)
                  }
                  className="apple-transition inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#5B21B6] hover:text-[#3B0764]"
                >
                  <span>
                    {formatSourceChipLabel(action.sourceIds, kit.sources)}
                  </span>
                  <ArrowUpRight className="h-3 w-3" />
                </button>
              </div>
              <h3 className="mt-2 text-[14px] font-semibold leading-[1.35] text-[#111827]">
                {action.title}
              </h3>
              <p className="mt-1 text-[12.5px] leading-[1.48] text-[#4B5563]">
                {action.rationale}
              </p>
            </article>
          ))}
        </div>
      ) : isStillLoading ? (
        <div className="mt-4 space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="glass-shimmer h-16 rounded-[10px]" />
          ))}
        </div>
      ) : (
        <p className="mt-4 rounded-[10px] border border-black/[0.06] bg-[#F8F8FA] px-4 py-3 text-[13px] text-[#6E6E73]">
          Doğrulanmış kayıt bulunamadı
        </p>
      )}
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F8F8FA] text-[#111827]">
      <Navbar
        mode="dashboard"
        kit={kit}
        showDockedProduct={isDocked}
        onOpenSources={() => openSourcesDrawer([], "Tüm Doğrulanmış Kaynaklar")}
        onOpenVideo={handlePlayVideoInline}
      />

      <LiveScanOrchestrator kit={kit} />

      {/* A. ÜRÜN KOMUT HERO'SU */}
      <section className="mx-auto max-w-[1320px] px-5 pt-6 md:px-8">
        <div className="panel grid grid-cols-1 items-center gap-6 p-5 md:grid-cols-12 md:p-6">
          {/* Sol (4 sütun): Görsel + Yerinde Video */}
          <div className="relative aspect-[4/3] w-full overflow-hidden rounded-[12px] border border-black/[0.08] bg-[#F3F4F6] md:col-span-4">
            {isHeroScanning ? (
              <div className="glass-shimmer flex h-full w-full flex-col items-center justify-center p-4 text-center">
                <BrandLogo variant="lens-loader" height={42} />
                <span className="mt-3 text-[12px] font-semibold text-[#5B21B6]">
                  Ürün taranıyor...
                </span>
              </div>
            ) : heroMediaMode === "video" && kit.media.videoUrl ? (
              <div className="animate-spring-pop relative h-full w-full bg-white">
                <video
                  key={
                    heroVideoVariant === "raw" && kit.media.rawVideoUrl
                      ? kit.media.rawVideoUrl
                      : kit.media.videoUrl
                  }
                  src={
                    heroVideoVariant === "raw" && kit.media.rawVideoUrl
                      ? kit.media.rawVideoUrl
                      : kit.media.videoUrl
                  }
                  poster={
                    heroVideoVariant === "raw"
                      ? kit.media.videoCoverUrl || undefined
                      : undefined
                  }
                  controls
                  autoPlay
                  loop
                  muted={heroVideoMuted}
                  playsInline
                  className="h-full w-full object-cover"
                />
                {kit.media.rawVideoUrl && (
                  <div className="absolute bottom-2.5 left-2.5 z-10 inline-flex rounded-[6px] bg-black/70 p-0.5 text-[10.5px] font-medium text-white backdrop-blur-md">
                    <button
                      type="button"
                      onClick={() => setHeroVideoVariant("sales")}
                      className={`apple-transition rounded-[4px] px-2 py-0.5 ${
                        heroVideoVariant === "sales"
                          ? "bg-white font-semibold text-[#111827]"
                          : "text-white/80 hover:text-white"
                      }`}
                    >
                      Özellikli
                    </button>
                    <button
                      type="button"
                      onClick={() => setHeroVideoVariant("raw")}
                      className={`apple-transition rounded-[4px] px-2 py-0.5 ${
                        heroVideoVariant === "raw"
                          ? "bg-white font-semibold text-[#111827]"
                          : "text-white/80 hover:text-white"
                      }`}
                    >
                      Düz
                    </button>
                  </div>
                )}
                <div className="absolute bottom-2.5 right-2.5 z-10 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setHeroVideoMuted((m) => !m)}
                    aria-label={heroVideoMuted ? "Sesi aç" : "Sesi kapat"}
                    className="apple-transition flex h-7 w-7 items-center justify-center rounded-[6px] bg-black/65 text-white backdrop-blur-md hover:bg-black/85"
                  >
                    {heroVideoMuted ? (
                      <VolumeX className="h-3.5 w-3.5" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <a
                    href={
                      heroVideoVariant === "raw" && kit.media.rawVideoUrl
                        ? kit.media.rawVideoUrl
                        : kit.media.videoUrl
                    }
                    download={
                      heroVideoVariant === "raw"
                        ? "bakbence-duz-video.mp4"
                        : "bakbence-satis-videosu.mp4"
                    }
                    className="apple-transition inline-flex items-center gap-1 rounded-[6px] bg-black/65 px-2 py-1 text-[11px] font-semibold text-white backdrop-blur-md hover:bg-black/85"
                  >
                    <Download className="h-3 w-3" />
                    <span>MP4</span>
                  </a>
                </div>
              </div>
            ) : (
              <div
                key={heroMediaMode}
                className="animate-spring-pop h-full w-full"
              >
                <ProductImage
                  src={
                    heroMediaMode === "usage"
                      ? kit.media.usageImageUrl || kit.product.originalImageUrl
                      : kit.product.originalImageUrl
                  }
                  alt={kit.product.name}
                  fit={heroMediaMode === "original" ? "contain" : "cover"}
                  className={`h-full w-full ${
                    heroMediaMode === "original" ? "bg-white p-4" : ""
                  }`}
                />
              </div>
            )}

            {!isHeroScanning && (
              <div className="absolute right-2.5 top-2.5 z-10 inline-flex rounded-[6px] bg-white/92 p-0.5 text-[11px] font-medium shadow-xs backdrop-blur-md">
                <button
                  type="button"
                  onClick={() => setHeroMediaMode("usage")}
                  className={`apple-transition rounded-[5px] px-2 py-0.5 ${
                    heroMediaMode === "usage"
                      ? "bg-[#111827] font-semibold text-white"
                      : "text-[#6E6E73] hover:text-[#111827]"
                  }`}
                >
                  Kullanım
                </button>
                <button
                  type="button"
                  disabled={!kit.media.videoUrl}
                  onClick={() => setHeroMediaMode("video")}
                  className={`apple-transition rounded-[5px] px-2 py-0.5 disabled:opacity-40 ${
                    heroMediaMode === "video"
                      ? "bg-[#5B21B6] font-semibold text-white"
                      : "text-[#6E6E73] hover:text-[#111827]"
                  }`}
                >
                  Video
                </button>
                <button
                  type="button"
                  onClick={() => setHeroMediaMode("original")}
                  className={`apple-transition rounded-[5px] px-2 py-0.5 ${
                    heroMediaMode === "original"
                      ? "bg-[#111827] font-semibold text-white"
                      : "text-[#6E6E73] hover:text-[#111827]"
                  }`}
                >
                  Orijinal
                </button>
              </div>
            )}

            {!isHeroScanning &&
              heroMediaMode !== "video" &&
              kit.media.videoStatus === "ready" &&
              kit.media.videoUrl && (
                <button
                  type="button"
                  onClick={() => setHeroMediaMode("video")}
                  className="apple-transition absolute bottom-2.5 left-2.5 z-10 inline-flex items-center gap-1.5 rounded-[8px] bg-[#111827]/88 px-3 py-1.5 text-[11.5px] font-semibold text-white backdrop-blur-md hover:bg-[#5B21B6]"
                >
                  <Play className="h-3 w-3 fill-current" />
                  <span className="tabular-nums">
                    {kit.media.videoDurationSec ?? 6} sn
                  </span>
                </button>
              )}
          </div>

          {/* Sağ (8 sütun): Kimlik + 3 Tıklanabilir Navigasyon Özet Kartı */}
          <div className="flex flex-col justify-between md:col-span-8">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="section-eyebrow">
                  {kit.product.brand
                    ? `${kit.product.brand} · ${kit.product.variantLock}`
                    : kit.product.variantLock}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#047857]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                  Varyant Kilitli
                </span>
                {kit.product.originalUrl && (
                  <a
                    href={kit.product.originalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="apple-transition inline-flex items-center gap-0.5 text-[12px] font-semibold text-[#5B21B6] hover:text-[#3B0764]"
                  >
                    <span>{kit.product.originalSite}</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>

              <h1 className="mt-2 text-[24px] font-bold leading-[1.16] tracking-[-0.03em] text-[#111827] md:text-[29px]">
                {kit.product.name}
              </h1>
            </div>

            {/* 3 İnteraktif Tıklanabilir Özet Kartı */}
            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              {/* 1. Pazar Konumu -> Simülatör */}
              <button
                type="button"
                onClick={() => handleSelectTab("market")}
                className="group apple-transition relative rounded-[12px] border border-black/[0.07] bg-[#F8F8FA] p-4 text-left hover:border-[#5B21B6]/40 hover:bg-white"
              >
                <ArrowRight className="apple-transition absolute right-3.5 top-3.5 h-3.5 w-3.5 text-[#5B21B6] opacity-0 group-hover:translate-x-0.5 group-hover:opacity-100" />
                <div className="text-[11.5px] font-medium text-[#6E6E73]">
                  Pazar Konumu
                </div>
                <div className="tabular-nums mt-1 whitespace-nowrap text-[22px] font-bold tracking-[-0.03em] text-[#111827]">
                  {formatTryInline(basePrice)}
                </div>
                <div className="tabular-nums mt-0.5 text-[11.5px] font-medium text-[#5B21B6]">
                  {kit.market
                    ? `${formatMedianRelationTr(medianDeltaPct)} · ${rankInMarket}/${totalStores}`
                    : "Pazar taranıyor"}
                </div>
              </button>

              {/* 2. Rekabet & Stok -> Mağaza Tablosu */}
              <button
                type="button"
                onClick={() =>
                  handleSelectTab("market", "magaza-karsilastirma")
                }
                className="group apple-transition relative rounded-[12px] border border-black/[0.07] bg-[#F8F8FA] p-4 text-left hover:border-[#5B21B6]/40 hover:bg-white"
              >
                <ArrowRight className="apple-transition absolute right-3.5 top-3.5 h-3.5 w-3.5 text-[#5B21B6] opacity-0 group-hover:translate-x-0.5 group-hover:opacity-100" />
                <div className="text-[11.5px] font-medium text-[#6E6E73]">
                  Rekabet &amp; Stok
                </div>
                <div className="tabular-nums mt-1 whitespace-nowrap text-[22px] font-bold tracking-[-0.03em] text-[#111827]">
                  {inStockCount} / {totalStores}{" "}
                  <span className="text-[13px] font-semibold text-[#10B981]">
                    Stokta
                  </span>
                </div>
                <div className="tabular-nums mt-0.5 whitespace-nowrap text-[11.5px] text-[#6E6E73]">
                  {kit.market
                    ? `${formatTryInline(kit.market.minPrice)} – ${formatTryInline(kit.market.maxPrice)} aralığı`
                    : "Stok doğrulanıyor"}
                </div>
              </button>

              {/* 3. İlk Müdahale -> Öncelikli Aksiyonlar (+ Kaynaklar stopPropagation) */}
              <div
                role="button"
                tabIndex={0}
                onClick={() =>
                  handleSelectTab("overview", "oncelikli-aksiyonlar")
                }
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleSelectTab("overview", "oncelikli-aksiyonlar");
                  }
                }}
                className="group apple-transition relative cursor-pointer rounded-[12px] border border-black/[0.07] bg-[#F8F8FA] p-4 text-left hover:border-[#5B21B6]/40 hover:bg-white"
              >
                <ArrowRight className="apple-transition absolute right-3.5 top-3.5 h-3.5 w-3.5 text-[#5B21B6] opacity-0 group-hover:translate-x-0.5 group-hover:opacity-100" />
                <div className="text-[11.5px] font-medium text-[#6E6E73]">
                  İlk Müdahale
                </div>
                <div className="tabular-nums mt-1 whitespace-nowrap text-[22px] font-bold tracking-[-0.03em] text-[#111827]">
                  {kit.priorityActions.length || 3} Öncelikli Aksiyon
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openSourcesDrawer([], "Tüm Doğrulanmış Kaynaklar");
                  }}
                  className="tabular-nums mt-0.5 text-[11.5px] font-medium text-[#6E6E73] underline decoration-black/15 underline-offset-2 hover:text-[#5B21B6] hover:decoration-[#5B21B6]"
                >
                  {kit.sources.length} doğrulanmış kaynak
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* B. HER ZAMAN SOLA YASLI STICKY SEKME ŞERİDİ (Sıfır görünmez sol boşluk) */}
      <div
        ref={tabBarRef}
        className="sticky top-[58px] z-30 mt-5 border-y border-black/[0.08] bg-white/95 backdrop-blur-xl"
      >
        <div className="mx-auto flex max-w-[1320px] items-center justify-start px-5 md:px-8">
          <nav
            aria-label="Satış Kiti Görünümleri"
            className="-mb-px flex items-center justify-start gap-1 overflow-x-auto"
          >
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectTab(tab.id)}
                  className={`apple-transition shrink-0 border-b-2 px-3.5 py-3 text-[13px] font-medium ${
                    isActive
                      ? "border-[#5B21B6] font-semibold text-[#111827]"
                      : "border-transparent text-[#6E6E73] hover:text-[#111827]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* ANA KOKPİT ALANI */}
      <main className="mx-auto max-w-[1320px] px-5 py-6 pb-20 md:px-8">
        {kit.status === "failed" && kit.errors?.identity && (
          <div className="panel mb-6 flex flex-col items-start justify-between gap-4 border-[#EF4444]/30 p-5 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#EF4444]" />
              <div>
                <div className="text-[14.5px] font-semibold text-[#111827]">
                  Ürün sayfası okunamadı
                </div>
                <p className="mt-0.5 text-[13px] text-[#6E6E73]">
                  {kit.errors.identity}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleRetryModule("full")}
              className="btn-brand-gradient inline-flex shrink-0 items-center gap-2 rounded-[10px] px-4 py-2 text-[12.5px] font-semibold text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Tekrar Dene</span>
            </button>
          </div>
        )}

        {/* SEKME 1: GENEL BAKIŞ */}
        {activeTab === "overview" && (
          <div className="animate-optical-reveal space-y-6">
            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <MarketCard
                  kit={kit}
                  mode="overview"
                  onOpenSimulator={() => handleSelectTab("market")}
                />
              </div>
              <div className="lg:col-span-5">
                {renderPriorityActionsPanel(true)}
              </div>
            </div>

            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
              <div className="lg:col-span-6">
                <MediaStudioCard
                  kit={kit}
                  onRetryMedia={(mod) => void handleRetryModule(mod)}
                />
              </div>

              {/* 04 / MÜŞTERİ SESİ ÖZETİ */}
              <div className="panel h-fit p-6 lg:col-span-6">
                <div className="section-eyebrow">04 / MÜŞTERİ SESİ ÖZETİ</div>
                <h2 className="mt-1 text-[17px] font-semibold tracking-[-0.02em] text-[#111827]">
                  Öne Çıkan Sinyaller
                </h2>

                {(() => {
                  const voice = kit.customerVoice;
                  const hasAnyVoiceSignal = Boolean(
                    voice &&
                      (voice.praised.length > 0 ||
                        voice.complaints.length > 0 ||
                        voice.topQuestions.length > 0)
                  );

                  if (!voice && isStillLoading) {
                    return (
                      <div className="mt-4 space-y-3">
                        <div className="glass-shimmer h-14 rounded-[10px]" />
                        <div className="glass-shimmer h-14 rounded-[10px]" />
                      </div>
                    );
                  }

                  if (!hasAnyVoiceSignal || !voice) {
                    return (
                      <p className="mt-4 rounded-[10px] border border-black/[0.06] bg-[#F8F8FA] px-4 py-3 text-[13px] text-[#6E6E73]">
                        Doğrulanmış kayıt bulunamadı
                      </p>
                    );
                  }

                  return (
                    <div className="mt-4 divide-y divide-black/[0.07]">
                      {voice.praised[0] && (
                        <div className="flex items-start gap-3 py-3.5 first:pt-1">
                          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] bg-[#ECFDF5] text-[14px] font-bold text-[#10B981]">
                            +
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <div className="text-[13.5px] font-semibold text-[#111827]">
                                {voice.praised[0].title}
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  openSourcesDrawer(
                                    voice.praised[0].sourceIds,
                                    voice.praised[0].title
                                  )
                                }
                                className="apple-transition inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-[#5B21B6] hover:text-[#3B0764]"
                              >
                                <span>
                                  {formatSourceChipLabel(
                                    voice.praised[0].sourceIds,
                                    kit.sources
                                  )}
                                </span>
                                <ArrowUpRight className="h-3 w-3" />
                              </button>
                            </div>
                            <p className="mt-0.5 line-clamp-1 text-[12.5px] text-[#6E6E73]">
                              {voice.praised[0].summary}
                            </p>
                          </div>
                        </div>
                      )}

                      {voice.complaints[0] && (
                        <div className="flex items-start gap-3 py-3.5">
                          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] bg-[#FEF2F2] text-[14px] font-bold text-[#EF4444]">
                            −
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <div className="text-[13.5px] font-semibold text-[#111827]">
                                {voice.complaints[0].title}
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  openSourcesDrawer(
                                    voice.complaints[0].sourceIds,
                                    voice.complaints[0].title
                                  )
                                }
                                className="apple-transition inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-[#5B21B6] hover:text-[#3B0764]"
                              >
                                <span>
                                  {formatSourceChipLabel(
                                    voice.complaints[0].sourceIds,
                                    kit.sources
                                  )}
                                </span>
                                <ArrowUpRight className="h-3 w-3" />
                              </button>
                            </div>
                            <p className="mt-0.5 line-clamp-1 text-[12.5px] text-[#6E6E73]">
                              {voice.complaints[0].summary}
                            </p>
                          </div>
                        </div>
                      )}

                      {voice.topQuestions[0] && (
                        <div className="flex items-start gap-3 py-3.5 last:pb-1">
                          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] bg-[#F6F3FF] text-[13px] font-bold text-[#5B21B6]">
                            ?
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <div className="text-[13.5px] font-semibold text-[#111827]">
                                {voice.topQuestions[0].question}
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  openSourcesDrawer(
                                    voice.topQuestions[0].sourceIds,
                                    voice.topQuestions[0].question
                                  )
                                }
                                className="apple-transition inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-[#5B21B6] hover:text-[#3B0764]"
                              >
                                <span>
                                  {formatSourceChipLabel(
                                    voice.topQuestions[0].sourceIds,
                                    kit.sources
                                  )}
                                </span>
                                <ArrowUpRight className="h-3 w-3" />
                              </button>
                            </div>
                            <p className="mt-0.5 line-clamp-1 text-[12.5px] text-[#6E6E73]">
                              Satın alma öncesi en sık yöneltilen müşteri sorusu
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}

                <div className="mt-3 border-t border-black/[0.06] pt-3.5">
                  <button
                    type="button"
                    onClick={() => handleSelectTab("voice")}
                    className="apple-transition inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#5B21B6] hover:text-[#3B0764]"
                  >
                    <span>Tüm Müşteri Sesini İncele</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* SEKME 2: PAZAR & FİYAT SİMÜLATÖRÜ */}
        {activeTab === "market" && (
          <div className="animate-optical-reveal">
            <MarketCard kit={kit} mode="simulator" />
          </div>
        )}

        {/* SEKME 3: MÜŞTERİ SESİ */}
        {activeTab === "voice" && (
          <div className="animate-optical-reveal">
            <CustomerVoiceView
              kit={kit}
              onInspectSources={openSourcesDrawer}
              onJumpToFaq={handleJumpToFaq}
            />
          </div>
        )}

        {/* SEKME 4: SATIŞ SAYFASI & KANAL ÇIKTISI */}
        {activeTab === "pdp" && (
          <div className="animate-optical-reveal">
            <PdpPreviewView
              kit={kit}
              defaultHighlightFaq={highlightFaqOnPdp}
            />
          </div>
        )}

        {/* SEKME 5: TÜM RAPOR */}
        {activeTab === "full" && (
          <div className="animate-optical-reveal space-y-8">
            {renderPriorityActionsPanel(false)}

            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <MarketCard kit={kit} mode="simulator" />
              </div>
              <div className="lg:col-span-5">
                <MediaStudioCard
                  kit={kit}
                  onRetryMedia={(mod) => void handleRetryModule(mod)}
                />
              </div>
            </div>

            <CustomerVoiceView
              kit={kit}
              onInspectSources={openSourcesDrawer}
              onJumpToFaq={handleJumpToFaq}
            />

            <PdpPreviewView kit={kit} />

            <section className="panel overflow-hidden">
              <div className="border-b border-black/[0.07] px-6 py-4">
                <div className="section-eyebrow">05 / KAYNAK İZİ DİZİNİ</div>
                <h2 className="mt-0.5 text-[16px] font-semibold tracking-[-0.02em] text-[#111827]">
                  Doğrulanmış Sayfalar ({kit.sources.length})
                </h2>
              </div>
              <div className="divide-y divide-black/[0.06]">
                {kit.sources.map((src) => (
                  <div
                    key={src.id}
                    className="apple-transition flex flex-col justify-between gap-2 px-6 py-3.5 hover:bg-[#F8F8FA] sm:flex-row sm:items-center"
                  >
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-[13.5px] font-semibold text-[#111827]">
                        {src.siteName}
                      </span>
                      <span className="rounded-[6px] bg-[#F6F3FF] px-2 py-0.5 text-[11px] font-semibold text-[#5B21B6]">
                        {DATA_TYPE_LABELS[src.dataType] || src.dataType}
                      </span>
                    </div>
                    <div className="flex items-center gap-4 text-[12px]">
                      <span className="tabular-nums text-[#86868B]">
                        {formatDateTr(src.fetchedAt)}
                      </span>
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-[#5B21B6] hover:text-[#3B0764]"
                      >
                        <span>Sayfayı Aç</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}
      </main>

      <SourceInspectorDrawer
        open={drawerOpen}
        sources={kit.sources}
        listings={kit.market?.listings}
        productImageUrl={kit.product.originalImageUrl}
        highlightedIds={drawerSourceIds}
        contextLabel={drawerContext}
        onClose={() => setDrawerOpen(false)}
      />
    </div>
  );
}
