import { assertSafeExternalUrl } from "@/lib/security/url-guard";

const DEFAULT_BASE_URL = "https://api.scrape.do/";
const DEFAULT_TIMEOUT_MS = 30_000;

export type ScrapeDoErrorCode =
  | "MISSING_API_KEY"
  | "HTTP_ERROR"
  | "TIMEOUT"
  | "NETWORK_ERROR";

export class ScrapeDoError extends Error {
  readonly code: ScrapeDoErrorCode;
  readonly status?: number;
  readonly url?: string;

  constructor(
    message: string,
    code: ScrapeDoErrorCode,
    options?: { status?: number; url?: string; cause?: unknown },
  ) {
    super(message, { cause: options?.cause });
    this.name = "ScrapeDoError";
    this.code = code;
    this.status = options?.status;
    this.url = options?.url;
  }
}

export interface ScrapeDoClientOptions {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

export interface ScrapePageOptions {
  render?: boolean;
  superProxy?: boolean;
  geoCode?: string;
  timeoutMs?: number;
}

export interface ScrapeResult {
  url: string;
  html: string;
  status: number;
}

export interface ScrapeDoClient {
  scrape(url: string, options?: ScrapePageOptions): Promise<ScrapeResult>;
}

const RETRYABLE_STATUSES = new Set([400, 403, 429, 502, 503]);

function redactSecret(text: string, secret: string): string {
  if (!secret) return text;
  return text.split(secret).join("[REDACTED]");
}

function isRetryableStatus(status?: number): boolean {
  if (status === undefined) return false;
  return RETRYABLE_STATUSES.has(status) || (status >= 520 && status <= 524);
}

function isRetryableError(err: unknown): boolean {
  if (!(err instanceof ScrapeDoError)) return false;
  if (err.code === "TIMEOUT") return true;
  return err.code === "HTTP_ERROR" && isRetryableStatus(err.status);
}

function buildAttemptOptions(options: ScrapePageOptions): ScrapePageOptions[] {
  const attempts: ScrapePageOptions[] = [{ ...options }];
  if (!options.superProxy) {
    attempts.push({ ...options, superProxy: true });
  }
  if (!options.render) {
    attempts.push({ ...options, superProxy: true, render: true });
  }
  return attempts;
}

async function executeScrapeAttempt(params: {
  baseUrl: string;
  apiKey: string;
  safeUrl: string;
  options: ScrapePageOptions;
  defaultTimeoutMs: number;
  fetchFn: typeof fetch;
}): Promise<ScrapeResult> {
  const { baseUrl, apiKey, safeUrl, options, defaultTimeoutMs, fetchFn } =
    params;

  const endpoint = new URL(baseUrl);
  endpoint.searchParams.set("token", apiKey);
  endpoint.searchParams.set("url", safeUrl);
  if (options.render) endpoint.searchParams.set("render", "true");
  if (options.superProxy) endpoint.searchParams.set("super", "true");
  if (options.geoCode) endpoint.searchParams.set("geoCode", options.geoCode);

  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(endpoint.toString(), {
      method: "GET",
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new ScrapeDoError(
        `Scrape.do request failed with HTTP ${response.status}`,
        "HTTP_ERROR",
        { status: response.status, url: safeUrl },
      );
    }

    const html = await response.text();
    return {
      url: safeUrl,
      html,
      status: response.status,
    };
  } catch (err) {
    if (err instanceof ScrapeDoError) {
      throw err;
    }
    if (err instanceof Error && err.name === "AbortError") {
      throw new ScrapeDoError(
        `Scrape.do request timed out after ${timeoutMs}ms`,
        "TIMEOUT",
        { url: safeUrl, cause: err },
      );
    }
    const rawMessage = err instanceof Error ? err.message : String(err);
    throw new ScrapeDoError(
      `Scrape.do network error: ${redactSecret(rawMessage, apiKey)}`,
      "NETWORK_ERROR",
      { url: safeUrl, cause: err },
    );
  } finally {
    clearTimeout(timer);
  }
}

export function createScrapeDoClient(
  clientOptions: ScrapeDoClientOptions = {},
): ScrapeDoClient {
  const baseUrl = clientOptions.baseUrl ?? DEFAULT_BASE_URL;
  const defaultTimeoutMs = clientOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const fetchFn = clientOptions.fetchFn ?? globalThis.fetch;

  return {
    async scrape(
      targetUrl: string,
      options: ScrapePageOptions = {},
    ): Promise<ScrapeResult> {
      const apiKey = (
        clientOptions.apiKey ?? process.env.SCRAPE_DO_API_KEY ?? ""
      ).trim();

      if (!apiKey) {
        throw new ScrapeDoError(
          "SCRAPE_DO_API_KEY is not configured",
          "MISSING_API_KEY",
          { url: targetUrl },
        );
      }

      const safeUrl = assertSafeExternalUrl(targetUrl).toString();
      const attempts = buildAttemptOptions(options);

      for (let i = 0; i < attempts.length; i += 1) {
        try {
          return await executeScrapeAttempt({
            baseUrl,
            apiKey,
            safeUrl,
            options: attempts[i],
            defaultTimeoutMs,
            fetchFn,
          });
        } catch (err) {
          const isLastAttempt = i === attempts.length - 1;
          if (isLastAttempt || !isRetryableError(err)) {
            throw err;
          }
        }
      }

      throw new ScrapeDoError("Scrape.do request failed", "NETWORK_ERROR", {
        url: safeUrl,
      });
    },
  };
}

export async function scrapePage(
  url: string,
  options: ScrapePageOptions & ScrapeDoClientOptions = {},
): Promise<ScrapeResult> {
  const { apiKey, baseUrl, fetchFn, timeoutMs, ...pageOptions } = options;
  const client = createScrapeDoClient({
    apiKey,
    baseUrl,
    fetchFn,
    timeoutMs,
  });
  return client.scrape(url, pageOptions);
}
