"use client";

import React from "react";
import {
  Document,
  Page,
  Text,
  View,
  StyleSheet,
  Image,
  Link,
  Font,
  Svg,
  Circle,
  Line,
  Rect,
  Polygon,
  pdf,
} from "@react-pdf/renderer";
import QRCode from "qrcode";
import type { SalesKitData } from "@/types/sales-kit";

let clientFontsRegistered = false;

function ensureClientFontsRegistered(origin: string) {
  if (clientFontsRegistered) return;
  Font.register({
    family: "BakbenceClientSans",
    fonts: [
      { src: `${origin}/fonts/Sans-Regular.ttf`, fontWeight: 400 },
      { src: `${origin}/fonts/Sans-SemiBold.ttf`, fontWeight: 600 },
      { src: `${origin}/fonts/Sans-Bold.ttf`, fontWeight: 700 },
    ],
  });
  Font.registerHyphenationCallback((word) => [word]);
  clientFontsRegistered = true;
}

/**
 * PDF'e giren HER metni temizler:
 * - Tüm ₺ karakterlerini `TL` yapar (bozuk glif/boşluk riski %0)
 * - Fontta olmayan ↗ / → oklarını temizler
 */
function sanitizePdfText(text: string | null | undefined): string {
  if (!text) return "";
  return String(text)
    .replace(/\u20BA/g, "TL")
    .replace(/[\u2190-\u21FF]/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function formatTl(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${new Intl.NumberFormat("tr-TR").format(Math.round(value))} TL`;
}

function formatPct(pct: number): string {
  const abs = Math.abs(pct).toFixed(1).replace(".", ",");
  if (Math.abs(pct) < 0.05) return "%0,0";
  return `${pct > 0 ? "+" : "-"}%${abs}`;
}

function formatMedianTr(diffPct: number): string {
  const abs = Math.abs(diffPct).toFixed(1).replace(".", ",");
  if (Math.abs(diffPct) < 0.1) return "Pazar medyanında";
  return diffPct < 0
    ? `Medyanın %${abs} altında`
    : `Medyanın %${abs} üzerinde`;
}

function formatDateTr(iso: string): string {
  try {
    return new Intl.DateTimeFormat("tr-TR", {
      day: "2-digit",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

const DATA_TYPE_LABELS: Record<string, string> = {
  product: "Ürün Sayfası",
  price_stock: "Fiyat & Stok",
  reviews: "Müşteri Yorumları",
  qa: "Soru & Cevap",
};

const styles = StyleSheet.create({
  page: {
    fontFamily: "BakbenceClientSans",
    backgroundColor: "#FFFFFF",
    paddingTop: 24,
    paddingBottom: 30,
    paddingHorizontal: 30,
    color: "#111827",
    fontSize: 8.2,
    lineHeight: 1.38,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
    marginBottom: 12,
  },
  logoImg: {
    height: 18,
    objectFit: "contain",
  },
  headerRight: {
    alignItems: "flex-end",
  },
  reportTag: {
    fontSize: 7.1,
    fontWeight: 700,
    color: "#5B21B6",
    backgroundColor: "#F6F3FF",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 4,
    marginBottom: 2.5,
  },
  metaText: {
    fontSize: 7.1,
    color: "#6E6E73",
  },
  linkText: {
    fontSize: 7.2,
    color: "#5B21B6",
    textDecoration: "underline",
    fontWeight: 600,
  },
  productBlock: {
    backgroundColor: "#F8F8FA",
    borderWidth: 0.75,
    borderColor: "#E5E7EB",
    borderRadius: 10,
    padding: 11,
    marginBottom: 14,
  },
  productTopRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    marginBottom: 9,
  },
  productThumb: {
    width: 44,
    height: 44,
    borderRadius: 7,
    objectFit: "contain",
    backgroundColor: "#FFFFFF",
  },
  productTitle: {
    fontSize: 13.5,
    fontWeight: 700,
    color: "#111827",
    marginBottom: 2.5,
  },
  variantRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  variantText: {
    fontSize: 7.5,
    fontWeight: 600,
    color: "#047857",
  },
  kpiRow: {
    flexDirection: "row",
    gap: 8,
  },
  kpiCard: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    borderWidth: 0.6,
    borderColor: "#E5E7EB",
    borderRadius: 7,
    paddingHorizontal: 9,
    paddingVertical: 6.5,
  },
  kpiLabel: {
    fontSize: 6.8,
    color: "#6E6E73",
    marginBottom: 2,
  },
  kpiValue: {
    fontSize: 11,
    fontWeight: 700,
    color: "#111827",
  },
  section: {
    marginBottom: 14,
  },
  sectionCompact: {
    marginBottom: 10,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 6,
  },
  sectionTitle: {
    fontSize: 10,
    fontWeight: 700,
    color: "#111827",
  },
  sectionBadge: {
    fontSize: 7.2,
    fontWeight: 600,
    color: "#6E6E73",
  },
  actionGrid: {
    flexDirection: "row",
    gap: 8,
  },
  /* Üst renkli stroke YOK — saf Apple editöryel yüzey */
  actionCard: {
    flex: 1,
    backgroundColor: "#F8F8FA",
    borderWidth: 0.75,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    padding: 9,
  },
  actionTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  actionNum: {
    fontSize: 10.5,
    fontWeight: 700,
    color: "#9CA3AF",
  },
  actionCategory: {
    fontSize: 6.6,
    fontWeight: 700,
    color: "#5B21B6",
    backgroundColor: "#F6F3FF",
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderRadius: 4,
  },
  actionTitle: {
    fontSize: 8.3,
    fontWeight: 700,
    color: "#111827",
    marginBottom: 3.5,
    lineHeight: 1.3,
  },
  actionRationale: {
    fontSize: 7.4,
    color: "#4B5563",
    lineHeight: 1.36,
  },
  axisBox: {
    backgroundColor: "#F8F8FA",
    borderWidth: 0.75,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    padding: 9,
    marginBottom: 8,
  },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: "#F8F8FA",
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
    paddingVertical: 4.5,
    paddingHorizontal: 6,
    fontSize: 7.1,
    fontWeight: 700,
    color: "#6E6E73",
  },
  tableRow: {
    flexDirection: "row",
    paddingVertical: 4.5,
    paddingHorizontal: 6,
    borderBottomWidth: 0.5,
    borderBottomColor: "#F3F4F6",
    alignItems: "center",
    fontSize: 7.5,
  },
  tableRowTight: {
    flexDirection: "row",
    paddingVertical: 3.5,
    paddingHorizontal: 6,
    borderBottomWidth: 0.5,
    borderBottomColor: "#F3F4F6",
    alignItems: "center",
    fontSize: 7.1,
  },
  mediaRow: {
    flexDirection: "row",
    gap: 8,
  },
  mediaCard: {
    flex: 1,
    backgroundColor: "#F8F8FA",
    borderWidth: 0.75,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    padding: 7.5,
  },
  mediaFrame: {
    position: "relative",
    width: "100%",
    height: 88,
    borderRadius: 6,
    overflow: "hidden",
    marginBottom: 5,
    backgroundColor: "#E5E7EB",
  },
  mediaImg: {
    width: "100%",
    height: "100%",
    objectFit: "cover",
  },
  videoDurationBadge: {
    position: "absolute",
    top: 5,
    right: 5,
    backgroundColor: "#111827",
    color: "#FFFFFF",
    fontSize: 6.4,
    fontWeight: 700,
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
  },
  playOverlayCenter: {
    position: "absolute",
    top: 26,
    left: 104,
    width: 34,
    height: 34,
    alignItems: "center",
    justifyContent: "center",
  },
  qrRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: "#FFFFFF",
    borderWidth: 0.6,
    borderColor: "#E5E7EB",
    borderRadius: 6,
    padding: 4.5,
  },
  qrImg: {
    width: 34,
    height: 34,
  },
  voiceGrid: {
    flexDirection: "row",
    gap: 7,
  },
  /* Üst renkli stroke YOK — yalnızca başlık yanında 5pt durum noktası */
  voiceCol: {
    flex: 1,
    backgroundColor: "#F8F8FA",
    borderWidth: 0.75,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    padding: 7.5,
  },
  voiceHeadRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4.5,
    marginBottom: 4.5,
  },
  statusDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  voiceHeading: {
    fontSize: 7.8,
    fontWeight: 700,
    color: "#111827",
  },
  signalItem: {
    flexDirection: "row",
    gap: 4.5,
    marginBottom: 4.2,
  },
  signalIdx: {
    fontSize: 7.4,
    fontWeight: 700,
    color: "#9CA3AF",
    width: 13,
  },
  signalTitle: {
    fontSize: 7.3,
    fontWeight: 700,
    color: "#111827",
    marginBottom: 1,
  },
  signalSummary: {
    fontSize: 6.8,
    color: "#4B5563",
    lineHeight: 1.3,
  },
  copySplitRow: {
    flexDirection: "row",
    gap: 8,
  },
  copyLeftCol: {
    width: "60%",
    backgroundColor: "#FFFFFF",
    borderWidth: 0.75,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    padding: 8,
  },
  copyRightCol: {
    width: "40%",
    backgroundColor: "#F8F8FA",
    borderWidth: 0.75,
    borderColor: "#E5E7EB",
    borderRadius: 8,
    padding: 8,
    justifyContent: "space-between",
  },
  copyLabel: {
    fontSize: 6.5,
    fontWeight: 700,
    color: "#6E6E73",
    textTransform: "uppercase",
    marginBottom: 2,
  },
  copyBody: {
    fontSize: 7.4,
    color: "#111827",
    lineHeight: 1.35,
  },
  copyBullet: {
    fontSize: 6.9,
    color: "#374151",
    marginLeft: 4,
    marginTop: 1.2,
  },
  rationaleLine: {
    fontSize: 6.8,
    color: "#5B21B6",
    backgroundColor: "#F6F3FF",
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
  },
  footer: {
    position: "absolute",
    bottom: 12,
    left: 30,
    right: 30,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7,
    color: "#86868B",
    borderTopWidth: 0.5,
    borderTopColor: "#E5E7EB",
    paddingTop: 4.5,
  },
});

export interface ClientPdfProps {
  kit: SalesKitData;
  dashboardUrl: string;
  logoPngDataUrl: string | null;
  videoQrDataUrl: string | null;
  studioImgDataUrl: string | null;
  usageImgDataUrl: string | null;
  videoCoverDataUrl: string | null;
  salesVideoAbsUrl: string;
  rawVideoAbsUrl: string | null;
}

export function ClientSalesKitPdf({
  kit,
  dashboardUrl,
  logoPngDataUrl,
  videoQrDataUrl,
  studioImgDataUrl,
  usageImgDataUrl,
  videoCoverDataUrl,
  salesVideoAbsUrl,
  rawVideoAbsUrl,
}: ClientPdfProps) {
  const basePrice = kit.product.primaryPrice ?? kit.market?.medianPrice ?? 0;

  const minP = kit.market?.minPrice ?? 0;
  const maxP = kit.market?.maxPrice ?? 1;
  const medianP = kit.market?.medianPrice ?? basePrice;
  const span = Math.max(1, maxP - minP);
  const toX = (price: number) => 22 + ((price - minP) / span) * 470;

  const inStockCount = kit.market
    ? kit.market.listings.filter((l) => l.inStock).length
    : 0;
  const totalStores = kit.market?.listings.length ?? 0;
  const medianDiffPct =
    medianP > 0 && basePrice > 0 ? ((basePrice - medianP) / medianP) * 100 : 0;

  return (
    <Document
      title={`bakbence Satış Kiti — ${sanitizePdfText(kit.product.name)}`}
      author="bakbence AI Satış Kiti Ajanı"
    >
      {/* =================================================================== */}
      {/* SAYFA 1: YÖNETİCİ ÖZETİ, AKSİYONLAR & PAZAR                        */}
      {/* =================================================================== */}
      <Page size="A4" style={styles.page} wrap={false}>
        <View style={styles.header}>
          {logoPngDataUrl ? (
            <Image src={logoPngDataUrl} style={styles.logoImg} />
          ) : (
            <Text style={{ fontSize: 14, fontWeight: 700, color: "#5B21B6" }}>
              bakbence
            </Text>
          )}

          <View style={styles.headerRight}>
            <Text style={styles.reportTag}>SATIŞ KİTİ RAPORU</Text>
            <Text style={styles.metaText}>{formatDateTr(kit.createdAt)}</Text>
            <Link src={dashboardUrl} style={styles.linkText}>
              Canlı Satış Kitini Aç
            </Link>
          </View>
        </View>

        {/* Kompakt Ürün Başlığı + 3 KPI */}
        <View style={styles.productBlock}>
          <View style={styles.productTopRow}>
            {studioImgDataUrl ? (
              <Image src={studioImgDataUrl} style={styles.productThumb} />
            ) : null}
            <View style={{ flex: 1 }}>
              <Text style={styles.productTitle}>
                {sanitizePdfText(kit.product.name)}
              </Text>
              <View style={styles.variantRow}>
                <Text style={styles.variantText}>
                  ● Varyant Kilitli: {sanitizePdfText(kit.product.variantLock)}
                </Text>
                {kit.product.originalUrl ? (
                  <Link src={kit.product.originalUrl} style={styles.linkText}>
                    {sanitizePdfText(kit.product.originalSite)}
                  </Link>
                ) : null}
              </View>
            </View>
          </View>

          <View style={styles.kpiRow}>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Analiz Edilen Fiyat</Text>
              <Text style={styles.kpiValue}>{formatTl(basePrice)}</Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Rekabet &amp; Stok</Text>
              <Text style={styles.kpiValue}>
                {inStockCount} / {totalStores} Stokta
              </Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLabel}>Pazar Konumu</Text>
              <Text
                style={[styles.kpiValue, { color: "#5B21B6", fontSize: 9.8 }]}
              >
                {formatMedianTr(medianDiffPct)}
              </Text>
            </View>
          </View>
        </View>

        {/* 01 / Öncelikli 3 Ticari Aksiyon (Üst stroke YOK) */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              01 / Öncelikli 3 Ticari Aksiyon
            </Text>
          </View>
          <View style={styles.actionGrid}>
            {kit.priorityActions.map((a) => (
              <View key={a.rank} style={styles.actionCard}>
                <View style={styles.actionTop}>
                  <Text style={styles.actionNum}>0{a.rank}</Text>
                  <Text style={styles.actionCategory}>
                    {sanitizePdfText(a.category)}
                  </Text>
                </View>
                <Text style={styles.actionTitle}>
                  {sanitizePdfText(a.title)}
                </Text>
                <Text style={styles.actionRationale}>
                  {sanitizePdfText(a.rationale)}
                </Text>
              </View>
            ))}
          </View>
        </View>

        {/* 02 / Pazar Konumu ve Mağaza Karşılaştırması */}
        {kit.market ? (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>
                02 / Pazar Konumu ve Mağaza Karşılaştırması
              </Text>
              <Text style={styles.sectionBadge}>
                Pazar Aralığı: {formatTl(minP)} – {formatTl(maxP)}
              </Text>
            </View>

            <View style={styles.axisBox}>
              <Svg width={514} height={34} viewBox="0 0 514 34">
                <Rect
                  x={22}
                  y={15}
                  width={470}
                  height={3}
                  rx={1.5}
                  fill="#E5E7EB"
                />
                <Rect
                  x={22}
                  y={15}
                  width={470}
                  height={3}
                  rx={1.5}
                  fill="#C4B5FD"
                />
                <Line
                  x1={toX(medianP)}
                  y1={5}
                  x2={toX(medianP)}
                  y2={28}
                  stroke="#6E6E73"
                  strokeWidth={1}
                  strokeDasharray="2 2"
                />
                {kit.market.listings.map((item, idx) => {
                  const cx = toX(item.price);
                  if (item.isPrimarySource) {
                    return (
                      <Circle
                        key={idx}
                        cx={cx}
                        cy={16.5}
                        r={5.5}
                        fill="#5B21B6"
                        stroke="#FFFFFF"
                        strokeWidth={1.5}
                      />
                    );
                  }
                  return (
                    <Circle
                      key={idx}
                      cx={cx}
                      cy={16.5}
                      r={3.5}
                      fill={item.inStock ? "#111827" : "#FFFFFF"}
                      stroke={item.inStock ? "#FFFFFF" : "#EF4444"}
                      strokeWidth={1.2}
                    />
                  );
                })}
              </Svg>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  fontSize: 7.2,
                  color: "#4B5563",
                  marginTop: 2,
                }}
              >
                <Text>En Düşük: {formatTl(minP)}</Text>
                <Text>Pazar Medyanı: {formatTl(medianP)}</Text>
                <Text>En Yüksek: {formatTl(maxP)}</Text>
              </View>
            </View>

            <View style={styles.tableHeader}>
              <Text style={{ width: "24%" }}>Mağaza</Text>
              <Text style={{ width: "17%", textAlign: "right" }}>Fiyat</Text>
              <Text style={{ width: "32%", textAlign: "right" }}>
                Fiyat Farkı
              </Text>
              <Text style={{ width: "15%", paddingLeft: 10 }}>Stok</Text>
              <Text style={{ width: "12%", textAlign: "right" }}>Kaynak</Text>
            </View>
            {kit.market.listings.map((item, i) => {
              const diff = item.price - basePrice;
              const diffPct = basePrice > 0 ? (diff / basePrice) * 100 : 0;
              return (
                <View key={`${item.siteName}-${i}`} style={styles.tableRow}>
                  <Text style={{ width: "24%", fontWeight: 600 }}>
                    {sanitizePdfText(item.siteName)}
                    {item.isPrimarySource ? " (Analiz)" : ""}
                  </Text>
                  <Text
                    style={{ width: "17%", textAlign: "right", fontWeight: 700 }}
                  >
                    {formatTl(item.price)}
                  </Text>
                  <Text
                    style={{
                      width: "32%",
                      textAlign: "right",
                      color:
                        diff === 0
                          ? "#86868B"
                          : diff < 0
                            ? "#EF4444"
                            : "#10B981",
                      fontWeight: 600,
                    }}
                  >
                    {diff === 0
                      ? "Eşit"
                      : diff < 0
                        ? `${formatTl(Math.abs(diff))} daha ucuz (${formatPct(diffPct)})`
                        : `${formatTl(diff)} daha pahalı (${formatPct(diffPct)})`}
                  </Text>
                  <Text
                    style={{
                      width: "15%",
                      paddingLeft: 10,
                      color: item.inStock ? "#10B981" : "#EF4444",
                      fontWeight: 600,
                    }}
                  >
                    {item.inStock ? "● Stokta" : "● Tükendi"}
                  </Text>
                  <Link
                    src={item.url}
                    style={[
                      styles.linkText,
                      { width: "12%", textAlign: "right" },
                    ]}
                  >
                    Aç
                  </Link>
                </View>
              );
            })}
          </View>
        ) : null}

        <View style={styles.footer} fixed>
          <Text>bakbence · AI Satış Kiti Raporu</Text>
          <Text>Sayfa 1 / 2</Text>
        </View>
      </Page>

      {/* =================================================================== */}
      {/* SAYFA 2: MEDYA, MÜŞTERİ SESİ, 2 SÜTUNLU METİN & KAYNAK İZİ          */}
      {/* =================================================================== */}
      <Page size="A4" style={styles.page} wrap={false}>
        {/* 03 / Görsel ve Video Çıktıları */}
        <View style={styles.sectionCompact}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              03 / Görsel ve Video Çıktıları
            </Text>
          </View>
          <View style={styles.mediaRow}>
            <View style={styles.mediaCard}>
              <Text style={styles.copyLabel}>Kullanım Görseli</Text>
              <View style={styles.mediaFrame}>
                {usageImgDataUrl ? (
                  <Image src={usageImgDataUrl} style={styles.mediaImg} />
                ) : null}
              </View>
              {kit.media.imageRationale ? (
                <Text style={styles.rationaleLine}>
                  {sanitizePdfText(kit.media.imageRationale)}
                </Text>
              ) : null}
            </View>

            <View style={styles.mediaCard}>
              <Text style={styles.copyLabel}>
                Özellikli Satış Videosu ({kit.media.videoDurationSec ?? 6} sn)
              </Text>
              <View style={styles.mediaFrame}>
                {videoCoverDataUrl ? (
                  <Image src={videoCoverDataUrl} style={styles.mediaImg} />
                ) : null}
                <View style={styles.playOverlayCenter}>
                  <Svg width={32} height={32} viewBox="0 0 36 36">
                    <Circle
                      cx={18}
                      cy={18}
                      r={17}
                      fill="#111827"
                      fillOpacity={0.68}
                      stroke="#FFFFFF"
                      strokeWidth={1.5}
                    />
                    <Polygon
                      points="14.5,11.5 25.5,18 14.5,24.5"
                      fill="#FFFFFF"
                    />
                  </Svg>
                </View>
                <Text style={styles.videoDurationBadge}>
                  {kit.media.videoDurationSec ?? 6} SN
                </Text>
              </View>

              <View style={styles.qrRow}>
                {videoQrDataUrl ? (
                  <Image src={videoQrDataUrl} style={styles.qrImg} />
                ) : null}
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontSize: 7.2,
                      fontWeight: 700,
                      color: "#111827",
                      marginBottom: 2,
                    }}
                  >
                    Videoyu İzlemek İçin QR Okutun
                  </Text>
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <Link src={salesVideoAbsUrl} style={styles.linkText}>
                      Özellikli Satış Videosunu Aç
                    </Link>
                    {rawVideoAbsUrl ? (
                      <Link src={rawVideoAbsUrl} style={styles.linkText}>
                        Düz Videoyu Aç
                      </Link>
                    ) : null}
                  </View>
                </View>
              </View>
            </View>
          </View>
        </View>

        {/* 04 / Müşteri Sesi (Üst stroke YOK — 5pt durum noktası + 01/02/03) */}
        {kit.customerVoice ? (
          <View style={styles.sectionCompact}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>04 / Müşteri Sesi</Text>
            </View>
            <View style={styles.voiceGrid}>
              <View style={styles.voiceCol}>
                <View style={styles.voiceHeadRow}>
                  <View
                    style={[styles.statusDot, { backgroundColor: "#10B981" }]}
                  />
                  <Text style={styles.voiceHeading}>
                    En Çok Övülen 3 Özellik
                  </Text>
                </View>
                {kit.customerVoice.praised.slice(0, 3).map((item, idx) => (
                  <View key={idx} style={styles.signalItem}>
                    <Text style={styles.signalIdx}>0{idx + 1}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.signalTitle}>
                        {sanitizePdfText(item.title)}
                      </Text>
                      <Text style={styles.signalSummary}>
                        {sanitizePdfText(item.summary)}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>

              <View style={styles.voiceCol}>
                <View style={styles.voiceHeadRow}>
                  <View
                    style={[styles.statusDot, { backgroundColor: "#EF4444" }]}
                  />
                  <Text style={styles.voiceHeading}>
                    İade &amp; Şikâyet Riskleri
                  </Text>
                </View>
                {kit.customerVoice.complaints.slice(0, 3).map((item, idx) => (
                  <View key={idx} style={styles.signalItem}>
                    <Text style={styles.signalIdx}>0{idx + 1}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.signalTitle}>
                        {sanitizePdfText(item.title)}
                      </Text>
                      <Text style={styles.signalSummary}>
                        {sanitizePdfText(item.summary)}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>

              <View style={styles.voiceCol}>
                <View style={styles.voiceHeadRow}>
                  <View
                    style={[styles.statusDot, { backgroundColor: "#6D28D9" }]}
                  />
                  <Text style={styles.voiceHeading}>En Sık Sorulanlar</Text>
                </View>
                {kit.customerVoice.topQuestions.slice(0, 4).map((q, idx) => (
                  <View key={idx} style={styles.signalItem}>
                    <Text style={styles.signalIdx}>0{idx + 1}</Text>
                    <Text style={[styles.signalSummary, { flex: 1 }]}>
                      {sanitizePdfText(q.question)}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          </View>
        ) : null}

        {/* 05 / Satışa Hazır Ürün Metni — 2 Dengeli Sütun (%60 Sol · %40 Sağ) */}
        {kit.salesCopy ? (
          <View style={styles.sectionCompact}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>
                05 / Satışa Hazır Ürün Metni
              </Text>
            </View>
            <View style={styles.copySplitRow}>
              <View style={styles.copyLeftCol}>
                <Text style={styles.copyLabel}>Optimize Ürün Başlığı</Text>
                <Text
                  style={[
                    styles.copyBody,
                    { fontWeight: 700, fontSize: 8.5, marginBottom: 4 },
                  ]}
                >
                  {sanitizePdfText(kit.salesCopy.optimizedTitle)}
                </Text>

                <Text style={styles.copyLabel}>Kısa Açıklama</Text>
                <Text style={[styles.copyBody, { marginBottom: 3 }]}>
                  {sanitizePdfText(kit.salesCopy.shortDescription)}
                </Text>

                {kit.salesCopy.bulletHighlights.slice(0, 4).map((b, i) => (
                  <Text key={i} style={styles.copyBullet}>
                    • {sanitizePdfText(b)}
                  </Text>
                ))}
              </View>

              <View style={styles.copyRightCol}>
                <View>
                  <Text style={styles.copyLabel}>
                    En Sık Sorulan Soru &amp; Cevap
                  </Text>
                  <Text
                    style={[
                      styles.copyBody,
                      { fontWeight: 700, marginBottom: 2.5 },
                    ]}
                  >
                    S: {sanitizePdfText(kit.salesCopy.topFaqQuestion)}
                  </Text>
                  <Text style={styles.copyBody}>
                    C: {sanitizePdfText(kit.salesCopy.topFaqAnswer)}
                  </Text>
                </View>

                {kit.salesCopy.faqRationale ? (
                  <Text style={[styles.rationaleLine, { marginTop: 6 }]}>
                    {sanitizePdfText(kit.salesCopy.faqRationale)}
                  </Text>
                ) : null}
              </View>
            </View>
          </View>
        ) : null}

        {/* 06 / Kaynak İzi (6 Kaynak) */}
        <View>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              06 / Kaynak İzi ({kit.sources.length} Kaynak)
            </Text>
          </View>
          <View style={styles.tableHeader}>
            <Text style={{ width: "22%" }}>Mağaza</Text>
            <Text style={{ width: "24%" }}>Veri Tipi</Text>
            <Text style={{ width: "32%" }}>Fiyat / Stok Özeti</Text>
            <Text style={{ width: "22%", textAlign: "right" }}>Bağlantı</Text>
          </View>
          {kit.sources.slice(0, 6).map((src) => {
            const listing = kit.market?.listings.find(
              (l) =>
                l.url === src.url ||
                l.siteName.toLowerCase() === src.siteName.toLowerCase()
            );
            return (
              <View key={src.id} style={styles.tableRowTight}>
                <Text style={{ width: "22%", fontWeight: 600 }}>
                  {sanitizePdfText(src.siteName)}
                </Text>
                <Text style={{ width: "24%", color: "#4B5563" }}>
                  {DATA_TYPE_LABELS[src.dataType] || src.dataType}
                </Text>
                <Text style={{ width: "32%", color: "#111827" }}>
                  {listing
                    ? `${formatTl(listing.price)} · ${listing.inStock ? "Stokta" : "Tükendi"}`
                    : "Doğrulandı"}
                </Text>
                <Link
                  src={src.url}
                  style={[
                    styles.linkText,
                    { width: "22%", textAlign: "right", fontSize: 7 },
                  ]}
                >
                  Sayfayı Aç
                </Link>
              </View>
            );
          })}
        </View>

        <View style={styles.footer} fixed>
          <Text>bakbence · AI Satış Kiti Raporu</Text>
          <Text>Sayfa 2 / 2</Text>
        </View>
      </Page>
    </Document>
  );
}

async function toSafeDataUri(
  url: string | null | undefined,
  origin: string
): Promise<string | null> {
  if (!url) return null;
  const resolved = url.startsWith("/") ? `${origin}${url}` : url;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(resolved, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.type.startsWith("image/") || blob.type.includes("webp")) {
      return null;
    }
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function generateAndDownloadClientPdf(
  kit: SalesKitData
): Promise<{ ok: boolean; error?: string }> {
  try {
    const origin = window.location.origin;
    ensureClientFontsRegistered(origin);

    const dashboardUrl = `${origin}/kit/${kit.id}`;
    const salesVideoAbsUrl = kit.media.videoUrl
      ? kit.media.videoUrl.startsWith("/")
        ? `${origin}${kit.media.videoUrl}`
        : kit.media.videoUrl
      : dashboardUrl;
    const rawVideoAbsUrl = kit.media.rawVideoUrl
      ? kit.media.rawVideoUrl.startsWith("/")
        ? `${origin}${kit.media.rawVideoUrl}`
        : kit.media.rawVideoUrl
      : null;

    const [
      logoPngDataUrl,
      videoQrDataUrl,
      studioImgDataUrl,
      usageImgDataUrl,
      videoCoverDataUrl,
    ] = await Promise.all([
      toSafeDataUri("/bakbence-logo-pdf.png", origin),
      QRCode.toDataURL(salesVideoAbsUrl, {
        width: 140,
        margin: 1,
        color: { dark: "#111827", light: "#FFFFFF" },
      }).catch(() => null),
      toSafeDataUri(kit.product.originalImageUrl, origin),
      toSafeDataUri(
        kit.media.usageImageUrl || kit.product.originalImageUrl,
        origin
      ),
      toSafeDataUri(
        kit.media.videoCoverUrl ||
          kit.media.usageImageUrl ||
          kit.product.originalImageUrl,
        origin
      ),
    ]);

    const blob = await pdf(
      <ClientSalesKitPdf
        kit={kit}
        dashboardUrl={dashboardUrl}
        logoPngDataUrl={logoPngDataUrl}
        videoQrDataUrl={videoQrDataUrl}
        studioImgDataUrl={studioImgDataUrl}
        usageImgDataUrl={usageImgDataUrl}
        videoCoverDataUrl={videoCoverDataUrl}
        salesVideoAbsUrl={salesVideoAbsUrl}
        rawVideoAbsUrl={rawVideoAbsUrl}
      />
    ).toBlob();

    const slug = kit.product.name
      .toLowerCase()
      .replace(/[ğ]/g, "g")
      .replace(/[ü]/g, "u")
      .replace(/[ş]/g, "s")
      .replace(/[ı]/g, "i")
      .replace(/[ö]/g, "o")
      .replace(/[ç]/g, "c")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48);

    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `bakbence-satis-kiti-${slug || kit.id}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    return { ok: true };
  } catch (err) {
    console.error("[bakbence:client-pdf]", err);
    return {
      ok: false,
      error: "PDF oluşturulurken bir hata oluştu. Lütfen tekrar deneyin.",
    };
  }
}
