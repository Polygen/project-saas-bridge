import { describe, expect, it, vi } from "vitest";
import {
  createSalesKit,
  getSalesKitById,
  getSalesKitByShareToken,
  updateSalesKit,
  updateSalesKitStage,
  type SalesKitDbClient,
} from "@/lib/db/sales-kits";
import {
  publicSalesKitSchema,
  salesKitPayloadSchema,
} from "@/lib/schemas/sales-kit";
import {
  subscribeToSalesKitProgress,
  type RealtimeSalesKitClient,
} from "@/lib/supabase/realtime";
import type { SalesKit } from "@/types/sales-kit";

const KIT_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";

function makeKitRow(overrides: Partial<SalesKit> = {}): SalesKit {
  return {
    id: KIT_ID,
    user_id: USER_ID,
    title: "Test Coffee Grinder",
    status: "processing",
    source_url: "https://example.com/product/grinder",
    payload: { stage: "queued" },
    file_path: null,
    created_at: "2026-12-02T10:00:00.000Z",
    updated_at: "2026-12-02T10:00:00.000Z",
    ...overrides,
  };
}

function createMockSupabase(handlers: {
  insertSingle?: () => Promise<{ data: unknown; error: { message: string } | null }>;
  selectMaybeSingle?: () => Promise<{ data: unknown; error: { message: string } | null }>;
  updateSingle?: () => Promise<{ data: unknown; error: { message: string } | null }>;
}) {
  const insertSingle = handlers.insertSingle ?? vi.fn();
  const selectMaybeSingle = handlers.selectMaybeSingle ?? vi.fn();
  const updateSingle = handlers.updateSingle ?? vi.fn();

  const insertSelect = vi.fn(() => ({ single: insertSingle }));
  const insert = vi.fn(() => ({ select: insertSelect }));

  const selectEq = vi.fn(() => ({ maybeSingle: selectMaybeSingle }));
  const select = vi.fn(() => ({ eq: selectEq }));

  const updateSelect = vi.fn(() => ({ single: updateSingle }));
  const updateEq = vi.fn(() => ({ select: updateSelect }));
  const update = vi.fn(() => ({ eq: updateEq }));

  const from = vi.fn(() => ({
    insert,
    select,
    update,
  }));

  const client = { from } as unknown as SalesKitDbClient;

  return {
    client,
    spies: {
      from,
      insert,
      select,
      selectEq,
      selectMaybeSingle,
      update,
      updateEq,
      updateSingle,
    },
  };
}

describe("sales-kits DB helpers (BE-28)", () => {
  describe("createSalesKit", () => {
    it("inserts validated input and returns a Zod-validated SalesKit", async () => {
      const row = makeKitRow();
      const { client, spies } = createMockSupabase({
        insertSingle: vi.fn().mockResolvedValue({ data: row, error: null }),
      });

      const result = await createSalesKit(
        {
          user_id: USER_ID,
          title: "Test Coffee Grinder",
          source_url: "https://example.com/product/grinder",
          status: "processing",
          payload: { stage: "queued" },
        },
        client,
      );

      expect(spies.from).toHaveBeenCalledWith("sales_kits");
      expect(spies.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: USER_ID,
          title: "Test Coffee Grinder",
          source_url: "https://example.com/product/grinder",
          status: "processing",
          payload: { stage: "queued" },
        }),
      );
      expect(result).toEqual(row);
    });

    it("throws when Supabase returns an error", async () => {
      const { client } = createMockSupabase({
        insertSingle: vi.fn().mockResolvedValue({
          data: null,
          error: { message: "RLS violation" },
        }),
      });

      await expect(
        createSalesKit({ title: "Test Product" }, client),
      ).rejects.toThrow("RLS violation");
    });

    it("throws when returned row fails salesKitSchema validation", async () => {
      const { client } = createMockSupabase({
        insertSingle: vi.fn().mockResolvedValue({
          data: { id: "not-a-uuid" },
          error: null,
        }),
      });

      await expect(
        createSalesKit({ title: "Test Product" }, client),
      ).rejects.toThrow();
    });
  });

  describe("getSalesKitById", () => {
    it("returns the SalesKit when found", async () => {
      const row = makeKitRow();
      const { client, spies } = createMockSupabase({
        selectMaybeSingle: vi.fn().mockResolvedValue({ data: row, error: null }),
      });

      const result = await getSalesKitById(KIT_ID, client);

      expect(spies.from).toHaveBeenCalledWith("sales_kits");
      expect(spies.selectEq).toHaveBeenCalledWith("id", KIT_ID);
      expect(result).toEqual(row);
    });

    it("returns null when no record exists", async () => {
      const { client } = createMockSupabase({
        selectMaybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      });

      const result = await getSalesKitById(KIT_ID, client);
      expect(result).toBeNull();
    });

    it("throws on invalid UUID without querying DB", async () => {
      const { client, spies } = createMockSupabase({});

      await expect(getSalesKitById("invalid-id", client)).rejects.toThrow();
      expect(spies.from).not.toHaveBeenCalled();
    });

    it("throws when Supabase returns an error", async () => {
      const { client } = createMockSupabase({
        selectMaybeSingle: vi.fn().mockResolvedValue({
          data: null,
          error: { message: "DB connection failed" },
        }),
      });

      await expect(getSalesKitById(KIT_ID, client)).rejects.toThrow(
        "DB connection failed",
      );
    });
  });

  describe("updateSalesKit", () => {
    it("updates fields and returns validated SalesKit", async () => {
      const updated = makeKitRow({ status: "ready", title: "Updated Title" });
      const { client, spies } = createMockSupabase({
        updateSingle: vi.fn().mockResolvedValue({ data: updated, error: null }),
      });

      const result = await updateSalesKit(
        KIT_ID,
        { status: "ready", title: "Updated Title" },
        client,
      );

      expect(spies.update).toHaveBeenCalledWith({
        status: "ready",
        title: "Updated Title",
      });
      expect(spies.updateEq).toHaveBeenCalledWith("id", KIT_ID);
      expect(result).toEqual(updated);
    });

    it("throws when Supabase returns an error", async () => {
      const { client } = createMockSupabase({
        updateSingle: vi.fn().mockResolvedValue({
          data: null,
          error: { message: "Update failed" },
        }),
      });

      await expect(
        updateSalesKit(KIT_ID, { status: "failed" }, client),
      ).rejects.toThrow("Update failed");
    });
  });

  describe("updateSalesKitStage", () => {
    it("merges stage and payloadPatch into existing payload and updates status", async () => {
      const existing = makeKitRow({
        payload: {
          stage: "acquiring",
          product: {
            name: "Grinder",
            variants: [],
            imageUrls: [],
            specs: {},
            sourceUrl: "https://example.com/p",
          },
        },
      });
      const updated = makeKitRow({
        status: "processing",
        payload: {
          ...existing.payload,
          stage: "analyzing",
          competitors: [],
        },
      });

      const { client, spies } = createMockSupabase({
        selectMaybeSingle: vi
          .fn()
          .mockResolvedValue({ data: existing, error: null }),
        updateSingle: vi.fn().mockResolvedValue({ data: updated, error: null }),
      });

      const result = await updateSalesKitStage(
        KIT_ID,
        "analyzing",
        {
          status: "processing",
          payloadPatch: { competitors: [] },
        },
        client,
      );

      expect(spies.update).toHaveBeenCalledWith({
        status: "processing",
        payload: {
          stage: "analyzing",
          product: existing.payload.product,
          competitors: [],
        },
      });
      expect(result).toEqual(updated);
    });

    it("throws if the sales kit does not exist", async () => {
      const { client } = createMockSupabase({
        selectMaybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      });

      await expect(
        updateSalesKitStage(KIT_ID, "analyzing", {}, client),
      ).rejects.toThrow(/not found/i);
    });
  });

  describe("subscribeToSalesKitProgress (BE-34)", () => {
    it("subscribes to UPDATE events on public.sales_kits and unsubscribes cleanly", () => {
      let changeCallback: ((payload: { new: unknown }) => void) | undefined;
      const subscribe = vi.fn().mockReturnThis();
      const on = vi.fn((_type, _filter, cb) => {
        changeCallback = cb;
        return { on, subscribe };
      });
      const fakeChannel = { on, subscribe };
      const channel = vi.fn(() => fakeChannel);
      const removeChannel = vi.fn();

      const client = {
        channel,
        removeChannel,
      } as unknown as RealtimeSalesKitClient;

      const onUpdate = vi.fn();
      const unsubscribe = subscribeToSalesKitProgress(client, KIT_ID, onUpdate);

      expect(channel).toHaveBeenCalledWith(`sales-kit-progress:${KIT_ID}`);
      expect(on).toHaveBeenCalledWith(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "sales_kits",
          filter: `id=eq.${KIT_ID}`,
        },
        expect.any(Function),
      );
      expect(subscribe).toHaveBeenCalled();

      const updatedRow = makeKitRow({ status: "ready" });
      changeCallback?.({ new: updatedRow });
      expect(onUpdate).toHaveBeenCalledWith(updatedRow);

      // Invalid payloads are ignored safely
      changeCallback?.({ new: { id: "bad" } });
      expect(onUpdate).toHaveBeenCalledTimes(1);

      unsubscribe();
      expect(removeChannel).toHaveBeenCalledWith(fakeChannel);
    });
  });

  describe("getSalesKitByShareToken (BE-42)", () => {
    const SHARE_TOKEN = "33333333-3333-4333-8333-333333333333";

    it("queries by share_token and returns the validated SalesKit", async () => {
      const row = makeKitRow({ share_token: SHARE_TOKEN });
      const { client, spies } = createMockSupabase({
        selectMaybeSingle: vi.fn().mockResolvedValue({ data: row, error: null }),
      });

      const result = await getSalesKitByShareToken(SHARE_TOKEN, client);

      expect(spies.from).toHaveBeenCalledWith("sales_kits");
      expect(spies.selectEq).toHaveBeenCalledWith("share_token", SHARE_TOKEN);
      expect(result).toEqual(row);
    });

    it("returns null when no matching share_token exists", async () => {
      const { client } = createMockSupabase({
        selectMaybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      });

      const result = await getSalesKitByShareToken(SHARE_TOKEN, client);
      expect(result).toBeNull();
    });

    it("rejects non-UUID share tokens without querying DB", async () => {
      const { client, spies } = createMockSupabase({});

      await expect(
        getSalesKitByShareToken("not-a-uuid", client),
      ).rejects.toThrow();
      expect(spies.from).not.toHaveBeenCalled();
    });
  });

  describe("schemas (BE-42 / BE-44)", () => {
    it("publicSalesKitSchema omits user_id and file_path", () => {
      const SHARE_TOKEN = "33333333-3333-4333-8333-333333333333";
      const row = makeKitRow({
        share_token: SHARE_TOKEN,
        file_path: "user-1/kit-1/kit.pdf",
      });

      const parsed = publicSalesKitSchema.parse(row);
      expect(parsed).not.toHaveProperty("user_id");
      expect(parsed).not.toHaveProperty("file_path");
      expect(parsed.share_token).toBe(SHARE_TOKEN);
    });

    it("salesKitPayloadSchema supports BE-44 progress, dataQuality, insight evidence, and media poster/error", () => {
      const parsed = salesKitPayloadSchema.parse({
        stage: "analyzing",
        progress: 55,
        stageMessage: "Analyzing competitor reviews",
        verifiedSourceUrls: ["https://example.com/product/1"],
        dataQuality: {
          verifiedSourceCount: 3,
          hasMinimumSources: true,
          hasPricing: true,
          hasReviews: true,
          hasQuestions: false,
        },
        insights: [
          {
            text: "Battery lasts 10 hours",
            category: "benefit",
            evidence: ["Lasted all day on a single charge"],
          },
        ],
        media: {
          status: "failed",
          videoPosterPath: "user-1/kit-1/poster.png",
          videoPosterUrl: "https://example.com/poster.png",
          error: "Video quota exceeded",
        },
      });

      expect(parsed.progress).toBe(55);
      expect(parsed.dataQuality?.verifiedSourceCount).toBe(3);
      expect(parsed.insights[0]?.evidence).toEqual([
        "Lasted all day on a single charge",
      ]);
      expect(parsed.media?.error).toBe("Video quota exceeded");
    });
  });
});
