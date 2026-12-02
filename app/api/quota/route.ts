import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import {
  getQuotaStatus,
  isDemoBypass,
  QUOTA_COOKIE_NAME,
} from "@/lib/rate-limit";

export async function GET(request: NextRequest) {
  const quota = getQuotaStatus(request);
  const res = NextResponse.json(quota, {
    headers: { "Cache-Control": "no-store" },
  });

  if (!request.cookies.get(QUOTA_COOKIE_NAME)?.value) {
    res.cookies.set(QUOTA_COOKIE_NAME, crypto.randomBytes(12).toString("hex"), {
      httpOnly: true,
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 30,
      path: "/",
    });
  }

  const demoQuery = request.nextUrl.searchParams.get("demo_key")?.trim();
  if (demoQuery && isDemoBypass(request)) {
    res.cookies.set("bakbence_demo_bypass", demoQuery, {
      httpOnly: true,
      sameSite: "lax",
      maxAge: 60 * 60 * 24,
      path: "/",
    });
  }

  return res;
}
