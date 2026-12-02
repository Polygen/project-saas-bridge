import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { salesKitSchema } from "@/lib/schemas/sales-kit";
import type { SalesKit } from "@/types/sales-kit";

export type RealtimeSalesKitClient = Pick<
  SupabaseClient,
  "channel" | "removeChannel"
>;

/**
 * Subscribes to realtime UPDATE events for a single sales_kits row and returns an unsubscribe function.
 */
export function subscribeToSalesKitProgress(
  supabase: RealtimeSalesKitClient,
  kitId: string,
  onUpdate: (kit: SalesKit) => void,
): () => void {
  const channel: RealtimeChannel = supabase
    .channel(`sales-kit-progress:${kitId}`)
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "sales_kits",
        filter: `id=eq.${kitId}`,
      },
      (payload) => {
        const parsed = salesKitSchema.safeParse(payload.new);
        if (parsed.success) {
          onUpdate(parsed.data);
        }
      },
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}
