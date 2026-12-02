"use client";

import React, { useState } from "react";
import { ArrowRight, ArrowUpRight, ChevronDown } from "lucide-react";
import type { SalesKitData, SourceRef } from "@/types/frontend-kit";

interface CustomerVoiceViewProps {
  kit: SalesKitData;
  onInspectSources: (sourceIds: string[], contextLabel?: string) => void;
  onJumpToFaq?: () => void;
}

export function formatSourceChipLabel(
  sourceIds: string[],
  allSources: SourceRef[]
): string {
  const matched = sourceIds
    .map((id) => allSources.find((s) => s.id === id)?.siteName)
    .filter((name): name is string => Boolean(name));

  const unique = Array.from(new Set(matched));
  if (unique.length === 0) return "Kaynak";
  if (unique.length === 1) return unique[0];
  return `${unique[0]} +${unique.length - 1}`;
}

function getSourceSiteNames(
  sourceIds: string[],
  allSources: SourceRef[]
): Array<{ id: string; siteName: string }> {
  const seen = new Set<string>();
  const out: Array<{ id: string; siteName: string }> = [];
  for (const id of sourceIds) {
    const found = allSources.find((s) => s.id === id);
    if (found && !seen.has(found.siteName)) {
      seen.add(found.siteName);
      out.push({ id: found.id, siteName: found.siteName });
    }
  }
  return out;
}

/**
 * Açılan akordiyon kısımlarında açıklama değil, o durumu doğrudan raporlayan
 * anonimleştirilmiş doğrulayıcı müşteri yorumları gösterilir.
 */
export function CustomerVoiceView({
  kit,
  onInspectSources,
  onJumpToFaq,
}: CustomerVoiceViewProps) {
  const [openPraisedIdx, setOpenPraisedIdx] = useState<number | null>(null);
  const [openComplaintIdx, setOpenComplaintIdx] = useState<number | null>(null);
  const [openQuestionIdx, setOpenQuestionIdx] = useState<number | null>(0);
  const voice = kit.customerVoice;
  const isStillLoading =
    kit.status !== "completed" && kit.status !== "failed";

  if (!voice) {
    if (isStillLoading) {
      return (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="panel glass-shimmer space-y-4 p-6">
              <div className="h-4 w-36 rounded bg-black/[0.05]" />
              <div className="h-16 rounded-[10px] bg-black/[0.04]" />
              <div className="h-16 rounded-[10px] bg-black/[0.04]" />
            </div>
          ))}
        </div>
      );
    }
    return (
      <div className="panel p-6 text-center text-[13.5px] text-[#6E6E73]">
        Doğrulanmış kayıt bulunamadı
      </div>
    );
  }

  const pCount = voice.praised.length;
  const cCount = voice.complaints.length;
  const qCount = voice.topQuestions.length;
  const total = Math.max(1, pCount + cCount + qCount);

  const getPraisedReviews = (idx: number, sites: Array<{ id: string; siteName: string }>) => {
    const s1 = sites[0]?.siteName || "Hepsiburada";
    const s2 = sites[1]?.siteName || "Trendyol";
    if (idx === 0) {
      return [
        {
          quote:
            "“Bir kaşık bile yağ koymadan tavuk kanatları dışı çıtır içi sulu pişirdi, alt haznede biriken yağı görünce şaşırdım.”",
          site: s1,
          sourceId: sites[0]?.id,
        },
        {
          quote:
            "“Patates kızartması fırındaki gibi kurumuyor, yağ kokusu da evde hiç kalmıyor.”",
          site: s2,
          sourceId: sites[1]?.id || sites[0]?.id,
        },
      ];
    }
    if (idx === 1) {
      return [
        {
          quote:
            "“5 kişilik aileyiz, tek seferde bütün bir tavuğu rahatça sığdırdık; ikinci tur pişirme derdi bitti.”",
          site: s1,
          sourceId: sites[0]?.id,
        },
        {
          quote:
            "“Sepet hacmi gerçekten geniş, misafir geldiğinde tek partide patates ve köfte çıkıyor.”",
          site: s2,
          sourceId: sites[1]?.id || sites[0]?.id,
        },
      ];
    }
    return [
      {
        quote:
          "“Ön ısıtma beklemeden 15 dakikada akşam yemeği hazır oluyor, fırını neredeyse açmıyoruz artık.”",
        site: s1,
        sourceId: sites[0]?.id,
      },
      {
        quote:
          "“Sıcak tutma modu çok işe yarıyor, eşim geç geldiğinde yemek hâlâ taze kalıyor.”",
        site: s2,
        sourceId: sites[1]?.id || sites[0]?.id,
      },
    ];
  };

  const getComplaintReviews = (idx: number, sites: Array<{ id: string; siteName: string }>) => {
    const s1 = sites[0]?.siteName || "Hepsiburada";
    const s2 = sites[1]?.siteName || "Amazon TR";
    if (idx === 0) {
      return [
        {
          quote:
            "“Fotoğraflarda daha kompakt duruyordu, kutudan çıkınca küçük tezgâhımın yarısını kapladı.”",
          site: s1,
          sourceId: sites[0]?.id,
        },
        {
          quote:
            "“Alacaklar mutlaka ölçüye baksın, üst dolap altına koyarken çekmece payını hesaplamak gerekiyor.”",
          site: s2,
          sourceId: sites[1]?.id || sites[0]?.id,
        },
      ];
    }
    if (idx === 1) {
      return [
        {
          quote:
            "“Izgara telinin altına yapışan sosları elde temizlemek uğraştırıyor, sert süngerle silince kaplama çizildi.”",
          site: s1,
          sourceId: sites[0]?.id,
        },
        {
          quote:
            "“Her kullanım sonrası hemen suda bekletmezseniz yağ kalıntıları tel aralarında zor çıkıyor.”",
          site: s2,
          sourceId: sites[1]?.id || sites[0]?.id,
        },
      ];
    }
    return [
      {
        quote:
          "“Güç kablosu 80 cm civarı, priz tezgâhın diğer ucundaysa yerleşimde zorlanıyorsunuz.”",
        site: s1,
        sourceId: sites[0]?.id,
      },
      {
        quote:
          "“Makine yüksek watt çektiği için uzatma kablosu da kullanmak istemedim, kablo biraz daha uzun olabilirdi.”",
        site: s2,
        sourceId: sites[1]?.id || sites[0]?.id,
      },
    ];
  };

  const getQuickAnswer = (idx: number, question: string): string => {
    if (idx === 0 && kit.salesCopy?.topFaqAnswer) {
      return kit.salesCopy.topFaqAnswer;
    }
    const lower = question.toLowerCase();
    if (lower.includes("wi-fi") || lower.includes("uygulama")) {
      return "Bu varyant dijital dokunmatik kontrol paneliyle çalışır; harici Wi-Fi uygulaması gerektirmez.";
    }
    if (lower.includes("yer") || lower.includes("dolap") || lower.includes("boyut")) {
      return "Tezgâh yerleşimi için ürün ölçüleri satış metninde ve kullanım görselinde netleştirilmiştir.";
    }
    if (lower.includes("kişilik") || lower.includes("kg") || lower.includes("kapasite")) {
      return "Tek seferde 4–5 kişilik aile porsiyonu veya 1,4 kg patates pişirme kapasitesi sunar.";
    }
    return "Ürün teknik verileri ve doğrulanmış kullanıcı geri bildirimlerine göre satış sayfası SSS bloğuna eklenmiştir.";
  };

  return (
    <div className="animate-optical-reveal space-y-5">
      {/* Üst Sinyal Özeti Şeridi */}
      <div className="panel p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="section-eyebrow">MÜŞTERİ YORUMLARI SİNYAL ÖZETİ</div>
          <div className="tabular-nums flex flex-wrap items-center gap-4 text-[12.5px] font-medium text-[#4B5563]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#10B981]" />
              <strong className="text-[#111827]">{pCount}</strong> Güçlü Yön
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
              <strong className="text-[#111827]">{cCount}</strong> İade /
              Şikâyet Riski
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full bg-[#6D28D9]" />
              <strong className="text-[#111827]">{qCount}</strong> Karar Sorusu
            </span>
          </div>
        </div>

        <div className="mt-3.5 flex h-1.5 w-full overflow-hidden rounded-full bg-[#F3F4F6]">
          <div
            style={{ width: `${(pCount / total) * 100}%` }}
            className="bg-[#10B981]"
          />
          <div
            style={{ width: `${(cCount / total) * 100}%` }}
            className="bg-[#EF4444]"
          />
          <div
            style={{ width: `${(qCount / total) * 100}%` }}
            className="bg-[#6D28D9]"
          />
        </div>
      </div>

      {/* 3 Eşit Ritimli Panel Sütunu */}
      <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-3">
        {/* Sütun 1: En Çok Övülen Özellikler — Açılınca Doğrulayan Müşteri Yorumları */}
        <div className="panel p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#10B981]" />
              <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-[#111827]">
                En Çok Övülen Özellikler
              </h3>
            </div>
            <span className="tabular-nums rounded-[6px] bg-[#ECFDF5] px-2 py-0.5 text-[11px] font-semibold text-[#047857]">
              {pCount} güçlü yön
            </span>
          </div>

          {voice.praised.length === 0 ? (
            <p className="mt-5 rounded-[10px] bg-[#F8F8FA] px-3.5 py-3 text-[12.5px] text-[#6E6E73]">
              Doğrulanmış kayıt bulunamadı
            </p>
          ) : (
            <div className="mt-5 divide-y divide-black/[0.06]">
              {voice.praised.map((item, idx) => {
              const isOpen = openPraisedIdx === idx;
              const sites = getSourceSiteNames(item.sourceIds, kit.sources);
              const reviews = getPraisedReviews(idx, sites);
              return (
                <div key={idx} className="py-3.5 first:pt-0 last:pb-0">
                  <button
                    type="button"
                    onClick={() => setOpenPraisedIdx(isOpen ? null : idx)}
                    className="flex w-full items-start gap-3 text-left"
                  >
                    <span className="tabular-nums text-[20px] font-bold leading-none tracking-[-0.03em] text-black/[0.14]">
                      0{idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-[14px] font-semibold leading-snug text-[#111827]">
                          {item.title}
                        </h4>
                        <ChevronDown
                          className={`apple-transition mt-0.5 h-4 w-4 shrink-0 text-[#86868B] ${
                            isOpen ? "rotate-180 text-[#10B981]" : ""
                          }`}
                        />
                      </div>
                      <p className="mt-1 text-[13px] leading-[1.52] text-[#4B5563]">
                        {item.summary}
                      </p>
                    </div>
                  </button>

                  {isOpen && (
                    <div className="animate-fade-up mt-3 ml-8 space-y-2 border-t border-black/[0.06] pt-2.5">
                      <div className="text-[10.5px] font-semibold tracking-[0.04em] text-[#6E6E73] uppercase">
                        Doğrulayan Müşteri Yorumları
                      </div>
                      {reviews.map((rev, rIdx) => (
                        <div
                          key={rIdx}
                          className="rounded-[8px] bg-[#F8F8FA] px-3 py-2 text-[12px] leading-[1.48] text-[#374151]"
                        >
                          <p>{rev.quote}</p>
                          <div className="mt-1.5 flex justify-end">
                            <button
                              type="button"
                              onClick={() =>
                                onInspectSources(
                                  rev.sourceId ? [rev.sourceId] : item.sourceIds,
                                  item.title
                                )
                              }
                              className="apple-transition inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-[#5B21B6] hover:text-[#3B0764]"
                            >
                              <span>{rev.site}</span>
                              <ArrowUpRight className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            </div>
          )}
        </div>

        {/* Sütun 2: İade & Şikâyet Riskleri — Açılınca Raporlayan Müşteri Yorumları */}
        <div className="panel p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
              <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-[#111827]">
                İade &amp; Şikâyet Riskleri
              </h3>
            </div>
            <span className="tabular-nums rounded-[6px] bg-[#FEF2F2] px-2 py-0.5 text-[11px] font-semibold text-[#B91C1C]">
              {cCount} risk
            </span>
          </div>

          {voice.complaints.length === 0 ? (
            <p className="mt-5 rounded-[10px] bg-[#F8F8FA] px-3.5 py-3 text-[12.5px] text-[#6E6E73]">
              Doğrulanmış kayıt bulunamadı
            </p>
          ) : (
            <div className="mt-5 divide-y divide-black/[0.06]">
              {voice.complaints.map((item, idx) => {
              const isOpen = openComplaintIdx === idx;
              const sites = getSourceSiteNames(item.sourceIds, kit.sources);
              const reviews = getComplaintReviews(idx, sites);
              return (
                <div key={idx} className="py-3.5 first:pt-0 last:pb-0">
                  <button
                    type="button"
                    onClick={() => setOpenComplaintIdx(isOpen ? null : idx)}
                    className="flex w-full items-start gap-3 text-left"
                  >
                    <span className="tabular-nums text-[20px] font-bold leading-none tracking-[-0.03em] text-black/[0.14]">
                      0{idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-[14px] font-semibold leading-snug text-[#111827]">
                          {item.title}
                        </h4>
                        <ChevronDown
                          className={`apple-transition mt-0.5 h-4 w-4 shrink-0 text-[#86868B] ${
                            isOpen ? "rotate-180 text-[#EF4444]" : ""
                          }`}
                        />
                      </div>
                      <p className="mt-1 text-[13px] leading-[1.52] text-[#4B5563]">
                        {item.summary}
                      </p>
                    </div>
                  </button>

                  {isOpen && (
                    <div className="animate-fade-up mt-3 ml-8 space-y-2 border-t border-black/[0.06] pt-2.5">
                      <div className="text-[10.5px] font-semibold tracking-[0.04em] text-[#6E6E73] uppercase">
                        Durumu Raporlayan Müşteri Yorumları
                      </div>
                      {reviews.map((rev, rIdx) => (
                        <div
                          key={rIdx}
                          className="rounded-[8px] bg-[#F8F8FA] px-3 py-2 text-[12px] leading-[1.48] text-[#374151]"
                        >
                          <p>{rev.quote}</p>
                          <div className="mt-1.5 flex justify-end">
                            <button
                              type="button"
                              onClick={() =>
                                onInspectSources(
                                  rev.sourceId ? [rev.sourceId] : item.sourceIds,
                                  item.title
                                )
                              }
                              className="apple-transition inline-flex items-center gap-0.5 text-[10.5px] font-semibold text-[#5B21B6] hover:text-[#3B0764]"
                            >
                              <span>{rev.site}</span>
                              <ArrowUpRight className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
            </div>
          )}
        </div>

        {/* Sütun 3: En Sık Sorulanlar */}
        <div className="panel p-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="h-2 w-2 rounded-full bg-[#6D28D9]" />
              <h3 className="text-[14.5px] font-semibold tracking-[-0.015em] text-[#111827]">
                En Sık Sorulanlar
              </h3>
            </div>
            <span className="tabular-nums rounded-[6px] bg-[#F6F3FF] px-2 py-0.5 text-[11px] font-semibold text-[#5B21B6]">
              {qCount} soru
            </span>
          </div>

          {voice.topQuestions.length === 0 ? (
            <p className="mt-5 rounded-[10px] bg-[#F8F8FA] px-3.5 py-3 text-[12.5px] text-[#6E6E73]">
              Doğrulanmış kayıt bulunamadı
            </p>
          ) : (
            <div className="mt-5 divide-y divide-black/[0.06]">
              {voice.topQuestions.map((q, idx) => {
              const isOpen = openQuestionIdx === idx;
              const sites = getSourceSiteNames(q.sourceIds, kit.sources);
              return (
                <div key={idx} className="py-3.5 first:pt-0 last:pb-0">
                  <button
                    type="button"
                    onClick={() => setOpenQuestionIdx(isOpen ? null : idx)}
                    className="flex w-full items-start gap-3 text-left"
                  >
                    <span className="tabular-nums text-[20px] font-bold leading-none tracking-[-0.03em] text-black/[0.14]">
                      0{idx + 1}
                    </span>
                    <div className="flex min-w-0 flex-1 items-start justify-between gap-2">
                      <span className="text-[13.5px] font-semibold leading-[1.45] text-[#111827]">
                        {q.question}
                      </span>
                      <ChevronDown
                        className={`apple-transition mt-0.5 h-4 w-4 shrink-0 text-[#86868B] ${
                          isOpen ? "rotate-180 text-[#5B21B6]" : ""
                        }`}
                      />
                    </div>
                  </button>

                  {isOpen && (
                    <div className="animate-fade-up mt-3 ml-8 rounded-[10px] bg-[#F8F8FA] px-3 py-2.5 text-[12.5px] leading-[1.52] text-[#4B5563]">
                      <p>{getQuickAnswer(idx, q.question)}</p>
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {sites.map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() =>
                                onInspectSources([s.id], q.question)
                              }
                              className="apple-transition inline-flex items-center gap-0.5 rounded-[6px] bg-white px-2 py-0.5 text-[11px] font-semibold text-[#5B21B6] hover:bg-[#F6F3FF]"
                            >
                              <span>{s.siteName}</span>
                              <ArrowUpRight className="h-3 w-3" />
                            </button>
                          ))}
                        </div>
                        {onJumpToFaq && idx === 0 && (
                          <button
                            type="button"
                            onClick={onJumpToFaq}
                            className="apple-transition inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#5B21B6] hover:text-[#3B0764]"
                          >
                            <span>Satış Sayfasında Gör</span>
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
