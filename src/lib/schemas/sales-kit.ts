import { z } from "zod";

export const salesKitStatusSchema = z.enum([
  "draft",
  "processing",
  "ready",
  "failed",
]);

export const pipelineStageSchema = z.enum([
  "queued",
  "acquiring",
  "analyzing",
  "generating_media",
  "ready",
  "failed",
]);

export const productIdentitySchema = z.object({
  name: z.string().trim().min(1),
  brand: z.string().trim().nullable().optional(),
  category: z.string().trim().nullable().optional(),
  sku: z.string().trim().nullable().optional(),
  variants: z.array(z.string().trim().min(1)).default([]),
  imageUrls: z.array(z.string().url()).default([]),
  specs: z.record(z.string(), z.string()).default({}),
  sourceUrl: z.string().url(),
});

export const competitorListingSchema = z.object({
  sourceUrl: z.string().url(),
  title: z.string().trim().min(1),
  price: z.number().nonnegative().nullable(),
  currency: z.string().trim().min(1).default("TRY"),
  inStock: z.boolean().default(true),
  variantMatch: z.boolean().default(true),
  reviews: z.array(z.string().trim().min(1)).default([]),
  questions: z.array(z.string().trim().min(1)).default([]),
});

export const pricingAnalysisSchema = z.object({
  minPrice: z.number().nonnegative(),
  maxPrice: z.number().nonnegative(),
  medianPrice: z.number().nonnegative(),
  currency: z.string().trim().min(1),
  marketPosition: z.string().trim().min(1),
  sourceUrls: z.array(z.string().url()).default([]),
});

export const insightItemSchema = z.object({
  text: z.string().trim().min(1),
  category: z.string().trim().min(1),
  count: z.number().int().nonnegative().default(1),
  sourceUrls: z.array(z.string().url()).default([]),
  evidence: z.array(z.string().trim().min(1)).optional(),
});

export const faqAnswerSchema = z.object({
  question: z.string().trim().min(1),
  answer: z.string().trim().min(1),
  sourceUrls: z.array(z.string().url()).default([]),
});

export const generatedCopySchema = z.object({
  salesTitle: z.string().trim().min(1),
  description: z.string().trim().min(1),
  faqAnswers: z.array(faqAnswerSchema).default([]),
});

export const mediaStatusSchema = z.enum([
  "pending",
  "processing",
  "ready",
  "failed",
]);

export const mediaAssetsSchema = z.object({
  lifestyleImageUrl: z.string().url().nullable().optional(),
  lifestyleImagePath: z.string().trim().min(1).nullable().optional(),
  videoRequestId: z.string().trim().min(1).nullable().optional(),
  videoUrl: z.string().url().nullable().optional(),
  videoPath: z.string().trim().min(1).nullable().optional(),
  videoPosterPath: z.string().trim().min(1).nullable().optional(),
  videoPosterUrl: z.string().url().nullable().optional(),
  error: z.string().nullable().optional(),
  status: mediaStatusSchema.default("pending"),
});

export const dataQualitySchema = z.object({
  verifiedSourceCount: z.number().int().nonnegative(),
  hasMinimumSources: z.boolean(),
  hasPricing: z.boolean(),
  hasReviews: z.boolean(),
  hasQuestions: z.boolean(),
});

export const salesKitPayloadSchema = z.object({
  stage: pipelineStageSchema.optional(),
  error: z.string().nullable().optional(),
  progress: z.number().min(0).max(100).optional(),
  stageMessage: z.string().optional(),
  verifiedSourceUrls: z.array(z.string().url()).optional(),
  dataQuality: dataQualitySchema.optional(),
  product: productIdentitySchema.optional(),
  competitors: z.array(competitorListingSchema).default([]),
  pricing: pricingAnalysisSchema.optional(),
  insights: z.array(insightItemSchema).default([]),
  copy: generatedCopySchema.optional(),
  media: mediaAssetsSchema.optional(),
});

export const createSalesKitSchema = z.object({
  title: z.string().trim().min(1).max(200),
  source_url: z.string().url().nullable().optional(),
  payload: z.record(z.string(), z.unknown()).optional().default({}),
  file_path: z.string().trim().min(1).nullable().optional(),
});

export const updateSalesKitSchema = createSalesKitSchema
  .partial()
  .extend({
    status: salesKitStatusSchema.optional(),
  });

export const salesKitSchema = z.object({
  id: z.string().uuid(),
  user_id: z.string().uuid(),
  share_token: z.string().uuid().optional(),
  title: z.string(),
  status: salesKitStatusSchema,
  source_url: z.string().url().nullable(),
  payload: z.record(z.string(), z.unknown()),
  file_path: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});

export const publicSalesKitSchema = salesKitSchema.omit({
  user_id: true,
  file_path: true,
});
