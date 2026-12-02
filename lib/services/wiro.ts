import type {
  MarketListing,
  PriorityAction,
  SalesKitData,
  SignalItem,
  SourceRef,
} from "@/types/sales-kit";
import type { ScrapedPage } from "@/lib/services/scrape-do";
import { sanitizeKvkkStringArray, sanitizeKvkkText } from "@/lib/kvkk";

interface WiroChatResponse {
  choices?: Array<{
    message?: {
      content?: string;
    };
  }>;
  output?: string;
  text?: string;
}

function extractJsonBlock(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1]) return fenced[1].trim();
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

export async function callWiroJson<T>(
  systemPrompt: string,
  userPrompt: string
): Promise<T> {
  const apiKey = process.env.WIRO_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      "WIRO_API_KEY tanımlı değil. LLM çıkarımı için .env.local dosyasına ekleyin."
    );
  }

  const baseUrl = (
    process.env.WIRO_API_BASE_URL?.trim() || "https://api.wiro.ai/v1"
  ).replace(/\/$/, "");
  const model = process.env.WIRO_MODEL?.trim() || "google/gemini-2.5-flash";

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(`Wiro AI HTTP ${res.status}: ${errBody.slice(0, 200)}`);
    }

    const data = (await res.json()) as WiroChatResponse;
    const content =
      data.choices?.[0]?.message?.content || data.output || data.text || "";
    if (!content) {
      throw new Error("Wiro AI boş yanıt döndürdü.");
    }

    const jsonText = extractJsonBlock(content);
    return JSON.parse(jsonText) as T;
  } finally {
    clearTimeout(timer);
  }
}

export interface ExtractedIdentity {
  name: string;
  brand: string;
  variantLock: string;
  primaryPrice: number | null;
  inStock: boolean | null;
  originalImageUrl: string;
}

export async function extractProductIdentityWithWiro(
  page: ScrapedPage
): Promise<ExtractedIdentity> {
  const systemPrompt = `Sen kıdemli bir e-ticaret katalog ve ürün kimliği doğrulama uzmanısın.
Verilen e-ticaret ürün sayfasından ürünün tam adını, markasını, kritik varyant kilidini (model kodu, kapasite, gramaj, renk veya nesil), fiyatını (TRY sayısal), stok durumunu ve en net gerçek ürün fotoğrafı URL'sini çıkar.
Sadece geçerli JSON döndür. Asla uydurma veri üretme.`;

  const userPrompt = `Sayfa URL: ${page.url}
Site: ${page.siteName}
Başlık: ${page.title}
Açıklama: ${page.description}
Aday Görseller: ${JSON.stringify(page.images.slice(0, 6))}
JSON-LD: ${page.jsonLd.join("\n").slice(0, 5000)}
Sayfa Metni: ${page.cleanText.slice(0, 7000)}

İstenen JSON şeması:
{
  "name": "Tam ürün adı (marka + model + varyant)",
  "brand": "Marka adı",
  "variantLock": "Örn: XXL / 7.3 L / HD9650/90 veya 2 kg",
  "primaryPrice": 7499,
  "inStock": true,
  "originalImageUrl": "Aday görsellerden en net ürün fotoğrafı URL'si"
}`;

  const result = await callWiroJson<Partial<ExtractedIdentity>>(
    systemPrompt,
    userPrompt
  );

  return {
    name: sanitizeKvkkText(result.name || page.title || "Bilinmeyen Ürün"),
    brand: sanitizeKvkkText(result.brand || ""),
    variantLock: sanitizeKvkkText(result.variantLock || "Standart Varyant"),
    primaryPrice:
      typeof result.primaryPrice === "number" && result.primaryPrice > 0
        ? Math.round(result.primaryPrice)
        : null,
    inStock: typeof result.inStock === "boolean" ? result.inStock : true,
    originalImageUrl:
      result.originalImageUrl && result.originalImageUrl.startsWith("http")
        ? result.originalImageUrl
        : page.images[0] || "",
  };
}

export async function extractMarketListingsWithWiro(
  product: SalesKitData["product"],
  competitorPages: ScrapedPage[]
): Promise<MarketListing[]> {
  if (competitorPages.length === 0) {
    return product.primaryPrice
      ? [
          {
            siteName: product.originalSite,
            variantMatched: product.variantLock,
            price: product.primaryPrice,
            currency: "TRY",
            inStock: product.inStock ?? true,
            url: product.originalUrl,
            isPrimarySource: true,
          },
        ]
      : [];
  }

  const systemPrompt = `Sen e-ticaret fiyat ve varyant eşleştirme uzmanısın.
Kilitlenen hedef ürünle AYNI model, gramaj, kapasite ve nesle sahip mağaza kayıtlarını çıkar.
Farklı gramaj (ör. 1 kg vs 2 kg), farklı kapasite veya farklı nesil ürünleri KESİNLİKLE ELE (listeye alma).
Sadece geçerli JSON döndür.`;

  const pagesSummary = competitorPages.map((p, idx) => ({
    index: idx,
    siteName: p.siteName,
    url: p.url,
    title: p.title,
    jsonLd: p.jsonLd.join(" ").slice(0, 2000),
    excerpt: p.cleanText.slice(0, 3000),
  }));

  const userPrompt = `Hedef Ürün: ${product.name}
Marka: ${product.brand}
Varyant Kilidi: ${product.variantLock}

Taranan Rakip Sayfalar:
${JSON.stringify(pagesSummary)}

İstenen JSON şeması:
{
  "listings": [
    {
      "siteName": "Mağaza adı",
      "variantMatched": "Eşleşen varyant özeti",
      "price": 7299,
      "inStock": true,
      "url": "Sayfanın tam URL'si"
    }
  ]
}`;

  const result = await callWiroJson<{
    listings?: Array<{
      siteName: string;
      variantMatched: string;
      price: number;
      inStock: boolean;
      url: string;
    }>;
  }>(systemPrompt, userPrompt);

  const validListings: MarketListing[] = (result.listings || [])
    .filter((item) => typeof item.price === "number" && item.price > 0 && item.url)
    .map((item) => ({
      siteName: sanitizeKvkkText(item.siteName),
      variantMatched: sanitizeKvkkText(item.variantMatched || product.variantLock),
      price: Math.round(item.price),
      currency: "TRY",
      inStock: Boolean(item.inStock),
      url: item.url,
      isPrimarySource: item.url === product.originalUrl,
    }));

  // Ensure primary product listing is always included
  const hasPrimary = validListings.some(
    (l) => l.isPrimarySource || l.siteName.toLowerCase() === product.originalSite.toLowerCase()
  );
  if (!hasPrimary && product.primaryPrice) {
    validListings.push({
      siteName: product.originalSite,
      variantMatched: product.variantLock,
      price: product.primaryPrice,
      currency: "TRY",
      inStock: product.inStock ?? true,
      url: product.originalUrl,
      isPrimarySource: true,
    });
  }

  validListings.sort((a, b) => a.price - b.price);
  return validListings;
}

export function buildMarketSummary(
  listings: MarketListing[],
  primaryPrice: number | null
): SalesKitData["market"] {
  if (listings.length === 0) return null;

  const prices = listings.map((l) => l.price).sort((a, b) => a - b);
  const minPrice = prices[0];
  const maxPrice = prices[prices.length - 1];
  const mid = Math.floor(prices.length / 2);
  const medianPrice =
    prices.length % 2 === 0
      ? Math.round((prices[mid - 1] + prices[mid]) / 2)
      : prices[mid];

  const refPrice = primaryPrice ?? medianPrice;
  const percentilePosition =
    maxPrice === minPrice
      ? 50
      : Math.max(
          0,
          Math.min(100, Math.round(((refPrice - minPrice) / (maxPrice - minPrice)) * 100))
        );

  const diffPct =
    medianPrice > 0 ? Math.round(((refPrice - medianPrice) / medianPrice) * 100) : 0;

  let positionLabel = "Pazar ortalamasında";
  if (diffPct <= -2) {
    positionLabel = `Pazar ortalamasının %${Math.abs(diffPct)} altında`;
  } else if (diffPct >= 2) {
    positionLabel = `Pazar ortalamasının %${diffPct} üzerinde`;
  }

  return {
    minPrice,
    maxPrice,
    medianPrice,
    percentilePosition,
    positionLabel,
    listings,
  };
}

export async function synthesizeCustomerVoiceWithWiro(
  product: SalesKitData["product"],
  pagesWithSourceIds: Array<{ sourceId: string; page: ScrapedPage }>
): Promise<NonNullable<SalesKitData["customerVoice"]>> {
  const systemPrompt = `Sen KVKK uyumlu bir e-ticaret müşteri içgörü analistisin.
Verilen e-ticaret sayfalarındaki yorum ve soruları okuyarak:
1. En çok övülen TAM 3 özelliği,
2. En çok şikâyet edilen TAM 3 konuyu,
3. Satın almadan önce en sık sorulan 3 ila 5 müşteri sorusunu çıkar.
KESİN KVKK KURALI: Hiçbir kişi adı, kullanıcı adı, profil linki, e-posta veya telefon numarası ekleme.
Her madde mutlaka verilen sourceId'lerden en az birine dayanmalıdır. Sadece geçerli JSON döndür.`;

  const corpus = pagesWithSourceIds.map(({ sourceId, page }) => ({
    sourceId,
    siteName: page.siteName,
    text: page.cleanText.slice(0, 5000),
  }));

  const userPrompt = `Ürün: ${product.name} (${product.variantLock})
Kaynak Metinler:
${JSON.stringify(corpus)}

İstenen JSON şeması:
{
  "praised": [
    { "title": "Kısa net başlık", "summary": "1 cümle somut özet", "sourceIds": ["src-1"] }
  ],
  "complaints": [
    { "title": "Kısa net başlık", "summary": "1 cümle somut özet", "sourceIds": ["src-1"] }
  ],
  "topQuestions": [
    { "question": "Müşterinin sorduğu net soru?", "sourceIds": ["src-1"] }
  ]
}`;

  const result = await callWiroJson<{
    praised?: SignalItem[];
    complaints?: SignalItem[];
    topQuestions?: Array<{ question: string; sourceIds: string[] }>;
  }>(systemPrompt, userPrompt);

  const fallbackSourceId = pagesWithSourceIds[0]?.sourceId || "src-1";

  const cleanSignals = (items: SignalItem[] | undefined): SignalItem[] =>
    (items || []).slice(0, 3).map((item) => ({
      title: sanitizeKvkkText(item.title || ""),
      summary: sanitizeKvkkText(item.summary || ""),
      sourceIds:
        Array.isArray(item.sourceIds) && item.sourceIds.length > 0
          ? item.sourceIds
          : [fallbackSourceId],
    }));

  return {
    praised: cleanSignals(result.praised),
    complaints: cleanSignals(result.complaints),
    topQuestions: (result.topQuestions || []).slice(0, 5).map((q) => ({
      question: sanitizeKvkkText(q.question || ""),
      sourceIds:
        Array.isArray(q.sourceIds) && q.sourceIds.length > 0
          ? q.sourceIds
          : [fallbackSourceId],
    })),
  };
}

export interface ActionsCopyAndMediaBrief {
  priorityActions: PriorityAction[];
  salesCopy: NonNullable<SalesKitData["salesCopy"]>;
  imageRationale: string;
  videoRationale: string;
}

export async function generateActionsAndCopyWithWiro(
  product: SalesKitData["product"],
  market: SalesKitData["market"],
  customerVoice: SalesKitData["customerVoice"],
  sources: SourceRef[]
): Promise<ActionsCopyAndMediaBrief> {
  const systemPrompt = `Sen Apple tasarım ve kategori yönetimi disiplininde çalışan bir E-Ticaret Ticari Stratejisti ve Satış Metni Yazarısın.
Pazar verisi ve müşteri sinyallerine dayanarak:
1. Kategori ekibinin ilk müdahale etmesi gereken TAM 3 öncelikli ticari aksiyonu (emir kipinde net başlık, 1-2 cümle gerekçe, kategori: "Fiyat Konumu" | "İçerik Eksiği" | "Güven Sinyali" | "Ürün Riski", ve kaynak sourceIds),
2. Satışa hazır ürün sayfası metnini (optimize başlık, kısa satış açıklaması + 3-4 vurucu madde, en sık sorulan soruya net cevap ve her biri için tek satır 'Dayandığı Sinyal' gerekçesi),
3. Kullanım görseli ve 5-8 saniyelik ürün videosu için tek cümlelik müşteri sinyaline dayalı Türkçe üretim gerekçesi üret.
Sadece geçerli JSON döndür. Kişisel veri ekleme.`;

  const userPrompt = `Ürün: ${JSON.stringify(product)}
Pazar Özeti: ${JSON.stringify(market)}
Müşteri Sesi: ${JSON.stringify(customerVoice)}
Kaynak ID'leri: ${JSON.stringify(sources.map((s) => ({ id: s.id, site: s.siteName })))}

İstenen JSON şeması:
{
  "priorityActions": [
    {
      "rank": 1,
      "category": "Fiyat Konumu",
      "title": "Emir kipinde net 1 satırlık aksiyon",
      "rationale": "1-2 cümlelik somut gerekçe",
      "sourceIds": ["src-1"]
    }
  ],
  "salesCopy": {
    "optimizedTitle": "SEO ve dönüşüm odaklı optimize başlık",
    "titleRationale": "Dayandığı sinyal açıklaması",
    "shortDescription": "Müşteri itirazlarını kapatan akıcı kısa satış açıklaması",
    "bulletHighlights": ["Madde 1", "Madde 2", "Madde 3", "Madde 4"],
    "descriptionRationale": "Dayandığı sinyal açıklaması",
    "topFaqQuestion": "En sık sorulan soru",
    "topFaqAnswer": "Güven veren, doğrulanabilir net cevap",
    "faqRationale": "Dayandığı sinyal açıklaması"
  },
  "imageRationale": "Kullanım görselinin hangi müşteri sorusunu/itirazını çözdüğüne dair 1 cümle",
  "videoRationale": "Ürün videosunun hangi kullanım belirsizliğini giderdiğine dair 1 cümle"
}`;

  const result = await callWiroJson<ActionsCopyAndMediaBrief>(
    systemPrompt,
    userPrompt
  );

  const fallbackId = sources[0]?.id || "src-1";
  const validCategories = new Set([
    "Fiyat Konumu",
    "İçerik Eksiği",
    "Güven Sinyali",
    "Ürün Riski",
  ]);

  const priorityActions: PriorityAction[] = (result.priorityActions || [])
    .slice(0, 3)
    .map((a, idx) => ({
      rank: (idx + 1) as 1 | 2 | 3,
      category: validCategories.has(a.category)
        ? a.category
        : "İçerik Eksiği",
      title: sanitizeKvkkText(a.title || ""),
      rationale: sanitizeKvkkText(a.rationale || ""),
      sourceIds:
        Array.isArray(a.sourceIds) && a.sourceIds.length > 0
          ? a.sourceIds
          : [fallbackId],
    }));

  return {
    priorityActions,
    salesCopy: {
      optimizedTitle: sanitizeKvkkText(
        result.salesCopy?.optimizedTitle || product.name
      ),
      titleRationale: sanitizeKvkkText(result.salesCopy?.titleRationale || ""),
      shortDescription: sanitizeKvkkText(
        result.salesCopy?.shortDescription || ""
      ),
      bulletHighlights: sanitizeKvkkStringArray(
        result.salesCopy?.bulletHighlights || []
      ).slice(0, 4),
      descriptionRationale: sanitizeKvkkText(
        result.salesCopy?.descriptionRationale || ""
      ),
      topFaqQuestion: sanitizeKvkkText(result.salesCopy?.topFaqQuestion || ""),
      topFaqAnswer: sanitizeKvkkText(result.salesCopy?.topFaqAnswer || ""),
      faqRationale: sanitizeKvkkText(result.salesCopy?.faqRationale || ""),
    },
    imageRationale: sanitizeKvkkText(
      result.imageRationale ||
        "Ürünün gerçek ölçeğini ve doğal kullanım ortamını netleştirmek için kurgulandı."
    ),
    videoRationale: sanitizeKvkkText(
      result.videoRationale ||
        "Ürünün fiziksel detaylarını ve gerçek kullanım akışını 5–8 saniyede göstermek için kurgulandı."
    ),
  };
}
