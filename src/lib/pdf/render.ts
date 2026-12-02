import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import {
  type ResolvedPdfMedia,
  SalesKitDocument,
} from "@/lib/pdf/sales-kit-document";
import type { SalesKit } from "@/types/sales-kit";

export type { ResolvedPdfMedia };

export interface RenderSalesKitPdfOptions {
  media?: ResolvedPdfMedia;
}

/**
 * Renders a SalesKit record into a PDF Buffer using @react-pdf/renderer.
 */
export async function renderSalesKitPdf(
  kit: SalesKit,
  options?: RenderSalesKitPdfOptions,
): Promise<Buffer> {
  return renderToBuffer(
    createElement(SalesKitDocument, {
      kit,
      resolvedMedia: options?.media,
    }),
  );
}
