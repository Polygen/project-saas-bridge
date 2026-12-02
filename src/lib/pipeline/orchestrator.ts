import { createFalMediaClient, type FalMediaClient } from "@/lib/clients/fal";
import {
  createScrapeDoClient,
  type ScrapeDoClient,
} from "@/lib/clients/scrape-do";
import { createWiroClient, type WiroClient } from "@/lib/clients/wiro";
import {
  updateSalesKitStage,
  type SalesKitDbClient,
  type UpdateSalesKitStageOptions,
} from "@/lib/db/sales-kits";
import {
  runAcquisition,
  type AcquisitionDeps,
  type AcquisitionOptions,
  type AcquisitionResult,
} from "@/lib/pipeline/acquisition";
import {
  runIntelligencePipeline,
  type IntelligencePipelineResult,
  type RunIntelligencePipelineInput,
} from "@/lib/pipeline/intelligence";
import {
  creativeQcResultSchema,
  mediaPromptsSchema,
  runMediaPipeline,
  type CreativeQcRunner,
  type RunMediaPipelineOptions,
  type StorageClientLike,
  type WiroPromptRunner,
} from "@/lib/pipeline/media";
import type {
  MediaAssets,
  PipelineStage,
  ProductIdentity,
  SalesKit,
} from "@/types/sales-kit";

const MAX_ERROR_LENGTH = 500;
const DEFAULT_PIPELINE_DEADLINE_MS = 150_000;

const SECRET_ENV_KEYS = [
  "WIRO_API_KEY",
  "WIRO_API_SECRET",
  "FAL_KEY",
  "SCRAPE_DO_API_KEY",
  "SCRAPE_DO_TOKEN",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
] as const;

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/\bBearer\s+[A-Za-z0-9._\-+/=]+/gi, "Bearer [REDACTED]"],
  [/\bKey\s+[A-Za-z0-9._\-+/=:]+/gi, "Key [REDACTED]"],
  [
    /\b(api[_-]?key|api[_-]?secret|token|secret|password|x-api-key|x-signature)\s*([:=])\s*["']?[^\s"',;]+["']?/gi,
    "$1$2[REDACTED]",
  ],
  [/\b(sk|fal|wiro)_[A-Za-z0-9_\-]{6,}/gi, "[REDACTED]"],
];

/**
 * Redacts API keys, tokens, and secret env values from error messages before persistence.
 */
export function sanitizeErrorMessage(err: unknown): string {
  let message =
    err instanceof Error ? err.message : typeof err === "string" ? err : String(err);

  if (!message.trim()) {
    return "Unexpected pipeline error";
  }

  for (const envKey of SECRET_ENV_KEYS) {
    const val = process.env[envKey];
    if (val && val.length >= 4 && message.includes(val)) {
      message = message.split(val).join("[REDACTED]");
    }
  }

  for (const [pattern, replacement] of SECRET_PATTERNS) {
    message = message.replace(pattern, replacement);
  }

  if (message.length > MAX_ERROR_LENGTH) {
    return `${message.slice(0, MAX_ERROR_LENGTH)}...`;
  }

  return message;
}

export interface RunPipelineInput {
  kitId: string;
  userId: string;
  sourceUrl: string;
  acquisitionOptions?: AcquisitionOptions;
  awaitVideo?: boolean;
  deadlineMs?: number;
}

export interface OrchestratorDeps {
  supabase?: SalesKitDbClient;
  scrapeClient?: ScrapeDoClient;
  wiroClient?: WiroClient;
  falClient?: FalMediaClient;
  acquire?: (
    sourceUrl: string,
    deps?: AcquisitionDeps,
    options?: AcquisitionOptions,
  ) => Promise<AcquisitionResult>;
  analyze?: (
    input: RunIntelligencePipelineInput,
  ) => Promise<IntelligencePipelineResult>;
  generateMedia?: (options: RunMediaPipelineOptions) => Promise<MediaAssets>;
  updateStage?: (
    id: string,
    stage: PipelineStage,
    options?: UpdateSalesKitStageOptions,
    supabase?: SalesKitDbClient,
  ) => Promise<SalesKit>;
}

/**
 * Orchestrates M02 (acquisition), M03 (intelligence), and M04 (media) with
 * persisted stage transitions and graceful media failure degradation.
 */
export async function runSalesKitPipeline(
  input: RunPipelineInput,
  deps?: OrchestratorDeps,
): Promise<SalesKit> {
  const persistStage = deps?.updateStage ?? updateSalesKitStage;
  const acquireFn = deps?.acquire ?? runAcquisition;
  const analyzeFn = deps?.analyze ?? runIntelligencePipeline;
  const generateMediaFn = deps?.generateMedia ?? runMediaPipeline;

  const persist = (
    stage: PipelineStage,
    options?: UpdateSalesKitStageOptions,
  ) => persistStage(input.kitId, stage, options, deps?.supabase);

  const deadlineMs = input.deadlineMs ?? DEFAULT_PIPELINE_DEADLINE_MS;
  const pipelineController = new AbortController();
  const pipelineTimer = setTimeout(() => {
    pipelineController.abort(
      new Error(`Pipeline deadline of ${deadlineMs}ms exceeded`),
    );
  }, deadlineMs);

  try {
    await persist("queued", {
      status: "processing",
      error: null,
      payloadPatch: {
        progress: 5,
        stageMessage: "İstek sıraya alındı",
      },
    });
    await persist("acquiring", {
      status: "processing",
      payloadPatch: {
        progress: 20,
        stageMessage: "Ürün sayfası ve rakipler taranıyor",
      },
    });

    const scrapeClient = deps?.scrapeClient ?? createScrapeDoClient();
    const wiroClient = deps?.wiroClient ?? createWiroClient();

    const wiroPromptRunner: WiroPromptRunner = async ({
      systemPrompt,
      userPrompt,
      referenceImageUrl,
    }) =>
      wiroClient.generateJson(userPrompt, mediaPromptsSchema, {
        systemPrompt,
        ...(referenceImageUrl ? { inputAll: [referenceImageUrl] } : {}),
        signal: pipelineController.signal,
      });

    const creativeQc: CreativeQcRunner = async ({
      product,
      referenceImageUrl,
      generatedImageUrl,
    }) => {
      const qcPrompt = [
        `Product: ${product.name}`,
        product.brand ? `Brand: ${product.brand}` : null,
        product.category ? `Category: ${product.category}` : null,
        "Compare the reference product photo (first image) with the generated lifestyle photo (second image).",
        "Check whether the product's shape, proportions, logos, buttons, colors, or physical features are deformed, distorted, or replaced with misleading/hallucinated features.",
        'Return ONLY a JSON object with keys: "passed" (boolean), "deformationDetected" (boolean), "misleadingFeatureDetected" (boolean), "issues" (array of strings).',
      ]
        .filter(Boolean)
        .join("\n");

      return wiroClient.generateJson(qcPrompt, creativeQcResultSchema, {
        systemPrompt:
          "You are a strict e-commerce visual quality control inspector. Return ONLY JSON.",
        inputAll: [referenceImageUrl, generatedImageUrl],
        signal: pipelineController.signal,
      });
    };

    let mediaPromise: Promise<MediaAssets> | null = null;
    const startMediaPipeline = (product: ProductIdentity): Promise<MediaAssets> => {
      if (!mediaPromise) {
        mediaPromise = (async () => {
          const falClient = deps?.falClient ?? createFalMediaClient();
          return generateMediaFn({
            product,
            userId: input.userId,
            kitId: input.kitId,
            wiro: wiroPromptRunner,
            falClient,
            supabase: deps?.supabase as unknown as StorageClientLike | undefined,
            awaitVideo: input.awaitVideo,
            creativeQc,
          });
        })();
        // Prevent unhandled rejection if acquisition fails before Promise.allSettled runs.
        mediaPromise.catch(() => {});
      }
      return mediaPromise;
    };

    let productIdentifiedPersist: Promise<unknown> | null = null;
    const userOnProductIdentified = input.acquisitionOptions?.onProductIdentified;

    const acquisitionTimeoutMs = Math.min(
      55_000,
      Math.floor(deadlineMs * 0.45),
    );
    const acquisitionController = new AbortController();
    const onPipelineAbort = () =>
      acquisitionController.abort(pipelineController.signal.reason);
    pipelineController.signal.addEventListener("abort", onPipelineAbort, {
      once: true,
    });
    const callerSignal = input.acquisitionOptions?.signal;
    const onCallerAbort = () =>
      acquisitionController.abort(callerSignal?.reason);
    if (callerSignal) {
      if (callerSignal.aborted) {
        acquisitionController.abort(callerSignal.reason);
      } else {
        callerSignal.addEventListener("abort", onCallerAbort, { once: true });
      }
    }
    const acquisitionTimer = setTimeout(() => {
      acquisitionController.abort(
        new Error(`Acquisition stage timed out after ${acquisitionTimeoutMs}ms`),
      );
    }, acquisitionTimeoutMs);

    let acquisition: AcquisitionResult;
    try {
      acquisition = await acquireFn(
        input.sourceUrl,
        { scrapeClient, wiroClient },
        {
          ...input.acquisitionOptions,
          signal: acquisitionController.signal,
          onProductIdentified: (product) => {
            userOnProductIdentified?.(product);
            startMediaPipeline(product);
            productIdentifiedPersist = persist("acquiring", {
              status: "processing",
              payloadPatch: {
                product,
                progress: 35,
                stageMessage:
                  "Ürün kimliği çıkarıldı, medya ve rakip analizi başladı",
              },
            }).catch(() => {});
          },
        },
      );
    } finally {
      clearTimeout(acquisitionTimer);
      pipelineController.signal.removeEventListener("abort", onPipelineAbort);
      callerSignal?.removeEventListener("abort", onCallerAbort);
    }

    const activeMediaPromise = startMediaPipeline(acquisition.product);

    if (productIdentifiedPersist) {
      await productIdentifiedPersist;
    }

    await persist("analyzing", {
      status: "processing",
      payloadPatch: {
        product: acquisition.product,
        competitors: acquisition.competitors,
        verifiedSourceUrls: acquisition.verifiedSourceUrls,
        progress: 60,
        stageMessage: "Pazar ve müşteri içgörüleri analiz ediliyor",
      },
    });

    const intelPromise = analyzeFn({
      product: acquisition.product,
      competitors: acquisition.competitors,
      ...(acquisition.primaryReviews !== undefined
        ? { primaryReviews: acquisition.primaryReviews }
        : {}),
      ...(acquisition.primaryQuestions !== undefined
        ? { primaryQuestions: acquisition.primaryQuestions }
        : {}),
      wiro: wiroClient,
    });

    const [intelOutcome, mediaOutcome] = await Promise.allSettled([
      intelPromise,
      activeMediaPromise,
    ]);

    if (intelOutcome.status === "rejected") {
      const errorMessage = sanitizeErrorMessage(intelOutcome.reason);
      const partialMedia =
        mediaOutcome.status === "fulfilled"
          ? { media: mediaOutcome.value }
          : undefined;

      return await persist("failed", {
        status: "failed",
        error: errorMessage,
        payloadPatch: {
          ...partialMedia,
          stageMessage: "İşlem başarısız oldu",
        },
      });
    }

    await persist("generating_media", {
      status: "processing",
      payloadPatch: {
        pricing: intelOutcome.value.pricing,
        insights: intelOutcome.value.insights,
        copy: intelOutcome.value.copy,
        dataQuality: intelOutcome.value.dataQuality,
        progress: 80,
        stageMessage: "Satış metni hazır, medya tamamlanıyor",
      },
    });

    if (mediaOutcome.status === "fulfilled") {
      return await persist("ready", {
        status: "ready",
        payloadPatch: {
          media: mediaOutcome.value,
          progress: 100,
          stageMessage: "Satış kiti hazır",
        },
      });
    }

    return await persist("ready", {
      status: "ready",
      payloadPatch: {
        media: { status: "failed" },
        mediaError: sanitizeErrorMessage(mediaOutcome.reason),
        progress: 100,
        stageMessage: "Satış kiti hazır",
      },
    });
  } catch (err) {
    return persist("failed", {
      status: "failed",
      error: sanitizeErrorMessage(err),
      payloadPatch: {
        stageMessage: "İşlem başarısız oldu",
      },
    });
  } finally {
    clearTimeout(pipelineTimer);
  }
}
