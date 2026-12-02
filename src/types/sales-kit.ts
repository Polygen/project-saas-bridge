import type { z } from "zod";
import type {
  competitorListingSchema,
  createSalesKitSchema,
  dataQualitySchema,
  faqAnswerSchema,
  generatedCopySchema,
  insightItemSchema,
  mediaAssetsSchema,
  mediaStatusSchema,
  pipelineStageSchema,
  pricingAnalysisSchema,
  productIdentitySchema,
  publicSalesKitSchema,
  salesKitPayloadSchema,
  salesKitSchema,
  salesKitStatusSchema,
  updateSalesKitSchema,
} from "@/lib/schemas/sales-kit";

export type SalesKitStatus = z.infer<typeof salesKitStatusSchema>;
export type PipelineStage = z.infer<typeof pipelineStageSchema>;
export type ProductIdentity = z.infer<typeof productIdentitySchema>;
export type CompetitorListing = z.infer<typeof competitorListingSchema>;
export type PricingAnalysis = z.infer<typeof pricingAnalysisSchema>;
export type InsightItem = z.infer<typeof insightItemSchema>;
export type FaqAnswer = z.infer<typeof faqAnswerSchema>;
export type GeneratedCopy = z.infer<typeof generatedCopySchema>;
export type MediaStatus = z.infer<typeof mediaStatusSchema>;
export type MediaAssets = z.infer<typeof mediaAssetsSchema>;
export type DataQuality = z.infer<typeof dataQualitySchema>;
export type SalesKitPayload = z.infer<typeof salesKitPayloadSchema>;
export type SalesKit = z.infer<typeof salesKitSchema>;
export type PublicSalesKit = z.infer<typeof publicSalesKitSchema>;
export type CreateSalesKitInput = z.infer<typeof createSalesKitSchema>;
export type UpdateSalesKitInput = z.infer<typeof updateSalesKitSchema>;
