import { createHmac } from "node:crypto";
import type { z } from "zod";

const DEFAULT_BASE_URL = "https://api.wiro.ai";
const DEFAULT_MODEL = "google/gemini-3-flash";
const DEFAULT_TIMEOUT_MS = 60_000;
const DEFAULT_POLL_INTERVAL_MS = 1_000;
const MAX_POLL_ATTEMPTS = 120;
const DEFAULT_MAX_CONCURRENCY = 3;
const CONCURRENCY_RETRY_DELAYS_MS = [1200, 2500, 5000] as const;
const CONCURRENCY_RETRY_JITTER_MS = 250;

const TERMINAL_ERROR_STATUSES = new Set([
  "task_error",
  "task_cancel",
  "task_failed",
]);

const WORKFLOW_ERROR_STATUSES = new Set([
  "failed",
  "error",
  "aborted",
  "cancelled",
  "canceled",
]);

export const WIRO_WORKFLOWS = {
  acquisition:
    process.env.WIRO_ACQUISITION_WORKFLOW?.trim() ||
    "acquisition-intelligence-workflow-h9bsK",
  sales:
    process.env.WIRO_SALES_WORKFLOW?.trim() ||
    "sales-intelligence-workflow-2y57Y",
  creative:
    process.env.WIRO_CREATIVE_WORKFLOW?.trim() ||
    "creative-intelligence-workflow-WQG17",
  creativeQc:
    process.env.WIRO_CREATIVE_QC_WORKFLOW?.trim() ||
    "creative-quality-check-workflow-205RU",
} as const;

export type WiroErrorCode =
  | "MISSING_CREDENTIALS"
  | "HTTP_ERROR"
  | "TIMEOUT"
  | "NETWORK_ERROR"
  | "TASK_FAILED"
  | "INVALID_JSON"
  | "SCHEMA_VALIDATION_ERROR";

export class WiroError extends Error {
  readonly code: WiroErrorCode;
  readonly status?: number;

  constructor(
    message: string,
    code: WiroErrorCode,
    options?: { status?: number; cause?: unknown },
  ) {
    super(message, { cause: options?.cause });
    this.name = "WiroError";
    this.code = code;
    this.status = options?.status;
  }
}

export interface WiroClientOptions {
  apiKey?: string;
  apiSecret?: string;
  baseUrl?: string;
  model?: string;
  timeoutMs?: number;
  pollIntervalMs?: number;
  fetchFn?: typeof fetch;
}

export type WiroThinkingLevel = "minimal" | "low" | "medium" | "high";

export interface WiroRunOptions {
  model?: string;
  systemPrompt?: string;
  thinkingLevel?: WiroThinkingLevel;
  temperature?: number;
  timeoutMs?: number;
  inputAll?: string[];
  signal?: AbortSignal;
  extraParams?: Record<string, unknown>;
}

export type WiroGenerateOptions = WiroRunOptions;

export interface WiroWorkflowOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface WiroClient {
  generateText(prompt: string, options?: WiroRunOptions): Promise<string>;
  generateJson<T>(
    prompt: string,
    schema: z.ZodType<T>,
    options?: WiroRunOptions,
  ): Promise<T>;
  runWorkflow?(
    slug: string,
    inputs: Record<string, unknown>,
    options?: WiroWorkflowOptions,
  ): Promise<Record<string, unknown>>;
}

interface WiroRunResponse {
  result?: boolean;
  taskid?: string;
  socketaccesstoken?: string;
  output?: unknown;
  text?: unknown;
  errors?: unknown[];
}

interface WiroTaskItem {
  id?: string;
  status?: string;
  pexit?: string | number;
  debugoutput?: string;
  debugerror?: string;
  outputs?: Array<Record<string, unknown> | string>;
}

interface WiroTaskDetailResponse {
  result?: boolean;
  tasklist?: WiroTaskItem[];
  errors?: unknown[];
}

interface WiroWorkflowRunResponse {
  result?: boolean;
  workflowtoken?: string;
  errors?: unknown[];
}

interface WiroWorkflowRunNode {
  nodeId?: string;
  status?: string;
  error?: string | null;
  outputs?: unknown;
}

interface WiroWorkflowRunDetailResponse {
  result?: boolean;
  errors?: unknown[];
  workflowrun?: {
    status?: string;
    outcome?: string;
    failedNodeCount?: number;
    abortedNodeCount?: number;
    cancelledNodeCount?: number;
    contents?: {
      output?: Record<string, string>;
      nodes?: {
        output?: {
          fields?: Record<string, string>;
        };
      };
    };
  };
  workflowrunnodes?: WiroWorkflowRunNode[];
}

export function createWiroAuthHeaders(
  apiKey: string,
  apiSecret: string,
  nonce: string = String(Math.floor(Date.now() / 1000)),
): Record<string, string> {
  const signature = createHmac("sha256", apiKey)
    .update(`${apiSecret}${nonce}`)
    .digest("hex");

  return {
    "Content-Type": "application/json",
    "x-api-key": apiKey,
    "x-nonce": nonce,
    "x-signature": signature,
  };
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(
      new WiroError("Wiro API request aborted", "TIMEOUT", {
        cause: signal.reason,
      }),
    );
  }
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(
        new WiroError("Wiro API request aborted", "TIMEOUT", {
          cause: signal?.reason,
        }),
      );
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

interface SemaphoreWaiter {
  wake: () => void;
}

let activeWiroRuns = 0;
const wiroRunQueue: SemaphoreWaiter[] = [];

function getMaxWiroConcurrency(): number {
  const raw = process.env.WIRO_MAX_CONCURRENCY;
  if (!raw) return DEFAULT_MAX_CONCURRENCY;
  const parsed = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : DEFAULT_MAX_CONCURRENCY;
}

function acquireWiroSlot(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(
      new WiroError("Wiro API request aborted", "TIMEOUT", {
        cause: signal.reason,
      }),
    );
  }
  if (activeWiroRuns < getMaxWiroConcurrency()) {
    activeWiroRuns++;
    return Promise.resolve();
  }
  return new Promise<void>((resolve, reject) => {
    const waiter: SemaphoreWaiter = {
      wake: () => {
        signal?.removeEventListener("abort", onAbort);
        activeWiroRuns++;
        resolve();
      },
    };
    const onAbort = () => {
      const idx = wiroRunQueue.indexOf(waiter);
      if (idx !== -1) {
        wiroRunQueue.splice(idx, 1);
      }
      reject(
        new WiroError("Wiro API request aborted", "TIMEOUT", {
          cause: signal?.reason,
        }),
      );
    };
    wiroRunQueue.push(waiter);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function releaseWiroSlot(): void {
  activeWiroRuns = Math.max(0, activeWiroRuns - 1);
  while (
    wiroRunQueue.length > 0 &&
    activeWiroRuns < getMaxWiroConcurrency()
  ) {
    const next = wiroRunQueue.shift();
    next?.wake();
  }
}

async function withWiroSlot<T>(
  signal: AbortSignal | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  await acquireWiroSlot(signal);
  try {
    return await fn();
  } finally {
    releaseWiroSlot();
  }
}

function isWiroConcurrencyLimitError(errors: unknown): boolean {
  if (!errors) return false;
  if (typeof errors === "string") {
    return /concurrent task limit/i.test(errors);
  }
  if (!Array.isArray(errors)) {
    if (typeof errors === "object") {
      const rec = errors as Record<string, unknown>;
      if (rec.code === 96 || rec.code === "96") return true;
      if (
        typeof rec.message === "string" &&
        /concurrent task limit/i.test(rec.message)
      ) {
        return true;
      }
    }
    return false;
  }
  return errors.some((entry) => isWiroConcurrencyLimitError(entry));
}

async function postWiroRunWithRetry<
  T extends { result?: boolean; errors?: unknown[] },
>(
  fetchFn: typeof fetch,
  url: string,
  apiKey: string,
  apiSecret: string,
  body: string,
  timeoutMs: number,
  deadline: number,
  signal?: AbortSignal,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new WiroError(
        `Wiro API request timed out after ${timeoutMs}ms`,
        "TIMEOUT",
      );
    }

    const data = await fetchJsonWithTimeout<T>(
      fetchFn,
      url,
      {
        method: "POST",
        headers: createWiroAuthHeaders(apiKey, apiSecret),
        body,
      },
      remainingMs,
      signal,
    );

    if (
      data.result === false &&
      isWiroConcurrencyLimitError(data.errors) &&
      attempt < CONCURRENCY_RETRY_DELAYS_MS.length
    ) {
      const baseDelay = CONCURRENCY_RETRY_DELAYS_MS[attempt];
      const jitter = Math.floor(Math.random() * CONCURRENCY_RETRY_JITTER_MS);
      const delayMs = baseDelay + jitter;
      const msLeft = deadline - Date.now();
      if (msLeft <= 0) {
        throw new WiroError(
          `Wiro API request timed out after ${timeoutMs}ms`,
          "TIMEOUT",
        );
      }
      await sleep(Math.min(delayMs, msLeft), signal);
      continue;
    }

    return data;
  }
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

function tryParseJsonString(raw: string): unknown {
  const cleaned = stripJsonCodeFence(raw);
  if (!cleaned.startsWith("{") && !cleaned.startsWith("[")) {
    return cleaned;
  }
  try {
    return JSON.parse(cleaned);
  } catch {
    return cleaned;
  }
}

function unwrapWorkflowNodeValue(raw: unknown): unknown {
  if (typeof raw === "string") {
    return tryParseJsonString(raw);
  }

  if (Array.isArray(raw)) {
    if (raw.length === 0) return raw;
    const first = raw[0];
    if (typeof first === "string") {
      return tryParseJsonString(first);
    }
    if (first && typeof first === "object") {
      const record = first as Record<string, unknown>;
      const content = record.content;
      if (content && typeof content === "object") {
        const contentObj = content as Record<string, unknown>;
        if (
          Array.isArray(contentObj.answer) &&
          typeof contentObj.answer[0] === "string"
        ) {
          return tryParseJsonString(contentObj.answer[0]);
        }
        if (typeof contentObj.raw === "string") {
          return tryParseJsonString(contentObj.raw);
        }
        if (Array.isArray(contentObj.segments)) {
          const answerSeg = contentObj.segments.find(
            (s): s is Record<string, unknown> =>
              Boolean(s && typeof s === "object" && "text" in s),
          );
          if (answerSeg && typeof answerSeg.text === "string") {
            return tryParseJsonString(answerSeg.text);
          }
        }
      }
      for (const key of ["text", "content", "message", "output", "result"]) {
        if (typeof record[key] === "string") {
          return tryParseJsonString(record[key] as string);
        }
      }
    }
    return raw;
  }

  if (raw && typeof raw === "object") {
    const record = raw as Record<string, unknown>;
    if ("result" in record) {
      return unwrapWorkflowNodeValue(record.result);
    }
    for (const key of ["text", "content", "message", "output"]) {
      if (typeof record[key] === "string") {
        return tryParseJsonString(record[key] as string);
      }
    }
  }

  return raw;
}

function extractWorkflowOutputs(
  detail: WiroWorkflowRunDetailResponse,
): Record<string, unknown> {
  const nodesById = new Map<string, WiroWorkflowRunNode>();
  for (const node of detail.workflowrunnodes ?? []) {
    if (node.nodeId) {
      nodesById.set(node.nodeId, node);
    }
  }

  const outputMap =
    detail.workflowrun?.contents?.output ??
    detail.workflowrun?.contents?.nodes?.output?.fields ??
    {};

  const entries = Object.entries(outputMap);
  if (entries.length === 0) {
    const fallback: Record<string, unknown> = {};
    for (const [nodeId, node] of nodesById) {
      if (node.outputs !== undefined) {
        fallback[nodeId] = unwrapWorkflowNodeValue(node.outputs);
      }
    }
    return fallback;
  }

  const resolved: Record<string, unknown> = {};
  for (const [key, ref] of entries) {
    const match = /^\$([^.]+)\.(.+)$/.exec(String(ref).trim());
    if (!match) {
      resolved[key] = ref;
      continue;
    }
    const [, nodeId, fieldPath] = match;
    const node = nodesById.get(nodeId);
    if (!node) continue;

    let rawVal: unknown = node.outputs;
    if (
      fieldPath !== "outputs" &&
      node.outputs &&
      typeof node.outputs === "object" &&
      !Array.isArray(node.outputs)
    ) {
      rawVal = (node.outputs as Record<string, unknown>)[fieldPath];
    }
    resolved[key] = unwrapWorkflowNodeValue(rawVal);
  }

  return resolved;
}

function extractTextFromTask(task: WiroTaskItem): string {
  if (typeof task.debugoutput === "string" && task.debugoutput.trim()) {
    return task.debugoutput.trim();
  }

  if (Array.isArray(task.outputs)) {
    for (const item of task.outputs) {
      if (typeof item === "string" && item.trim()) {
        return item.trim();
      }
      if (item && typeof item === "object") {
        for (const key of ["text", "content", "message", "output"]) {
          const val = item[key];
          if (typeof val === "string" && val.trim()) {
            return val.trim();
          }
        }
      }
    }
  }

  return "";
}

async function fetchJsonWithTimeout<T>(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<T> {
  if (externalSignal?.aborted) {
    throw new WiroError("Wiro API request aborted", "TIMEOUT", {
      cause: externalSignal.reason,
    });
  }

  const controller = new AbortController();
  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  externalSignal?.addEventListener("abort", onExternalAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(url, {
      ...init,
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new WiroError(
        `Wiro API request failed with HTTP ${response.status}`,
        "HTTP_ERROR",
        { status: response.status },
      );
    }

    try {
      return (await response.json()) as T;
    } catch (err) {
      throw new WiroError("Wiro API returned invalid JSON", "INVALID_JSON", {
        cause: err,
      });
    }
  } catch (err) {
    if (err instanceof WiroError) throw err;
    if (err instanceof Error && err.name === "AbortError") {
      throw new WiroError(
        `Wiro API request timed out after ${timeoutMs}ms`,
        "TIMEOUT",
        { cause: err },
      );
    }
    throw new WiroError(
      `Wiro API network error: ${err instanceof Error ? err.message : String(err)}`,
      "NETWORK_ERROR",
      { cause: err },
    );
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

export function createWiroClient(
  clientOptions: WiroClientOptions = {},
): Required<WiroClient> {
  const baseUrl = (clientOptions.baseUrl ?? DEFAULT_BASE_URL).replace(
    /\/+$/,
    "",
  );
  const defaultModel =
    clientOptions.model ??
    (process.env.WIRO_MODEL?.trim() ||
      process.env.WIRO_LLM_MODEL?.trim() ||
      DEFAULT_MODEL);
  const defaultTimeoutMs = clientOptions.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const pollIntervalMs =
    clientOptions.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const fetchFn = clientOptions.fetchFn ?? globalThis.fetch;

  function resolveCredentials(): { apiKey: string; apiSecret: string } {
    const apiKey = (
      clientOptions.apiKey ?? process.env.WIRO_API_KEY ?? ""
    ).trim();
    const apiSecret = (
      clientOptions.apiSecret ?? process.env.WIRO_API_SECRET ?? ""
    ).trim();

    if (!apiKey || !apiSecret) {
      throw new WiroError(
        "WIRO_API_KEY and WIRO_API_SECRET must be configured",
        "MISSING_CREDENTIALS",
      );
    }

    return { apiKey, apiSecret };
  }

  async function generateText(
    prompt: string,
    options: WiroRunOptions = {},
  ): Promise<string> {
    const { apiKey, apiSecret } = resolveCredentials();
    const model = options.model ?? defaultModel;
    const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;

    const isGeminiModel = model.startsWith("google/gemini");
    const effectivePrompt =
      options.systemPrompt && !isGeminiModel
        ? `${options.systemPrompt}\n\n${prompt}`
        : prompt;

    const payload: Record<string, unknown> = {
      prompt: effectivePrompt,
      thinkingLevel: options.thinkingLevel ?? "minimal",
      temperature: options.temperature ?? 0.2,
      ...(options.systemPrompt
        ? { systemInstructions: options.systemPrompt }
        : {}),
      ...(options.inputAll && options.inputAll.length > 0
        ? { inputAll: options.inputAll }
        : {}),
      ...(options.extraParams ?? {}),
    };

    const runUrl = `${baseUrl}/v1/Run/${model}`;

    return withWiroSlot(options.signal, async () => {
      const deadline = Date.now() + timeoutMs;
      const runData = await postWiroRunWithRetry<WiroRunResponse>(
        fetchFn,
        runUrl,
        apiKey,
        apiSecret,
        JSON.stringify(payload),
        timeoutMs,
        deadline,
        options.signal,
      );

      if (runData.result === false) {
        throw new WiroError(
          `Wiro run rejected: ${JSON.stringify(runData.errors ?? [])}`,
          "TASK_FAILED",
        );
      }

      if (typeof runData.output === "string") {
        return runData.output.trim();
      }
      if (typeof runData.text === "string") {
        return runData.text.trim();
      }

      const taskToken = runData.socketaccesstoken;
      if (!taskToken) {
        throw new WiroError(
          "Wiro run response did not include output or socketaccesstoken",
          "TASK_FAILED",
        );
      }

      const detailUrl = `${baseUrl}/v1/Task/Detail`;
      for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt++) {
        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0) {
          throw new WiroError(
            `Wiro task timed out after ${timeoutMs}ms`,
            "TIMEOUT",
          );
        }

        const detail = await fetchJsonWithTimeout<WiroTaskDetailResponse>(
          fetchFn,
          detailUrl,
          {
            method: "POST",
            headers: createWiroAuthHeaders(apiKey, apiSecret),
            body: JSON.stringify({ tasktoken: taskToken }),
          },
          remainingMs,
          options.signal,
        );

        const task = detail.tasklist?.[0];
        if (!task) {
          await sleep(pollIntervalMs, options.signal);
          continue;
        }

        const status = task.status ?? "";
        if (TERMINAL_ERROR_STATUSES.has(status)) {
          throw new WiroError(
            task.debugerror || `Wiro task failed with status ${status}`,
            "TASK_FAILED",
          );
        }

        if (status === "task_postprocess_end") {
          if (task.pexit !== undefined && String(task.pexit) !== "0") {
            throw new WiroError(
              task.debugerror ||
                `Wiro task exited with non-zero code ${task.pexit}`,
              "TASK_FAILED",
            );
          }
          return extractTextFromTask(task);
        }

        await sleep(pollIntervalMs, options.signal);
      }

      throw new WiroError(
        `Wiro task exceeded maximum poll attempts (${MAX_POLL_ATTEMPTS})`,
        "TIMEOUT",
      );
    });
  }

  async function runWorkflow(
    slug: string,
    inputs: Record<string, unknown>,
    options: WiroWorkflowOptions = {},
  ): Promise<Record<string, unknown>> {
    const { apiKey, apiSecret } = resolveCredentials();
    const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;
    const runUrl = `${baseUrl}/v1/Workflow/Run`;

    return withWiroSlot(options.signal, async () => {
      const deadline = Date.now() + timeoutMs;
      const runData = await postWiroRunWithRetry<WiroWorkflowRunResponse>(
        fetchFn,
        runUrl,
        apiKey,
        apiSecret,
        JSON.stringify({ slug, input: inputs }),
        timeoutMs,
        deadline,
        options.signal,
      );

      if (runData.result === false || !runData.workflowtoken) {
        throw new WiroError(
          `Wiro workflow run rejected: ${JSON.stringify(runData.errors ?? [])}`,
          "TASK_FAILED",
        );
      }

      const detailUrl = `${baseUrl}/v1/Workflow/RunDetail`;
      for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt++) {
        const remainingMs = deadline - Date.now();
        if (remainingMs <= 0) {
          throw new WiroError(
            `Wiro workflow timed out after ${timeoutMs}ms`,
            "TIMEOUT",
          );
        }

        const detail = await fetchJsonWithTimeout<WiroWorkflowRunDetailResponse>(
          fetchFn,
          detailUrl,
          {
            method: "POST",
            headers: createWiroAuthHeaders(apiKey, apiSecret),
            body: JSON.stringify({ workflowtoken: runData.workflowtoken }),
          },
          remainingMs,
          options.signal,
        );

        if (detail.result === false) {
          throw new WiroError(
            `Wiro workflow detail failed: ${JSON.stringify(detail.errors ?? [])}`,
            "TASK_FAILED",
          );
        }

        const status = (detail.workflowrun?.status ?? "").toLowerCase();
        const failedCount = detail.workflowrun?.failedNodeCount ?? 0;

        if (WORKFLOW_ERROR_STATUSES.has(status)) {
          const failedNode = (detail.workflowrunnodes ?? []).find((n) => n.error);
          throw new WiroError(
            failedNode?.error || `Wiro workflow failed with status ${status}`,
            "TASK_FAILED",
          );
        }

        if (status === "completed") {
          if (failedCount > 0) {
            const failedNode = (detail.workflowrunnodes ?? []).find(
              (n) => n.error,
            );
            throw new WiroError(
              failedNode?.error ||
                `Wiro workflow completed with ${failedCount} failed node(s)`,
              "TASK_FAILED",
            );
          }
          return extractWorkflowOutputs(detail);
        }

        await sleep(pollIntervalMs, options.signal);
      }

      throw new WiroError(
        `Wiro workflow exceeded maximum poll attempts (${MAX_POLL_ATTEMPTS})`,
        "TIMEOUT",
      );
    });
  }

  async function generateJson<T>(
    prompt: string,
    schema: z.ZodType<T>,
    options: WiroRunOptions = {},
  ): Promise<T> {
    const jsonPrompt = `${prompt}\n\nRespond ONLY with valid JSON matching the requested schema. Do not include commentary.`;
    const raw = await generateText(jsonPrompt, options);
    const cleaned = stripJsonCodeFence(raw);

    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch (err) {
      throw new WiroError(
        "Wiro model response was not valid JSON",
        "INVALID_JSON",
        { cause: err },
      );
    }

    const result = schema.safeParse(parsed);
    if (!result.success) {
      throw new WiroError(
        `Wiro JSON response failed schema validation: ${result.error.message}`,
        "SCHEMA_VALIDATION_ERROR",
        { cause: result.error },
      );
    }

    return result.data;
  }

  return {
    generateText,
    generateJson,
    runWorkflow,
  };
}
