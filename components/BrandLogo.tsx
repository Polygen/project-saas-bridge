"use client";

import React, { useId } from "react";
import { BAKBENCE_LOGO_PATHS } from "@/lib/brand-logo-paths";

export type BrandLogoVariant = "reveal" | "navbar" | "lens-loader" | "emblem";

interface BrandLogoProps {
  variant?: BrandLogoVariant;
  height?: number;
  className?: string;
}

/**
 * bakbence Gerçek Vektörel SVG Logo Bileşeni
 * Tüm path verileri doğrudan `public/bakbence-logo.svg` dosyasından alınmıştır.
 * Elle yazılmış <text> harfi yoktur — boy, kalınlık ve kerning %100 orijinal SVG ile birebirdir.
 */
export function BrandLogo({
  variant = "navbar",
  height = 24,
  className = "",
}: BrandLogoProps) {
  const uid = useId().replace(/:/g, "");
  const glassesGradId = `bb-eye-g-${uid}`;
  const b1GradId = `bb-b1-g-${uid}`;
  const b2GradId = `bb-b2-g-${uid}`;
  const inkGradId = `bb-ink-g-${uid}`;
  const sheenClipId = `bb-sheen-c-${uid}`;
  const sheenGradId = `bb-sheen-g-${uid}`;

  // Sadece gerçek SVG'den alınan `bb` gözlük amblemi (lens-loader / emblem)
  if (variant === "lens-loader" || variant === "emblem") {
    const isAnimated = variant === "lens-loader";
    const width = Math.round(height * (452 / 313));
    return (
      <svg
        width={width}
        height={height}
        viewBox="232 185 452 313"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`shrink-0 overflow-visible ${className}`}
        aria-label={isAnimated ? "bakbence tarıyor" : "bakbence"}
        role={isAnimated ? "status" : "img"}
      >
        <defs>
          <linearGradient
            id={glassesGradId}
            gradientUnits="userSpaceOnUse"
            x1="237"
            y1="200"
            x2="681"
            y2="460"
          >
            <stop offset="0%" stopColor="#2D0273" />
            <stop offset="48%" stopColor="#5614D1" />
            <stop offset="78%" stopColor="#6A1CFB" />
            <stop offset="100%" stopColor="#550FD1" />
          </linearGradient>
        </defs>

        <g className={isAnimated ? "bb-organic-hop" : ""}>
          <path
            d={BAKBENCE_LOGO_PATHS.eyeglasses}
            fill={`url(#${glassesGradId})`}
            fillRule="evenodd"
          />
          <g className={isAnimated ? "bb-lens-blink" : ""}>
            <path
              d={BAKBENCE_LOGO_PATHS.leftLensHighlight}
              fill="#F8F7F8"
              stroke="#D3D0D4"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
            <path
              d={BAKBENCE_LOGO_PATHS.rightLensHighlight}
              fill="#F8F7F8"
              stroke="#D3D0D4"
              strokeWidth="1.5"
              strokeLinejoin="round"
            />
          </g>
        </g>
      </svg>
    );
  }

  // Tam Gerçek SVG Logo (`navbar` veya `reveal`)
  const isReveal = variant === "reveal";
  const width = Math.round(height * (1627 / 313));

  return (
    <svg
      width={width}
      height={height}
      viewBox="232 185 1627 313"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`bb-navbar-logo shrink-0 overflow-visible ${className}`}
      aria-label="bakbence"
    >
      <defs>
        <linearGradient
          id={glassesGradId}
          gradientUnits="userSpaceOnUse"
          x1="237"
          y1="210"
          x2="681"
          y2="450"
        >
          <stop offset="0%" stopColor="#2D0273" />
          <stop offset="45%" stopColor="#5614D1" />
          <stop offset="76%" stopColor="#6A1CFB" />
          <stop offset="100%" stopColor="#550FD1" />
        </linearGradient>

        <linearGradient
          id={b1GradId}
          gradientUnits="userSpaceOnUse"
          x1="694"
          y1="260"
          x2="850"
          y2="460"
        >
          <stop offset="0%" stopColor="#450AAC" />
          <stop offset="55%" stopColor="#3B0993" />
          <stop offset="100%" stopColor="#2E0176" />
        </linearGradient>

        <linearGradient
          id={b2GradId}
          gradientUnits="userSpaceOnUse"
          x1="1153"
          y1="260"
          x2="1306"
          y2="460"
        >
          <stop offset="0%" stopColor="#6B1DFF" />
          <stop offset="55%" stopColor="#5E17E6" />
          <stop offset="100%" stopColor="#450CAD" />
        </linearGradient>

        <linearGradient id={inkGradId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#121924" />
          <stop offset="100%" stopColor="#131A27" />
        </linearGradient>

        <clipPath id={sheenClipId} clipPathUnits="userSpaceOnUse">
          <path d={BAKBENCE_LOGO_PATHS.eyeglasses} clipRule="evenodd" />
        </clipPath>

        <linearGradient id={sheenGradId} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="50%" stopColor="#FFFFFF" stopOpacity="0.82" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Gerçek `bb` Gözlük Amblemi */}
      <g>
        <path
          d={BAKBENCE_LOGO_PATHS.eyeglasses}
          fill={`url(#${glassesGradId})`}
          fillRule="evenodd"
        />
        <path
          d={BAKBENCE_LOGO_PATHS.leftLensHighlight}
          fill="#F8F7F8"
          stroke="#D3D0D4"
          strokeWidth="1.35"
          strokeLinejoin="round"
        />
        <path
          d={BAKBENCE_LOGO_PATHS.rightLensHighlight}
          fill="#F8F7F8"
          stroke="#D3D0D4"
          strokeWidth="1.35"
          strokeLinejoin="round"
        />
        <g clipPath={`url(#${sheenClipId})`}>
          <rect
            x="232"
            y="185"
            width="160"
            height="313"
            fill={`url(#${sheenGradId})`}
            className={isReveal ? "bb-reveal-specular" : "bb-hover-sheen"}
          />
        </g>
      </g>

      {/* Gerçek Wordmark Path'leri (`b` `a` `k` `b` `e` `n` `c` `e`) */}
      <g className={isReveal ? "bb-reveal-word" : ""}>
        <path
          d={BAKBENCE_LOGO_PATHS.bFirst}
          fill={`url(#${b1GradId})`}
          fillRule="evenodd"
        />
        <path
          d={BAKBENCE_LOGO_PATHS.a}
          fill={`url(#${inkGradId})`}
          fillRule="evenodd"
        />
        <path
          d={BAKBENCE_LOGO_PATHS.k}
          fill={`url(#${inkGradId})`}
          fillRule="evenodd"
        />
        <path
          d={BAKBENCE_LOGO_PATHS.bSecond}
          fill={`url(#${b2GradId})`}
          fillRule="evenodd"
        />
        <path
          d={BAKBENCE_LOGO_PATHS.eFirst}
          fill={`url(#${inkGradId})`}
          fillRule="evenodd"
        />
        <path
          d={BAKBENCE_LOGO_PATHS.n}
          fill={`url(#${inkGradId})`}
          fillRule="evenodd"
        />
        <path
          d={BAKBENCE_LOGO_PATHS.c}
          fill={`url(#${inkGradId})`}
          fillRule="evenodd"
        />
        <path
          d={BAKBENCE_LOGO_PATHS.eLast}
          fill={`url(#${inkGradId})`}
          fillRule="evenodd"
        />
      </g>
    </svg>
  );
}
