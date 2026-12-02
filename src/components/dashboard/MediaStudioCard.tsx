"use client";

import React, { useEffect, useState } from "react";
import {
  Download,
  Play,
  RefreshCw,
  Volume2,
  VolumeX,
  AlertCircle,
  X,
} from "lucide-react";
import type { SalesKitData } from "@/types/frontend-kit";
import { BrandLogo } from "@/components/BrandLogo";
import { ProductImage } from "@/components/ProductImage";

interface MediaStudioCardProps {
  kit: SalesKitData;
  onRetryMedia: (module: "image" | "video") => void;
}

/**
 * Yerinde (Inline) Oynatmalı Görsel & Video Stüdyosu — Çift Video (Özellikli | Düz)
 */
export function MediaStudioCard({ kit, onRetryMedia }: MediaStudioCardProps) {
  const [activeView, setActiveView] = useState<"usage" | "video" | "original">(
    "usage"
  );
  const [videoVariant, setVideoVariant] = useState<"sales" | "raw">("sales");
  const [muted, setMuted] = useState(true);
  const [videoElapsed, setVideoElapsed] = useState(0);

  const hasRawVideo = Boolean(kit.media.rawVideoUrl);
  const activeVideoUrl =
    videoVariant === "raw" && kit.media.rawVideoUrl
      ? kit.media.rawVideoUrl
      : kit.media.videoUrl;

  const isVideoGenerating =
    kit.media.videoStatus === "generating" ||
    (kit.media.videoStatus === "pending" &&
      kit.status !== "completed" &&
      kit.status !== "failed");

  const isImageGenerating =
    kit.media.imageStatus === "generating" ||
    (kit.media.imageStatus === "pending" &&
      kit.status !== "completed" &&
      kit.status !== "failed");

  useEffect(() => {
    if (!isVideoGenerating) return;
    const startMs = new Date(kit.createdAt).getTime();
    const tick = () => {
      setVideoElapsed(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [isVideoGenerating, kit.createdAt]);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60)
      .toString()
      .padStart(2, "0");
    const s = (sec % 60).toString().padStart(2, "0");
    return `${m}:${s}`;
  };

  return (
    <div id="medya-studyosu" className="panel h-fit p-6">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="section-eyebrow">03 / GÖRSEL &amp; VİDEO STÜDYOSU</div>
          <h2 className="mt-1 text-[17px] font-semibold tracking-[-0.02em] text-[#111827]">
            Üretilen Medya Varlıkları
          </h2>
        </div>

        <div className="inline-flex rounded-[8px] bg-[#F3F4F6] p-0.5 text-[11.5px] font-medium">
          <button
            type="button"
            onClick={() => setActiveView("usage")}
            className={`apple-transition rounded-[6px] px-2.5 py-1 ${
              activeView === "usage"
                ? "bg-white font-semibold text-[#111827] shadow-2xs"
                : "text-[#6E6E73] hover:text-[#111827]"
            }`}
          >
            Kullanım
          </button>
          <button
            type="button"
            disabled={!kit.media.videoUrl}
            onClick={() => setActiveView("video")}
            className={`apple-transition rounded-[6px] px-2.5 py-1 disabled:opacity-45 ${
              activeView === "video"
                ? "bg-white font-semibold text-[#5B21B6] shadow-2xs"
                : "text-[#6E6E73] hover:text-[#111827]"
            }`}
          >
            Video
          </button>
          <button
            type="button"
            onClick={() => setActiveView("original")}
            className={`apple-transition rounded-[6px] px-2.5 py-1 ${
              activeView === "original"
                ? "bg-white font-semibold text-[#111827] shadow-2xs"
                : "text-[#6E6E73] hover:text-[#111827]"
            }`}
          >
            Orijinal
          </button>
        </div>
      </div>

      {/* Ana 16:9 / 16:10 Çerçeve */}
      <div className="relative mt-4 aspect-[16/9] w-full overflow-hidden rounded-[10px] border border-black/[0.08] bg-[#F3F4F6]">
        {activeView === "video" && activeVideoUrl ? (
          <div className="relative h-full w-full bg-white">
            <video
              key={activeVideoUrl}
              src={activeVideoUrl}
              poster={
                videoVariant === "raw"
                  ? kit.media.videoCoverUrl || undefined
                  : undefined
              }
              controls
              autoPlay
              loop
              muted={muted}
              playsInline
              className="h-full w-full object-cover"
            />
            <div className="absolute right-2.5 top-2.5 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setMuted((m) => !m)}
                aria-label={muted ? "Sesi aç" : "Sesi kapat"}
                className="apple-transition flex h-7 w-7 items-center justify-center rounded-[6px] bg-black/65 text-white backdrop-blur-md hover:bg-black/85"
              >
                {muted ? (
                  <VolumeX className="h-3.5 w-3.5" />
                ) : (
                  <Volume2 className="h-3.5 w-3.5" />
                )}
              </button>
              <a
                href={activeVideoUrl}
                download={
                  videoVariant === "raw"
                    ? "bakbence-duz-video.mp4"
                    : "bakbence-satis-videosu.mp4"
                }
                className="apple-transition inline-flex items-center gap-1 rounded-[6px] bg-black/65 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-md hover:bg-black/85"
              >
                <Download className="h-3 w-3" />
                <span>MP4</span>
              </a>
              <button
                type="button"
                onClick={() => setActiveView("usage")}
                aria-label="Görsele dön"
                className="apple-transition flex h-7 w-7 items-center justify-center rounded-[6px] bg-black/65 text-white backdrop-blur-md hover:bg-black/85"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : activeView === "original" ? (
          <div className="flex h-full w-full items-center justify-center bg-white p-4">
            <ProductImage
              src={kit.product.originalImageUrl}
              alt={`${kit.product.name} orijinal`}
              fit="contain"
              className="h-full w-full"
              fallbackLabel="Orijinal Ürün"
            />
          </div>
        ) : kit.media.usageImageUrl ? (
          <div className="animate-spring-pop relative h-full w-full">
            <ProductImage
              src={kit.media.usageImageUrl}
              alt={`${kit.product.name} kullanım sahnesi`}
              fit="cover"
              className="h-full w-full"
            />
            <a
              href={kit.media.usageImageUrl}
              target="_blank"
              rel="noopener noreferrer"
              download
              className="apple-transition absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-[8px] bg-white/92 px-2.5 py-1 text-[11.5px] font-semibold text-[#111827] shadow-xs backdrop-blur-md hover:bg-white"
            >
              <Download className="h-3 w-3" />
              <span>İndir</span>
            </a>
          </div>
        ) : isImageGenerating ? (
          <div className="glass-shimmer flex h-full flex-col items-center justify-center p-4 text-center">
            <BrandLogo variant="lens-loader" height={34} />
            <p className="mt-3 text-[13px] font-semibold text-[#111827]">
              Kullanım görseli üretiliyor...
            </p>
          </div>
        ) : (
          <div className="flex h-full flex-col items-center justify-center p-4 text-center">
            <AlertCircle className="h-5 w-5 text-[#EF4444]" />
            <p className="mt-2 text-[12.5px] font-semibold text-[#111827]">
              Görsel oluşturulamadı
            </p>
            <button
              type="button"
              onClick={() => onRetryMedia("image")}
              className="apple-transition mt-2.5 inline-flex items-center gap-1 rounded-[8px] bg-white px-3 py-1 text-[11.5px] font-medium text-[#111827] shadow-2xs hover:bg-black/5"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Yeniden Dene</span>
            </button>
          </div>
        )}
      </div>

      {/* Entegre Çift Video Şeridi (Özellikli Video | Düz Video) */}
      <div className="inset-surface mt-3.5 p-3">
        {kit.media.videoStatus === "ready" && kit.media.videoUrl ? (
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  setActiveView((v) => (v === "video" ? "usage" : "video"))
                }
                className="apple-transition flex items-center gap-2.5 text-left"
              >
                <span className="brand-gradient-bg flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-white">
                  <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                </span>
                <div>
                  <div className="text-[12.5px] font-semibold text-[#111827]">
                    {videoVariant === "sales"
                      ? "Özellikli Satış Videosu"
                      : "Düz Ürün Videosu"}
                  </div>
                  <div className="tabular-nums text-[11px] text-[#6E6E73]">
                    {kit.media.videoDurationSec ?? 6} sn · Kullanım Videosu
                  </div>
                </div>
              </button>

              {hasRawVideo && (
                <div className="inline-flex rounded-[6px] bg-white p-0.5 text-[11px] font-medium shadow-2xs">
                  <button
                    type="button"
                    onClick={() => {
                      setVideoVariant("sales");
                      setActiveView("video");
                    }}
                    className={`apple-transition rounded-[5px] px-2.5 py-1 ${
                      videoVariant === "sales"
                        ? "bg-[#111827] font-semibold text-white"
                        : "text-[#6E6E73] hover:text-[#111827]"
                    }`}
                  >
                    Özellikli Video
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVideoVariant("raw");
                      setActiveView("video");
                    }}
                    className={`apple-transition rounded-[5px] px-2.5 py-1 ${
                      videoVariant === "raw"
                        ? "bg-[#111827] font-semibold text-white"
                        : "text-[#6E6E73] hover:text-[#111827]"
                    }`}
                  >
                    Düz Video
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-black/[0.06] pt-2">
              <a
                href={kit.media.videoUrl}
                download="bakbence-satis-videosu.mp4"
                className="apple-transition inline-flex items-center gap-1 rounded-[6px] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#5B21B6] hover:bg-[#F6F3FF]"
              >
                <Download className="h-3 w-3" />
                <span>Satış Videosu MP4</span>
              </a>
              {kit.media.rawVideoUrl && (
                <a
                  href={kit.media.rawVideoUrl}
                  download="bakbence-duz-video.mp4"
                  className="apple-transition inline-flex items-center gap-1 rounded-[6px] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#4B5563] hover:text-[#111827]"
                >
                  <Download className="h-3 w-3" />
                  <span>Düz Video MP4</span>
                </a>
              )}
            </div>
          </div>
        ) : isVideoGenerating ? (
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BrandLogo variant="lens-loader" height={15} />
                <span className="text-[12px] font-semibold text-[#111827]">
                  6 sn ürün videosu üretiliyor...
                </span>
              </div>
              <span className="tabular-nums text-[11.5px] font-semibold text-[#5B21B6]">
                %{kit.media.videoProgress || 10} · {formatTimer(videoElapsed)}
              </span>
            </div>
            <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-black/[0.08]">
              <div
                className="brand-gradient-bg apple-transition h-full rounded-full"
                style={{
                  width: `${Math.max(8, kit.media.videoProgress)}%`,
                }}
              />
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[12px] text-[#6E6E73]">
              <AlertCircle className="h-4 w-4 text-[#EF4444]" />
              <span>Video oluşturulamadı</span>
            </div>
            <button
              type="button"
              onClick={() => onRetryMedia("video")}
              className="apple-transition inline-flex items-center gap-1 rounded-[6px] bg-white px-2.5 py-1 text-[11.5px] font-medium text-[#111827] hover:bg-black/5"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Tekrar Dene</span>
            </button>
          </div>
        )}
      </div>

      {(kit.media.imageRationale || kit.media.videoRationale) && (
        <div className="rationale-surface mt-3.5 px-3.5 py-2.5 text-[12px] leading-[1.48] text-[#5B21B6]">
          <span className="font-semibold">Üretim Gerekçesi:</span>{" "}
          {kit.media.imageRationale || kit.media.videoRationale}
        </div>
      )}
    </div>
  );
}
