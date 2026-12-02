"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Check,
  Download,
  Link2,
  Plus,
  BookOpen,
  AlertCircle,
  Play,
} from "lucide-react";
import type { SalesKitData } from "@/types/frontend-kit";
import { downloadKitPdf } from "@/lib/api-client";
import { BrandLogo } from "@/components/BrandLogo";
import { ProductImage } from "@/components/ProductImage";
import { formatTryInline } from "@/components/dashboard/PriceDotAxis";
import { DEMO_SAMPLE_KIT_ID } from "@/lib/sample-kit";

interface LandingNavbarProps {
  mode: "landing";
  remainingQuota: number;
  limitQuota: number;
  onOpenCreditModal: () => void;
}

interface DashboardNavbarProps {
  mode: "dashboard";
  kit: SalesKitData;
  showDockedProduct?: boolean;
  onOpenSources: () => void;
  onOpenVideo: () => void;
}

type NavbarProps = LandingNavbarProps | DashboardNavbarProps;

export function Navbar(props: NavbarProps) {
  const [copied, setCopied] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [videoElapsed, setVideoElapsed] = useState(0);

  const isVideoGenerating =
    props.mode === "dashboard" && props.kit.media.videoStatus === "generating";
  const createdAt = props.mode === "dashboard" ? props.kit.createdAt : "";

  useEffect(() => {
    if (!isVideoGenerating || !createdAt) return;
    const startMs = new Date(createdAt).getTime();
    const tick = () => {
      setVideoElapsed(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [isVideoGenerating, createdAt]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60)
      .toString()
      .padStart(2, "0");
    const s = (sec % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 4200);
  };

  const handleShare = async () => {
    try {
      const shareUrl =
        props.mode === "dashboard" && props.kit.shareToken
          ? `${window.location.origin}/share/${props.kit.shareToken}`
          : window.location.href;
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast("Bağlantı kopyalanamadı. Adres çubuğundan paylaşabilirsiniz.");
    }
  };

  const handleDownloadPdf = async () => {
    if (props.mode !== "dashboard" || downloadingPdf) return;
    setDownloadingPdf(true);
    try {
      const result = await downloadKitPdf(props.kit.id, props.kit.product.name);
      if (!result.ok && result.error) {
        showToast(result.error);
      }
    } catch {
      showToast("PDF indirilirken bir hata oluştu.");
    } finally {
      setDownloadingPdf(false);
    }
  };

  const basePrice =
    props.mode === "dashboard"
      ? (props.kit.product.primaryPrice ?? props.kit.market?.medianPrice ?? 0)
      : 0;

  return (
    <>
      <header className="sticky top-0 z-40 h-[58px] w-full border-b border-black/[0.08] bg-white/94 backdrop-blur-xl">
        <div className="mx-auto flex h-full max-w-[1320px] items-center justify-between gap-4 px-5 md:px-8">
          {/* Sol: Logo + Yeni Analiz + Aşağı kaydırılınca beliren Docked Ürün Bilgisi */}
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href="/"
              className="apple-transition flex shrink-0 items-center opacity-95 hover:opacity-100"
              aria-label="bakbence ana sayfa"
            >
              <BrandLogo
                variant={props.mode === "landing" ? "reveal" : "navbar"}
                height={24}
              />
            </Link>

            {props.mode === "dashboard" && (
              <>
                <span className="hidden h-4 w-px shrink-0 bg-black/[0.12] sm:inline-block" />
                <Link
                  href="/"
                  className="apple-transition hidden shrink-0 items-center gap-1 rounded-[8px] border border-black/[0.08] bg-[#F8F8FA] px-2.5 py-1 text-[12px] font-medium text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827] sm:inline-flex"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Yeni Analiz</span>
                </Link>

                {/* Scroll >= 140px olunca yumuşakça Navbar'a yerleşen ürün özeti */}
                <button
                  type="button"
                  onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
                  title="Üst ürün özetine dön"
                  className={`apple-transition hidden min-w-0 items-center gap-2.5 rounded-[8px] px-2 py-1 text-left hover:bg-[#F3F4F6] lg:flex ${
                    props.showDockedProduct
                      ? "pointer-events-auto translate-y-0 opacity-100"
                      : "pointer-events-none -translate-y-1.5 opacity-0"
                  }`}
                >
                  <span className="h-4 w-px shrink-0 bg-black/[0.1]" />
                  <div className="h-[30px] w-[30px] shrink-0 overflow-hidden rounded-[6px] border border-black/[0.08] bg-white p-0.5">
                    <ProductImage
                      src={props.kit.product.originalImageUrl}
                      alt={props.kit.product.name}
                      fit="contain"
                      className="h-full w-full"
                    />
                  </div>
                  <div className="flex min-w-0 items-baseline gap-2">
                    <span className="max-w-[230px] truncate text-[12.5px] font-semibold text-[#111827]">
                      {props.kit.product.name}
                    </span>
                    <span className="tabular-nums shrink-0 text-[12px] font-bold text-[#5B21B6]">
                      {formatTryInline(basePrice)}
                    </span>
                  </div>
                </button>
              </>
            )}
          </div>

          {/* Orta: Sadece Landing'de menü */}
          {props.mode === "landing" && (
            <nav
              aria-label="Ana menü"
              className="hidden items-center gap-7 text-[13.5px] font-medium text-[#6E6E73] md:flex"
            >
              <Link
                href={`/kit/${DEMO_SAMPLE_KIT_ID}`}
                className="apple-transition hover:text-[#111827]"
              >
                Örnek Çıktı
              </Link>
              <a
                href="#kredi-paketleri"
                className="apple-transition hover:text-[#111827]"
              >
                Kredi Paketleri
              </a>
            </nav>
          )}

          {/* Sağ: Kota veya Dashboard Aksiyonları */}
          <div className="flex shrink-0 items-center gap-2">
            {props.mode === "landing" ? (
              props.remainingQuota > 0 ? (
                <div className="tabular-nums rounded-[8px] border border-black/[0.08] bg-[#F8F8FA] px-3 py-1.5 text-[12px] font-medium text-[#6E6E73]">
                  Kalan Ücretsiz Analiz:{" "}
                  <span className="font-semibold text-[#111827]">
                    {props.remainingQuota} / {props.limitQuota}
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={props.onOpenCreditModal}
                  className="btn-brand-gradient rounded-[10px] px-4 py-1.5 text-[12.5px] font-semibold text-white"
                >
                  Kredi Yükle
                </button>
              )
            ) : (
              <>
                {props.kit.media.videoStatus === "generating" && (
                  <button
                    type="button"
                    onClick={props.onOpenVideo}
                    className="apple-transition hidden items-center gap-2 rounded-[8px] border border-[#5B21B6]/20 bg-[#F6F3FF] px-2.5 py-1.5 text-[12px] font-semibold text-[#5B21B6] hover:bg-[#EDE9FE] xl:inline-flex"
                  >
                    <BrandLogo variant="lens-loader" height={13} />
                    <span className="tabular-nums">
                      Video %{props.kit.media.videoProgress || 12} ·{" "}
                      {formatTimer(videoElapsed)}
                    </span>
                  </button>
                )}

                {props.kit.media.videoStatus === "ready" && (
                  <button
                    type="button"
                    onClick={props.onOpenVideo}
                    className="apple-transition hidden items-center gap-1.5 rounded-[8px] border border-black/[0.08] bg-[#F8F8FA] px-2.5 py-1.5 text-[12px] font-semibold text-[#111827] hover:border-[#5B21B6]/35 hover:bg-[#F6F3FF] hover:text-[#5B21B6] xl:inline-flex"
                  >
                    <span className="h-2 w-2 rounded-full bg-[#10B981]" />
                    <span className="tabular-nums">
                      Video Hazır ({props.kit.media.videoDurationSec ?? 6} sn)
                    </span>
                    <Play className="h-3 w-3 fill-current" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={props.onOpenSources}
                  className="apple-transition inline-flex items-center gap-1.5 rounded-[8px] border border-black/[0.08] bg-white px-3 py-1.5 text-[12px] font-medium text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]"
                >
                  <BookOpen className="h-3.5 w-3.5 text-[#6E6E73]" />
                  <span className="tabular-nums">
                    Kaynaklar ({props.kit.sources.length})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleShare}
                  className="apple-transition hidden items-center gap-1.5 rounded-[10px] border border-black/[0.09] bg-white px-3.5 py-1.5 text-[12.5px] font-medium text-[#111827] hover:bg-[#F3F4F6] sm:inline-flex"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[#10B981]" />
                      <span>Kopyalandı ✓</span>
                    </>
                  ) : (
                    <>
                      <Link2 className="h-3.5 w-3.5 text-[#6E6E73]" />
                      <span>Linki Paylaş</span>
                    </>
                  )}
                </button>

                {/* Canlı Marka Mor Gradyanlı PDF İndir Butonu */}
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  disabled={downloadingPdf}
                  className="btn-brand-gradient inline-flex items-center gap-2 rounded-[10px] px-4 py-1.5 text-[12.5px] font-semibold text-white disabled:cursor-wait disabled:opacity-85"
                >
                  {downloadingPdf ? (
                    <>
                      <BrandLogo variant="lens-loader" height={14} />
                      <span>PDF Hazırlanıyor...</span>
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5" />
                      <span>PDF İndir</span>
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {toast && (
        <div
          role="status"
          className="animate-fade-up fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2.5 rounded-[10px] border border-white/10 bg-[#111827]/95 px-4 py-2.5 text-[13px] font-medium text-white shadow-[0_12px_36px_rgba(17,24,39,0.25)] backdrop-blur-xl"
        >
          <AlertCircle className="h-4 w-4 shrink-0 text-[#F59E0B]" />
          <span>{toast}</span>
        </div>
      )}
    </>
  );
}
