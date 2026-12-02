import { createElement } from "react";
import { renderToBuffer } from "@react-pdf/renderer";
import { SalesKitDocument } from "@/lib/pdf/sales-kit-document";
import type { SalesKit } from "@/types/sales-kit";

/**
 * Renders a SalesKit record into a PDF Buffer using @react-pdf/renderer.
 */
export async function renderSalesKitPdf(kit: SalesKit): Promise<Buffer> {
  return renderToBuffer(createElement(SalesKitDocument, { kit }));
}
