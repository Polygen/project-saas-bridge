"use client";

import React, { useState } from "react";
import type { MarketListing } from "@/types/frontend-kit";

interface PriceDotAxisProps {
  listings: MarketListing[];
  minPrice: number;
  maxPrice: number;
  medianPrice: number;
  simulatedPrice?: number | null;
  interactiveMin?: number;
  interactiveMax?: number;
  onChangeSimulatedPrice?: (price: number) => void;
}

export function formatTryInline(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${new Intl.NumberFormat("tr-TR").format(Math.round(value))}\u00A0₺`;
}

/**
 * Türkçe yüzde standardı: -%8,1 · +%5,3 · %0,0
 */
export function formatPctTr(pct: number): string {
  const abs = Math.abs(pct).toFixed(1).replace(".", ",");
  if (Math.abs(pct) < 0.05) return "%0,0";
  return `${pct > 0 ? "+" : "-"}%${abs}`;
}

export function formatMedianRelationTr(diffPct: number): string {
  const abs = Math.abs(diffPct).toFixed(1).replace(".", ",");
  if (Math.abs(diffPct) < 0.1) return "Pazar medyanında";
  return diffPct < 0
    ? `Medyanın %${abs} altında`
    : `Medyanın %${abs} üzerinde`;
}

/**
 * Hassas Rakip Noktalı Fiyat Ekseni
 * - Gerçek pazar aralığı (minPrice – maxPrice) belirgin alt şerit olarak çizilir ve gerçek fiyatlar ilk/son nokta altına sabitlenir.
 * - Dikey kesikli çizgiyle `Medyan` referans işareti gösterilir.
 * - Simülasyon uçları yalnızca soluk `Simülasyon: -%10` / `+%10` olarak gösterilir (asla sahte En Düşük/En Yüksek değil).
 */
export function PriceDotAxis({
  listings,
  minPrice,
  maxPrice,
  medianPrice,
  simulatedPrice,
  interactiveMin,
  interactiveMax,
  onChangeSimulatedPrice,
}: PriceDotAxisProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const isInteractive =
    typeof onChangeSimulatedPrice === "function" &&
    typeof simulatedPrice === "number";

  const axisMin = isInteractive
    ? (interactiveMin ?? Math.round(minPrice * 0.9))
    : minPrice;
  const axisMax = isInteractive
    ? (interactiveMax ?? Math.round(maxPrice * 1.1))
    : maxPrice;
  const span = Math.max(1, axisMax - axisMin);

  const toPercent = (price: number) =>
    Math.max(2, Math.min(98, ((price - axisMin) / span) * 100));

  const realMinPct = toPercent(minPrice);
  const realMaxPct = toPercent(maxPrice);
  const medianPct = toPercent(medianPrice);

  return (
    <div>
      {/* Simülasyon uç etiketleri (yalnızca interaktif simülatörde, soluk 11px) */}
      {isInteractive && (
        <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-[#9CA3AF]">
          <span className="tabular-nums">Simülasyon: -%10</span>
          <span className="tabular-nums">+%10</span>
        </div>
      )}

      {/* İzole Eksen Güvenli Bölgesi */}
      <div className="relative py-11">
        {/* Tam eksen çizgisi */}
        <div className="relative h-[3px] w-full rounded-full bg-black/[0.08]">
          {/* Gerçek Pazar Aralığı Vurgu Şeridi (minPrice – maxPrice) */}
          <div
            className="absolute top-0 h-full rounded-full bg-[#5B21B6]/35"
            style={{
              left: `${realMinPct}%`,
              width: `${Math.max(2, realMaxPct - realMinPct)}%`,
            }}
          />

          {/* Medyan Dikey Kesikli Referans Çizgisi */}
          <div
            style={{ left: `${medianPct}%` }}
            className="pointer-events-none absolute top-1/2 z-0 -translate-x-1/2 -translate-y-1/2"
          >
            <div className="h-9 border-l border-dashed border-[#6E6E73]/55" />
            <div className="tabular-nums absolute -bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] font-semibold text-[#6E6E73]">
              Medyan {formatTryInline(medianPrice)}
            </div>
          </div>

          {/* Gerçek En Düşük ve En Yüksek Sabit Etiketleri (İlk ve Son Mağaza Altında) */}
          <div
            style={{ left: `${realMinPct}%` }}
            className="tabular-nums pointer-events-none absolute top-5 -translate-x-1/2 whitespace-nowrap text-[11px] font-semibold text-[#111827]"
          >
            {formatTryInline(minPrice)}
          </div>
          <div
            style={{ left: `${realMaxPct}%` }}
            className="tabular-nums pointer-events-none absolute top-5 -translate-x-1/2 whitespace-nowrap text-[11px] font-semibold text-[#111827]"
          >
            {formatTryInline(maxPrice)}
          </div>

          {/* Mağaza Noktaları */}
          {listings.map((item, idx) => {
            const pct = toPercent(item.price);
            const isHovered = hoveredIdx === idx;
            const isPrimary = Boolean(item.isPrimarySource);

            return (
              <div
                key={`${item.siteName}-${idx}`}
                style={{ left: `${pct}%` }}
                className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 ${
                  isHovered ? "z-30" : isPrimary ? "z-20" : "z-10"
                }`}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
              >
                <button
                  type="button"
                  onFocus={() => setHoveredIdx(idx)}
                  onBlur={() => setHoveredIdx(null)}
                  aria-label={`${item.siteName} ${formatTryInline(item.price)}`}
                  className={`apple-transition relative flex items-center justify-center rounded-full focus:outline-none ${
                    isPrimary
                      ? "brand-gradient-bg h-4 w-4 ring-[3px] ring-[#F6F3FF] shadow-[0_2px_10px_rgba(91,33,182,0.35)] hover:scale-115"
                      : item.inStock
                        ? "h-2.5 w-2.5 bg-[#111827]/85 ring-2 ring-white hover:scale-125 hover:bg-[#5B21B6]"
                        : "h-2.5 w-2.5 border-2 border-[#EF4444] bg-white ring-2 ring-white hover:scale-125"
                  }`}
                />

                {/* Hover Tooltip */}
                {isHovered && (
                  <div className="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-[8px] bg-[#111827] px-3 py-1.5 text-[11.5px] text-white shadow-[0_8px_24px_rgba(17,24,39,0.22)]">
                    <div className="font-semibold">
                      {item.siteName}
                      {isPrimary ? " (Analiz Edilen)" : ""}
                    </div>
                    <div className="tabular-nums flex items-center gap-2 text-white/85">
                      <span>{formatTryInline(item.price)}</span>
                      <span
                        className={`inline-flex items-center gap-1 text-[10.5px] ${
                          item.inStock ? "text-[#34D399]" : "text-[#F87171]"
                        }`}
                      >
                        ● {item.inStock ? "Stokta" : "Tükendi"}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {/* Doğrudan Sürüklenebilir Hedef Fiyat Tutamacı */}
          {isInteractive && typeof simulatedPrice === "number" && (
            <>
              <div
                className="pointer-events-none absolute top-1/2 z-25 -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${toPercent(simulatedPrice)}%` }}
              >
                <div className="flex flex-col items-center">
                  <div className="tabular-nums -translate-y-8 whitespace-nowrap rounded-[6px] bg-[#5B21B6] px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-[0_4px_12px_rgba(91,33,182,0.3)]">
                    Hedef {formatTryInline(simulatedPrice)}
                  </div>
                  <div className="h-4 w-[2px] -translate-y-7 bg-[#5B21B6]" />
                  <div className="h-4 w-4 -translate-y-9 rounded-full border-2 border-[#5B21B6] bg-white shadow-sm" />
                </div>
              </div>

              <input
                type="range"
                min={axisMin}
                max={axisMax}
                step={10}
                value={Math.min(axisMax, Math.max(axisMin, simulatedPrice))}
                onChange={(e) => onChangeSimulatedPrice(Number(e.target.value))}
                aria-label="Hedef fiyatı eksen üzerinde sürükleyin"
                className="absolute inset-x-0 -top-4 z-30 h-9 w-full cursor-ew-resize opacity-0"
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
