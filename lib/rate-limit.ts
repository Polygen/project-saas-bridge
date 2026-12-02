import fs from "fs";
import path from "path";
import type { NextRequest } from "next/server";

export const DAILY_FREE_LIMIT = 2;
export const QUOTA_COOKIE_NAME = "bakbence_client_id";

const RATE_LIMIT_FILE = path.join(process.cwd(), ".data", "rate-limits.json");

interface RateLimitRecord {
  date: string; // YYYY-MM-DD
  count: number;
}

type RateLimitStore = Record<string, RateLimitRecord>;

function getTodayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function readStore(): RateLimitStore {
  try {
    if (fs.existsSync(RATE_LIMIT_FILE)) {
      return JSON.parse(fs.readFileSync(RATE_LIMIT_FILE, "utf-8")) as RateLimitStore;
    }
  } catch {
    // ignore corrupt file
  }
  return {};
}

function writeStore(store: RateLimitStore): void {
  try {
    const dir = path.dirname(RATE_LIMIT_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(RATE_LIMIT_FILE, JSON.stringify(store, null, 2), "utf-8");
  } catch (err) {
    console.error("[bakbence:rate-limit] Persist error:", err);
  }
}

export function isDemoBypass(request: NextRequest): boolean {
  const configuredKey = process.env.DEMO_BYPASS_KEY?.trim();
  if (!configuredKey) return false;

  const headerKey = request.headers.get("x-demo-bypass")?.trim();
  if (headerKey && headerKey === configuredKey) return true;

  const queryKey = request.nextUrl.searchParams.get("demo_key")?.trim();
  if (queryKey && queryKey === configuredKey) return true;

  const cookieBypass = request.cookies.get("bakbence_demo_bypass")?.value?.trim();
  if (cookieBypass && cookieBypass === configuredKey) return true;

  return false;
}

export function getClientIdentifiers(request: NextRequest): {
  ipKey: string;
  cookieKey: string | null;
} {
  const forwarded = request.headers.get("x-forwarded-for");
  const rawIp =
    forwarded?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "local";
  const cookieId = request.cookies.get(QUOTA_COOKIE_NAME)?.value?.trim() || null;

  return {
    ipKey: `ip:${rawIp}`,
    cookieKey: cookieId ? `cookie:${cookieId}` : null,
  };
}

export function getQuotaStatus(request: NextRequest): {
  used: number;
  limit: number;
  remaining: number;
  bypassed: boolean;
} {
  if (isDemoBypass(request)) {
    return {
      used: 0,
      limit: DAILY_FREE_LIMIT,
      remaining: DAILY_FREE_LIMIT,
      bypassed: true,
    };
  }

  const today = getTodayKey();
  const store = readStore();
  const { ipKey, cookieKey } = getClientIdentifiers(request);

  const ipUsed = store[ipKey]?.date === today ? store[ipKey].count : 0;
  const cookieUsed =
    cookieKey && store[cookieKey]?.date === today ? store[cookieKey].count : 0;
  const used = Math.max(ipUsed, cookieUsed);

  return {
    used,
    limit: DAILY_FREE_LIMIT,
    remaining: Math.max(0, DAILY_FREE_LIMIT - used),
    bypassed: false,
  };
}

export function consumeQuota(
  request: NextRequest,
  assignedCookieId?: string
): {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
  bypassed: boolean;
} {
  const status = getQuotaStatus(request);
  if (status.bypassed) {
    return { ...status, allowed: true };
  }

  if (status.remaining <= 0) {
    return { ...status, allowed: false };
  }

  const today = getTodayKey();
  const store = readStore();
  const { ipKey, cookieKey } = getClientIdentifiers(request);
  const nextCount = status.used + 1;

  store[ipKey] = { date: today, count: nextCount };
  const effectiveCookieKey =
    cookieKey || (assignedCookieId ? `cookie:${assignedCookieId}` : null);
  if (effectiveCookieKey) {
    store[effectiveCookieKey] = { date: today, count: nextCount };
  }

  writeStore(store);

  return {
    allowed: true,
    used: nextCount,
    limit: DAILY_FREE_LIMIT,
    remaining: Math.max(0, DAILY_FREE_LIMIT - nextCount),
    bypassed: false,
  };
}
