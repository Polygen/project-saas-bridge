import { isIP } from "node:net";

const ALLOWED_PROTOCOLS = new Set(["http:", "https:"]);

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "metadata",
  "metadata.google.internal",
  "metadata.goog",
]);

const BLOCKED_SUFFIXES = [
  ".localhost",
  ".local",
  ".internal",
  ".localdomain",
];

export class UrlGuardError extends Error {
  readonly code: string;

  constructor(message: string, code = "UNSAFE_URL") {
    super(message);
    this.name = "UrlGuardError";
    this.code = code;
  }
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;

  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;

  return false;
}

function extractMappedIpv4(ipv6: string): string | null {
  const dottedMatch = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ipv6);
  if (dottedMatch) {
    return dottedMatch[1];
  }

  const hexMatch = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ipv6);
  if (hexMatch) {
    const hi = Number.parseInt(hexMatch[1], 16);
    const lo = Number.parseInt(hexMatch[2], 16);
    return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
  }

  return null;
}

function expandIpv6(ip: string): number[] | null {
  const [head, tail] = ip.split("::");
  const headParts = head ? head.split(":") : [];
  const tailParts = tail !== undefined ? (tail ? tail.split(":") : []) : [];

  if (tail === undefined && headParts.length !== 8) {
    return null;
  }
  const missing = 8 - (headParts.length + tailParts.length);
  if (missing < 0) {
    return null;
  }

  const full =
    tail === undefined
      ? headParts
      : [...headParts, ...Array<string>(missing).fill("0"), ...tailParts];

  const groups = full.map((part) => Number.parseInt(part, 16));
  if (groups.length !== 8 || groups.some((n) => Number.isNaN(n) || n < 0 || n > 0xffff)) {
    return null;
  }
  return groups;
}

function isPrivateIpv6(rawIp: string): boolean {
  const normalized = rawIp.toLowerCase().split("%")[0];

  const mappedIpv4 = extractMappedIpv4(normalized);
  if (mappedIpv4) {
    return isPrivateIpv4(mappedIpv4);
  }

  const groups = expandIpv6(normalized);
  if (!groups) {
    return true;
  }

  const allZero = groups.every((g) => g === 0);
  if (allZero) return true;

  const isLoopback = groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1;
  if (isLoopback) return true;

  const first = groups[0];
  // fc00::/7 (unique local, includes fd00:ec2::254 metadata)
  if ((first & 0xfe00) === 0xfc00) return true;
  // fe80::/10 (link-local)
  if ((first & 0xffc0) === 0xfe80) return true;
  // ff00::/8 (multicast)
  if ((first & 0xff00) === 0xff00) return true;

  return false;
}

export function isPrivateIp(rawIp: string): boolean {
  const cleaned = rawIp.trim().replace(/^\[|\]$/g, "");
  const version = isIP(cleaned);
  if (version === 4) return isPrivateIpv4(cleaned);
  if (version === 6) return isPrivateIpv6(cleaned);
  return false;
}

export function assertSafeExternalUrl(rawUrl: string): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new UrlGuardError("URL must not be empty", "INVALID_URL");
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new UrlGuardError("Invalid URL format", "INVALID_URL");
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw new UrlGuardError(
      `Unsupported URL protocol: ${parsed.protocol}`,
      "INVALID_PROTOCOL",
    );
  }

  const rawHost = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const host = rawHost.replace(/\.+$/, "");

  if (!host) {
    throw new UrlGuardError("URL hostname is required", "INVALID_HOST");
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    throw new UrlGuardError(`Blocked host: ${host}`, "BLOCKED_HOST");
  }

  const ipVersion = isIP(host);
  if (ipVersion !== 0 && isPrivateIp(host)) {
    throw new UrlGuardError(`Blocked private or reserved IP: ${host}`, "BLOCKED_IP");
  }

  return parsed;
}

export function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    assertSafeExternalUrl(rawUrl);
    return true;
  } catch {
    return false;
  }
}
