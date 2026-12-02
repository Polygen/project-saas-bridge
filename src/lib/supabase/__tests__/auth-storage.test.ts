import { describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { ensureSessionUser, type AuthSupabaseClient } from "@/lib/supabase/auth";
import {
  createSignedMediaUrls,
  downloadStorageFile,
  SALES_KITS_BUCKET,
  type StorageSupabaseClient,
} from "@/lib/supabase/storage";
import type { MediaAssets } from "@/types/sales-kit";

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
    created_at: "2026-12-02T10:00:00.000Z",
    is_anonymous: false,
    ...overrides,
  } as User;
}

describe("ensureSessionUser (BE-41)", () => {
  it("returns existing non-anonymous user without calling signInAnonymously", async () => {
    const user = makeUser({ is_anonymous: false });
    const getUser = vi.fn().mockResolvedValue({ data: { user }, error: null });
    const signInAnonymously = vi.fn();
    const supabase: AuthSupabaseClient = {
      auth: { getUser, signInAnonymously },
    };

    const result = await ensureSessionUser(supabase);

    expect(result).toEqual({ user, isAnonymous: false });
    expect(signInAnonymously).not.toHaveBeenCalled();
  });

  it("returns existing anonymous user with isAnonymous=true", async () => {
    const user = makeUser({ is_anonymous: true });
    const getUser = vi.fn().mockResolvedValue({ data: { user }, error: null });
    const signInAnonymously = vi.fn();
    const supabase: AuthSupabaseClient = {
      auth: { getUser, signInAnonymously },
    };

    const result = await ensureSessionUser(supabase);

    expect(result).toEqual({ user, isAnonymous: true });
    expect(signInAnonymously).not.toHaveBeenCalled();
  });

  it("signs in anonymously when getUser returns null user", async () => {
    const anonUser = makeUser({ is_anonymous: true });
    const getUser = vi.fn().mockResolvedValue({
      data: { user: null },
      error: { message: "Auth session missing" },
    });
    const signInAnonymously = vi.fn().mockResolvedValue({
      data: { user: anonUser },
      error: null,
    });
    const supabase: AuthSupabaseClient = {
      auth: { getUser, signInAnonymously },
    };

    const result = await ensureSessionUser(supabase);

    expect(signInAnonymously).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ user: anonUser, isAnonymous: true });
  });

  it("throws a clear error when anonymous sign-in fails or is disabled", async () => {
    const getUser = vi
      .fn()
      .mockResolvedValue({ data: { user: null }, error: null });
    const signInAnonymously = vi.fn().mockResolvedValue({
      data: { user: null },
      error: { message: "Anonymous sign-ins are disabled" },
    });
    const supabase: AuthSupabaseClient = {
      auth: { getUser, signInAnonymously },
    };

    await expect(ensureSessionUser(supabase)).rejects.toThrow(
      "Anonymous sign-ins are disabled",
    );
  });
});

describe("storage helpers (BE-52)", () => {
  describe("createSignedMediaUrls", () => {
    it("creates signed URLs for lifestyleImagePath, videoPosterPath, and videoPath", async () => {
      const createSignedUrl = vi.fn(async (path: string) => ({
        data: { signedUrl: `https://signed.example.com/${path}` },
        error: null,
      }));
      const from = vi.fn(() => ({
        createSignedUrl,
        download: vi.fn(),
      }));
      const supabase: StorageSupabaseClient = { storage: { from } };

      const media: MediaAssets = {
        status: "ready",
        lifestyleImagePath: "user-1/kit-1/lifestyle.png",
        videoPosterPath: "user-1/kit-1/poster.png",
        videoPath: "user-1/kit-1/video.mp4",
      };

      const result = await createSignedMediaUrls(media, supabase, 1800);

      expect(from).toHaveBeenCalledWith(SALES_KITS_BUCKET);
      expect(createSignedUrl).toHaveBeenCalledWith(
        "user-1/kit-1/lifestyle.png",
        1800,
      );
      expect(createSignedUrl).toHaveBeenCalledWith(
        "user-1/kit-1/poster.png",
        1800,
      );
      expect(createSignedUrl).toHaveBeenCalledWith(
        "user-1/kit-1/video.mp4",
        1800,
      );
      expect(result.lifestyleImageUrl).toBe(
        "https://signed.example.com/user-1/kit-1/lifestyle.png",
      );
      expect(result.videoPosterUrl).toBe(
        "https://signed.example.com/user-1/kit-1/poster.png",
      );
      expect(result.videoUrl).toBe(
        "https://signed.example.com/user-1/kit-1/video.mp4",
      );
    });

    it("falls back videoPosterUrl to signed lifestyleImagePath when videoPosterPath is absent", async () => {
      const createSignedUrl = vi.fn(async (path: string) => ({
        data: { signedUrl: `https://signed.example.com/${path}` },
        error: null,
      }));
      const supabase: StorageSupabaseClient = {
        storage: {
          from: () => ({ createSignedUrl, download: vi.fn() }),
        },
      };

      const media: MediaAssets = {
        status: "ready",
        lifestyleImagePath: "user-1/kit-1/lifestyle.png",
        videoPath: "user-1/kit-1/video.mp4",
      };

      const result = await createSignedMediaUrls(media, supabase);

      expect(createSignedUrl).toHaveBeenCalledTimes(2);
      expect(result.lifestyleImageUrl).toBe(
        "https://signed.example.com/user-1/kit-1/lifestyle.png",
      );
      expect(result.videoPosterUrl).toBe(
        "https://signed.example.com/user-1/kit-1/lifestyle.png",
      );
      expect(result.videoUrl).toBe(
        "https://signed.example.com/user-1/kit-1/video.mp4",
      );
    });

    it("degrades gracefully when one signing call fails", async () => {
      const createSignedUrl = vi.fn(async (path: string) => {
        if (path.endsWith("video.mp4")) {
          return { data: null, error: { message: "Object not found" } };
        }
        return {
          data: { signedUrl: `https://signed.example.com/${path}` },
          error: null,
        };
      });
      const supabase: StorageSupabaseClient = {
        storage: {
          from: () => ({ createSignedUrl, download: vi.fn() }),
        },
      };

      const media: MediaAssets = {
        status: "ready",
        lifestyleImagePath: "user-1/kit-1/lifestyle.png",
        videoPath: "user-1/kit-1/video.mp4",
        videoUrl: null,
      };

      const result = await createSignedMediaUrls(media, supabase);

      expect(result.lifestyleImageUrl).toBe(
        "https://signed.example.com/user-1/kit-1/lifestyle.png",
      );
      expect(result.videoPosterUrl).toBe(
        "https://signed.example.com/user-1/kit-1/lifestyle.png",
      );
      expect(result.videoUrl).toBeNull();
    });
  });

  describe("downloadStorageFile", () => {
    it("downloads a binary Buffer from the sales-kits bucket", async () => {
      const payload = new Uint8Array([1, 2, 3, 4]);
      const blob = new Blob([payload]);
      const download = vi.fn().mockResolvedValue({ data: blob, error: null });
      const from = vi.fn(() => ({
        createSignedUrl: vi.fn(),
        download,
      }));
      const supabase: StorageSupabaseClient = { storage: { from } };

      const result = await downloadStorageFile("user-1/kit-1/kit.pdf", supabase);

      expect(from).toHaveBeenCalledWith(SALES_KITS_BUCKET);
      expect(download).toHaveBeenCalledWith("user-1/kit-1/kit.pdf");
      expect(Buffer.isBuffer(result)).toBe(true);
      expect(Array.from(result ?? [])).toEqual([1, 2, 3, 4]);
    });

    it("returns null when file is missing or download errors", async () => {
      const download = vi.fn().mockResolvedValue({
        data: null,
        error: { message: "Not found" },
      });
      const supabase: StorageSupabaseClient = {
        storage: {
          from: () => ({ createSignedUrl: vi.fn(), download }),
        },
      };

      const result = await downloadStorageFile("missing/file.pdf", supabase);
      expect(result).toBeNull();
    });

    it("returns null for empty path without calling storage", async () => {
      const from = vi.fn();
      const supabase: StorageSupabaseClient = { storage: { from } };

      const result = await downloadStorageFile("   ", supabase);
      expect(result).toBeNull();
      expect(from).not.toHaveBeenCalled();
    });
  });
});
