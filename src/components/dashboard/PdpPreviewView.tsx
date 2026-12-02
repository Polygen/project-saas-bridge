"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Copy,
  Play,
  ShieldCheck,
  Truck,
  AlertTriangle,
} from "lucide-react";
import type { SalesKitData } from "@/types/frontend-kit";
import { ProductImage } from "@/components/ProductImage";
import { formatTryInline } from "@/components/dashboard/PriceDotAxis";

interface PdpPreviewViewProps {
  kit: SalesKitData;
  defaultHighlightFaq?: boolean;
}

type HighlightRegion = "title" | "description" | "faq" | null;
type MediaThumb = "usage" | "original" | "video";
type ChannelId = "own" | "trendyol" | "hepsiburada" | "amazon";
type ExportFormat = "text" | "html" | "csv";

const CHANNELS: Array<{ id: ChannelId; label: string; maxTitle: number | null }> = [
  { id: "own", label: "Kendi Siteniz", maxTitle: null },
  { id: "trendyol", label: "Trendyol", maxTitle: 100 },
  { id: "hepsiburada", label: "Hepsiburada", maxTitle: 120 },
  { id: "amazon", label: "Amazon TR", maxTitle: 200 },
];

function trimTitleSmart(title: string, maxLen: number): string {
  if (title.length <= maxLen) return title;
  const cut = title.slice(0, maxLen - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return (lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trim();
}

/**
 * Hover titremesi tamamen kaldırıldı:
 * Yalnızca sağdaki bir bloğa bilinçli tıklandığında sol önizlemedeki karşılığı
 * sıfır boyut değişimiyle (yalnızca ince #F6F3FF arka plan) 2.5 sn işaretlenir.
 */
export function PdpPreviewView({
  kit,
  defaultHighlightFaq = false,
}: PdpPreviewViewProps) {
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [channel, setChannel] = useState<ChannelId>("own");
  const [compareMode, setCompareMode] = useState<"kit" | "standard">("kit");
  const [selectedRegion, setSelectedRegion] = useState<HighlightRegion>(
    defaultHighlightFaq ? "faq" : null
  );
  const [activeThumb, setActiveThumb] = useState<MediaThumb>("usage");
  const [faqOpen, setFaqOpen] = useState(true);
  const [copyFormat, setCopyFormat] = useState<ExportFormat>("text");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [openRightBlock, setOpenRightBlock] = useState<HighlightRegion>("title");

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const triggerDeliberateHighlight = (region: HighlightRegion) => {
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    if (selectedRegion === region) {
      setSelectedRegion(null);
      return;
    }
    setSelectedRegion(region);
    if (region === "faq") setFaqOpen(true);
    highlightTimerRef.current = setTimeout(() => {
      setSelectedRegion(null);
    }, 2500);
  };

  const copy = kit.salesCopy;

  const adapted = useMemo(() => {
    if (!copy) return null;
    if (channel === "trendyol") {
      const title = trimTitleSmart(copy.optimizedTitle, 96);
      return {
        title,
        maxChars: 100,
        complianceLabel: "Uyumlu ✓",
        description: copy.shortDescription,
        bullets: copy.bulletHighlights,
        attributeChips: [
          kit.product.variantLock.split("·")[0]?.trim() || "Orijinal Varyant",
          "7.3 L Kapasite",
          "Bulaşık Makinesi Uyumlu",
          "2 Yıl Distribütör Garantili",
        ],
      };
    }
    if (channel === "hepsiburada") {
      const title = trimTitleSmart(copy.optimizedTitle, 118);
      return {
        title,
        maxChars: 120,
        complianceLabel: "SEO Uyumlu ✓",
        description: copy.shortDescription,
        bullets: copy.bulletHighlights,
        attributeChips: [],
      };
    }
    if (channel === "amazon") {
      const title = trimTitleSmart(copy.optimizedTitle, 196);
      const amazonBullets = [
        `YÜKSEK KAPASİTE: ${copy.bulletHighlights[0] || "Geniş aile boyu kullanım."}`,
        `ÖNE ÇIKAN TEKNOLOJİ: ${copy.bulletHighlights[1] || "Düşük yağlı çıtır pişirme."}`,
        `NET ÖLÇÜ VE YERLEŞİM: ${copy.bulletHighlights[2] || "Tezgâh ölçüsü şeffaf belirtilmiştir."}`,
        `KOLAY TEMİZLİK: ${copy.bulletHighlights[3] || "Çıkarılabilir parçalar bulaşık makinesine uygundur."}`,
        `ORİJİNAL VARYANT KİLİDİ: ${kit.product.brand} ${kit.product.variantLock} resmi garantili ürün.`,
      ];
      return {
        title,
        maxChars: 200,
        complianceLabel: "Stil Rehberi Uyumlu ✓",
        description: copy.shortDescription,
        bullets: amazonBullets,
        attributeChips: [],
      };
    }
    return {
      title: copy.optimizedTitle,
      maxChars: null,
      complianceLabel: "Dönüşüm Odaklı",
      description: copy.shortDescription,
      bullets: copy.bulletHighlights,
      attributeChips: [],
    };
  }, [channel, copy, kit.product.brand, kit.product.variantLock]);

  if (!copy || !adapted) {
    return <div className="panel glass-shimmer h-80 p-6" />;
  }

  const channelLabel =
    CHANNELS.find((c) => c.id === channel)?.label || "Kendi Siteniz";

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore
    }
  };

  const handleCopyAll = () => {
    if (copyFormat === "html") {
      const html = `<h1>${adapted.title}</h1>\n<p>${adapted.description}</p>\n<ul>\n${adapted.bullets
        .map((b) => `  <li>${b}</li>`)
        .join("\n")}\n</ul>\n<h3>${copy.topFaqQuestion}</h3>\n<p>${copy.topFaqAnswer}</p>`;
      void handleCopy("all", html);
      return;
    }

    if (copyFormat === "csv") {
      const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
      const csv = [
        "kanal,urun_adi,varyant,fiyat_try,optimize_baslik,kisa_aciklama,sss_soru,sss_cevap",
        [
          esc(channel),
          esc(kit.product.name),
          esc(kit.product.variantLock),
          kit.product.primaryPrice ?? "",
          esc(adapted.title),
          esc(adapted.description),
          esc(copy.topFaqQuestion),
          esc(copy.topFaqAnswer),
        ].join(","),
      ].join("\n");
      void handleCopy("all", csv);
      return;
    }

    const plain = [
      adapted.title,
      "",
      adapted.description,
      "",
      ...adapted.bullets.map((b) => `• ${b}`),
      "",
      `S: ${copy.topFaqQuestion}`,
      `C: ${copy.topFaqAnswer}`,
    ].join("\n");
    void handleCopy("all", plain);
  };

  // Sıfır boyut değişimi — yalnızca arka plan tonu geçişi
  const highlightTint = (region: HighlightRegion) =>
    compareMode === "kit" && selectedRegion === region
      ? "bg-[#F6F3FF]"
      : "bg-transparent";

  const titleFillPct = adapted.maxChars
    ? Math.min(100, Math.round((adapted.title.length / adapted.maxChars) * 100))
    : 75;

  return (
    <div className="animate-optical-reveal space-y-5">
      {/* Üst Kanal Seçici + Önce/Sonra */}
      <div className="panel flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="section-eyebrow mr-2">HEDEF KANAL</span>
          {CHANNELS.map((c) => {
            const active = c.id === channel;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => {
                  setChannel(c.id);
                  setCompareMode("kit");
                }}
                className={`apple-transition rounded-[8px] px-3 py-1.5 text-[12.5px] font-medium ${
                  active
                    ? "bg-[#111827] font-semibold text-white"
                    : "bg-[#F3F4F6] text-[#4B5563] hover:text-[#111827]"
                }`}
              >
                {c.label}
              </button>
            );
          })}
        </div>

        <div className="inline-flex rounded-[8px] bg-[#F3F4F6] p-0.5 text-[12px] font-medium">
          <button
            type="button"
            onClick={() => setCompareMode("standard")}
            className={`apple-transition rounded-[6px] px-3 py-1 ${
              compareMode === "standard"
                ? "bg-white font-semibold text-[#111827] shadow-2xs"
                : "text-[#6E6E73] hover:text-[#111827]"
            }`}
          >
            Standart Tedarikçi Sayfası
          </button>
          <button
            type="button"
            onClick={() => setCompareMode("kit")}
            className={`apple-transition rounded-[6px] px-3 py-1 ${
              compareMode === "kit"
                ? "bg-white font-semibold text-[#5B21B6] shadow-2xs"
                : "text-[#6E6E73] hover:text-[#111827]"
            }`}
          >
            bakbence Satış Kiti
          </button>
        </div>
      </div>

      {/* Ana 12 Sütunlu Split */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* SOL (7 sütun): Sakin, Sabit Canlı Önizleme */}
        <div className="panel overflow-hidden lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.07] bg-[#F8F8FA] px-5 py-3">
            <span className="text-[12.5px] font-semibold text-[#111827]">
              {compareMode === "standard"
                ? "Standart Tedarikçi Sayfası"
                : `${channelLabel} · Canlı Önizleme`}
            </span>

            {compareMode === "kit" && adapted.maxChars ? (
              <span className="tabular-nums rounded-[6px] bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-semibold text-[#047857]">
                {adapted.title.length} / {adapted.maxChars} ·{" "}
                {adapted.complianceLabel}
              </span>
            ) : compareMode === "standard" ? (
              <span className="inline-flex items-center gap-1 rounded-[6px] bg-[#FEF3C7] px-2.5 py-0.5 text-[11px] font-semibold text-[#92400E]">
                <AlertTriangle className="h-3 w-3" />
                Eksik Müşteri Sinyalleri
              </span>
            ) : (
              <span className="rounded-[6px] bg-[#ECFDF5] px-2.5 py-0.5 text-[11px] font-semibold text-[#047857]">
                Yayına Hazır
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-6 p-6 md:grid-cols-12">
            {/* Galeri */}
            <div className="md:col-span-5">
              <div className="aspect-square w-full overflow-hidden rounded-[10px] border border-black/[0.08] bg-[#F3F4F6]">
                {compareMode === "standard" ? (
                  <div className="flex h-full w-full items-center justify-center bg-white p-5">
                    <ProductImage
                      src={kit.product.originalImageUrl}
                      alt={kit.product.name}
                      fit="contain"
                      className="h-full w-full"
                    />
                  </div>
                ) : activeThumb === "video" && kit.media.videoUrl ? (
                  <video
                    src={kit.media.videoUrl}
                    poster={kit.media.videoCoverUrl || undefined}
                    controls
                    autoPlay
                    muted
                    playsInline
                    className="h-full w-full object-cover"
                  />
                ) : activeThumb === "original" ? (
                  <div className="flex h-full w-full items-center justify-center bg-white p-4">
                    <ProductImage
                      src={kit.product.originalImageUrl}
                      alt={kit.product.name}
                      fit="contain"
                      className="h-full w-full"
                    />
                  </div>
                ) : (
                  <ProductImage
                    src={
                      kit.media.usageImageUrl || kit.product.originalImageUrl
                    }
                    alt={kit.product.name}
                    fit="cover"
                    className="h-full w-full"
                  />
                )}
              </div>

              {compareMode === "kit" && (
                <div className="mt-2.5 grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveThumb("usage")}
                    className={`apple-transition aspect-square overflow-hidden rounded-[8px] border ${
                      activeThumb === "usage"
                        ? "border-[#5B21B6] ring-2 ring-[#5B21B6]/20"
                        : "border-black/[0.08] opacity-75 hover:opacity-100"
                    }`}
                  >
                    <ProductImage
                      src={kit.media.usageImageUrl}
                      alt="Kullanım"
                      fit="cover"
                      className="h-full w-full"
                    />
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveThumb("original")}
                    className={`apple-transition aspect-square overflow-hidden rounded-[8px] border bg-white p-1 ${
                      activeThumb === "original"
                        ? "border-[#5B21B6] ring-2 ring-[#5B21B6]/20"
                        : "border-black/[0.08] opacity-75 hover:opacity-100"
                    }`}
                  >
                    <ProductImage
                      src={kit.product.originalImageUrl}
                      alt="Orijinal"
                      fit="contain"
                      className="h-full w-full"
                    />
                  </button>

                  <button
                    type="button"
                    disabled={!kit.media.videoUrl}
                    onClick={() => setActiveThumb("video")}
                    className={`apple-transition relative flex aspect-square items-center justify-center overflow-hidden rounded-[8px] border bg-[#111827] text-white disabled:opacity-40 ${
                      activeThumb === "video"
                        ? "border-[#5B21B6] ring-2 ring-[#5B21B6]/20"
                        : "border-black/[0.08] opacity-85 hover:opacity-100"
                    }`}
                  >
                    <Play className="h-4 w-4 fill-current" />
                    <span className="absolute bottom-1 text-[9px] font-semibold uppercase">
                      {kit.media.videoDurationSec ?? 6} sn
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* Metin Önizleme (Sabit padding, sıfır kayma) */}
            <div className="space-y-3 md:col-span-7">
              {compareMode === "standard" ? (
                <>
                  <div>
                    <div className="text-[11px] font-semibold text-[#86868B] uppercase">
                      {kit.product.brand || kit.product.originalSite}
                    </div>
                    <h3 className="mt-1 text-[16px] font-semibold text-[#111827]">
                      {kit.product.name}
                    </h3>
                  </div>

                  <div className="border-y border-black/[0.06] py-3">
                    <span className="tabular-nums text-[20px] font-bold text-[#111827]">
                      {formatTryInline(
                        kit.product.primaryPrice ?? kit.market?.medianPrice
                      )}
                    </span>
                  </div>

                  <p className="text-[13px] leading-[1.55] text-[#6E6E73]">
                    {kit.product.brand} {kit.product.name}. Siyah renk, 2 yıl
                    garantili. Kutu içeriğinde kullanım kılavuzu yer alır.
                  </p>

                  <div className="rounded-[10px] border border-[#F59E0B]/25 bg-[#FFFBEB] p-3.5 text-[12px] text-[#92400E]">
                    <div className="font-semibold">
                      Tedarikçi metnindeki kritik eksikler:
                    </div>
                    <ul className="mt-1.5 space-y-1">
                      <li>• Gerçek tezgâh ölçüleri ve porsiyon hacmi yok</li>
                      <li>• Wi-Fi / bulaşık makinesi SSS yanıtı yok</li>
                      <li>• Yalnızca düz beyaz fon stüdyo fotoğrafı var</li>
                    </ul>
                  </div>
                </>
              ) : (
                <>
                  <div
                    className={`apple-transition rounded-[8px] px-2.5 py-2 ${highlightTint("title")}`}
                  >
                    <div className="text-[11px] font-semibold tracking-[0.04em] text-[#86868B] uppercase">
                      {kit.product.brand || kit.product.originalSite}
                    </div>
                    <h3 className="mt-1 text-[17px] font-bold leading-[1.32] tracking-[-0.02em] text-[#111827]">
                      {adapted.title}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-y border-black/[0.06] px-2.5 py-3">
                    <span className="tabular-nums whitespace-nowrap text-[22px] font-bold tracking-[-0.03em] text-[#111827]">
                      {formatTryInline(
                        kit.product.primaryPrice ?? kit.market?.medianPrice
                      )}
                    </span>

                    {channel === "hepsiburada" ? (
                      <div className="flex items-center gap-3 text-[11.5px] font-semibold text-[#047857]">
                        <span className="inline-flex items-center gap-1">
                          <Truck className="h-3.5 w-3.5" />
                          Aynı Gün Kargo
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <ShieldCheck className="h-3.5 w-3.5" />2 Yıl Garanti
                        </span>
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#10B981]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
                        Stokta · Hızlı Teslimat
                      </span>
                    )}
                  </div>

                  {channel === "trendyol" &&
                    adapted.attributeChips.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 px-2.5">
                        {adapted.attributeChips.map((chip) => (
                          <span
                            key={chip}
                            className="rounded-[6px] border border-black/[0.08] bg-[#F8F8FA] px-2.5 py-1 text-[11px] font-medium text-[#111827]"
                          >
                            {chip}
                          </span>
                        ))}
                      </div>
                    )}

                  <div
                    className={`apple-transition rounded-[8px] px-2.5 py-2 ${highlightTint("description")}`}
                  >
                    <p className="text-[13px] leading-[1.58] text-[#4B5563]">
                      {adapted.description}
                    </p>
                    {adapted.bullets.length > 0 && (
                      <ul className="mt-3 space-y-1.5 text-[12.5px] leading-[1.45] text-[#111827]">
                        {adapted.bullets.map((b, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#5B21B6]" />
                            <span>{b}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div
                    className={`apple-transition rounded-[8px] border-t border-black/[0.06] px-2.5 py-2.5 ${highlightTint("faq")}`}
                  >
                    <button
                      type="button"
                      onClick={() => setFaqOpen((o) => !o)}
                      className="flex w-full items-center justify-between gap-2 text-left text-[13px] font-semibold text-[#111827]"
                    >
                      <span>{copy.topFaqQuestion}</span>
                      <ChevronDown
                        className={`apple-transition h-4 w-4 shrink-0 text-[#6E6E73] ${
                          faqOpen ? "rotate-180" : ""
                        }`}
                      />
                    </button>
                    {faqOpen && (
                      <p className="mt-2 text-[12.5px] leading-[1.55] text-[#4B5563]">
                        {copy.topFaqAnswer}
                      </p>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>

        {/* SAĞ (5 sütun): Çıktı & Optimizasyon (Yalnızca Tıklama ile Vurgular, Sıfır Hover Titremesi) */}
        <div className="panel h-fit p-5 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.07] pb-4">
            <div className="inline-flex rounded-[8px] bg-[#F3F4F6] p-0.5 text-[11.5px] font-medium">
              {(
                [
                  { id: "text", label: "Metin" },
                  { id: "html", label: "HTML" },
                  { id: "csv", label: "CSV" },
                ] as const
              ).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => setCopyFormat(fmt.id)}
                  className={`apple-transition rounded-[6px] px-2.5 py-1 ${
                    copyFormat === fmt.id
                      ? "bg-white font-semibold text-[#111827] shadow-2xs"
                      : "text-[#6E6E73] hover:text-[#111827]"
                  }`}
                >
                  {fmt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleCopyAll}
              className="btn-brand-gradient inline-flex items-center gap-1.5 rounded-[8px] px-3.5 py-1.5 text-[12px] font-semibold text-white"
            >
              {copiedKey === "all" ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Kopyalandı</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  <span>Tümünü Kopyala</span>
                </>
              )}
            </button>
          </div>

          {/* 01 / 02 / 03 Müşteri Yorumları Ritmiyle Birebir Eşitlenen Sağ Panel */}
          <div className="mt-4 divide-y divide-black/[0.06]">
            {/* 01 Başlık */}
            <div className="py-4 first:pt-1">
              <div className="flex items-start gap-3">
                <span className="tabular-nums pt-0.5 text-[18px] font-semibold leading-none text-black/20">
                  01
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenRightBlock((b) =>
                          b === "title" ? null : "title"
                        );
                        triggerDeliberateHighlight("title");
                      }}
                      className="flex flex-1 items-center gap-1.5 text-left"
                    >
                      <span className="text-[14px] font-semibold text-[#111827]">
                        Optimize Başlık
                      </span>
                      <ChevronDown
                        className={`apple-transition h-3.5 w-3.5 text-[#86868B] ${
                          openRightBlock === "title" ? "rotate-180 text-[#5B21B6]" : ""
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopy("title", adapted.title)}
                      className="apple-transition inline-flex shrink-0 items-center gap-1 rounded-[6px] bg-[#F3F4F6] px-2 py-0.5 text-[11px] font-semibold text-[#4B5563] hover:bg-[#F6F3FF] hover:text-[#5B21B6]"
                    >
                      {copiedKey === "title" ? (
                        <>
                          <Check className="h-3 w-3 text-[#10B981]" />
                          <span>Kopyalandı</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Kopyala</span>
                        </>
                      )}
                    </button>
                  </div>

                  <p className="mt-1 text-[12.5px] leading-[1.45] text-[#6E6E73]">
                    {copy.titleRationale}
                  </p>

                  {adapted.maxChars && (
                    <div className="mt-2 flex items-center gap-2">
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-[#F3F4F6]">
                        <div
                          className="h-full rounded-full bg-[#10B981]"
                          style={{ width: `${titleFillPct}%` }}
                        />
                      </div>
                      <span className="tabular-nums text-[11px] font-semibold text-[#047857]">
                        {adapted.title.length} / {adapted.maxChars}
                      </span>
                    </div>
                  )}

                  {openRightBlock === "title" && (
                    <div className="animate-fade-up mt-2.5 rounded-[8px] bg-[#F8F8FA] px-3 py-2.5 text-[12.5px] font-medium leading-[1.45] text-[#111827]">
                      {adapted.title}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* 02 Açıklama */}
            <div className="py-4">
              <div className="flex items-start gap-3">
                <span className="tabular-nums pt-0.5 text-[18px] font-semibold leading-none text-black/20">
                  02
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenRightBlock((b) =>
                          b === "description" ? null : "description"
                        );
                        triggerDeliberateHighlight("description");
                      }}
                      className="flex flex-1 items-center gap-1.5 text-left"
                    >
                      <span className="text-[14px] font-semibold text-[#111827]">
                        Kısa Açıklama &amp; Maddeler
                      </span>
                      <ChevronDown
                        className={`apple-transition h-3.5 w-3.5 text-[#86868B] ${
                          openRightBlock === "description"
                            ? "rotate-180 text-[#5B21B6]"
                            : ""
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy(
                          "desc",
                          `${adapted.description}\n\n${adapted.bullets
                            .map((b) => `• ${b}`)
                            .join("\n")}`
                        )
                      }
                      className="apple-transition inline-flex shrink-0 items-center gap-1 rounded-[6px] bg-[#F3F4F6] px-2 py-0.5 text-[11px] font-semibold text-[#4B5563] hover:bg-[#F6F3FF] hover:text-[#5B21B6]"
                    >
                      {copiedKey === "desc" ? (
                        <>
                          <Check className="h-3 w-3 text-[#10B981]" />
                          <span>Kopyalandı</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Kopyala</span>
                        </>
                      )}
                    </button>
                  </div>

                  <p className="mt-1 text-[12.5px] leading-[1.45] text-[#6E6E73]">
                    {copy.descriptionRationale}
                  </p>

                  {openRightBlock === "description" && (
                    <div className="animate-fade-up mt-2.5 rounded-[8px] bg-[#F8F8FA] px-3 py-2.5 text-[12px] leading-[1.5] text-[#374151]">
                      <p>{adapted.description}</p>
                      <ul className="mt-2 space-y-1 text-[#111827]">
                        {adapted.bullets.map((b, idx) => (
                          <li key={idx}>• {b}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* 03 Soru & Cevap */}
            <div className="py-4 last:pb-0">
              <div className="flex items-start gap-3">
                <span className="tabular-nums pt-0.5 text-[18px] font-semibold leading-none text-black/20">
                  03
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenRightBlock((b) => (b === "faq" ? null : "faq"));
                        triggerDeliberateHighlight("faq");
                      }}
                      className="flex flex-1 items-center gap-1.5 text-left"
                    >
                      <span className="text-[14px] font-semibold text-[#111827]">
                        En Sık Sorulan Soru &amp; Cevap
                      </span>
                      <ChevronDown
                        className={`apple-transition h-3.5 w-3.5 text-[#86868B] ${
                          openRightBlock === "faq"
                            ? "rotate-180 text-[#5B21B6]"
                            : ""
                        }`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleCopy(
                          "faq",
                          `S: ${copy.topFaqQuestion}\nC: ${copy.topFaqAnswer}`
                        )
                      }
                      className="apple-transition inline-flex shrink-0 items-center gap-1 rounded-[6px] bg-[#F3F4F6] px-2 py-0.5 text-[11px] font-semibold text-[#4B5563] hover:bg-[#F6F3FF] hover:text-[#5B21B6]"
                    >
                      {copiedKey === "faq" ? (
                        <>
                          <Check className="h-3 w-3 text-[#10B981]" />
                          <span>Kopyalandı</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          <span>Kopyala</span>
                        </>
                      )}
                    </button>
                  </div>

                  <p className="mt-1 text-[12.5px] leading-[1.45] text-[#6E6E73]">
                    {copy.faqRationale}
                  </p>

                  {openRightBlock === "faq" && (
                    <div className="animate-fade-up mt-2.5 rounded-[8px] bg-[#F8F8FA] px-3 py-2.5 text-[12px] leading-[1.5] text-[#374151]">
                      <div className="font-semibold text-[#111827]">
                        S: {copy.topFaqQuestion}
                      </div>
                      <p className="mt-1">C: {copy.topFaqAnswer}</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
