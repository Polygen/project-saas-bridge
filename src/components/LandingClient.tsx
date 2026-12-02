"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, Check, Link2, Search, AlertCircle } from "lucide-react";
import { Navbar } from "@/components/Navbar";
import { PilotModal } from "@/components/PilotModal";
import { BrandLogo } from "@/components/BrandLogo";
import { OpticalLensCanvas } from "@/components/OpticalLensCanvas";
import { DEMO_SAMPLE_KIT_ID } from "@/lib/sample-kit";
import {
  detectPlatformFromInput,
  fetchQuota,
  startAnalysis,
} from "@/lib/api-client";

interface CategoryPreviewItem {
  id: "dyson" | "sony" | "nespresso";
  tabLabel: string;
  brandMeta: string;
  name: string;
  priceLabel: string;
  deltaBadge: string;
  minLabel: string;
  maxLabel: string;
  storeSummary: string;
  dots: Array<{ pos: number; primary?: boolean; inStock: boolean; label: string }>;
  actions: Array<{ rank: string; category: string; title: string }>;
  optimizedTitle: string;
  channelMeta: string;
  faqPreview: { q: string; a: string };
}

const NEUTRAL_PREVIEWS: CategoryPreviewItem[] = [
  {
    id: "dyson",
    tabLabel: "Dyson V15 Detect",
    brandMeta: "DYSON · V15 DETECT ABSOLUTE · 240 AW",
    name: "Dyson V15 Detect Absolute Kablosuz Süpürge",
    priceLabel: "27.999\u00A0₺",
    deltaBadge: "Medyanın %3,1 altında",
    minLabel: "26.490\u00A0₺",
    maxLabel: "30.999\u00A0₺",
    storeSummary: "6 Mağaza · 5 Stokta",
    dots: [
      { pos: 2, inStock: true, label: "Amazon TR 26.490 ₺" },
      { pos: 28, inStock: true, label: "Trendyol 27.499 ₺" },
      { pos: 34, primary: true, inStock: true, label: "Hepsiburada 27.999 ₺" },
      { pos: 64, inStock: true, label: "MediaMarkt 29.299 ₺" },
      { pos: 80, inStock: false, label: "Vatan 29.999 ₺" },
      { pos: 98, inStock: true, label: "Teknosa 30.999 ₺" },
    ],
    actions: [
      {
        rank: "01",
        category: "İçerik Eksiği",
        title: "Kutu içinden çıkan Fluffy Optic başlığı ilk görselde netleştirin",
      },
      {
        rank: "02",
        category: "Fiyat Konumu",
        title: "Fiyat kırmadan aynı gün kargo ve resmi distribütör garantisini öne çıkarın",
      },
      {
        rank: "03",
        category: "Güven Sinyali",
        title: "Eco, Auto ve Boost modlarındaki gerçek pil sürelerini SSS'ye sabitleyin",
      },
    ],
    optimizedTitle:
      "Dyson V15 Detect Absolute — 240 AW, Fluffy Optic Lazer Başlıklı, 60 Dk Pil Ömürlü Kablosuz Süpürge",
    channelMeta: "98 / 100 · Trendyol & SEO Uyumlu ✓",
    faqPreview: {
      q: "Fluffy Optic lazer başlık kutu içeriğine dahil mi?",
      a: "Evet, sert zeminlerde görünmeyen tozları ortaya çıkaran Fluffy Optic başlık ve Digital Motorbar kutudan çıkar.",
    },
  },
  {
    id: "sony",
    tabLabel: "Sony WH-1000XM5",
    brandMeta: "SONY · WH-1000XM5 · ANC · SİYAH",
    name: "Sony WH-1000XM5 Kablosuz Gürültü Engelleyici Kulaklık",
    priceLabel: "13.490\u00A0₺",
    deltaBadge: "Medyanın %2,4 altında",
    minLabel: "12.890\u00A0₺",
    maxLabel: "14.999\u00A0₺",
    storeSummary: "5 Mağaza · 4 Stokta",
    dots: [
      { pos: 2, inStock: true, label: "Amazon TR 12.890 ₺" },
      { pos: 29, primary: true, inStock: true, label: "Hepsiburada 13.490 ₺" },
      { pos: 58, inStock: true, label: "MediaMarkt 14.190 ₺" },
      { pos: 78, inStock: false, label: "Vatan 14.590 ₺" },
      { pos: 98, inStock: true, label: "Teknosa 14.999 ₺" },
    ],
    actions: [
      {
        rank: "01",
        category: "İçerik Eksiği",
        title: "XM4'ten farklı olarak katlanmayan taşıma çantası boyutunu belirtin",
      },
      {
        rank: "02",
        category: "Güven Sinyali",
        title: "Çoklu cihaz (Multipoint) ve LDAC desteğini teknik özetin üstüne taşıyın",
      },
      {
        rank: "03",
        category: "Fiyat Konumu",
        title: "Vatan stoksuzken kurumsal fatura ve hızlı kargo avantajını vurgulayın",
      },
    ],
    optimizedTitle:
      "Sony WH-1000XM5 Kablosuz Kulak Üstü Kulaklık — 8 Mikrofonlu ANC, 30 Saat Pil, Multipoint, Siyah",
    channelMeta: "96 / 100 · Trendyol & SEO Uyumlu ✓",
    faqPreview: {
      q: "Aynı anda hem telefon hem bilgisayara bağlanabilir mi?",
      a: "Evet, Bluetooth Multipoint özelliği sayesinde iki cihaza eşzamanlı bağlanır ve çağrı geldiğinde otomatik geçiş yapar.",
    },
  },
  {
    id: "nespresso",
    tabLabel: "Nespresso Essenza Mini",
    brandMeta: "NESPRESSO · ESSENZA MINI C30 · 19 BAR",
    name: "Nespresso Essenza Mini C30 Kapsüllü Kahve Makinesi",
    priceLabel: "4.699\u00A0₺",
    deltaBadge: "Medyanın %4,0 altında",
    minLabel: "4.490\u00A0₺",
    maxLabel: "5.390\u00A0₺",
    storeSummary: "5 Mağaza · 4 Stokta",
    dots: [
      { pos: 2, inStock: true, label: "Amazon TR 4.490 ₺" },
      { pos: 24, primary: true, inStock: true, label: "Trendyol 4.699 ₺" },
      { pos: 52, inStock: true, label: "Hepsiburada 4.950 ₺" },
      { pos: 77, inStock: false, label: "MediaMarkt 5.190 ₺" },
      { pos: 98, inStock: true, label: "Teknosa 5.390 ₺" },
    ],
    actions: [
      {
        rank: "01",
        category: "Güven Sinyali",
        title: "Kutu içinden 14'lü deneme kapsül seti çıktığını başlık altında gösterin",
      },
      {
        rank: "02",
        category: "İçerik Eksiği",
        title: "8,4 cm ultra ince tezgâh genişliğini fincan ölçeğiyle görselleştirin",
      },
      {
        rank: "03",
        category: "Fiyat Konumu",
        title: "OriginalLine kapsül uyumluluğunu netleştirerek yanlış kapsül iadesini önleyin",
      },
    ],
    optimizedTitle:
      "Nespresso Essenza Mini C30 — 19 Bar Basınç, 8,4 cm Ultra Kompakt Gövde, 14 Kapsül Hediyeli, Siyah",
    channelMeta: "97 / 100 · Trendyol & SEO Uyumlu ✓",
    faqPreview: {
      q: "Hangi kahve kapsülleriyle uyumludur?",
      a: "Tüm Nespresso OriginalLine kapsülleriyle uyumludur; Vertuo serisi kapsüllerle çalışmaz.",
    },
  },
];

export function LandingClient() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);

  const [inputMode, setInputMode] = useState<"url" | "query">("url");
  const [value, setValue] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inputFocused, setInputFocused] = useState(false);
  const [activeCategoryId, setActiveCategoryId] =
    useState<CategoryPreviewItem["id"]>("dyson");

  const [quota, setQuota] = useState({ remaining: 10, limit: 10 });
  const [pilotModalOpen, setPilotModalOpen] = useState(false);
  const [pilotModalPlan, setPilotModalPlan] = useState("10 Kredilik Pilot Paket");

  const activePreview = useMemo(
    () =>
      NEUTRAL_PREVIEWS.find((c) => c.id === activeCategoryId) ||
      NEUTRAL_PREVIEWS[0],
    [activeCategoryId]
  );

  const detectedPlatform = useMemo(
    () => (inputMode === "url" ? detectPlatformFromInput(value) : null),
    [inputMode, value]
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const demoKey = params.get("demo_key");
    fetchQuota(demoKey)
      .then((q) => setQuota({ remaining: q.remaining, limit: q.limit }))
      .catch(() => {});
  }, []);

  const openPilotModal = (planName: string) => {
    setPilotModalPlan(planName);
    setPilotModalOpen(true);
  };

  const handleToggleMode = () => {
    setError(null);
    setInputMode((prev) => (prev === "url" ? "query" : "url"));
    setValue("");
    setTimeout(() => inputRef.current?.focus(), 30);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) {
      setError(
        inputMode === "url"
          ? "Lütfen bir ürün linki yapıştırın."
          : "Lütfen aramak istediğiniz ürün adını yazın."
      );
      inputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    setError(null);

    try {
      const demoKey = new URLSearchParams(window.location.search).get(
        "demo_key"
      );
      const result = await startAnalysis(
        inputMode === "url" ? { url: trimmed } : { productQuery: trimmed },
        demoKey
      );
      setQuota({
        remaining: result.quota.remaining,
        limit: result.quota.limit,
      });
      router.push(result.kitUrl);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Analiz başlatılamadı. Lütfen tekrar deneyin."
      );
      setSubmitting(false);
    }
  };

  const lensFocused = submitting || inputFocused || Boolean(detectedPlatform);

  return (
    <div className="min-h-screen bg-[#F8F8FA] text-[#111827]">
      <Navbar
        mode="landing"
        remainingQuota={quota.remaining}
        limitQuota={quota.limit}
        onOpenCreditModal={() => openPilotModal("10 Kredilik Pilot Paket")}
      />

      <main>
        {/* 1. HERO — FERAH BAŞLANGIÇ (Üst eyebrow hapı yok) */}
        <section className="relative overflow-hidden border-b border-black/[0.07] bg-white">
          <OpticalLensCanvas focused={lensFocused} />

          <div className="relative z-10 mx-auto flex max-w-[1160px] flex-col items-center px-6 pb-16 pt-16 text-center md:px-10 md:pt-22">
            <h1
              className="max-w-[820px] font-bold tracking-[-0.04em] text-[#111827]"
              style={{
                fontSize: "clamp(2.65rem, 5vw, 4.05rem)",
                lineHeight: 1.05,
              }}
            >
              <span className="block">Ürün linkini bırakın.</span>
              <span className="brand-gradient-text mt-1 block pb-1">
                Satış kitini canlı alın.
              </span>
            </h1>

            <p className="mt-5 max-w-[560px] text-[15.5px] leading-[1.55] text-[#6E6E73] md:text-[16.5px]">
              Rakip fiyatları, stokları ve müşteri sinyallerini anlık tarar;
              kaynaklı aksiyonlar, satış metni, kullanım görseli ve video
              üretir.
            </p>

            {/* Komut Barı — Canlı Mor Gradyanlı Birincil Buton */}
            <form
              onSubmit={handleSubmit}
              className="mt-8 w-full max-w-[760px]"
            >
              <div className="apple-transition flex flex-col gap-2 rounded-[12px] border border-black/[0.1] bg-white p-1.5 shadow-[0_6px_28px_rgba(17,24,39,0.06)] focus-within:border-[#5B21B6]/50 focus-within:ring-4 focus-within:ring-[#5B21B6]/15 sm:flex-row sm:items-center">
                <div className="flex flex-1 items-center gap-2.5 pl-3 pr-2">
                  {detectedPlatform ? (
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-[6px] bg-[#F6F3FF] px-2.5 py-1 text-[11.5px] font-semibold text-[#5B21B6]">
                      <span className="h-1.5 w-1.5 rounded-full bg-[#7C3AED]" />
                      {detectedPlatform}
                    </span>
                  ) : inputMode === "url" ? (
                    <Link2 className="h-4.5 w-4.5 shrink-0 text-[#86868B]" />
                  ) : (
                    <Search className="h-4.5 w-4.5 shrink-0 text-[#86868B]" />
                  )}

                  <input
                    ref={inputRef}
                    type={inputMode === "url" ? "text" : "search"}
                    value={value}
                    onFocus={() => setInputFocused(true)}
                    onBlur={() => setInputFocused(false)}
                    onChange={(e) => {
                      setValue(e.target.value);
                      if (error) setError(null);
                    }}
                    placeholder={
                      inputMode === "url"
                        ? "Trendyol, Hepsiburada, Amazon veya herhangi bir ürün linkini yapıştırın..."
                        : "Ürün adı ve model kodunu yazın..."
                    }
                    className="w-full bg-transparent py-2.5 text-[14.5px] text-[#111827] outline-none placeholder:text-[#86868B]"
                    aria-label={
                      inputMode === "url" ? "Ürün linki" : "Ürün adı araması"
                    }
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-brand-gradient inline-flex shrink-0 items-center justify-center rounded-[10px] px-5 py-3 text-[13.5px] font-semibold text-white disabled:cursor-wait disabled:opacity-85"
                >
                  {submitting ? (
                    <span className="inline-flex items-center gap-2 text-white">
                      <BrandLogo variant="lens-loader" height={15} />
                      <span>Başlatılıyor...</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-2 text-white">
                      <span>Satış Kitini Oluştur</span>
                      <ArrowRight className="h-4 w-4" />
                    </span>
                  )}
                </button>
              </div>

              {error && (
                <div
                  role="alert"
                  className="mt-3 flex items-center justify-center gap-2 text-[13px] font-medium text-[#EF4444]"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="mt-3.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 text-[12.5px]">
                <button
                  type="button"
                  onClick={handleToggleMode}
                  className="apple-transition font-medium text-[#5B21B6] underline decoration-[#5B21B6]/25 underline-offset-4 hover:decoration-[#5B21B6]"
                >
                  {inputMode === "url"
                    ? "Ürün adıyla ara"
                    : "Ürün linkiyle devam et"}
                </button>
                <span className="text-black/15">·</span>
                <span className="text-[#86868B]">
                  Trendyol, Hepsiburada, Amazon TR ve tüm dikey e-ticaret
                  linkleriyle anında çalışır
                </span>
              </div>
            </form>

            {/* ÖRNEK ÇIKTI ÖNİZLEMESİ — Boş gri görsel kutusu yok; Dengeli 2 Sütunlu Canlı Satış Özeti + Mini Kanal Çıktısı */}
            <div className="mt-14 w-full max-w-[1000px] text-left">
              <div className="mb-3 flex items-center justify-between px-1">
                <span className="section-eyebrow">ÖRNEK ÇIKTI ÖNİZLEMESİ</span>
                <span className="text-[12px] text-[#86868B]">
                  Farklı kategorilerden canlı satış kiti örneği
                </span>
              </div>

              <div className="panel overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/[0.07] bg-[#F8F8FA] px-5 py-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {NEUTRAL_PREVIEWS.map((cat) => {
                      const active = cat.id === activePreview.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setActiveCategoryId(cat.id)}
                          className={`apple-transition rounded-[6px] px-3 py-1.5 text-[12px] font-medium ${
                            active
                              ? "bg-white font-semibold text-[#111827] shadow-[0_1px_2px_rgba(17,24,39,0.08)]"
                              : "text-[#6E6E73] hover:text-[#111827]"
                          }`}
                        >
                          {cat.tabLabel}
                        </button>
                      );
                    })}
                  </div>

                  <Link
                    href={`/kit/${DEMO_SAMPLE_KIT_ID}`}
                    className="apple-transition inline-flex items-center gap-1.5 rounded-[8px] border border-black/[0.1] bg-white px-3.5 py-1.5 text-[12px] font-semibold text-[#111827] hover:border-[#5B21B6]/40 hover:text-[#5B21B6]"
                  >
                    <span>Örnek Satış Kitini Aç</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>

                {/* Dengeli 2 Sütun: Sol (Pazar + 3 Ferah Editöryel Aksiyon Satırı) · Sağ (Mini Kanal Çıktısı) */}
                <div className="grid grid-cols-1 divide-y divide-black/[0.07] md:grid-cols-12 md:divide-x md:divide-y-0">
                  <div className="p-6 md:col-span-7">
                    {/* Başlık ile fiyat dikey hizalı (items-center justify-between) */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold tracking-[0.04em] text-[#86868B] uppercase">
                          {activePreview.brandMeta}
                        </div>
                        <div className="mt-0.5 text-[17px] font-semibold tracking-[-0.02em] text-[#111827]">
                          {activePreview.name}
                        </div>
                      </div>
                      <div className="tabular-nums flex shrink-0 items-center gap-2">
                        <span className="whitespace-nowrap text-[20px] font-bold text-[#111827]">
                          {activePreview.priceLabel}
                        </span>
                        <span className="rounded-[6px] bg-[#F6F3FF] px-2 py-0.5 text-[11px] font-semibold text-[#5B21B6]">
                          {activePreview.deltaBadge}
                        </span>
                      </div>
                    </div>

                    {/* Mini Fiyat Ekseni */}
                    <div className="inset-surface mt-5 px-4 py-3.5">
                      <div className="flex items-center justify-between text-[11.5px] text-[#6E6E73]">
                        <span className="tabular-nums font-semibold text-[#111827]">
                          {activePreview.minLabel}
                        </span>
                        <span className="font-medium text-[#6E6E73]">
                          {activePreview.storeSummary}
                        </span>
                        <span className="tabular-nums font-semibold text-[#111827]">
                          {activePreview.maxLabel}
                        </span>
                      </div>
                      <div className="relative mt-3 mb-1 h-[2px] w-full rounded-full bg-black/[0.12]">
                        {activePreview.dots.map((dot, idx) => (
                          <span
                            key={idx}
                            title={dot.label}
                            style={{ left: `${dot.pos}%` }}
                            className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full ${
                              dot.primary
                                ? "brand-gradient-bg h-3.5 w-3.5 ring-2 ring-white"
                                : dot.inStock
                                  ? "h-2.5 w-2.5 bg-[#111827]/75 ring-2 ring-white"
                                  : "h-2.5 w-2.5 border-2 border-[#EF4444] bg-white"
                            }`}
                          />
                        ))}
                      </div>
                    </div>

                    {/* 3 Ferah Sol Numaralı Editöryel Aksiyon Satırı (Sıkışık kutular yok) */}
                    <div className="mt-5 divide-y divide-black/[0.06]">
                      {activePreview.actions.map((a) => (
                        <div
                          key={a.rank}
                          className="flex items-start gap-3.5 py-3 first:pt-0 last:pb-0"
                        >
                          <span className="tabular-nums pt-0.5 text-[13px] font-bold text-black/[0.22]">
                            {a.rank}
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-medium leading-[1.42] text-[#111827]">
                              {a.title}
                            </p>
                          </div>
                          <span className="shrink-0 rounded-[6px] bg-[#F6F3FF] px-2 py-0.5 text-[10.5px] font-semibold text-[#5B21B6]">
                            {a.category}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Sağ (5 sütun): Mini Kanal Çıktısı & Optimize Başlık Önizlemesi */}
                  <div className="flex flex-col justify-between bg-[#F8F8FA]/70 p-6 md:col-span-5">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold tracking-[0.04em] text-[#6E6E73] uppercase">
                          Satışa Hazır Kanal Çıktısı
                        </span>
                        <span className="rounded-[6px] bg-[#ECFDF5] px-2 py-0.5 text-[10.5px] font-semibold text-[#047857]">
                          {activePreview.channelMeta}
                        </span>
                      </div>

                      <div className="mt-3 rounded-[10px] border border-black/[0.07] bg-white p-4">
                        <div className="text-[10.5px] font-semibold text-[#86868B] uppercase">
                          Optimize Ürün Başlığı
                        </div>
                        <p className="mt-1.5 text-[13.5px] font-semibold leading-[1.42] text-[#111827]">
                          {activePreview.optimizedTitle}
                        </p>
                      </div>

                      <div className="mt-3 rounded-[10px] border border-black/[0.07] bg-white p-4">
                        <div className="text-[10.5px] font-semibold text-[#5B21B6] uppercase">
                          En Sık Sorulan Soru &amp; Hazır Cevap
                        </div>
                        <p className="mt-1.5 text-[12.5px] font-semibold text-[#111827]">
                          {activePreview.faqPreview.q}
                        </p>
                        <p className="mt-1 text-[12px] leading-[1.48] text-[#4B5563]">
                          {activePreview.faqPreview.a}
                        </p>
                      </div>
                    </div>

                    <div className="mt-4 flex items-center justify-between text-[11.5px] text-[#6E6E73]">
                      <span>Kullanım görseli + 6 sn video + A4 PDF dahil</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. APPLE TARZI 3'LÜ METRİK ŞERİDİ (Monospace başlık yok, büyük 34px rakamlar) */}
        <section className="mx-auto max-w-[1160px] px-6 pt-12 md:px-10">
          <div className="panel grid grid-cols-1 divide-y divide-black/[0.07] md:grid-cols-3 md:divide-x md:divide-y-0">
            <div className="p-7 md:p-8">
              <div className="tabular-nums text-[32px] font-bold tracking-[-0.035em] text-[#111827] md:text-[36px]">
                75 dk → 3 dk
              </div>
              <div className="mt-1.5 text-[14px] font-medium text-[#6E6E73]">
                Yayına hazırlık süresi · Sıfır teknik entegrasyon
              </div>
            </div>
            <div className="p-7 md:p-8">
              <div className="tabular-nums text-[32px] font-bold tracking-[-0.035em] text-[#111827] md:text-[36px]">
                100% Kaynaklı
              </div>
              <div className="mt-1.5 text-[14px] font-medium text-[#6E6E73]">
                Canlı fiyat, stok ve varyant kilitli eşleştirme
              </div>
            </div>
            <div className="p-7 md:p-8">
              <div className="tabular-nums text-[32px] font-bold tracking-[-0.035em] text-[#111827] md:text-[36px]">
                Tek Tık Çıktı
              </div>
              <div className="mt-1.5 text-[14px] font-medium text-[#6E6E73]">
                Kendi siteniz, Trendyol, Hepsiburada, Amazon ve A4 PDF
              </div>
            </div>
          </div>
        </section>

        {/* 3. ŞEFFAF KREDİ MODELİ */}
        <section
          id="kredi-paketleri"
          className="mx-auto max-w-[1160px] scroll-mt-16 px-6 py-16 md:px-10 md:py-20"
        >
          <div className="mx-auto max-w-[640px] text-center">
            <div className="section-eyebrow">KREDİ PAKETLERİ</div>
            <h2 className="mt-2 text-[26px] font-semibold tracking-[-0.03em] text-[#111827] md:text-[32px]">
              Abonelik zorunluluğu yok. Kullandığınız ürün kadar ödeyin.
            </h2>
            <p className="mt-2.5 text-[15px] text-[#6E6E73]">
              Kataloğunuza yeni ürün ekledikçe kredi harcayın; kullanmadığınız
              aylar için sabit ücret ödemeyin.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-3">
            <div className="panel flex flex-col justify-between p-7">
              <div>
                <div className="text-[13px] font-semibold text-[#6E6E73]">
                  İlk Analiz
                </div>
                <div className="tabular-nums mt-2 text-[30px] font-bold tracking-[-0.03em] text-[#111827]">
                  Ücretsiz
                </div>
                <p className="mt-1.5 text-[13.5px] text-[#6E6E73]">
                  Kredi kartı gerekmez. Canlı ürünü test edin.
                </p>
                <ul className="mt-6 space-y-2.5 text-[13.5px] text-[#4B5563]">
                  {[
                    "Canlı pazar ve stok kartı",
                    "Müşteri sesi ve 3 öncelikli aksiyon",
                    "Paylaşılabilir dashboard linki",
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                onClick={() => {
                  window.scrollTo({ top: 0, behavior: "smooth" });
                  setTimeout(() => inputRef.current?.focus(), 380);
                }}
                className="apple-transition mt-8 w-full rounded-[10px] border border-black/[0.1] bg-[#F8F8FA] py-2.5 text-[13.5px] font-medium text-[#111827] hover:bg-black/[0.06]"
              >
                Hemen Dene
              </button>
            </div>

            <div className="panel relative flex flex-col justify-between border-[#5B21B6]/35 p-7 ring-1 ring-[#5B21B6]/15">
              <div className="absolute right-5 top-5 rounded-[6px] bg-[#F6F3FF] px-2.5 py-0.5 text-[11px] font-semibold text-[#5B21B6]">
                En Çok Tercih Edilen
              </div>
              <div>
                <div className="text-[13px] font-semibold text-[#5B21B6]">
                  Satış Kiti
                </div>
                <div className="tabular-nums mt-2 text-[30px] font-bold tracking-[-0.03em] text-[#111827]">
                  1 Kredi{" "}
                  <span className="text-[14px] font-medium text-[#6E6E73]">
                    / Ürün
                  </span>
                </div>
                <p className="mt-1.5 text-[13.5px] text-[#6E6E73]">
                  Yeni ürünü yayına hazırlamak için eksiksiz paket.
                </p>
                <ul className="mt-6 space-y-2.5 text-[13.5px] text-[#111827]">
                  {[
                    "Tam pazar, stok ve kaynak izi raporu",
                    "Sinyal tabanlı başlık, açıklama ve SSS",
                    "Gerçek üründen kullanım sahnesi görseli",
                    "Tek tıkla kurumsal PDF çıktısı",
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#5B21B6]" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                onClick={() => openPilotModal("10 Kredilik Pilot Paket")}
                className="btn-primary-obsidian mt-8 w-full rounded-[10px] py-2.5 text-[13.5px] font-medium"
              >
                <span>10 Kredilik Pilot Paket</span>
              </button>
            </div>

            <div className="panel flex flex-col justify-between p-7">
              <div>
                <div className="text-[13px] font-semibold text-[#6E6E73]">
                  Satış Kiti Plus
                </div>
                <div className="tabular-nums mt-2 text-[30px] font-bold tracking-[-0.03em] text-[#111827]">
                  3 Kredi{" "}
                  <span className="text-[14px] font-medium text-[#6E6E73]">
                    / Ürün
                  </span>
                </div>
                <p className="mt-1.5 text-[13.5px] text-[#6E6E73]">
                  Yüksek hacimli ve vitrin ürünler için hareketli medya.
                </p>
                <ul className="mt-6 space-y-2.5 text-[13.5px] text-[#4B5563]">
                  {[
                    "Satış Kiti'ndeki tüm çıktılar",
                    "5–8 saniyelik gerçekçi ürün kullanım videosu",
                    "İsteğe bağlı Türkçe seslendirme",
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <button
                type="button"
                onClick={() => openPilotModal("Satış Kiti Plus — Pilot Başvurusu")}
                className="apple-transition mt-8 w-full rounded-[10px] border border-black/[0.1] bg-[#F8F8FA] py-2.5 text-[13.5px] font-medium text-[#111827] hover:bg-black/[0.06]"
              >
                Pilot Başvurusu
              </button>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-black/[0.07] bg-white py-7">
        <div className="mx-auto flex max-w-[1160px] flex-col items-center justify-between gap-3 px-6 text-[11px] text-[#86868B] md:flex-row md:px-10">
          <div className="flex items-center gap-3">
            <BrandLogo variant="navbar" height={18} />
            <span>·</span>
            <span>AI Satış Kiti Ajanı</span>
          </div>
          <div>Anonimleştirilmiş veri işleme</div>
        </div>
      </footer>

      <PilotModal
        open={pilotModalOpen}
        onClose={() => setPilotModalOpen(false)}
        defaultPlan={pilotModalPlan}
      />
    </div>
  );
}
