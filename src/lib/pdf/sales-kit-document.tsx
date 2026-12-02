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

const FONT_FAMILY = "DejaVuSans";

let fontsRegistered = false;

function ensurePdfFontsRegistered() {
  if (fontsRegistered) return;
  const registered = Font.getRegisteredFontFamilies?.() ?? [];
  if (!registered.includes(FONT_FAMILY)) {
    Font.register({
      family: FONT_FAMILY,
      fonts: [
        {
          src: path.join(process.cwd(), "src/lib/pdf/fonts/DejaVuSans.ttf"),
          fontWeight: 400,
        },
        {
          src: path.join(process.cwd(), "src/lib/pdf/fonts/DejaVuSans-Bold.ttf"),
          fontWeight: 700,
        },
      ],
    });
  }
  fontsRegistered = true;
}

ensurePdfFontsRegistered();

const styles = StyleSheet.create({
  page: {
    padding: 36,
    fontFamily: FONT_FAMILY,
    fontWeight: 400,
    fontSize: 10,
    lineHeight: 1.45,
    color: "#111827",
  },
  header: {
    marginBottom: 16,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
  },
  title: {
    fontSize: 18,
    fontFamily: FONT_FAMILY,
    fontWeight: 700,
    marginBottom: 6,
  },
  metaText: {
    fontSize: 9,
    color: "#4B5563",
    marginBottom: 2,
  },
  errorBox: {
    marginTop: 6,
    padding: 6,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    color: "#991B1B",
    fontSize: 9,
  },
  section: {
    marginBottom: 14,
  },
  sectionTitle: {
    fontSize: 12,
    fontFamily: FONT_FAMILY,
    fontWeight: 700,
    color: "#1F2937",
    marginBottom: 6,
    paddingBottom: 3,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
  },
  subTitle: {
    fontSize: 10,
    fontFamily: FONT_FAMILY,
    fontWeight: 700,
    color: "#374151",
    marginTop: 4,
    marginBottom: 3,
  },
  row: {
    flexDirection: "row",
    marginBottom: 2,
  },
  label: {
    width: 125,
    fontFamily: FONT_FAMILY,
    fontWeight: 700,
    color: "#374151",
  },
  value: {
    flex: 1,
    color: "#111827",
  },
  paragraph: {
    marginBottom: 4,
  },
  bulletItem: {
    marginBottom: 4,
    paddingLeft: 8,
  },
  faqQuestion: {
    fontFamily: FONT_FAMILY,
    fontWeight: 700,
  },
  sourceText: {
    fontSize: 8,
    color: "#6B7280",
    marginTop: 1,
  },
  mediaBlock: {
    marginTop: 6,
    marginBottom: 6,
  },
  mediaImage: {
    width: 240,
    height: 160,
    objectFit: "contain",
    marginTop: 4,
    marginBottom: 6,
  },
  videoCoverImage: {
    width: 240,
    height: 135,
    objectFit: "contain",
    marginTop: 4,
    marginBottom: 4,
  },
  videoLink: {
    fontSize: 10,
    fontFamily: FONT_FAMILY,
    fontWeight: 700,
    color: "#1D4ED8",
    textDecoration: "underline",
  },
});

const insightsArraySchema = z.array(insightItemSchema);
const competitorsArraySchema = z.array(competitorListingSchema);

function parseSection<T>(schema: z.ZodType<T>, value: unknown): T | undefined {
  const result = schema.safeParse(value);
  return result.success ? result.data : undefined;
}

interface ParsedPayload {
  stage?: PipelineStage;
  error?: string;
  product?: ProductIdentity;
  competitors: CompetitorListing[];
  pricing?: PricingAnalysis;
  insights: InsightItem[];
  copy?: GeneratedCopy;
  media?: MediaAssets;
}

function parsePayload(raw: Record<string, unknown>): ParsedPayload {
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

function KeyValueRow({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}:</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

function InsightGroup({ title, items }: { title: string; items: InsightItem[] }) {
  if (items.length === 0) return null;
  return (
    <View>
      <Text style={styles.subTitle}>{title}</Text>
      {items.map((item, idx) => (
        <View key={`${title}-${idx}`} style={styles.bulletItem}>
          <Text>
            • {item.text} (bahsedilme: {item.count})
          </Text>
          {item.evidence && item.evidence.length > 0 && (
            <Text style={styles.sourceText}>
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
}

export interface SalesKitDocumentProps extends DocumentProps {
  kit: SalesKit;
  resolvedMedia?: ResolvedPdfMedia;
}

export function SalesKitDocument({ kit, resolvedMedia }: SalesKitDocumentProps) {
  ensurePdfFontsRegistered();
  const payload = parsePayload(kit.payload ?? {});
  const { praises, complaints, other } = partitionInsights(payload.insights);
  const hasResolvedMedia = Boolean(
    resolvedMedia?.lifestyleImageSrc ||
      resolvedMedia?.videoCoverSrc ||
      resolvedMedia?.videoLinkUrl,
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

  return (
    <Document title={kit.title}>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.title}>{kit.title}</Text>
          <Text style={styles.metaText}>
            Durum: {kit.status}
            {payload.stage ? ` | Aşama: ${payload.stage}` : ""}
          </Text>
          {kit.source_url && (
            <Text style={styles.metaText}>Kaynak URL: {kit.source_url}</Text>
          )}
          {payload.error && (
            <Text style={styles.errorBox}>Süreç Bildirimi: {payload.error}</Text>
          )}
        </View>

        {!hasAnySection && (
          <View style={styles.section}>
            <Text style={styles.paragraph}>
              Henüz ürün kimliği, fiyat analizi, müşteri içgörüsü, satış metni
              veya medya içeriği oluşturulmadı.
            </Text>
          </View>
        )}

        {payload.product && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Ürün Kimliği</Text>
            <KeyValueRow label="Ad" value={payload.product.name} />
            <KeyValueRow label="Marka" value={payload.product.brand} />
            <KeyValueRow label="Kategori" value={payload.product.category} />
            <KeyValueRow label="SKU" value={payload.product.sku} />
            <KeyValueRow label="Kaynak URL" value={payload.product.sourceUrl} />
            {payload.product.variants.length > 0 && (
              <KeyValueRow
                label="Varyantlar"
                value={payload.product.variants.join(", ")}
              />
            )}
            {Object.entries(payload.product.specs).map(([key, val]) => (
              <KeyValueRow key={key} label={key} value={val} />
            ))}
            {payload.product.imageUrls.length > 0 && (
              <Text style={styles.sourceText}>
                Görsel Referansları: {payload.product.imageUrls.join(", ")}
              </Text>
            )}
          </View>
        )}

        {payload.pricing && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Fiyat Analizi</Text>
            <KeyValueRow
              label="Fiyat Aralığı"
              value={`${payload.pricing.minPrice} - ${payload.pricing.maxPrice} ${payload.pricing.currency}`}
            />
            <KeyValueRow
              label="Medyan Fiyat"
              value={`${payload.pricing.medianPrice} ${payload.pricing.currency}`}
            />
            <KeyValueRow
              label="Pazar Konumu"
              value={payload.pricing.marketPosition}
            />
            {payload.pricing.sourceUrls.length > 0 && (
              <Text style={styles.sourceText}>
                Kaynaklar: {payload.pricing.sourceUrls.join(", ")}
              </Text>
            )}
          </View>
        )}

        {payload.competitors.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Rakip Fiyat ve Stok Durumu</Text>
            {payload.competitors.map((comp, idx) => (
              <View key={`competitor-${idx}`} style={styles.bulletItem}>
                <Text>
                  • {comp.title} —{" "}
                  {comp.price !== null
                    ? `${comp.price} ${comp.currency}`
                    : "Fiyat yok"}{" "}
                  ({comp.inStock ? "Stokta" : "Stok Yok"})
                </Text>
                <Text style={styles.sourceText}>Kaynak: {comp.sourceUrl}</Text>
              </View>
            ))}
          </View>
        )}

        {payload.insights.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Müşteri İçgörüleri</Text>
            <InsightGroup title="Övgüler" items={praises} />
            <InsightGroup title="Şikâyetler" items={complaints} />
            <InsightGroup title="Diğer İçgörüler" items={other} />
          </View>
        )}

        {payload.copy && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Satış Metni</Text>
            <Text style={styles.subTitle}>{payload.copy.salesTitle}</Text>
            <Text style={styles.paragraph}>{payload.copy.description}</Text>

            {payload.copy.faqAnswers.length > 0 && (
              <View>
                <Text style={styles.subTitle}>Sık Sorulan Sorular</Text>
                {payload.copy.faqAnswers.map((faq, idx) => (
                  <View key={`faq-${idx}`} style={styles.bulletItem}>
                    <Text style={styles.faqQuestion}>S: {faq.question}</Text>
                    <Text>C: {faq.answer}</Text>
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

        {(payload.media || hasResolvedMedia) && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Görsel ve Video Medya</Text>

            {resolvedMedia?.lifestyleImageSrc && (
              <View style={styles.mediaBlock}>
                <Text style={styles.subTitle}>Yaşam Tarzı Görseli</Text>
                {/* eslint-disable-next-line jsx-a11y/alt-text */}
                <Image
                  src={resolvedMedia.lifestyleImageSrc}
                  style={styles.mediaImage}
                />
              </View>
            )}

            {resolvedMedia?.videoLinkUrl && (
              <View style={styles.mediaBlock}>
                <Text style={styles.subTitle}>Tanıtım Videosu</Text>
                {videoCover && (
                  // eslint-disable-next-line jsx-a11y/alt-text
                  <Image src={videoCover} style={styles.videoCoverImage} />
                )}
                <Link src={resolvedMedia.videoLinkUrl} style={styles.videoLink}>
                  Tanıtım Videosunu İzle / İndir
                </Link>
              </View>
            )}

            {payload.media && (
              <View>
                <KeyValueRow label="Medya Durumu" value={payload.media.status} />
                <KeyValueRow
                  label="Yaşam Tarzı Görsel URL"
                  value={payload.media.lifestyleImageUrl}
                />
                <KeyValueRow
                  label="Yaşam Tarzı Görsel Yolu"
                  value={payload.media.lifestyleImagePath}
                />
                <KeyValueRow
                  label="Video URL"
                  value={payload.media.videoUrl}
                />
                <KeyValueRow
                  label="Video Yolu"
                  value={payload.media.videoPath}
                />
                <KeyValueRow
                  label="Video İstek Kimliği"
                  value={payload.media.videoRequestId}
                />
              </View>
            )}
          </View>
        )}
      </Page>
    </Document>
  );
}
