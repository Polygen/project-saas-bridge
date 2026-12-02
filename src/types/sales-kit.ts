import type { z } from "zod";
import type {
  createSalesKitSchema,
  salesKitSchema,
  salesKitStatusSchema,
  updateSalesKitSchema,
} from "@/lib/schemas/sales-kit";

export type SalesKitStatus = z.infer<typeof salesKitStatusSchema>;
export type SalesKit = z.infer<typeof salesKitSchema>;
export type CreateSalesKitInput = z.infer<typeof createSalesKitSchema>;
export type UpdateSalesKitInput = z.infer<typeof updateSalesKitSchema>;
