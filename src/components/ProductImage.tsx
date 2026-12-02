"use client";

import React, { useState } from "react";
import { BrandLogo } from "@/components/BrandLogo";

interface ProductImageProps {
  src?: string | null;
  alt: string;
  className?: string;
  fit?: "cover" | "contain";
  fallbackLabel?: string;
}

/**
 * Kırık görsel ihtimaline karşı her <img> için Apple tarzı zarif fallback bileşeni.
 * Tarayıcı kırık resim ikonu asla görünmez.
 */
export function ProductImage({
  src,
  alt,
  className = "h-full w-full",
  fit = "cover",
  fallbackLabel,
}: ProductImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#F5F5F7] text-center ${className}`}
        role="img"
        aria-label={alt}
      >
        <BrandLogo variant="emblem" height={24} className="opacity-35" />
        {fallbackLabel ? (
          <span className="mt-2 max-w-[160px] truncate px-2 text-[11px] font-medium text-[#86868B]">
            {fallbackLabel}
          </span>
        ) : null}
      </div>
    );
  }

  return (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className={`${className} ${
        fit === "contain" ? "object-contain" : "object-cover"
      }`}
    />
  );
}
