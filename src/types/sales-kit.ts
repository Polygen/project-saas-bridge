import type { z } from "zod";
import type {
  competitorListingSchema,
  createSalesKitSchema,
  faqAnswerSchema,
  generatedCopySchema,
  insightItemSchema,
  mediaAssetsSchema,
  mediaStatusSchema,
  pipelineStageSchema,
  pricingAnalysisSchema,
  productIdentitySchema,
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
export type SalesKitPayload = z.infer<typeof salesKitPayloadSchema>;
export type SalesKit = z.infer<typeof salesKitSchema>;
export type CreateSalesKitInput = z.infer<typeof createSalesKitSchema>;
export type UpdateSalesKitInput = z.infer<typeof updateSalesKitSchema>;
