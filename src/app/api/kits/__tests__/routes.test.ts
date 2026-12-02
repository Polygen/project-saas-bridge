import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MediaAssets, SalesKit } from "@/types/sales-kit";

const afterCallbacks: Array<() => Promise<void> | void> = [];
const mockAfter = vi.fn((cb: () => Promise<void> | void) => {
  afterCallbacks.push(cb);
});

vi.mock("next/server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next/server")>();
  return {
    ...actual,
    after: mockAfter,
  };
});

const mockGetUser = vi.fn();
const mockSignInAnonymously = vi.fn();
const mockCreateClient = vi.fn(async () => ({
  auth: {
    getUser: mockGetUser,
    signInAnonymously: mockSignInAnonymously,
  },
}));

const mockAdminClient = {
  storage: { from: vi.fn() },
};
const mockCreateAdminClient = vi.fn(() => mockAdminClient);

const mockCreateSalesKit = vi.fn();
const mockGetSalesKitById = vi.fn();
const mockGetSalesKitByShareToken = vi.fn();
const mockUpdateSalesKit = vi.fn();
const mockRunSalesKitPipeline = vi.fn();
const mockRenderSalesKitPdf = vi.fn();
const mockSyncPendingVideoMedia = vi.fn();
const mockCreateSignedMediaUrls = vi.fn(async (media: MediaAssets) => media);
const mockDownloadStorageFile = vi.fn<() => Promise<Buffer | null>>(
  async () => null,
);

vi.mock("@/lib/supabase/server", () => ({
  createClient: mockCreateClient,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: mockCreateAdminClient,
}));

vi.mock("@/lib/supabase/storage", () => ({
  createSignedMediaUrls: mockCreateSignedMediaUrls,
  downloadStorageFile: mockDownloadStorageFile,
}));

vi.mock("@/lib/db/sales-kits", () => ({
  createSalesKit: mockCreateSalesKit,
  getSalesKitById: mockGetSalesKitById,
  getSalesKitByShareToken: mockGetSalesKitByShareToken,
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
    afterCallbacks.length = 0;
    mockSignInAnonymously.mockResolvedValue({
      data: { user: null },
      error: { message: "No anonymous user" },
    });
    mockCreateSignedMediaUrls.mockImplementation(async (media: MediaAssets) => media);
    mockDownloadStorageFile.mockResolvedValue(null);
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

    it("creates sales_kit, schedules pipeline via after(), and returns 202 with queued kit JSON (BE-43)", async () => {
      const userId = "33333333-3333-4333-8333-333333333333";
      mockGetUser.mockResolvedValue({
        data: { user: { id: userId } },
        error: null,
      });

      const created = makeKit({
        user_id: userId,
        status: "processing",
        payload: {
          stage: "queued",
          progress: 5,
          stageMessage: "İstek sıraya alındı",
        },
      });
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
      expect(res.status).toBe(202);
      const json = await res.json();
      expect(json).toEqual(created);
      expect(mockCreateSalesKit).toHaveBeenCalledWith(
        expect.objectContaining({
          user_id: userId,
          title: "My Widget",
          source_url: "https://example.com/products/widget",
          status: "processing",
          payload: {
            stage: "queued",
            progress: 5,
            stageMessage: "İstek sıraya alındı",
          },
        }),
        expect.anything(),
      );
      expect(mockAfter).toHaveBeenCalledTimes(1);
      expect(mockRunSalesKitPipeline).not.toHaveBeenCalled();

      await afterCallbacks[0]?.();
      expect(mockRunSalesKitPipeline).toHaveBeenCalledWith(
        {
          kitId: created.id,
          userId,
          sourceUrl: "https://example.com/products/widget",
        },
        expect.objectContaining({ supabase: expect.anything() }),
      );
    });

    it("automatically establishes an anonymous session when no user is signed in (BE-41)", async () => {
      const anonUserId = "55555555-5555-4555-8555-555555555555";
      mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
      mockSignInAnonymously.mockResolvedValue({
        data: { user: { id: anonUserId, is_anonymous: true } },
        error: null,
      });
      const created = makeKit({ user_id: anonUserId, status: "processing" });
      mockCreateSalesKit.mockResolvedValue(created);

      const { POST } = await import("@/app/api/kits/route");
      const req = new Request("http://localhost/api/kits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source_url: "https://example.com/products/widget" }),
      });

      const res = await POST(req);
      expect(res.status).toBe(202);
      expect(mockSignInAnonymously).toHaveBeenCalledTimes(1);
      expect(mockCreateSalesKit).toHaveBeenCalledWith(
        expect.objectContaining({ user_id: anonUserId }),
        expect.anything(),
      );
    });

    it("returns 503 when anonymous sign-ins are disabled on Supabase (BE-41)", async () => {
      mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
      mockSignInAnonymously.mockResolvedValue({
        data: { user: null },
        error: { message: "Anonymous sign-ins are disabled" },
      });

      const { POST } = await import("@/app/api/kits/route");
      const req = new Request("http://localhost/api/kits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ source_url: "https://example.com/products/widget" }),
      });

      const res = await POST(req);
      expect(res.status).toBe(503);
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
      expect(mockCreateSignedMediaUrls).toHaveBeenCalledTimes(1);
      expect(await res.json()).toEqual(processingKit);
    });

    it("attaches fresh signed storage URLs to media in GET /api/kits/[id] (BE-52)", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-1" } },
        error: null,
      });
      const kitWithMedia = makeKit({
        payload: {
          stage: "ready",
          media: {
            lifestyleImagePath: "u1/k1/lifestyle.png",
            videoPath: "u1/k1/showcase.mp4",
            status: "ready",
          },
        },
      });
      mockGetSalesKitById.mockResolvedValue(kitWithMedia);
      mockCreateSignedMediaUrls.mockResolvedValue({
        lifestyleImagePath: "u1/k1/lifestyle.png",
        videoPath: "u1/k1/showcase.mp4",
        lifestyleImageUrl: "https://signed.example.com/lifestyle.png",
        videoUrl: "https://signed.example.com/showcase.mp4",
        status: "ready",
      });

      const { GET } = await import("@/app/api/kits/[id]/route");
      const res = await GET(new Request(`http://localhost/api/kits/${KIT_ID}`), {
        params: Promise.resolve({ id: KIT_ID }),
      });

      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.payload.media.lifestyleImageUrl).toBe(
        "https://signed.example.com/lifestyle.png",
      );
      expect(json.payload.media.videoUrl).toBe(
        "https://signed.example.com/showcase.mp4",
      );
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

    it("resolves storage image buffer and signed video URL into PDF media options (BE-53/54)", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-1" } },
        error: null,
      });
      const kit = makeKit({
        payload: {
          stage: "ready",
          media: {
            lifestyleImagePath: "u1/k1/lifestyle.png",
            videoPath: "u1/k1/showcase.mp4",
            status: "ready",
          },
        },
      });
      mockGetSalesKitById.mockResolvedValue(kit);

      const imgBuffer = Buffer.from("png-bytes");
      mockDownloadStorageFile.mockResolvedValue(imgBuffer);
      mockCreateSignedMediaUrls.mockResolvedValue({
        lifestyleImagePath: "u1/k1/lifestyle.png",
        videoPath: "u1/k1/showcase.mp4",
        lifestyleImageUrl: "https://signed.example.com/lifestyle.png",
        videoUrl: "https://signed.example.com/showcase.mp4",
        status: "ready",
      });
      const pdfBytes = Buffer.from("%PDF-1.4 media pdf");
      mockRenderSalesKitPdf.mockResolvedValue(pdfBytes);

      const { GET } = await import("@/app/api/kits/[id]/pdf/route");
      const res = await GET(
        new Request(`http://localhost/api/kits/${KIT_ID}/pdf`),
        { params: Promise.resolve({ id: KIT_ID }) },
      );

      expect(res.status).toBe(200);
      expect(mockDownloadStorageFile).toHaveBeenCalledWith(
        "u1/k1/lifestyle.png",
        expect.anything(),
      );
      expect(mockCreateSignedMediaUrls).toHaveBeenCalledWith(
        kit.payload.media,
        expect.anything(),
      );
      expect(mockRenderSalesKitPdf).toHaveBeenCalledWith(kit, {
        media: {
          lifestyleImageSrc: imgBuffer,
          videoCoverSrc: imgBuffer,
          videoLinkUrl: "https://signed.example.com/showcase.mp4",
        },
      });
    });

    it("uses permanent share video redirect URL in PDF when share_token and videoPath exist", async () => {
      mockGetUser.mockResolvedValue({
        data: { user: { id: "user-1" } },
        error: null,
      });
      const SHARE_TOKEN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
      const kit = makeKit({
        share_token: SHARE_TOKEN,
        payload: {
          stage: "ready",
          media: {
            lifestyleImagePath: "u1/k1/lifestyle.png",
            videoPath: "u1/k1/showcase.mp4",
            status: "ready",
          },
        },
      });
      mockGetSalesKitById.mockResolvedValue(kit);

      const imgBuffer = Buffer.from("png-bytes");
      mockDownloadStorageFile.mockResolvedValue(imgBuffer);
      const pdfBytes = Buffer.from("%PDF-1.4 permanent video pdf");
      mockRenderSalesKitPdf.mockResolvedValue(pdfBytes);

      const { GET } = await import("@/app/api/kits/[id]/pdf/route");
      const res = await GET(
        new Request(`https://app.example.com/api/kits/${KIT_ID}/pdf`),
        { params: Promise.resolve({ id: KIT_ID }) },
      );

      expect(res.status).toBe(200);
      expect(mockCreateSignedMediaUrls).not.toHaveBeenCalled();
      expect(mockRenderSalesKitPdf).toHaveBeenCalledWith(kit, {
        media: {
          lifestyleImageSrc: imgBuffer,
          videoCoverSrc: imgBuffer,
          videoLinkUrl: `https://app.example.com/api/public/kits/${SHARE_TOKEN}/video`,
        },
      });
    });
  });

  describe("POST /api/auth/anonymous (BE-41)", () => {
    it("returns 200 with userId and isAnonymous when session is established", async () => {
      mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
      mockSignInAnonymously.mockResolvedValue({
        data: { user: { id: "anon-user-1", is_anonymous: true } },
        error: null,
      });

      const { POST } = await import("@/app/api/auth/anonymous/route");
      const res = await POST();

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        userId: "anon-user-1",
        isAnonymous: true,
      });
    });

    it("returns 503 when anonymous sign-ins are disabled", async () => {
      mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
      mockSignInAnonymously.mockResolvedValue({
        data: { user: null },
        error: { message: "Anonymous sign-ins are disabled" },
      });

      const { POST } = await import("@/app/api/auth/anonymous/route");
      const res = await POST();

      expect(res.status).toBe(503);
    });
  });

  describe("GET /api/public/kits/[token] (BE-42, BE-52)", () => {
    const SHARE_TOKEN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

    it("returns 400 for invalid share token", async () => {
      const { GET } = await import("@/app/api/public/kits/[token]/route");
      const res = await GET(
        new Request("http://localhost/api/public/kits/bad-token"),
        { params: Promise.resolve({ token: "bad-token" }) },
      );
      expect(res.status).toBe(400);
    });

    it("returns 404 when share token is not found", async () => {
      mockGetSalesKitByShareToken.mockResolvedValue(null);
      const { GET } = await import("@/app/api/public/kits/[token]/route");
      const res = await GET(
        new Request(`http://localhost/api/public/kits/${SHARE_TOKEN}`),
        { params: Promise.resolve({ token: SHARE_TOKEN }) },
      );
      expect(res.status).toBe(404);
    });

    it("returns sanitized public kit without user_id or file_path, with fresh signed URLs and Cache-Control", async () => {
      const kit = makeKit({
        share_token: SHARE_TOKEN,
        file_path: "secret/path.pdf",
        payload: {
          stage: "ready",
          media: {
            lifestyleImagePath: "u1/k1/lifestyle.png",
            videoPath: "u1/k1/showcase.mp4",
            status: "ready",
          },
        },
      });
      mockGetSalesKitByShareToken.mockResolvedValue(kit);
      mockCreateSignedMediaUrls.mockResolvedValue({
        lifestyleImagePath: "u1/k1/lifestyle.png",
        videoPath: "u1/k1/showcase.mp4",
        lifestyleImageUrl: "https://signed.example.com/lifestyle.png",
        videoUrl: "https://signed.example.com/showcase.mp4",
        status: "ready",
      });

      const { GET } = await import("@/app/api/public/kits/[token]/route");
      const res = await GET(
        new Request(`http://localhost/api/public/kits/${SHARE_TOKEN}`),
        { params: Promise.resolve({ token: SHARE_TOKEN }) },
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
      const json = await res.json();
      expect(json.user_id).toBeUndefined();
      expect(json.file_path).toBeUndefined();
      expect(json.share_token).toBe(SHARE_TOKEN);
      expect(json.payload.media.lifestyleImageUrl).toBe(
        "https://signed.example.com/lifestyle.png",
      );
      expect(json.payload.media.videoUrl).toBe(
        "https://signed.example.com/showcase.mp4",
      );
    });
  });

  describe("GET /api/public/kits/[token]/video", () => {
    const SHARE_TOKEN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

    it("returns 400 for invalid share token", async () => {
      const { GET } = await import(
        "@/app/api/public/kits/[token]/video/route"
      );
      const res = await GET(
        new Request("http://localhost/api/public/kits/bad-token/video"),
        { params: Promise.resolve({ token: "bad-token" }) },
      );
      expect(res.status).toBe(400);
    });

    it("returns 404 when share token is not found", async () => {
      mockGetSalesKitByShareToken.mockResolvedValue(null);
      const { GET } = await import(
        "@/app/api/public/kits/[token]/video/route"
      );
      const res = await GET(
        new Request(`http://localhost/api/public/kits/${SHARE_TOKEN}/video`),
        { params: Promise.resolve({ token: SHARE_TOKEN }) },
      );
      expect(res.status).toBe(404);
    });

    it("returns 404 when kit has no videoPath", async () => {
      mockGetSalesKitByShareToken.mockResolvedValue(
        makeKit({
          share_token: SHARE_TOKEN,
          payload: {
            stage: "ready",
            media: { status: "ready" },
          },
        }),
      );
      const { GET } = await import(
        "@/app/api/public/kits/[token]/video/route"
      );
      const res = await GET(
        new Request(`http://localhost/api/public/kits/${SHARE_TOKEN}/video`),
        { params: Promise.resolve({ token: SHARE_TOKEN }) },
      );
      expect(res.status).toBe(404);
      expect(mockCreateSignedMediaUrls).not.toHaveBeenCalled();
    });

    it("returns 302 redirect to fresh signed video URL with private, no-store cache control", async () => {
      const media = {
        videoPath: "u1/k1/showcase.mp4",
        status: "ready" as const,
      };
      mockGetSalesKitByShareToken.mockResolvedValue(
        makeKit({
          share_token: SHARE_TOKEN,
          payload: { stage: "ready", media },
        }),
      );
      mockCreateSignedMediaUrls.mockResolvedValue({
        ...media,
        videoUrl: "https://signed.example.com/fresh-showcase.mp4?token=abc",
      });

      const { GET } = await import(
        "@/app/api/public/kits/[token]/video/route"
      );
      const res = await GET(
        new Request(`http://localhost/api/public/kits/${SHARE_TOKEN}/video`),
        { params: Promise.resolve({ token: SHARE_TOKEN }) },
      );

      expect(res.status).toBe(302);
      expect(res.headers.get("Location")).toBe(
        "https://signed.example.com/fresh-showcase.mp4?token=abc",
      );
      expect(res.headers.get("Cache-Control")).toBe("private, no-store");
      expect(mockCreateSignedMediaUrls).toHaveBeenCalledWith(
        expect.objectContaining({ videoPath: "u1/k1/showcase.mp4" }),
        mockAdminClient,
      );
    });
  });
});
