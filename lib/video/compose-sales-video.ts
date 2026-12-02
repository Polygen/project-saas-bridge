/**
 * bakbence — Backend için Tip Güvenli Satış Videosu Compositor Sarmalayıcısı
 * Fal.ai ham video üretimi bittiğinde tek satırda çağrılır:
 *   const { outputPath } = await composeSalesVideo({ rawVideoPath, outputPath, product, features });
 */

export interface SalesVideoProductMeta {
  name: string;
  brand: string;
  variantLock: string;
  priceLabel?: string;
}

export interface SalesVideoFeatureItem {
  title: string;
  summary: string;
}

export interface ComposeSalesVideoOptions {
  rawVideoPath: string;
  outputPath: string;
  product: SalesVideoProductMeta;
  features: SalesVideoFeatureItem[];
}

export interface ComposeSalesVideoResult {
  outputPath: string;
  bytes: number;
  elapsedMs: number;
}

export async function composeSalesVideo(
  options: ComposeSalesVideoOptions
): Promise<ComposeSalesVideoResult> {
  const mod = await import("../../scripts/compose-sales-video.mjs");
  const fn = mod.composeSalesVideo as unknown as (
    opts: ComposeSalesVideoOptions
  ) => Promise<ComposeSalesVideoResult>;
  return await fn(options);
}
