import React from "react";
import path from "path";
import fs from "fs";
import {
  Document,
  Page,
  Text,
  View,
  StyleSheet,
  Image,
  Link,
  Font,
} from "@react-pdf/renderer";
import type { SalesKitData } from "@/types/sales-kit";

const FONTS_DIR = path.join(process.cwd(), "public", "fonts");
const LOGO_PATH = path.join(process.cwd(), "public", "logo.png");

let fontsRegistered = false;
function ensureFontsRegistered() {
  if (fontsRegistered) return;
  const regPath = path.join(FONTS_DIR, "Sans-Regular.ttf");
  const semiPath = path.join(FONTS_DIR, "Sans-SemiBold.ttf");
  const boldPath = path.join(FONTS_DIR, "Sans-Bold.ttf");

  if (fs.existsSync(regPath)) {
    Font.register({
      family: "BakbenceSans",
      fonts: [
        { src: regPath, fontWeight: 400 },
        {
          src: fs.existsSync(semiPath) ? semiPath : regPath,
          fontWeight: 600,
        },
        {
          src: fs.existsSync(boldPath) ? boldPath : regPath,
          fontWeight: 700,
        },
      ],
    });
    Font.registerHyphenationCallback((word) => [word]);
    fontsRegistered = true;
  }
}

function formatTry(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${new Intl.NumberFormat("tr-TR").format(Math.round(value))} ₺`;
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
    fontFamily: "BakbenceSans",
    backgroundColor: "#FFFFFF",
    paddingTop: 32,
    paddingBottom: 40,
    paddingHorizontal: 34,
    color: "#111827",
    fontSize: 9,
    lineHeight: 1.45,
  },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
    marginBottom: 16,
  },
  logo: {
    height: 20,
    objectFit: "contain",
  },
  headerRight: {
    alignItems: "flex-end",
  },
  reportTag: {
    fontSize: 8,
    fontWeight: 600,
    color: "#5B21B6",
    backgroundColor: "#F5F3FF",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    marginBottom: 4,
  },
  metaText: {
    fontSize: 7.5,
    color: "#6E6E73",
  },
  productBanner: {
    backgroundColor: "#F5F5F7",
    borderRadius: 14,
    padding: 14,
    marginBottom: 16,
  },
  productTitle: {
    fontSize: 15,
    fontWeight: 700,
    color: "#111827",
    marginBottom: 4,
  },
  productSubRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 4,
  },
  variantBadge: {
    fontSize: 8,
    fontWeight: 600,
    color: "#10B981",
  },
  linkText: {
    fontSize: 8,
    color: "#5B21B6",
    textDecoration: "none",
  },
  section: {
    marginBottom: 16,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 11.5,
    fontWeight: 700,
    color: "#111827",
  },
  sectionBadge: {
    fontSize: 7.5,
    fontWeight: 600,
    color: "#6E6E73",
  },
  actionGrid: {
    flexDirection: "row",
    gap: 8,
  },
  actionCard: {
    flex: 1,
    backgroundColor: "#F5F5F7",
    borderRadius: 12,
    padding: 10,
  },
  actionTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 5,
  },
  actionNum: {
    fontSize: 13,
    fontWeight: 700,
    color: "#9CA3AF",
  },
  actionCategory: {
    fontSize: 7,
    fontWeight: 600,
    color: "#5B21B6",
    backgroundColor: "#F5F3FF",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 8,
  },
  actionTitle: {
    fontSize: 9,
    fontWeight: 700,
    color: "#111827",
    marginBottom: 4,
  },
  actionRationale: {
    fontSize: 8,
    color: "#4B5563",
    lineHeight: 1.4,
  },
  metricsRow: {
    flexDirection: "row",
    gap: 8,
    marginBottom: 10,
  },
  metricBox: {
    flex: 1,
    backgroundColor: "#F5F5F7",
    borderRadius: 10,
    padding: 10,
  },
  metricLabel: {
    fontSize: 7.5,
    color: "#6E6E73",
    marginBottom: 3,
  },
  metricValue: {
    fontSize: 13,
    fontWeight: 700,
    color: "#111827",
  },
  rangeWrap: {
    backgroundColor: "#F5F5F7",
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  rangeTrack: {
    height: 6,
    backgroundColor: "#E5E7EB",
    borderRadius: 4,
    marginVertical: 6,
    position: "relative",
  },
  rangeLabels: {
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7.5,
    color: "#6E6E73",
  },
  tableHeader: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
    paddingBottom: 5,
    marginBottom: 4,
    fontSize: 7.5,
    fontWeight: 600,
    color: "#6E6E73",
  },
  tableRow: {
    flexDirection: "row",
    paddingVertical: 5,
    borderBottomWidth: 0.5,
    borderBottomColor: "#F3F4F6",
    alignItems: "center",
    fontSize: 8,
  },
  colStore: { width: "22%", fontWeight: 600 },
  colVariant: { width: "30%", color: "#4B5563" },
  colPrice: { width: "18%", fontWeight: 700 },
  colStock: { width: "15%" },
  colLink: { width: "15%", textAlign: "right" },
  voiceGrid: {
    flexDirection: "row",
    gap: 8,
  },
  voiceCol: {
    flex: 1,
    backgroundColor: "#F5F5F7",
    borderRadius: 12,
    padding: 10,
  },
  voiceHeadingRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 7,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 5,
  },
  voiceHeading: {
    fontSize: 8.5,
    fontWeight: 700,
    color: "#111827",
  },
  signalItem: {
    marginBottom: 7,
  },
  signalTitle: {
    fontSize: 8.2,
    fontWeight: 600,
    color: "#111827",
    marginBottom: 2,
  },
  signalSummary: {
    fontSize: 7.6,
    color: "#4B5563",
    lineHeight: 1.35,
  },
  copyBlock: {
    backgroundColor: "#F5F5F7",
    borderRadius: 12,
    padding: 11,
    marginBottom: 8,
  },
  copyLabel: {
    fontSize: 7.5,
    fontWeight: 600,
    color: "#6E6E73",
    textTransform: "uppercase",
    marginBottom: 3,
  },
  copyBody: {
    fontSize: 9,
    color: "#111827",
    lineHeight: 1.45,
    marginBottom: 4,
  },
  copyBullet: {
    fontSize: 8.2,
    color: "#374151",
    marginLeft: 6,
    marginBottom: 2,
  },
  rationaleStrip: {
    fontSize: 7.5,
    color: "#5B21B6",
    backgroundColor: "#F5F3FF",
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 6,
    marginTop: 4,
  },
  mediaRow: {
    flexDirection: "row",
    gap: 10,
  },
  mediaCard: {
    flex: 1,
    backgroundColor: "#F5F5F7",
    borderRadius: 12,
    padding: 10,
  },
  mediaImage: {
    width: "100%",
    height: 150,
    objectFit: "cover",
    borderRadius: 8,
    marginBottom: 7,
    backgroundColor: "#E5E7EB",
  },
  qrBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FFFFFF",
    borderRadius: 8,
    padding: 7,
    marginTop: 4,
    borderWidth: 0.75,
    borderColor: "#E5E7EB",
  },
  qrImg: {
    width: 56,
    height: 56,
  },
  footer: {
    position: "absolute",
    bottom: 16,
    left: 34,
    right: 34,
    flexDirection: "row",
    justifyContent: "space-between",
    fontSize: 7.5,
    color: "#86868B",
    borderTopWidth: 0.5,
    borderTopColor: "#E5E7EB",
    paddingTop: 6,
  },
});

export interface SalesKitPdfProps {
  kit: SalesKitData;
  dashboardUrl: string;
  videoQrDataUrl: string | null;
  usageImageSrc: string | null;
  videoCoverSrc: string | null;
}

export function SalesKitPdfDocument({
  kit,
  dashboardUrl,
  videoQrDataUrl,
  usageImageSrc,
  videoCoverSrc,
}: SalesKitPdfProps) {
  ensureFontsRegistered();
  const hasLogo = fs.existsSync(LOGO_PATH);
  const videoLinkUrl = kit.media.videoUrl || dashboardUrl;

  return (
    <Document
      title={`bakbence Satış Kiti — ${kit.product.name}`}
      author="bakbence AI Satış Kiti Ajanı"
    >
      {/* SAYFA 1: KİMLİK, ÖNCELİKLİ 3 AKSİYON, PAZAR KARTI */}
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          {hasLogo ? (
            <Image src={LOGO_PATH} style={styles.logo} />
          ) : (
            <Text style={{ fontSize: 14, fontWeight: 700, color: "#5B21B6" }}>
              bakbence
            </Text>
          )}
          <View style={styles.headerRight}>
            <Text style={styles.reportTag}>SATIŞ KİTİ RAPORU</Text>
            <Text style={styles.metaText}>{formatDateTr(kit.createdAt)}</Text>
            <Link src={dashboardUrl} style={styles.linkText}>
              Canlı Dashboard: {dashboardUrl}
            </Link>
          </View>
        </View>

        <View style={styles.productBanner}>
          <Text style={styles.productTitle}>{kit.product.name}</Text>
          <View style={styles.productSubRow}>
            <Text style={styles.variantBadge}>
              ● Varyant Eşleşmesi Doğrulandı: {kit.product.variantLock}
            </Text>
            {kit.product.originalUrl ? (
              <Link src={kit.product.originalUrl} style={styles.linkText}>
                Kaynak Mağaza ({kit.product.originalSite}) ↗
              </Link>
            ) : null}
          </View>
        </View>

        {/* 1. ÖNCELİKLİ 3 TİCARİ AKSİYON */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              1. Kategori Ekibi İçin Öncelikli 3 Ticari Aksiyon
            </Text>
          </View>
          <View style={styles.actionGrid}>
            {kit.priorityActions.map((action) => (
              <View key={action.rank} style={styles.actionCard}>
                <View style={styles.actionTop}>
                  <Text style={styles.actionNum}>0{action.rank}</Text>
                  <Text style={styles.actionCategory}>{action.category}</Text>
                </View>
                <Text style={styles.actionTitle}>{action.title}</Text>
                <Text style={styles.actionRationale}>{action.rationale}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* 2. PAZAR VE FİYAT KONUMU */}
        {kit.market ? (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>2. Pazar ve Fiyat Konumu</Text>
              <Text style={styles.sectionBadge}>{kit.market.positionLabel}</Text>
            </View>

            <View style={styles.metricsRow}>
              <View style={styles.metricBox}>
                <Text style={styles.metricLabel}>Analiz Edilen Fiyat</Text>
                <Text style={styles.metricValue}>
                  {formatTry(kit.product.primaryPrice ?? kit.market.medianPrice)}
                </Text>
              </View>
              <View style={styles.metricBox}>
                <Text style={styles.metricLabel}>Pazar Aralığı</Text>
                <Text style={styles.metricValue}>
                  {formatTry(kit.market.minPrice)} – {formatTry(kit.market.maxPrice)}
                </Text>
              </View>
              <View style={styles.metricBox}>
                <Text style={styles.metricLabel}>İncelenen Mağaza</Text>
                <Text style={styles.metricValue}>
                  {kit.market.listings.length} Mağaza
                </Text>
              </View>
            </View>

            <View style={styles.rangeWrap}>
              <View style={styles.rangeLabels}>
                <Text>En Düşük: {formatTry(kit.market.minPrice)}</Text>
                <Text style={{ color: "#5B21B6", fontWeight: 700 }}>
                  Bu Ürün (%{kit.market.percentilePosition} diliminde)
                </Text>
                <Text>En Yüksek: {formatTry(kit.market.maxPrice)}</Text>
              </View>
              <View style={styles.rangeTrack}>
                <View
                  style={{
                    width: `${Math.max(4, Math.min(96, kit.market.percentilePosition))}%`,
                    height: 6,
                    backgroundColor: "#6D28D9",
                    borderRadius: 4,
                  }}
                />
              </View>
            </View>

            <View style={styles.tableHeader}>
              <Text style={styles.colStore}>Mağaza</Text>
              <Text style={styles.colVariant}>Eşleşen Varyant</Text>
              <Text style={styles.colPrice}>Fiyat</Text>
              <Text style={styles.colStock}>Stok</Text>
              <Text style={styles.colLink}>Kaynak</Text>
            </View>
            {kit.market.listings.map((item, i) => (
              <View key={`${item.siteName}-${i}`} style={styles.tableRow}>
                <Text style={styles.colStore}>{item.siteName}</Text>
                <Text style={styles.colVariant}>{item.variantMatched}</Text>
                <Text style={styles.colPrice}>{formatTry(item.price)}</Text>
                <Text
                  style={[
                    styles.colStock,
                    { color: item.inStock ? "#10B981" : "#EF4444", fontWeight: 600 },
                  ]}
                >
                  {item.inStock ? "● Stokta" : "● Tükendi"}
                </Text>
                <Link src={item.url} style={[styles.colLink, styles.linkText]}>
                  Sayfayı Aç ↗
                </Link>
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.footer} fixed>
          <Text>bakbence — AI Satış Kiti Ajanı · KVKK Uyumlu Kurumsal Rapor</Text>
          <Text
            render={({ pageNumber, totalPages }) =>
              `Sayfa ${pageNumber} / ${totalPages}`
            }
          />
        </View>
      </Page>

      {/* SAYFA 2: MÜŞTERİ SESİ + SATIŞA HAZIR METİN */}
      <Page size="A4" style={styles.page}>
        {/* 3. MÜŞTERİ SESİ */}
        {kit.customerVoice ? (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>3. Müşteri Sesi Analizi</Text>
              <Text style={styles.sectionBadge}>
                KVKK Uyumlu · Kişisel Veri İçermez
              </Text>
            </View>
            <View style={styles.voiceGrid}>
              <View style={styles.voiceCol}>
                <View style={styles.voiceHeadingRow}>
                  <View style={[styles.dot, { backgroundColor: "#10B981" }]} />
                  <Text style={styles.voiceHeading}>En Çok Övülen 3 Özellik</Text>
                </View>
                {kit.customerVoice.praised.map((item, idx) => (
                  <View key={idx} style={styles.signalItem}>
                    <Text style={styles.signalTitle}>{item.title}</Text>
                    <Text style={styles.signalSummary}>{item.summary}</Text>
                  </View>
                ))}
              </View>

              <View style={styles.voiceCol}>
                <View style={styles.voiceHeadingRow}>
                  <View style={[styles.dot, { backgroundColor: "#EF4444" }]} />
                  <Text style={styles.voiceHeading}>En Çok Şikâyet Edilen 3 Konu</Text>
                </View>
                {kit.customerVoice.complaints.map((item, idx) => (
                  <View key={idx} style={styles.signalItem}>
                    <Text style={styles.signalTitle}>{item.title}</Text>
                    <Text style={styles.signalSummary}>{item.summary}</Text>
                  </View>
                ))}
              </View>

              <View style={styles.voiceCol}>
                <View style={styles.voiceHeadingRow}>
                  <View style={[styles.dot, { backgroundColor: "#6D28D9" }]} />
                  <Text style={styles.voiceHeading}>En Sık Sorulanlar</Text>
                </View>
                {kit.customerVoice.topQuestions.map((q, idx) => (
                  <View key={idx} style={styles.signalItem}>
                    <Text style={styles.signalSummary}>• {q.question}</Text>
                  </View>
                ))}
              </View>
            </View>
          </View>
        ) : null}

        {/* 4. SATIŞA HAZIR ÜRÜN METNİ */}
        {kit.salesCopy ? (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>
                4. Satışa Hazır Ürün Sayfası Metni
              </Text>
            </View>

            <View style={styles.copyBlock}>
              <Text style={styles.copyLabel}>Optimize Ürün Başlığı</Text>
              <Text style={[styles.copyBody, { fontWeight: 700, fontSize: 10.5 }]}>
                {kit.salesCopy.optimizedTitle}
              </Text>
              {kit.salesCopy.titleRationale ? (
                <Text style={styles.rationaleStrip}>
                  Dayandığı Sinyal: {kit.salesCopy.titleRationale}
                </Text>
              ) : null}
            </View>

            <View style={styles.copyBlock}>
              <Text style={styles.copyLabel}>Kısa Satış Açıklaması</Text>
              <Text style={styles.copyBody}>
                {kit.salesCopy.shortDescription}
              </Text>
              {kit.salesCopy.bulletHighlights.map((b, idx) => (
                <Text key={idx} style={styles.copyBullet}>
                  • {b}
                </Text>
              ))}
              {kit.salesCopy.descriptionRationale ? (
                <Text style={styles.rationaleStrip}>
                  Dayandığı Sinyal: {kit.salesCopy.descriptionRationale}
                </Text>
              ) : null}
            </View>

            <View style={styles.copyBlock}>
              <Text style={styles.copyLabel}>
                En Sık Sorulan Soruya Net Cevap
              </Text>
              <Text style={[styles.copyBody, { fontWeight: 700 }]}>
                S: {kit.salesCopy.topFaqQuestion}
              </Text>
              <Text style={styles.copyBody}>C: {kit.salesCopy.topFaqAnswer}</Text>
              {kit.salesCopy.faqRationale ? (
                <Text style={styles.rationaleStrip}>
                  Dayandığı Sinyal: {kit.salesCopy.faqRationale}
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}

        <View style={styles.footer} fixed>
          <Text>bakbence — AI Satış Kiti Ajanı · KVKK Uyumlu Kurumsal Rapor</Text>
          <Text
            render={({ pageNumber, totalPages }) =>
              `Sayfa ${pageNumber} / ${totalPages}`
            }
          />
        </View>
      </Page>

      {/* SAYFA 3: ÜRÜN KULLANIM GÖRSELİ, ÜRÜN VİDEOSU (+QR) VE KAYNAK İZİ */}
      <Page size="A4" style={styles.page}>
        {/* 5. GÖRSEL VE VİDEO STÜDYOSU */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              5. Ürün Kullanım Görseli ve Ürün Videosu
            </Text>
          </View>

          <View style={styles.mediaRow}>
            <View style={styles.mediaCard}>
              <Text style={styles.copyLabel}>Gerçek Üründen Kullanım Görseli</Text>
              {usageImageSrc ? (
                <Image src={usageImageSrc} style={styles.mediaImage} />
              ) : (
                <View
                  style={[
                    styles.mediaImage,
                    { justifyContent: "center", alignItems: "center" },
                  ]}
                >
                  <Text style={styles.metaText}>Görsel hazırlanıyor</Text>
                </View>
              )}
              {kit.media.imageRationale ? (
                <Text style={styles.rationaleStrip}>
                  Üretim Gerekçesi: {kit.media.imageRationale}
                </Text>
              ) : null}
            </View>

            <View style={styles.mediaCard}>
              <Text style={styles.copyLabel}>
                Ürün Kullanım Videosu ({kit.media.videoDurationSec ?? 6} sn)
              </Text>
              {videoCoverSrc ? (
                <Image src={videoCoverSrc} style={styles.mediaImage} />
              ) : (
                <View
                  style={[
                    styles.mediaImage,
                    { justifyContent: "center", alignItems: "center" },
                  ]}
                >
                  <Text style={styles.metaText}>Video kapak görseli</Text>
                </View>
              )}
              <View style={styles.qrBox}>
                {videoQrDataUrl ? (
                  <Image src={videoQrDataUrl} style={styles.qrImg} />
                ) : null}
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      fontSize: 8.2,
                      fontWeight: 700,
                      color: "#111827",
                      marginBottom: 2,
                    }}
                  >
                    Videoyu İzlemek İçin Okutun veya Tıklayın
                  </Text>
                  <Link src={videoLinkUrl} style={styles.linkText}>
                    {kit.media.videoUrl
                      ? "Ürün Videosunu Aç (MP4) ↗"
                      : "Canlı Dashboard'da İzle ↗"}
                  </Link>
                  {kit.media.videoRationale ? (
                    <Text
                      style={{ fontSize: 7.2, color: "#6E6E73", marginTop: 3 }}
                    >
                      {kit.media.videoRationale}
                    </Text>
                  ) : null}
                </View>
              </View>
            </View>
          </View>
        </View>

        {/* 6. KAYNAK İZİ TABLOSU */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>
              6. Kaynak İzi ve Veri Doğrulama Dizini
            </Text>
            <Text style={styles.sectionBadge}>
              {kit.sources.length} Doğrulanmış Kaynak
            </Text>
          </View>

          <View style={styles.tableHeader}>
            <Text style={{ width: "18%" }}>Mağaza</Text>
            <Text style={{ width: "22%" }}>Veri Tipi</Text>
            <Text style={{ width: "22%" }}>Erişim Zamanı</Text>
            <Text style={{ width: "38%" }}>Kaynak Sayfa URL</Text>
          </View>
          {kit.sources.map((src) => (
            <View key={src.id} style={styles.tableRow}>
              <Text style={{ width: "18%", fontWeight: 600 }}>
                {src.siteName}
              </Text>
              <Text style={{ width: "22%", color: "#4B5563" }}>
                {DATA_TYPE_LABELS[src.dataType] || src.dataType}
              </Text>
              <Text style={{ width: "22%", color: "#6E6E73", fontSize: 7.5 }}>
                {formatDateTr(src.fetchedAt)}
              </Text>
              <Link
                src={src.url}
                style={{ width: "38%", fontSize: 7.2, color: "#5B21B6" }}
              >
                {src.url.length > 52 ? `${src.url.slice(0, 52)}…` : src.url}
              </Link>
            </View>
          ))}
        </View>

        <View style={styles.footer} fixed>
          <Text>bakbence — AI Satış Kiti Ajanı · KVKK Uyumlu Kurumsal Rapor</Text>
          <Text
            render={({ pageNumber, totalPages }) =>
              `Sayfa ${pageNumber} / ${totalPages}`
            }
          />
        </View>
      </Page>
    </Document>
  );
}
