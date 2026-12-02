"use client";

import React, { useEffect, useState } from "react";
import { X, ArrowUpRight } from "lucide-react";
import type { MarketListing, SourceRef } from "@/types/frontend-kit";
import { ProductImage } from "@/components/ProductImage";
import { formatTryInline } from "@/components/dashboard/PriceDotAxis";

interface SourceInspectorDrawerProps {
  open: boolean;
  sources: SourceRef[];
  listings?: MarketListing[];
  productImageUrl?: string | null;
  highlightedIds: string[];
  contextLabel?: string | null;
  onClose: () => void;
}

const DATA_TYPE_LABELS: Record<string, string> = {
  product: "Ürün Sayfası",
  price_stock: "Fiyat & Stok",
  reviews: "Müşteri Yorumları",
  qa: "Soru & Cevap",
};

function formatTimeTr(iso: string): string {
  try {
    return new Intl.DateTimeFormat("tr-TR", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function getCleanDomain(urlStr: string): { host: string; display: string } {
  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.replace(/^www\./i, "");
    const shortPath =
      parsed.pathname.length > 26
        ? `${parsed.pathname.slice(0, 26)}…`
        : parsed.pathname;
    return { host, display: `${host}${shortPath}` };
  } catch {
    return { host: "", display: urlStr };
  }
}

function SiteFavicon({ host, siteName }: { host: string; siteName: string }) {
  const [failed, setFailed] = useState(false);

  if (!host || failed) {
    return (
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-[#F3F4F6] text-[11px] font-bold text-[#4B5563]">
        {siteName.slice(0, 1).toUpperCase()}
      </div>
    );
  }

  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`}
      alt={siteName}
      onError={() => setFailed(true)}
      className="h-7 w-7 shrink-0 rounded-[6px] border border-black/[0.06] bg-white p-1 object-contain"
    />
  );
}

/**
 * Zengin Veri Kanıt Kartlı Kaynak Denetçisi
 * Her kaynakta mağaza favicon'ı, varsa ürün küçük görseli, veri tipi rozeti ve eşleşen fiyat/stok özeti bulunur.
 */
export function SourceInspectorDrawer({
  open,
  sources,
  listings = [],
  productImageUrl,
  highlightedIds,
  contextLabel,
  onClose,
}: SourceInspectorDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const citedSources = sources.filter((s) => highlightedIds.includes(s.id));
  const otherSources = sources.filter((s) => !highlightedIds.includes(s.id));

  const renderEvidenceCard = (src: SourceRef, cited: boolean) => {
    const { host, display } = getCleanDomain(src.url);
    const matchedListing = listings.find(
      (l) =>
        l.url === src.url ||
        l.siteName.toLowerCase() === src.siteName.toLowerCase()
    );

    return (
      <div
        key={src.id}
        className={`rounded-[12px] border p-3.5 ${
          cited
            ? "border-[#5B21B6]/25 bg-[#F6F3FF]"
            : "border-black/[0.08] bg-white"
        }`}
      >
        <div className="flex items-start gap-3">
          {/* Sol: Favicon + Ürün küçük görseli */}
          <div className="flex shrink-0 flex-col items-center gap-1.5">
            <SiteFavicon host={host} siteName={src.siteName} />
            {src.dataType === "product" && productImageUrl ? (
              <div className="h-10 w-10 overflow-hidden rounded-[8px] border border-black/[0.08] bg-white p-0.5">
                <ProductImage
                  src={productImageUrl}
                  alt={src.siteName}
                  fit="contain"
                  className="h-full w-full"
                />
              </div>
            ) : null}
          </div>

          {/* Orta: Mağaza + Rozet + Temiz Alan Adı + Fiyat/Stok Kanıtı */}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-[13.5px] font-semibold text-[#111827]">
                {src.siteName}
              </span>
              <span className="rounded-[6px] bg-[#F3F4F6] px-2 py-0.5 text-[10.5px] font-semibold text-[#5B21B6]">
                {DATA_TYPE_LABELS[src.dataType] || src.dataType}
              </span>
            </div>

            <p className="mt-1 truncate text-[11.5px] text-[#6E6E73]">
              {display}
            </p>

            {matchedListing && (
              <div className="tabular-nums mt-2 inline-flex items-center gap-2 rounded-[6px] bg-[#F8F8FA] px-2 py-0.5 text-[11.5px] font-semibold text-[#111827]">
                <span>{formatTryInline(matchedListing.price)}</span>
                <span className="text-black/20">·</span>
                <span
                  className={
                    matchedListing.inStock
                      ? "text-[#10B981]"
                      : "text-[#EF4444]"
                  }
                >
                  {matchedListing.inStock ? "Stokta" : "Tükendi"}
                </span>
              </div>
            )}

            <div className="mt-2.5 flex items-center justify-between text-[11px]">
              <span className="tabular-nums text-[#86868B]">
                {formatTimeTr(src.fetchedAt)}
              </span>
              <a
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="apple-transition inline-flex items-center gap-1 font-semibold text-[#5B21B6] hover:text-[#3B0764]"
              >
                <span>Sayfayı Aç</span>
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/20 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Kaynak Denetçisi"
      onClick={onClose}
    >
      <aside
        className="animate-drawer-in flex h-full w-full max-w-[460px] flex-col border-l border-black/[0.08] bg-[#F8F8FA]/96 shadow-[-16px_0_48px_rgba(17,24,39,0.12)] backdrop-blur-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-black/[0.08] bg-white px-6 py-4">
          <div>
            <div className="section-eyebrow">KAYNAK DENETÇİSİ</div>
            <h2 className="mt-0.5 text-[16px] font-semibold tracking-[-0.02em] text-[#111827]">
              Doğrulanmış Veri Kanıtları ({sources.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="apple-transition flex h-8 w-8 items-center justify-center rounded-[8px] bg-[#F3F4F6] text-[#6E6E73] hover:bg-black/10 hover:text-[#111827]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {citedSources.length > 0 && (
            <div>
              <div className="mb-2 text-[11px] font-semibold tracking-[0.05em] text-[#5B21B6] uppercase">
                Seçili İçgörünün Kaynakları ({citedSources.length})
              </div>
              {contextLabel && (
                <p className="mb-3 text-[12.5px] leading-snug text-[#4B5563]">
                  “{contextLabel}”
                </p>
              )}
              <div className="space-y-2.5">
                {citedSources.map((s) => renderEvidenceCard(s, true))}
              </div>
            </div>
          )}

          {otherSources.length > 0 && (
            <div>
              <div className="mb-2 text-[11px] font-semibold tracking-[0.05em] text-[#86868B] uppercase">
                {citedSources.length > 0
                  ? `Diğer Taranan Kaynaklar (${otherSources.length})`
                  : `Tüm Kaynaklar (${otherSources.length})`}
              </div>
              <div className="space-y-2.5">
                {otherSources.map((s) => renderEvidenceCard(s, false))}
              </div>
            </div>
          )}
        </div>

        <div className="border-t border-black/[0.08] bg-white px-6 py-3 text-[11px] text-[#86868B]">
          Anonimleştirilmiş veri işleme
        </div>
      </aside>
    </div>
  );
}
