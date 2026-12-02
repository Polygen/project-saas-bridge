import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import QRCode from "qrcode";
import {
  parseSalesKitPayload,
  type ResolvedPdfMedia,
  SalesKitDocument,
} from "@/lib/pdf/sales-kit-document";
import type { SalesKit } from "@/types/sales-kit";

export type { ResolvedPdfMedia };

export interface RenderSalesKitPdfOptions {
  media?: ResolvedPdfMedia;
}

/**
 * Renders a SalesKit record into a PDF Buffer using @react-pdf/renderer,
 * generating a QR code data URL for the permanent video link when available.
 */
export async function renderSalesKitPdf(
  kit: SalesKit,
  options?: RenderSalesKitPdfOptions,
): Promise<Buffer> {
  const payload = parseSalesKitPayload(kit.payload ?? {});
  const videoLinkUrl =
    options?.media?.videoLinkUrl ?? payload.media?.videoUrl ?? undefined;

  let videoQrDataUrl = options?.media?.videoQrDataUrl ?? null;
  if (!videoQrDataUrl && videoLinkUrl) {
    try {
      videoQrDataUrl = await QRCode.toDataURL(videoLinkUrl, {
        width: 160,
        margin: 1,
      });
    } catch {
      videoQrDataUrl = null;
    }
  }

  const resolvedMedia: ResolvedPdfMedia | undefined =
    options?.media || videoQrDataUrl
      ? {
          ...options?.media,
          videoLinkUrl,
          videoQrDataUrl,
        }
      : undefined;

  return renderToBuffer(
    createElement(SalesKitDocument, {
      kit,
      resolvedMedia,
    }),
  );
}
