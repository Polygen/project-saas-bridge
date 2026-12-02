export type PipelineStage =
  | "queued"
  | "identity"
  | "market"
  | "voice"
  | "copy"
  | "media"
  | "completed"
  | "failed";

export interface SourceRef {
  id: string;
  siteName: string;
  url: string;
  dataType: "product" | "price_stock" | "reviews" | "qa";
  fetchedAt: string;
}

export interface MarketListing {
  siteName: string;
  variantMatched: string;
  price: number;
  currency: "TRY";
  inStock: boolean;
  url: string;
  isPrimarySource?: boolean;
}

export interface PriorityAction {
  rank: 1 | 2 | 3;
  category: "Fiyat Konumu" | "İçerik Eksiği" | "Güven Sinyali" | "Ürün Riski";
  title: string;
  rationale: string;
  sourceIds: string[];
}

export interface SignalItem {
  title: string;
  summary: string;
  sourceIds: string[];
}

export interface SalesKitData {
  id: string;
  shareToken?: string;
  status: PipelineStage;
  createdAt: string;
  product: {
    name: string;
    brand: string;
    variantLock: string; // Örn: "XXL / HD9650/90" veya "2 kg"
    originalUrl: string;
    originalSite: string;
    originalImageUrl: string;
    primaryPrice: number | null;
    inStock: boolean | null;
  };
  market: {
    minPrice: number;
    maxPrice: number;
    medianPrice: number;
    percentilePosition: number; // 0-100 arası
    positionLabel: string; // Örn: "Pazar ortalamasının %6 altında"
    listings: MarketListing[];
  } | null;
  customerVoice: {
    praised: SignalItem[]; // Tam 3 öğe
    complaints: SignalItem[]; // Tam 3 öğe
    topQuestions: { question: string; sourceIds: string[] }[];
  } | null;
  priorityActions: PriorityAction[]; // Tam 3 öğe
  salesCopy: {
    optimizedTitle: string;
    titleRationale: string;
    shortDescription: string;
    bulletHighlights: string[];
    descriptionRationale: string;
    topFaqQuestion: string;
    topFaqAnswer: string;
    faqRationale: string;
  } | null;
  media: {
    imageStatus: "pending" | "generating" | "ready" | "failed";
    usageImageUrl: string | null;
    imageRationale: string | null;
    videoStatus: "pending" | "generating" | "ready" | "failed";
    videoProgress: number; // 0-100
    videoUrl: string | null;
    rawVideoUrl?: string | null;
    videoCoverUrl: string | null;
    videoDurationSec: number | null;
    voiceoverUrl?: string | null;
    videoRationale: string | null;
  };
  sources: SourceRef[];
  errors?: Record<string, string>;
}

export type StreamEventType =
  | "snapshot"
  | "identity"
  | "market"
  | "voice"
  | "actions_and_copy"
  | "image_ready"
  | "video_progress"
  | "video_ready"
  | "module_error"
  | "completed"
  | "failed";

export interface StreamEventPayload {
  type: StreamEventType;
  stage: PipelineStage;
  kit: SalesKitData;
  message?: string;
  timestamp: string;
}
