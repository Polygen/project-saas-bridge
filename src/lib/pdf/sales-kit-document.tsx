import fs from "node:fs";
import path from "node:path";
import {
  Document,
  type DocumentProps,
  Font,
  Image,
  Link,
  Page,
  StyleSheet,
  Text,
  View,
} from "@react-pdf/renderer";
import { z } from "zod";
import {
  competitorListingSchema,
  generatedCopySchema,
  insightItemSchema,
  mediaAssetsSchema,
  pipelineStageSchema,
  pricingAnalysisSchema,
  productIdentitySchema,
} from "@/lib/schemas/sales-kit";
import type {
  CompetitorListing,
  GeneratedCopy,
  InsightItem,
  MediaAssets,
  PipelineStage,
  PricingAnalysis,
  ProductIdentity,
  SalesKit,
} from "@/types/sales-kit";

const FONT_FAMILY = "BakbenceSans";
const FONTS_DIR = path.join(process.cwd(), "public", "fonts");
const LOGO_PATH = path.join(process.cwd(), "public", "bakbence-logo-pdf.png");

let fontsRegistered = false;

function ensurePdfFontsRegistered() {
  if (fontsRegistered) return;
  const registered = Font.getRegisteredFontFamilies?.() ?? [];
  if (!registered.includes(FONT_FAMILY)) {
    const regPath = path.join(FONTS_DIR, "Sans-Regular.ttf");
    const semiPath = path.join(FONTS_DIR, "Sans-SemiBold.ttf");
    const boldPath = path.join(FONTS_DIR, "Sans-Bold.ttf");

    if (fs.existsSync(regPath)) {
      Font.register({
        family: FONT_FAMILY,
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
    }
  }
  fontsRegistered = true;
}

ensurePdfFontsRegistered();

const styles = StyleSheet.create({
  page: {
    fontFamily: FONT_FAMILY,
    fontWeight: 400,
    backgroundColor: "#FFFFFF",
    paddingTop: 32,
    paddingBottom: 42,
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
  brandFallback: {
    fontSize: 14,
    fontWeight: 700,
    color: "#5B21B6",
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
  linkText: {
    fontSize: 8,
    color: "#6D28D9",
    textDecoration: "none",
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
    flexWrap: "wrap",
    gap: 6,
    marginTop: 4,
  },
  variantBadge: {
    fontSize: 8,
    fontWeight: 600,
    color: "#10B981",
  },
  specsWrap: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 0.5,
    borderTopColor: "#E5E7EB",
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  specChip: {
    fontSize: 7.5,
    color: "#374151",
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
  },
  errorBox: {
    marginTop: 8,
    padding: 8,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 8,
    color: "#991B1B",
    fontSize: 8.5,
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
    color: "#6D28D9",
    backgroundColor: "#F5F3FF",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  emptyCard: {
    backgroundColor: "#F5F5F7",
    borderRadius: 12,
    padding: 14,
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
    fontSize: 12.5,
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
  colTitle: { width: "36%", fontWeight: 600, paddingRight: 6 },
  colPrice: { width: "16%", fontWeight: 700 },
  colStock: { width: "16%", fontWeight: 600 },
  colLink: { width: "32%", fontSize: 7.2, color: "#6D28D9" },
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
  evidenceText: {
    fontSize: 7.4,
    color: "#4B5563",
    lineHeight: 1.35,
    marginTop: 1,
  },
  sourceText: {
    fontSize: 7,
    color: "#6E6E73",
    marginTop: 2,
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
  faqItem: {
    marginBottom: 6,
    paddingBottom: 6,
    borderBottomWidth: 0.5,
    borderBottomColor: "#E5E7EB",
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
    objectFit: "contain",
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
  rationaleStrip: {
    fontSize: 7.5,
    color: "#5B21B6",
    backgroundColor: "#F5F3FF",
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 6,
    marginTop: 6,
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

const insightsArraySchema = z.array(insightItemSchema);
const competitorsArraySchema = z.array(competitorListingSchema);

function parseSection<T>(schema: z.ZodType<T>, value: unknown): T | undefined {
  const result = schema.safeParse(value);
  return result.success ? result.data : undefined;
}

export interface ParsedPayload {
  stage?: PipelineStage;
  error?: string;
  product?: ProductIdentity;
  competitors: CompetitorListing[];
  pricing?: PricingAnalysis;
  insights: InsightItem[];
  copy?: GeneratedCopy;
  media?: MediaAssets;
}

export function parseSalesKitPayload(raw: Record<string, unknown>): ParsedPayload {
  return {
    stage: parseSection(pipelineStageSchema, raw.stage),
    error: typeof raw.error === "string" && raw.error.trim() ? raw.error : undefined,
    product: parseSection(productIdentitySchema, raw.product),
    competitors: parseSection(competitorsArraySchema, raw.competitors) ?? [],
    pricing: parseSection(pricingAnalysisSchema, raw.pricing),
    insights: parseSection(insightsArraySchema, raw.insights) ?? [],
    copy: parseSection(generatedCopySchema, raw.copy),
    media: parseSection(mediaAssetsSchema, raw.media),
  };
}

function formatPrice(value: number | null | undefined, currency = "TRY"): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return "Fiyat yok";
  }
  const symbol = currency === "TRY" ? "₺" : currency;
  return `${new Intl.NumberFormat("tr-TR").format(Math.round(value))} ${symbol}`;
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

function partitionInsights(insights: InsightItem[]) {
  const praises: InsightItem[] = [];
  const complaints: InsightItem[] = [];
  const other: InsightItem[] = [];

  for (const item of insights) {
    const normalized = item.category.trim().toLowerCase();
    if (normalized === "praise" || normalized === "praises" || normalized === "positive") {
      praises.push(item);
    } else if (
      normalized === "complaint" ||
      normalized === "complaints" ||
      normalized === "negative"
    ) {
      complaints.push(item);
    } else {
      other.push(item);
    }
  }

  return { praises, complaints, other };
}

function InsightColumn({
  title,
  dotColor,
  items,
}: {
  title: string;
  dotColor: string;
  items: InsightItem[];
}) {
  if (items.length === 0) return null;
  return (
    <View style={styles.voiceCol}>
      <View style={styles.voiceHeadingRow}>
        <View style={[styles.dot, { backgroundColor: dotColor }]} />
        <Text style={styles.voiceHeading}>{title}</Text>
      </View>
      {items.map((item, idx) => (
        <View key={`${title}-${idx}`} style={styles.signalItem}>
          <Text style={styles.signalTitle}>
            • {item.text} (bahsedilme: {item.count})
          </Text>
          {item.evidence && item.evidence.length > 0 && (
            <Text style={styles.evidenceText}>
              Kanıt: {item.evidence.map((quote) => `"${quote}"`).join(" | ")}
            </Text>
          )}
          {item.sourceUrls.length > 0 && (
            <Text style={styles.sourceText}>
              Kaynaklar: {item.sourceUrls.join(", ")}
            </Text>
          )}
        </View>
      ))}
    </View>
  );
}

export interface ResolvedPdfMedia {
  lifestyleImageSrc?: Buffer | string;
  videoCoverSrc?: Buffer | string;
  videoLinkUrl?: string;
  videoQrDataUrl?: string | null;
}

export interface SalesKitDocumentProps extends DocumentProps {
  kit: SalesKit;
  resolvedMedia?: ResolvedPdfMedia;
}

export function SalesKitDocument({ kit, resolvedMedia }: SalesKitDocumentProps) {
  ensurePdfFontsRegistered();
  const hasLogo = fs.existsSync(LOGO_PATH);
  const payload = parseSalesKitPayload(kit.payload ?? {});
  const { praises, complaints, other } = partitionInsights(payload.insights);
  const hasResolvedMedia = Boolean(
    resolvedMedia?.lifestyleImageSrc ||
      resolvedMedia?.videoCoverSrc ||
      resolvedMedia?.videoLinkUrl ||
      resolvedMedia?.videoQrDataUrl,
  );
  const hasAnySection = Boolean(
    payload.product ||
      payload.competitors.length > 0 ||
      payload.pricing ||
      payload.insights.length > 0 ||
      payload.copy ||
      payload.media ||
      hasResolvedMedia,
  );

  const videoCover =
    resolvedMedia?.videoCoverSrc ?? resolvedMedia?.lifestyleImageSrc;
  const videoLinkUrl =
    resolvedMedia?.videoLinkUrl ?? payload.media?.videoUrl ?? undefined;

  const percentile =
    payload.pricing && payload.pricing.maxPrice > payload.pricing.minPrice
      ? Math.round(
          ((payload.pricing.medianPrice - payload.pricing.minPrice) /
            (payload.pricing.maxPrice - payload.pricing.minPrice)) *
            100,
        )
      : 50;

  const productSourceUrl = payload.product?.sourceUrl ?? kit.source_url;
  const specEntries = Object.entries(payload.product?.specs ?? {});

  return (
    <Document
      title={`bakbence Satış Kiti — ${payload.product?.name ?? kit.title}`}
      author="bakbence AI Satış Kiti Ajanı"
    >
      <Page size="A4" style={styles.page}>
        {/* HEADER */}
        <View style={styles.header}>
          {hasLogo ? (
            // eslint-disable-next-line jsx-a11y/alt-text
            <Image src={LOGO_PATH} style={styles.logo} />
          ) : (
            <Text style={styles.brandFallback}>bakbence</Text>
          )}
          <View style={styles.headerRight}>
            <Text style={styles.reportTag}>SATIŞ KİTİ RAPORU</Text>
            <Text style={styles.metaText}>
              {formatDateTr(kit.created_at)} · Durum: {kit.status}
              {payload.stage ? ` (${payload.stage})` : ""}
            </Text>
            {kit.source_url && (
              <Link src={kit.source_url} style={styles.linkText}>
                Kaynak URL ↗
              </Link>
            )}
          </View>
        </View>

        {/* PRODUCT BANNER */}
        <View style={styles.productBanner}>
          <Text style={styles.productTitle}>
            {payload.product?.name ?? kit.title}
          </Text>
          <View style={styles.productSubRow}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {payload.product?.brand && (
                <Text style={styles.metaText}>
                  Marka: {payload.product.brand}
                </Text>
              )}
              {payload.product?.category && (
                <Text style={styles.metaText}>
                  Kategori: {payload.product.category}
                </Text>
              )}
              {payload.product?.sku && (
                <Text style={styles.metaText}>SKU: {payload.product.sku}</Text>
              )}
              {payload.product && payload.product.variants.length > 0 && (
                <Text style={styles.variantBadge}>
                  ● Varyantlar: {payload.product.variants.join(", ")}
                </Text>
              )}
            </View>
            {productSourceUrl && (
              <Link src={productSourceUrl} style={styles.linkText}>
                Kaynak Mağaza ↗
              </Link>
            )}
          </View>

          {specEntries.length > 0 && (
            <View style={styles.specsWrap}>
              {specEntries.map(([key, val]) => (
                <Text key={key} style={styles.specChip}>
                  {key}: {val}
                </Text>
              ))}
            </View>
          )}

          {payload.error && (
            <Text style={styles.errorBox}>Süreç Bildirimi: {payload.error}</Text>
          )}
        </View>

        {!hasAnySection && (
          <View style={styles.emptyCard}>
            <Text style={styles.copyBody}>
              Henüz ürün kimliği, fiyat analizi, müşteri içgörüsü, satış metni
              veya medya içeriği oluşturulmadı.
            </Text>
          </View>
        )}

        {/* PAZAR VE FİYAT KONUMU + RAKİP FİYAT VE STOK DURUMU */}
        {(payload.pricing || payload.competitors.length > 0) && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>
                Pazar Konumu ve Rakip Fiyat / Stok Durumu
              </Text>
              {payload.pricing?.marketPosition && (
                <Text style={styles.sectionBadge}>
                  {payload.pricing.marketPosition}
                </Text>
              )}
            </View>

            {payload.pricing && (
              <>
                <View style={styles.metricsRow}>
                  <View style={styles.metricBox}>
                    <Text style={styles.metricLabel}>Medyan Fiyat</Text>
                    <Text style={styles.metricValue}>
                      {formatPrice(
                        payload.pricing.medianPrice,
                        payload.pricing.currency,
                      )}
                    </Text>
                  </View>
                  <View style={styles.metricBox}>
                    <Text style={styles.metricLabel}>Pazar Aralığı</Text>
                    <Text style={styles.metricValue}>
                      {formatPrice(
                        payload.pricing.minPrice,
                        payload.pricing.currency,
                      )}{" "}
                      –{" "}
                      {formatPrice(
                        payload.pricing.maxPrice,
                        payload.pricing.currency,
                      )}
                    </Text>
                  </View>
                  <View style={styles.metricBox}>
                    <Text style={styles.metricLabel}>İncelenen Rakip</Text>
                    <Text style={styles.metricValue}>
                      {payload.competitors.length} Mağaza
                    </Text>
                  </View>
                </View>

                <View style={styles.rangeWrap}>
                  <View style={styles.rangeLabels}>
                    <Text>
                      En Düşük:{" "}
                      {formatPrice(
                        payload.pricing.minPrice,
                        payload.pricing.currency,
                      )}
                    </Text>
                    <Text style={{ color: "#6D28D9", fontWeight: 700 }}>
                      Medyan (%{percentile} diliminde)
                    </Text>
                    <Text>
                      En Yüksek:{" "}
                      {formatPrice(
                        payload.pricing.maxPrice,
                        payload.pricing.currency,
                      )}
                    </Text>
                  </View>
                  <View style={styles.rangeTrack}>
                    <View
                      style={{
                        width: `${Math.max(4, Math.min(96, percentile))}%`,
                        height: 6,
                        backgroundColor: "#6D28D9",
                        borderRadius: 4,
                      }}
                    />
                  </View>
                  {payload.pricing.sourceUrls.length > 0 && (
                    <Text style={styles.sourceText}>
                      Kaynaklar: {payload.pricing.sourceUrls.join(", ")}
                    </Text>
                  )}
                </View>
              </>
            )}

            {payload.competitors.length > 0 && (
              <View>
                <Text
                  style={[
                    styles.copyLabel,
                    { marginTop: 4, marginBottom: 6, color: "#111827" },
                  ]}
                >
                  Rakip Fiyat ve Stok Durumu
                </Text>
                <View style={styles.tableHeader}>
                  <Text style={{ width: "36%" }}>Rakip Ürün</Text>
                  <Text style={{ width: "16%" }}>Fiyat</Text>
                  <Text style={{ width: "16%" }}>Stok</Text>
                  <Text style={{ width: "32%" }}>Kaynak</Text>
                </View>
                {payload.competitors.map((comp, idx) => (
                  <View key={`competitor-${idx}`} style={styles.tableRow}>
                    <Text style={styles.colTitle}>{comp.title}</Text>
                    <Text style={styles.colPrice}>
                      {comp.price !== null
                        ? `${comp.price} ${comp.currency}`
                        : "Fiyat yok"}
                    </Text>
                    <Text
                      style={[
                        styles.colStock,
                        { color: comp.inStock ? "#10B981" : "#EF4444" },
                      ]}
                    >
                      {comp.inStock ? "Stokta" : "Stok Yok"}
                    </Text>
                    <Link src={comp.sourceUrl} style={styles.colLink}>
                      {comp.sourceUrl}
                    </Link>
                  </View>
                ))}
              </View>
            )}
          </View>
        )}

        {/* MÜŞTERİ İÇGÖRÜLERİ */}
        {payload.insights.length > 0 && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>Müşteri İçgörüleri</Text>
              <Text style={styles.sectionBadge}>
                KVKK Uyumlu · Kişisel Veri İçermez
              </Text>
            </View>
            <View style={styles.voiceGrid}>
              <InsightColumn
                title="Övgüler"
                dotColor="#10B981"
                items={praises}
              />
              <InsightColumn
                title="Şikâyetler"
                dotColor="#EF4444"
                items={complaints}
              />
              <InsightColumn
                title="Diğer İçgörüler"
                dotColor="#6D28D9"
                items={other}
              />
            </View>
          </View>
        )}

        {/* SATIŞA HAZIR ÜRÜN METNİ */}
        {payload.copy && (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>
                Satışa Hazır Ürün Sayfası Metni
              </Text>
            </View>

            <View style={styles.copyBlock}>
              <Text style={styles.copyLabel}>Optimize Ürün Başlığı</Text>
              <Text style={[styles.copyBody, { fontWeight: 700, fontSize: 10.5 }]}>
                {payload.copy.salesTitle}
              </Text>
            </View>

            <View style={styles.copyBlock}>
              <Text style={styles.copyLabel}>Satış Açıklaması</Text>
              <Text style={styles.copyBody}>{payload.copy.description}</Text>
            </View>

            {payload.copy.faqAnswers.length > 0 && (
              <View style={styles.copyBlock}>
                <Text style={styles.copyLabel}>Sık Sorulan Sorular</Text>
                {payload.copy.faqAnswers.map((faq, idx) => (
                  <View key={`faq-${idx}`} style={styles.faqItem}>
                    <Text style={[styles.copyBody, { fontWeight: 700, marginBottom: 2 }]}>
                      S: {faq.question}
                    </Text>
                    <Text style={[styles.copyBody, { marginBottom: 2 }]}>
                      C: {faq.answer}
                    </Text>
                    {faq.sourceUrls.length > 0 && (
                      <Text style={styles.sourceText}>
                        Kaynaklar: {faq.sourceUrls.join(", ")}
                      </Text>
                    )}
                  </View>
                ))}
              </View>
            )}
          </View>
        )}

        {/* GÖRSEL VE VİDEO STÜDYOSU */}
        {(payload.media || hasResolvedMedia) && (
          <View style={styles.section} wrap={false}>
            <View style={styles.sectionHeader}>
              <Text style={styles.sectionTitle}>
                Ürün Kullanım Görseli ve Ürün Videosu
              </Text>
              {payload.media?.status && (
                <Text style={styles.sectionBadge}>{payload.media.status}</Text>
              )}
            </View>

            <View style={styles.mediaRow}>
              <View style={styles.mediaCard}>
                <Text style={styles.copyLabel}>
                  Gerçek Üründen Yaşam Tarzı Görseli
                </Text>
                {resolvedMedia?.lifestyleImageSrc ? (
                  // eslint-disable-next-line jsx-a11y/alt-text
                  <Image
                    src={resolvedMedia.lifestyleImageSrc}
                    style={styles.mediaImage}
                  />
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
              </View>

              <View style={styles.mediaCard}>
                <Text style={styles.copyLabel}>Tanıtım Videosu</Text>
                {videoCover ? (
                  // eslint-disable-next-line jsx-a11y/alt-text
                  <Image src={videoCover} style={styles.mediaImage} />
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

                {videoLinkUrl && (
                  <View style={styles.qrBox}>
                    {resolvedMedia?.videoQrDataUrl ? (
                      // eslint-disable-next-line jsx-a11y/alt-text
                      <Image
                        src={resolvedMedia.videoQrDataUrl}
                        style={styles.qrImg}
                      />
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
                        Tanıtım Videosunu İzle / İndir ↗
                      </Link>
                    </View>
                  </View>
                )}
              </View>
            </View>

            {payload.media?.videoUrl && (
              <Text style={styles.rationaleStrip}>
                Kalıcı Video Bağlantısı: {payload.media.videoUrl}
              </Text>
            )}
          </View>
        )}

        {/* FOOTER */}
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
