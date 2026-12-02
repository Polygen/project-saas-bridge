"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  AlertCircle,
  SlidersHorizontal,
} from "lucide-react";
import type { SalesKitData } from "@/types/frontend-kit";
import {
  PriceDotAxis,
  formatMedianRelationTr,
  formatPctTr,
  formatTryInline,
} from "@/components/dashboard/PriceDotAxis";

interface MarketCardProps {
  kit: SalesKitData;
  mode?: "overview" | "simulator";
  onOpenSimulator?: () => void;
}

export function MarketCard({
  kit,
  mode = "overview",
  onOpenSimulator,
}: MarketCardProps) {
  const market = kit.market;
  const errorMsg = kit.errors?.market;
  const isLoading =
    !market &&
    !errorMsg &&
    kit.status !== "completed" &&
    kit.status !== "failed";

  const basePrice = kit.product.primaryPrice ?? market?.medianPrice ?? 0;
  const [targetPrice, setTargetPrice] = useState<number>(basePrice);
  const effectiveTarget = targetPrice > 0 ? targetPrice : basePrice;

  const simulation = useMemo(() => {
    if (!market || market.listings.length === 0) return null;
    const otherPrices = market.listings
      .filter((l) => !l.isPrimarySource)
      .map((l) => l.price)
      .sort((a, b) => a - b);

    const allPrices = [...otherPrices, effectiveTarget].sort((a, b) => a - b);
    const rank = allPrices.indexOf(effectiveTarget) + 1;
    const medianDiffPct =
      market.medianPrice > 0
        ? ((effectiveTarget - market.medianPrice) / market.medianPrice) * 100
        : 0;
    const lowestCompetitor = otherPrices[0] ?? effectiveTarget;
    const gapToLowest = effectiveTarget - lowestCompetitor;

    return {
      rank,
      total: allPrices.length,
      medianDiffPct,
      gapToLowest,
    };
  }, [market, effectiveTarget]);

  if (isLoading) {
    return (
      <div className="panel glass-shimmer p-6">
        <div className="section-eyebrow">01 / PAZAR VE FİYAT DAĞILIMI</div>
        <div className="mt-2 h-4 w-48 rounded bg-black/[0.05]" />
        <div className="mt-6 h-20 rounded-[12px] bg-black/[0.04]" />
        <div className="mt-4 h-24 rounded-[12px] bg-black/[0.04]" />
      </div>
    );
  }

  if (errorMsg && !market) {
    return (
      <div className="panel flex items-start gap-3 p-6 text-[13.5px]">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EF4444]" />
        <div>
          <div className="font-semibold text-[#111827]">
            Pazar taraması tamamlanamadı
          </div>
          <p className="mt-0.5 text-[#6E6E73]">{errorMsg}</p>
        </div>
      </div>
    );
  }

  if (!market) return null;

  const baseMedianDiffPct =
    market.medianPrice > 0
      ? ((basePrice - market.medianPrice) / market.medianPrice) * 100
      : 0;

  // =========================================================================
  // MOD 1: GENEL BAKIŞ
  // =========================================================================
  if (mode === "overview") {
    const primaryListing = market.listings.find((l) => l.isPrimarySource);
    const nonPrimary = market.listings.filter((l) => !l.isPrimarySource);
    const cheapest = nonPrimary[0];
    const closest = nonPrimary[1] || nonPrimary[nonPrimary.length - 1];
    const highlightRows = [cheapest, closest, primaryListing].filter(
      (x): x is NonNullable<typeof x> => Boolean(x)
    );
    const uniqueHighlights = highlightRows.filter(
      (item, idx, arr) =>
        arr.findIndex((other) => other.siteName === item.siteName) === idx
    );

    return (
      <div className="panel animate-optical-reveal p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="section-eyebrow">01 / PAZAR VE FİYAT DAĞILIMI</div>
            <h2 className="mt-1 text-[17px] font-semibold tracking-[-0.02em] text-[#111827]">
              Canlı Rakip Fiyat Ekseni
            </h2>
          </div>

          {/* Lejant üst başlık satırında — eksenle sıfır çakışma */}
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-[#6E6E73]">
            <span className="inline-flex items-center gap-1.5">
              <span className="brand-gradient-bg h-2.5 w-2.5 rounded-full" />
              Analiz Edilen
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#111827]/85" />
              Stokta
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full border-[1.5px] border-[#EF4444] bg-white" />
              Tükendi
            </span>
          </div>
        </div>

        <div className="mt-3">
          <PriceDotAxis
            listings={market.listings}
            minPrice={market.minPrice}
            maxPrice={market.maxPrice}
            medianPrice={market.medianPrice}
          />
        </div>

        <div className="mt-2 divide-y divide-black/[0.06] border-t border-black/[0.06]">
          {uniqueHighlights.map((item, idx) => {
            const diff = item.price - basePrice;
            const diffPct = basePrice > 0 ? (diff / basePrice) * 100 : 0;

            return (
              <div
                key={`${item.siteName}-${idx}`}
                className="flex items-center justify-between gap-2 py-3 text-[13px]"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      item.inStock ? "bg-[#10B981]" : "bg-[#EF4444]"
                    }`}
                  />
                  <span className="font-medium text-[#111827]">
                    {item.siteName}
                  </span>
                  {item.isPrimarySource && (
                    <span className="rounded-[6px] bg-[#F6F3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#5B21B6]">
                      Analiz Edilen
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3.5">
                  <span
                    className={`tabular-nums hidden whitespace-nowrap text-[12px] font-medium sm:inline ${
                      diff < 0
                        ? "text-[#EF4444]"
                        : diff > 0
                          ? "text-[#10B981]"
                          : "text-[#86868B]"
                    }`}
                  >
                    {diff === 0
                      ? "Eşit"
                      : diff < 0
                        ? `${formatTryInline(Math.abs(diff))} daha ucuz (${formatPctTr(diffPct)})`
                        : `${formatTryInline(diff)} daha pahalı (${formatPctTr(diffPct)})`}
                  </span>
                  <span className="tabular-nums whitespace-nowrap font-semibold text-[#111827]">
                    {formatTryInline(item.price)}
                  </span>
                  <a
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${item.siteName} sayfasını aç`}
                    className="apple-transition text-[#5B21B6] hover:text-[#3B0764]"
                  >
                    <ArrowUpRight className="h-4 w-4" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-black/[0.06] pt-3.5">
          {onOpenSimulator && (
            <button
              type="button"
              onClick={onOpenSimulator}
              className="apple-transition inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#5B21B6] hover:text-[#3B0764]"
            >
              <span>
                Fiyat Simülatörünü ve {market.listings.length} Mağazayı Aç
              </span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          <span className="tabular-nums text-[11.5px] font-medium text-[#6E6E73]">
            {formatMedianRelationTr(baseMedianDiffPct)}
          </span>
        </div>
      </div>
    );
  }

  // =========================================================================
  // MOD 2: PAZAR & FİYAT SİMÜLATÖRÜ
  // =========================================================================
  const sliderMin = Math.max(100, Math.round(market.minPrice * 0.9));
  const sliderMax = Math.round(market.maxPrice * 1.1);

  return (
    <div className="space-y-6">
      <div className="panel animate-optical-reveal p-6 md:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="section-eyebrow inline-flex items-center gap-1.5 text-[#5B21B6]">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>01 / CANLI HEDEF FİYAT SİMÜLATÖRÜ</span>
            </div>
            <h2 className="mt-1 text-[19px] font-semibold tracking-[-0.025em] text-[#111827]">
              Pazar medyanına ve rakiplere göre hedef fiyatınızı simüle edin
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="hidden items-center gap-3 text-[11px] font-medium text-[#6E6E73] xl:flex">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full border-2 border-[#5B21B6] bg-white" />
                Hedef Fiyat
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="brand-gradient-bg h-2.5 w-2.5 rounded-full" />
                Analiz Edilen
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#111827]/85" />
                Stokta
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full border-[1.5px] border-[#EF4444] bg-white" />
                Tükendi
              </span>
            </div>

            <div className="flex items-center gap-2">
              <label
                htmlFor="sim-price-input"
                className="text-[12px] font-medium text-[#6E6E73]"
              >
                Hedef:
              </label>
              <div className="relative flex items-center">
                <input
                  id="sim-price-input"
                  type="number"
                  min={sliderMin}
                  max={sliderMax}
                  step={10}
                  value={effectiveTarget}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (!Number.isNaN(n)) setTargetPrice(n);
                  }}
                  className="tabular-nums w-28 rounded-[10px] border border-black/[0.12] bg-[#F3F4F6] py-1.5 pl-3 pr-7 text-right text-[14px] font-bold text-[#111827] outline-none focus:border-[#5B21B6] focus:bg-white"
                />
                <span className="pointer-events-none absolute right-2.5 text-[13px] font-semibold text-[#6E6E73]">
                  ₺
                </span>
              </div>
              {effectiveTarget !== basePrice && (
                <button
                  type="button"
                  onClick={() => setTargetPrice(basePrice)}
                  className="apple-transition rounded-[6px] px-2 py-1 text-[11.5px] font-medium text-[#6E6E73] hover:bg-[#F3F4F6] hover:text-[#111827]"
                >
                  Sıfırla
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Tek Birleşik Eksen (Gerçek min/max + Medyan çizgisi + sürüklenebilir Hedef) */}
        <div className="mt-5">
          <PriceDotAxis
            listings={market.listings}
            minPrice={market.minPrice}
            maxPrice={market.maxPrice}
            medianPrice={market.medianPrice}
            simulatedPrice={effectiveTarget}
            interactiveMin={sliderMin}
            interactiveMax={sliderMax}
            onChangeSimulatedPrice={setTargetPrice}
          />
        </div>

        {simulation && (
          <div className="inset-surface mt-4 grid grid-cols-1 gap-4 px-5 py-4 sm:grid-cols-3">
            <div>
              <div className="text-[11px] font-medium text-[#6E6E73]">
                Yeni Sıralama
              </div>
              <div className="tabular-nums mt-0.5 text-[15px] font-bold text-[#111827]">
                {simulation.total} mağaza içinde {simulation.rank}. en düşük
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-[#6E6E73]">
                Pazar Medyanına Göre ({formatTryInline(market.medianPrice)})
              </div>
              <div
                className={`tabular-nums mt-0.5 text-[15px] font-bold ${
                  simulation.medianDiffPct <= 0
                    ? "text-[#10B981]"
                    : "text-[#EF4444]"
                }`}
              >
                {formatMedianRelationTr(simulation.medianDiffPct)} (
                {formatPctTr(simulation.medianDiffPct)})
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-[#6E6E73]">
                En Ucuz Rakibe Fark ({formatTryInline(market.minPrice)})
              </div>
              <div
                className={`tabular-nums mt-0.5 text-[15px] font-bold ${
                  simulation.gapToLowest <= 0
                    ? "text-[#10B981]"
                    : "text-[#111827]"
                }`}
              >
                {simulation.gapToLowest === 0
                  ? "Eşit"
                  : simulation.gapToLowest > 0
                    ? `+${formatTryInline(simulation.gapToLowest)} daha pahalı`
                    : `${formatTryInline(Math.abs(simulation.gapToLowest))} daha ucuz`}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Karşılaştırma Tablosu — Net Yön İfadeleri */}
      <div id="magaza-karsilastirma" className="panel scroll-mt-32 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/[0.07] px-6 py-4">
          <div>
            <div className="section-eyebrow">02 / MAĞAZA KARŞILAŞTIRMASI</div>
            <h3 className="mt-0.5 text-[15px] font-semibold text-[#111827]">
              Doğrulanmış Mağaza Listesi ({market.listings.length})
            </h3>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-[6px] bg-[#ECFDF5] px-2.5 py-1 text-[11.5px] font-semibold text-[#047857]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#10B981]" />
            Kilitli Varyant: {kit.product.variantLock}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-[13.5px]">
            <thead>
              <tr className="border-b border-black/[0.06] bg-[#F8F8FA] text-[11px] font-semibold tracking-[0.04em] text-[#86868B] uppercase">
                <th className="px-6 py-3">Mağaza</th>
                <th className="px-4 py-3 text-right">Fiyat</th>
                <th className="px-4 py-3 text-right">
                  Hedefe Göre Fiyat Farkı
                </th>
                <th className="px-4 py-3">Stok</th>
                <th className="px-6 py-3 text-right">Kaynak</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-black/[0.05]">
              {market.listings.map((item, idx) => {
                const diff = item.price - effectiveTarget;
                const diffPct =
                  effectiveTarget > 0 ? (diff / effectiveTarget) * 100 : 0;

                return (
                  <tr
                    key={`${item.siteName}-${idx}`}
                    className="apple-transition hover:bg-[#F8F8FA]"
                  >
                    <td className="px-6 py-3.5 font-medium text-[#111827]">
                      <div className="flex items-center gap-2">
                        <span>{item.siteName}</span>
                        {item.isPrimarySource && (
                          <span className="rounded-[6px] bg-[#F6F3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#5B21B6]">
                            Analiz Edilen
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="tabular-nums whitespace-nowrap px-4 py-3.5 text-right font-semibold text-[#111827]">
                      {formatTryInline(item.price)}
                    </td>
                    <td className="tabular-nums whitespace-nowrap px-4 py-3.5 text-right font-medium">
                      {diff === 0 ? (
                        <span className="text-[#86868B]">Eşit</span>
                      ) : diff < 0 ? (
                        <span className="text-[#EF4444]">
                          {formatTryInline(Math.abs(diff))} daha ucuz (
                          {formatPctTr(diffPct)})
                        </span>
                      ) : (
                        <span className="text-[#10B981]">
                          {formatTryInline(diff)} daha pahalı (
                          {formatPctTr(diffPct)})
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5">
                      <span className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[#4B5563]">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            item.inStock ? "bg-[#10B981]" : "bg-[#EF4444]"
                          }`}
                        />
                        {item.inStock ? "Stokta" : "Tükendi"}
                      </span>
                    </td>
                    <td className="px-6 py-3.5 text-right">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="apple-transition inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#5B21B6] hover:text-[#3B0764]"
                      >
                        <span>Sayfayı Aç</span>
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      </a>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
