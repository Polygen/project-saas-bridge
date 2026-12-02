import { NextRequest, NextResponse } from "next/server";
import { getKit } from "@/lib/store";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const kit = getKit(id);
  if (!kit) {
    return NextResponse.json(
      { error: "Satış kiti bulunamadı." },
      { status: 404 }
    );
  }
  return NextResponse.json(kit, {
    headers: { "Cache-Control": "no-store" },
  });
}
