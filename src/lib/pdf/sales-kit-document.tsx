import {
  Document,
  type DocumentProps,
  Page,
  StyleSheet,
  Text,
  View,
} from "@react-pdf/renderer";
import { z } from "zod";
import {
  generatedCopySchema,
  insightItemSchema,
  mediaAssetsSchema,
  pipelineStageSchema,
  pricingAnalysisSchema,
  productIdentitySchema,
} from "@/lib/schemas/sales-kit";
import type {
  GeneratedCopy,
  InsightItem,
  MediaAssets,
  PipelineStage,
  PricingAnalysis,
  ProductIdentity,
  SalesKit,
} from "@/types/sales-kit";

const styles = StyleSheet.create({
  page: {
    padding: 36,
    fontFamily: "Helvetica",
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
    fontFamily: "Helvetica-Bold",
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
    fontFamily: "Helvetica-Bold",
    color: "#1F2937",
    marginBottom: 6,
    paddingBottom: 3,
    borderBottomWidth: 1,
    borderBottomColor: "#E5E7EB",
  },
  subTitle: {
    fontSize: 10,
    fontFamily: "Helvetica-Bold",
    color: "#374151",
    marginTop: 4,
    marginBottom: 3,
  },
  row: {
    flexDirection: "row",
    marginBottom: 2,
  },
  label: {
    width: 110,
    fontFamily: "Helvetica-Bold",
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
  sourceText: {
    fontSize: 8,
    color: "#6B7280",
    marginTop: 1,
  },
});

const insightsArraySchema = z.array(insightItemSchema);

function parseSection<T>(schema: z.ZodType<T>, value: unknown): T | undefined {
  const result = schema.safeParse(value);
  return result.success ? result.data : undefined;
}

interface ParsedPayload {
  stage?: PipelineStage;
  error?: string;
  product?: ProductIdentity;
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
            • {item.text} (mentions: {item.count})
          </Text>
          {item.sourceUrls.length > 0 && (
            <Text style={styles.sourceText}>
              Sources: {item.sourceUrls.join(", ")}
            </Text>
          )}
        </View>
      ))}
    </View>
  );
}

export interface SalesKitDocumentProps extends DocumentProps {
  kit: SalesKit;
}

export function SalesKitDocument({ kit }: SalesKitDocumentProps) {
  const payload = parsePayload(kit.payload ?? {});
  const { praises, complaints, other } = partitionInsights(payload.insights);
  const hasAnySection = Boolean(
    payload.product ||
      payload.pricing ||
      payload.insights.length > 0 ||
      payload.copy ||
      payload.media,
  );

  return (
    <Document title={kit.title}>
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <Text style={styles.title}>{kit.title}</Text>
          <Text style={styles.metaText}>
            Status: {kit.status}
            {payload.stage ? ` | Stage: ${payload.stage}` : ""}
          </Text>
          {kit.source_url && (
            <Text style={styles.metaText}>Source URL: {kit.source_url}</Text>
          )}
          {payload.error && (
            <Text style={styles.errorBox}>Pipeline Notice: {payload.error}</Text>
          )}
        </View>

        {!hasAnySection && (
          <View style={styles.section}>
            <Text style={styles.paragraph}>
              No generated product, pricing, insight, copy, or media sections are available yet.
            </Text>
          </View>
        )}

        {payload.product && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Product Identity</Text>
            <KeyValueRow label="Name" value={payload.product.name} />
            <KeyValueRow label="Brand" value={payload.product.brand} />
            <KeyValueRow label="Category" value={payload.product.category} />
            <KeyValueRow label="SKU" value={payload.product.sku} />
            <KeyValueRow label="Source URL" value={payload.product.sourceUrl} />
            {payload.product.variants.length > 0 && (
              <KeyValueRow
                label="Variants"
                value={payload.product.variants.join(", ")}
              />
            )}
            {Object.entries(payload.product.specs).map(([key, val]) => (
              <KeyValueRow key={key} label={key} value={val} />
            ))}
            {payload.product.imageUrls.length > 0 && (
              <Text style={styles.sourceText}>
                Image References: {payload.product.imageUrls.join(", ")}
              </Text>
            )}
          </View>
        )}

        {payload.pricing && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Pricing Analysis</Text>
            <KeyValueRow
              label="Price Range"
              value={`${payload.pricing.minPrice} - ${payload.pricing.maxPrice} ${payload.pricing.currency}`}
            />
            <KeyValueRow
              label="Median Price"
              value={`${payload.pricing.medianPrice} ${payload.pricing.currency}`}
            />
            <KeyValueRow
              label="Market Position"
              value={payload.pricing.marketPosition}
            />
            {payload.pricing.sourceUrls.length > 0 && (
              <Text style={styles.sourceText}>
                Sources: {payload.pricing.sourceUrls.join(", ")}
              </Text>
            )}
          </View>
        )}

        {payload.insights.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Customer Insights</Text>
            <InsightGroup title="Praises" items={praises} />
            <InsightGroup title="Complaints" items={complaints} />
            <InsightGroup title="Other Insights" items={other} />
          </View>
        )}

        {payload.copy && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Generated Sales Copy</Text>
            <Text style={styles.subTitle}>{payload.copy.salesTitle}</Text>
            <Text style={styles.paragraph}>{payload.copy.description}</Text>

            {payload.copy.faqAnswers.length > 0 && (
              <View>
                <Text style={styles.subTitle}>FAQs</Text>
                {payload.copy.faqAnswers.map((faq, idx) => (
                  <View key={`faq-${idx}`} style={styles.bulletItem}>
                    <Text style={{ fontFamily: "Helvetica-Bold" }}>
                      Q: {faq.question}
                    </Text>
                    <Text>A: {faq.answer}</Text>
                    {faq.sourceUrls.length > 0 && (
                      <Text style={styles.sourceText}>
                        Sources: {faq.sourceUrls.join(", ")}
                      </Text>
                    )}
                  </View>
                ))}
              </View>
            )}
          </View>
        )}

        {payload.media && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>Media Assets</Text>
            <KeyValueRow label="Media Status" value={payload.media.status} />
            <KeyValueRow
              label="Lifestyle Image URL"
              value={payload.media.lifestyleImageUrl}
            />
            <KeyValueRow
              label="Lifestyle Image Path"
              value={payload.media.lifestyleImagePath}
            />
            <KeyValueRow label="Video URL" value={payload.media.videoUrl} />
            <KeyValueRow label="Video Path" value={payload.media.videoPath} />
            <KeyValueRow
              label="Video Request ID"
              value={payload.media.videoRequestId}
            />
          </View>
        )}
      </Page>
    </Document>
  );
}
