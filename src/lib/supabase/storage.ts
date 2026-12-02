import { createAdminClient } from "@/lib/supabase/admin";
import type { MediaAssets } from "@/types/sales-kit";

export const SALES_KITS_BUCKET = "sales-kits";
const DEFAULT_SIGNED_URL_TTL_SECONDS = 3600;

export interface StorageBucketApi {
  createSignedUrl: (
    path: string,
    expiresIn: number,
  ) => Promise<{
    data: { signedUrl: string } | null;
    error: { message: string } | null;
  }>;
  download: (path: string) => Promise<{
    data: Blob | null;
    error: { message: string } | null;
  }>;
}

export interface StorageSupabaseClient {
  storage: {
    from: (bucket: string) => StorageBucketApi;
  };
}

async function signPathSafely(
  bucket: StorageBucketApi,
  path: string | null | undefined,
  expiresInSeconds: number,
): Promise<string | null> {
  if (!path) {
    return null;
  }

  try {
    const { data, error } = await bucket.createSignedUrl(path, expiresInSeconds);
    if (error || !data?.signedUrl) {
      return null;
    }
    return data.signedUrl;
  } catch {
    return null;
  }
}

/**
 * Generates short-lived signed URLs from the private `sales-kits` bucket for media assets.
 * Degrades gracefully if an individual signing call fails.
 */
export async function createSignedMediaUrls(
  media: MediaAssets,
  supabase?: StorageSupabaseClient,
  expiresInSeconds: number = DEFAULT_SIGNED_URL_TTL_SECONDS,
): Promise<MediaAssets> {
  const client = supabase ?? (createAdminClient() as unknown as StorageSupabaseClient);
  const bucket = client.storage.from(SALES_KITS_BUCKET);

  const posterPath = media.videoPosterPath ?? media.lifestyleImagePath;
  const shouldReuseLifestyleForPoster =
    Boolean(posterPath) && posterPath === media.lifestyleImagePath;

  const [signedLifestyleUrl, signedPosterUrl, signedVideoUrl] =
    await Promise.all([
      signPathSafely(bucket, media.lifestyleImagePath, expiresInSeconds),
      shouldReuseLifestyleForPoster
        ? Promise.resolve(null)
        : signPathSafely(bucket, posterPath, expiresInSeconds),
      signPathSafely(bucket, media.videoPath, expiresInSeconds),
    ]);

  const lifestyleImageUrl =
    signedLifestyleUrl ?? media.lifestyleImageUrl ?? null;

  const videoPosterUrl = shouldReuseLifestyleForPoster
    ? signedLifestyleUrl ?? media.videoPosterUrl ?? lifestyleImageUrl
    : signedPosterUrl ?? media.videoPosterUrl ?? lifestyleImageUrl;

  const videoUrl = signedVideoUrl ?? media.videoUrl ?? null;

  return {
    ...media,
    lifestyleImageUrl,
    videoPosterUrl,
    videoUrl,
  };
}

/**
 * Downloads a binary file from the private `sales-kits` bucket as a Buffer.
 * Returns null if the path is empty, missing, or fails to download.
 */
export async function downloadStorageFile(
  path: string,
  supabase?: StorageSupabaseClient,
): Promise<Buffer | null> {
  if (!path.trim()) {
    return null;
  }

  try {
    const client =
      supabase ?? (createAdminClient() as unknown as StorageSupabaseClient);
    const { data, error } = await client.storage
      .from(SALES_KITS_BUCKET)
      .download(path);

    if (error || !data) {
      return null;
    }

    return Buffer.from(await data.arrayBuffer());
  } catch {
    return null;
  }
}
