"use client";

import React from "react";
import { Check, AlertCircle } from "lucide-react";
import type { SalesKitData } from "@/types/frontend-kit";
import { BrandLogo } from "@/components/BrandLogo";

interface ProgressStripProps {
  kit: SalesKitData;
}

export function ProgressStrip({ kit }: ProgressStripProps) {
  const mediaBusy =
    kit.media.imageStatus === "generating" ||
    kit.media.videoStatus === "generating";

  if (kit.status === "completed" && !mediaBusy) {
    return null;
  }

  const identityDone =
    kit.status !== "queued" &&
    kit.status !== "identity" &&
    kit.status !== "failed";
  const marketDone = kit.market !== null || Boolean(kit.errors?.market);
  const voiceDone = kit.customerVoice !== null || Boolean(kit.errors?.voice);
  const copyDone = kit.salesCopy !== null || Boolean(kit.errors?.copy);
  const mediaDone =
    (kit.media.imageStatus === "ready" || kit.media.imageStatus === "failed") &&
    (kit.media.videoStatus === "ready" || kit.media.videoStatus === "failed");

  const steps = [
    {
      label: "Kimlik",
      done: identityDone,
      active: kit.status === "queued" || kit.status === "identity",
      failed: kit.status === "failed" && Boolean(kit.errors?.identity),
    },
    {
      label: "Pazar",
      done: marketDone,
      active: identityDone && !marketDone,
      failed: Boolean(kit.errors?.market),
    },
    {
      label: "Müşteri Sesi",
      done: voiceDone,
      active: marketDone && !voiceDone,
      failed: Boolean(kit.errors?.voice),
    },
    {
      label: "Metin",
      done: copyDone,
      active: voiceDone && !copyDone,
      failed: Boolean(kit.errors?.copy),
    },
    {
      label: "Medya",
      done: mediaDone,
      active: identityDone && !mediaDone,
      failed:
        kit.media.imageStatus === "failed" && kit.media.videoStatus === "failed",
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const pct = Math.min(100, Math.round((completedCount / steps.length) * 100) + 8);

  return (
    <div className="relative border-b border-black/[0.06] bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1320px] items-center justify-between gap-4 px-5 py-2 md:px-8">
        <div className="flex items-center gap-4 text-[12px] sm:gap-6">
          {steps.map((step) => (
            <div
              key={step.label}
              className={`flex items-center gap-1.5 font-medium ${
                step.active
                  ? "text-[#5B21B6]"
                  : step.done
                    ? "text-[#111827]"
                    : "text-[#86868B]"
              }`}
            >
              {step.failed ? (
                <AlertCircle className="h-3.5 w-3.5 text-[#EF4444]" />
              ) : step.done ? (
                <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full bg-[#10B981] text-white">
                  <Check className="h-2.5 w-2.5 stroke-[3]" />
                </span>
              ) : step.active ? (
                <BrandLogo variant="lens-loader" height={12} />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-black/[0.15]" />
              )}
              <span>{step.label}</span>
            </div>
          ))}
        </div>

        <span className="tabular-nums hidden text-[11.5px] font-medium text-[#6E6E73] sm:inline">
          Canlı akış · %{Math.min(99, pct)}
        </span>
      </div>

      {/* İnce mor ilerleme çizgisi */}
      <div className="h-[2px] w-full bg-black/[0.04]">
        <div
          className="brand-gradient-bg apple-transition h-full"
          style={{ width: `${Math.min(100, pct)}%` }}
        />
      </div>
    </div>
  );
}
