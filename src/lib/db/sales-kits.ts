import { z } from "zod";
import {
  createSalesKitSchema,
  pipelineStageSchema,
  salesKitSchema,
  salesKitStatusSchema,
} from "@/lib/schemas/sales-kit";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import type {
  PipelineStage,
  SalesKit,
  SalesKitPayload,
  SalesKitStatus,
  UpdateSalesKitInput,
} from "@/types/sales-kit";

export type SalesKitDbClient = Awaited<ReturnType<typeof createClient>>;

const uuidSchema = z.string().uuid();

const createSalesKitRowSchema = createSalesKitSchema.extend({
  user_id: z.string().uuid().optional(),
  status: salesKitStatusSchema.optional(),
});

// Avoid createSalesKitSchema's `.default({})` on `payload` wiping existing JSONB on partial updates.
const updateSalesKitRowSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  source_url: z.string().url().nullable().optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
  file_path: z.string().trim().min(1).nullable().optional(),
  status: salesKitStatusSchema.optional(),
});

export type CreateSalesKitParams = z.input<typeof createSalesKitRowSchema>;

export interface UpdateSalesKitStageOptions {
  status?: SalesKitStatus;
  payloadPatch?: Partial<SalesKitPayload> & Record<string, unknown>;
  error?: string | null;
  filePath?: string | null;
  title?: string;
}

async function resolveClient(
  supabase?: SalesKitDbClient,
): Promise<SalesKitDbClient> {
  return supabase ?? createClient();
}

/**
 * Creates a new sales_kits record and returns the Zod-validated row.
 */
export async function createSalesKit(
  input: CreateSalesKitParams,
  supabase?: SalesKitDbClient,
): Promise<SalesKit> {
  const validated = createSalesKitRowSchema.parse(input);
  const client = await resolveClient(supabase);

  const { data, error } = await client
    .from("sales_kits")
    .insert(validated)
    .select("*")
    .single();

  if (error) {
    throw new Error(`Failed to create sales kit: ${error.message}`);
  }

  return salesKitSchema.parse(data);
}

/**
 * Fetches a sales_kits record by UUID, returning null if not found.
 */
export async function getSalesKitById(
  id: string,
  supabase?: SalesKitDbClient,
): Promise<SalesKit | null> {
  const kitId = uuidSchema.parse(id);
  const client = await resolveClient(supabase);

  const { data, error } = await client
    .from("sales_kits")
    .select("*")
    .eq("id", kitId)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to fetch sales kit: ${error.message}`);
  }

  if (!data) {
    return null;
  }

  return salesKitSchema.parse(data);
}

/**
 * Fetches a sales_kits record by share_token UUID using the admin client by default.
 * Returns null if not found.
 */
export async function getSalesKitByShareToken(
  shareToken: string,
  supabase?: SalesKitDbClient,
): Promise<SalesKit | null> {
  const token = uuidSchema.parse(shareToken);
  const client = supabase ?? (createAdminClient() as unknown as SalesKitDbClient);

  const { data, error } = await client
    .from("sales_kits")
    .select("*")
    .eq("share_token", token)
    .maybeSingle();

  if (error) {
    throw new Error(`Failed to fetch sales kit by share token: ${error.message}`);
  }

  if (!data) {
    return null;
  }

  return salesKitSchema.parse(data);
}

/**
 * Updates a sales_kits record by UUID and returns the Zod-validated row.
 */
export async function updateSalesKit(
  id: string,
  input: UpdateSalesKitInput,
  supabase?: SalesKitDbClient,
): Promise<SalesKit> {
  const kitId = uuidSchema.parse(id);
  const validated = updateSalesKitRowSchema.parse(input);
  const client = await resolveClient(supabase);

  const { data, error } = await client
    .from("sales_kits")
    .update(validated)
    .eq("id", kitId)
    .select("*")
    .single();

  if (error) {
    throw new Error(`Failed to update sales kit: ${error.message}`);
  }

  return salesKitSchema.parse(data);
}

/**
 * Transitions a sales kit's pipeline stage while preserving existing payload progress.
 */
export async function updateSalesKitStage(
  id: string,
  stage: PipelineStage,
  options?: UpdateSalesKitStageOptions,
  supabase?: SalesKitDbClient,
): Promise<SalesKit> {
  const kitId = uuidSchema.parse(id);
  const validatedStage = pipelineStageSchema.parse(stage);
  const client = await resolveClient(supabase);

  const existing = await getSalesKitById(kitId, client);
  if (!existing) {
    throw new Error(`Sales kit not found: ${kitId}`);
  }

  const mergedPayload: Record<string, unknown> = {
    ...existing.payload,
    ...options?.payloadPatch,
    stage: validatedStage,
  };

  if (options?.error !== undefined) {
    mergedPayload.error = options.error;
  }

  const updateInput: UpdateSalesKitInput = {
    payload: mergedPayload,
  };

  if (options?.status !== undefined) {
    updateInput.status = options.status;
  }
  if (options?.filePath !== undefined) {
    updateInput.file_path = options.filePath;
  }
  if (options?.title !== undefined) {
    updateInput.title = options.title;
  }

  return updateSalesKit(kitId, updateInput, client);
}
