import { z } from "zod";

export const salesKitStatusSchema = z.enum([
  "draft",
  "processing",
  "ready",
  "failed",
]);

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
  title: z.string(),
  status: salesKitStatusSchema,
  source_url: z.string().url().nullable(),
  payload: z.record(z.string(), z.unknown()),
  file_path: z.string().nullable(),
  created_at: z.string(),
  updated_at: z.string(),
});
