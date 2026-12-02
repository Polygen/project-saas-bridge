import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SalesKit } from "@/types/sales-kit";

const mockGetUser = vi.fn();
const mockCreateClient = vi.fn(async () => ({
  auth: {
    getUser: mockGetUser,
  },
}));

const mockCreateSalesKit = vi.fn();
const mockGetSalesKitById = vi.fn();
const mockUpdateSalesKit = vi.fn();
const mockRunSalesKitPipeline = vi.fn();
const mockRenderSalesKitPdf = vi.fn();
const mockSyncPendingVideoMedia = vi.fn();

vi.mock("@/lib/supabase/server", () => ({
  createClient: mockCreateClient,
}));

vi.mock("@/lib/db/sales-kits", () => ({
  createSalesKit: mockCreateSalesKit,
  getSalesKitById: mockGetSalesKitById,
  updateSalesKit: mockUpdateSalesKit,
}));

vi.mock("@/lib/pipeline/orchestrator", () => ({
  runSalesKitPipeline: mockRunSalesKitPipeline,
}));

vi.mock("@/lib/pipeline/media", () => ({
  syncPendingVideoMedia: mockSyncPendingVideoMedia,
}));

vi.mock("@/lib/pdf/render", () => ({
  renderSalesKitPdf: mockRenderSalesKitPdf,
}));

const KIT_ID = "11111111-1111-4111-8111-111111111111";

function makeKit(overrides: Partial<SalesKit> = {}): SalesKit {
  return {
    id: KIT_ID,
    user_id: "22222222-2222-4222-8222-222222222222",
    title: "example.com",
    status: "ready",
    source_url: "https://example.com/products/widget",
    payload: { stage: "ready" },
    file_path: null,
    created_at: "2026-12-02T10:00:00.000Z",
    updated_at: "2026-12-02T10:00:00.000Z",
    ...overrides,
  };
}

describe("API routes (BE-32, BE-33, BE-37)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("POST /api/kits (BE-32)", () => {
    it("returns 401 when user is unauthenticated", async () => {
      mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
      const { POST } = await import("@/app/api/kits/route");

      const req = new Request("http://localhost/api/kits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source_url: "https://example.com/p" }),
      });

      const res = await POST(req);
      expect(res.status).toBe(401);
      expect(mockCreateSalesKit).not.toHaveBeenCalled();
    });

    it("returns 400 on invalid JSON body", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-invalid-json" } },
        error: null,
      });
      const { POST } = await import("@/app/api/kits/route");

      const req = new Request("http://localhost/api/kits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{bad-json",
      });

      const res = await POST(req);
      expect(res.status).toBe(400);
    });

    it("returns 400 on unsafe SSRF URL (localhost / private IP)", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-ssrf-test" } },
        error: null,
      });
      const { POST } = await import("@/app/api/kits/route");

      const req = new Request("http://localhost/api/kits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source_url: "http://127.0.0.1/admin" }),
      });

      const res = await POST(req);
      expect(res.status).toBe(400);
      expect(mockCreateSalesKit).not.toHaveBeenCalled();
    });

    it("creates sales_kit, runs pipeline, and returns 201 with kit JSON", async () => {
      const userId = "33333333-3333-4333-8333-333333333333";
      mockGetUser.mockResolvedValue({
        data: { user: { id: userId } },
        error: null,
      });

      const created = makeKit({ user_id: userId, status: "processing" });
      const completed = makeKit({ user_id: userId, status: "ready" });

      mockCreateSalesKit.mockResolvedValue(created);
      mockRunSalesKitPipeline.mockResolvedValue(completed);

      const { POST } = await import("@/app/api/kits/route");

      const req = new Request("http://localhost/api/kits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source_url: "https://example.com/products/widget",
          title: "My Widget",
        }),
      });

      const res = await POST(req);
      expect(res.status).toBe(201);
      const json = await res.json();
      expect(json).toEqual(completed);
      expect(mockCreateSalesKit).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: userId,
          title: "My Widget",
          source_url: "https://example.com/products/widget",
          status: "processing",
        }),
        expect.anything(),
      );
      expect(mockRunSalesKitPipeline).toHaveBeenCalledWith(
        {
          kitId: created.id,
          userId,
          sourceUrl: "https://example.com/products/widget",
        },
        expect.objectContaining({ supabase: expect.anything() }),
      );
    });

    it("returns 429 when rate limit is exceeded", async () => {
      const rateLimitedUser = "44444444-4444-4444-8444-444444444444";
      mockGetUser.mockResolvedValue({
        data: { user: { id: rateLimitedUser } },
        error: null,
      });
      mockCreateSalesKit.mockResolvedValue(makeKit({ user_id: rateLimitedUser }));
      mockRunSalesKitPipeline.mockResolvedValue(makeKit({ user_id: rateLimitedUser }));

      const { POST } = await import("@/app/api/kits/route");

      let lastStatus = 0;
      for (let i = 0; i < 12; i += 1) {
        const req = new Request("http://localhost/api/kits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            source_url: "https://example.com/products/widget",
          }),
        });
        const res = await POST(req);
        lastStatus = res.status;
        if (lastStatus === 429) break;
      }

      expect(lastStatus).toBe(429);
    });
  });

  describe("GET /api/kits/[id] (BE-33)", () => {
    it("returns 401 when unauthenticated", async () => {
      mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
      const { GET } = await import("@/app/api/kits/[id]/route");

      const res = await GET(new Request(`http://localhost/api/kits/${KIT_ID}`), {
        params: Promise.resolve({ id: KIT_ID }),
      });
      expect(res.status).toBe(401);
    });

    it("returns 400 when id is not a valid UUID", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-1" } },
        error: null,
      });
      const { GET } = await import("@/app/api/kits/[id]/route");

      const res = await GET(new Request("http://localhost/api/kits/not-uuid"), {
        params: Promise.resolve({ id: "not-uuid" }),
      });
      expect(res.status).toBe(400);
    });

    it("returns 404 when sales kit is not found", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-1" } },
        error: null,
      });
      mockGetSalesKitById.mockResolvedValue(null);
      const { GET } = await import("@/app/api/kits/[id]/route");

      const res = await GET(new Request(`http://localhost/api/kits/${KIT_ID}`), {
        params: Promise.resolve({ id: KIT_ID }),
      });
      expect(res.status).toBe(404);
    });

    it("returns 200 with sales kit JSON when found", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-1" } },
        error: null,
      });
      const kit = makeKit();
      mockGetSalesKitById.mockResolvedValue(kit);
      const { GET } = await import("@/app/api/kits/[id]/route");

      const res = await GET(new Request(`http://localhost/api/kits/${KIT_ID}`), {
        params: Promise.resolve({ id: KIT_ID }),
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(kit);
    });

    it("syncs processing video media and persists updated payload when ready", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-1" } },
        error: null,
      });
      const processingKit = makeKit({
        payload: {
          stage: "ready",
          media: {
            lifestyleImageUrl: "https://fal.media/files/lifestyle.png",
            lifestyleImagePath: "u1/k1/lifestyle.png",
            videoRequestId: "vid-req-1",
            videoUrl: null,
            videoPath: null,
            status: "processing",
          },
        },
      });
      const readyMedia = {
        lifestyleImageUrl: "https://fal.media/files/lifestyle.png",
        lifestyleImagePath: "u1/k1/lifestyle.png",
        videoRequestId: "vid-req-1",
        videoUrl: "https://fal.media/files/showcase.mp4",
        videoPath: "u1/k1/showcase.mp4",
        status: "ready",
      };
      const updatedKit = makeKit({
        payload: {
          stage: "ready",
          media: readyMedia,
        },
      });

      mockGetSalesKitById.mockResolvedValue(processingKit);
      mockSyncPendingVideoMedia.mockResolvedValue({
        updated: true,
        media: readyMedia,
      });
      mockUpdateSalesKit.mockResolvedValue(updatedKit);

      const { GET } = await import("@/app/api/kits/[id]/route");
      const res = await GET(new Request(`http://localhost/api/kits/${KIT_ID}`), {
        params: Promise.resolve({ id: KIT_ID }),
      });

      expect(res.status).toBe(200);
      expect(mockSyncPendingVideoMedia).toHaveBeenCalledWith(processingKit, {
        supabase: expect.anything(),
      });
      expect(mockUpdateSalesKit).toHaveBeenCalledWith(
        KIT_ID,
        {
          payload: {
            stage: "ready",
            media: readyMedia,
          },
        },
        expect.anything(),
      );
      expect(await res.json()).toEqual(updatedKit);
    });

    it("gracefully returns existing kit when syncPendingVideoMedia throws", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-1" } },
        error: null,
      });
      const processingKit = makeKit({
        payload: {
          stage: "ready",
          media: {
            videoRequestId: "vid-req-err",
            status: "processing",
          },
        },
      });

      mockGetSalesKitById.mockResolvedValue(processingKit);
      mockSyncPendingVideoMedia.mockRejectedValue(new Error("fal.ai 503"));

      const { GET } = await import("@/app/api/kits/[id]/route");
      const res = await GET(new Request(`http://localhost/api/kits/${KIT_ID}`), {
        params: Promise.resolve({ id: KIT_ID }),
      });

      expect(res.status).toBe(200);
      expect(mockUpdateSalesKit).not.toHaveBeenCalled();
      expect(await res.json()).toEqual(processingKit);
    });
  });

  describe("GET /api/kits/[id]/pdf (BE-37)", () => {
    it("returns 401 when unauthenticated", async () => {
      mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
      const { GET } = await import("@/app/api/kits/[id]/pdf/route");

      const res = await GET(
        new Request(`http://localhost/api/kits/${KIT_ID}/pdf`),
        { params: Promise.resolve({ id: KIT_ID }) },
      );
      expect(res.status).toBe(401);
    });

    it("returns 400 when id is not a valid UUID", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-1" } },
        error: null,
      });
      const { GET } = await import("@/app/api/kits/[id]/pdf/route");

      const res = await GET(
        new Request("http://localhost/api/kits/bad-id/pdf"),
        { params: Promise.resolve({ id: "bad-id" }) },
      );
      expect(res.status).toBe(400);
    });

    it("returns 404 when sales kit is not found", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-1" } },
        error: null,
      });
      mockGetSalesKitById.mockResolvedValue(null);
      const { GET } = await import("@/app/api/kits/[id]/pdf/route");

      const res = await GET(
        new Request(`http://localhost/api/kits/${KIT_ID}/pdf`),
        { params: Promise.resolve({ id: KIT_ID }) },
      );
      expect(res.status).toBe(404);
    });

    it("returns 200 PDF response with security and download headers", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-1" } },
        error: null,
      });
      const kit = makeKit();
      mockGetSalesKitById.mockResolvedValue(kit);
      const pdfBytes = Buffer.from("%PDF-1.4 mock pdf");
      mockRenderSalesKitPdf.mockResolvedValue(pdfBytes);

      const { GET } = await import("@/app/api/kits/[id]/pdf/route");

      const res = await GET(
        new Request(`http://localhost/api/kits/${KIT_ID}/pdf`),
        { params: Promise.resolve({ id: KIT_ID }) },
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("application/pdf");
      expect(res.headers.get("Content-Disposition")).toBe(
        `attachment; filename="sales-kit-${KIT_ID}.pdf"`,
      );
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");

      const body = new Uint8Array(await res.arrayBuffer());
      expect(Buffer.from(body).toString()).toBe("%PDF-1.4 mock pdf");
      expect(mockRenderSalesKitPdf).toHaveBeenCalledWith(kit);
    });
  });
});
