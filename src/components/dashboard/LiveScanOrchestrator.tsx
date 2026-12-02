"use client";

import React from "react";
import type { SalesKitData } from "@/types/frontend-kit";
import { BrandLogo } from "@/components/BrandLogo";

interface LiveScanOrchestratorProps {
  kit: SalesKitData;
}

/**
 * Apple Intelligence Hissiyatlı Optik Tarama Şeridi
 * Kaba gri şeritler yerine ince cam yansımalı canlı durum akışı.
 */
export function LiveScanOrchestrator({ kit }: LiveScanOrchestratorProps) {
  const mediaBusy =
    kit.media.imageStatus === "generating" ||
    kit.media.videoStatus === "generating";

  if (kit.status === "completed" && !mediaBusy) {
    return null;
  }

  if (kit.status === "failed") {
    return null;
  }

  let statusText = "Ürün varyantı kilitleniyor...";
  let progressPct = 14;

  if (kit.status === "market" || (kit.status !== "queued" && kit.status !== "identity" && !kit.market)) {
    statusText = "Mağaza fiyatları ve stokları eşleştiriliyor...";
    progressPct = 34;
  } else if (kit.status === "voice" || (kit.market && !kit.customerVoice)) {
    statusText = "Müşteri sinyalleri ayrıştırılıyor...";
    progressPct = 56;
  } else if (kit.status === "copy" || (kit.customerVoice && !kit.salesCopy)) {
    statusText = "Öncelikli aksiyonlar ve satış metni hazırlanıyor...";
    progressPct = 74;
  } else if (mediaBusy) {
    statusText =
      kit.media.imageStatus === "ready"
        ? `6 sn ürün kullanım videosu hazırlanıyor (%${kit.media.videoProgress || 65})...`
        : "Kullanım görseli ve 6 sn video hazırlanıyor...";
    progressPct = Math.max(80, Math.min(98, kit.media.videoProgress || 84));
  }

  return (
    <div className="glass-shimmer relative border-b border-[#5B21B6]/15 bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1320px] items-center justify-between gap-4 px-5 py-2.5 md:px-8">
        <div className="flex items-center gap-3">
          <BrandLogo variant="lens-loader" height={16} />
          <span className="text-[12.5px] font-medium text-[#111827]">
            {statusText}
          </span>
        </div>

        <span className="tabular-nums text-[11.5px] font-semibold text-[#5B21B6]">
          %{progressPct}
        </span>
      </div>

      <div className="h-[2px] w-full bg-[#5B21B6]/10">
        <div
          className="brand-gradient-bg apple-transition h-full"
          style={{ width: `${progressPct}%` }}
        />
      </div>
    </div>
  );
}
