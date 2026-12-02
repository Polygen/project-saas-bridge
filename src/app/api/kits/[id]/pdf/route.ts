import { NextResponse } from "next/server";
import { z } from "zod";
import { getSalesKitById } from "@/lib/db/sales-kits";
import { renderSalesKitPdf } from "@/lib/pdf/render";
import { createClient } from "@/lib/supabase/server";

const uuidSchema = z.string().uuid();

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    return NextResponse.json({ error: "Invalid kit ID" }, { status: 400 });
  }

  const kit = await getSalesKitById(parsedId.data, supabase);
  if (!kit) {
    return NextResponse.json({ error: "Sales kit not found" }, { status: 404 });
  }

  const pdfBuffer = await renderSalesKitPdf(kit);

  return new Response(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="sales-kit-${parsedId.data}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
