"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";

interface OpticalLensCanvasProps {
  /** Input'a link yapıştırıldığında veya analiz başlatıldığında mercekler merkeze odaklanır */
  focused?: boolean;
}

const VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position, 1.0);
  }
`;

const FRAGMENT_SHADER = `
  precision highp float;
  varying vec2 vUv;

  uniform float uTime;
  uniform vec2 uResolution;
  uniform vec2 uMouse;
  uniform float uFocus;

  float causticRing(vec2 p, vec2 center, float radius, float thickness) {
    float d = length(p - center);
    float ring = exp(-pow((d - radius) / thickness, 2.0));
    float innerGlow = exp(-pow(d / (radius * 1.35), 2.0)) * 0.28;
    return ring + innerGlow;
  }

  void main() {
    vec2 uv = vUv;
    float aspect = uResolution.x / max(uResolution.y, 1.0);
    vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

    vec2 mouseOffset = (uMouse - 0.5) * vec2(aspect, 1.0) * 0.14;
    float drift = sin(uTime * 0.35) * 0.018;
    float driftY = cos(uTime * 0.28) * 0.015;

    // Çift gözlük merceği merkezleri (uFocus arttıkça merkeze odaklanır)
    float sep = mix(0.36, 0.20, uFocus);
    float rad = mix(0.28, 0.22, uFocus);

    vec2 leftCenter = vec2(-sep, 0.04) + mouseOffset * 0.85 + vec2(drift, driftY);
    vec2 rightCenter = vec2(sep, 0.04) + mouseOffset * 1.05 + vec2(-drift, -driftY);

    float l1 = causticRing(p, leftCenter, rad, 0.075);
    float l2 = causticRing(p, rightCenter, rad, 0.075);

    // İnce optik kırılma dalgası
    float wave = 0.5 + 0.5 * sin(p.x * 5.0 - uTime * 0.55 + length(p - mouseOffset) * 3.2);
    float bridge = exp(-pow(p.y - 0.04 - mouseOffset.y * 0.9, 2.0) / 0.008)
                 * smoothstep(sep + 0.05, 0.0, abs(p.x - mouseOffset.x * 0.95))
                 * (0.16 + 0.14 * uFocus);

    vec3 baseWhite = vec3(1.0, 1.0, 1.0);
    vec3 indigo = vec3(0.357, 0.129, 0.714);   // #5B21B6
    vec3 violet = vec3(0.486, 0.227, 0.929);   // #7C3AED
    vec3 silver = vec3(0.84, 0.86, 0.93);

    float intensity = (l1 + l2) * (0.048 + 0.022 * uFocus) + bridge * 0.04;
    vec3 tint = mix(indigo, violet, wave * 0.7);
    tint = mix(silver, tint, 0.65);

    // Kenarlara doğru yumuşak beyaz sönümleme
    float vignette = smoothstep(1.15, 0.15, length(p));
    vec3 col = mix(baseWhite, tint, clamp(intensity * vignette, 0.0, 0.14));

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function OpticalLensCanvas({ focused = false }: OpticalLensCanvasProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const focusedRef = useRef(focused);
  const [fallbackCss, setFallbackCss] = useState(false);

  useEffect(() => {
    focusedRef.current = focused;
  }, [focused]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    if (reducedMotion) {
      queueMicrotask(() => setFallbackCss(true));
      return;
    }

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: true,
        powerPreference: "low-power",
      });
    } catch {
      queueMicrotask(() => setFallbackCss(true));
      return;
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(dpr);
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const uniforms = {
      uTime: { value: 0 },
      uResolution: {
        value: new THREE.Vector2(
          container.clientWidth * dpr,
          container.clientHeight * dpr
        ),
      },
      uMouse: { value: new THREE.Vector2(0.5, 0.5) },
      uFocus: { value: focusedRef.current ? 1 : 0 },
    };

    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      uniforms,
      depthWrite: false,
      depthTest: false,
    });

    const geometry = new THREE.PlaneGeometry(2, 2);
    const mesh = new THREE.Mesh(geometry, material);
    scene.add(mesh);

    const targetMouse = { x: 0.5, y: 0.5 };
    const currentMouse = { x: 0.5, y: 0.5 };
    let currentFocus = focusedRef.current ? 1 : 0;

    const handleMouseMove = (e: MouseEvent) => {
      targetMouse.x = e.clientX / Math.max(window.innerWidth, 1);
      targetMouse.y = 1 - e.clientY / Math.max(window.innerHeight, 1);
    };

    const handleResize = () => {
      if (!container || !renderer) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      renderer.setSize(w, h);
      uniforms.uResolution.value.set(w * dpr, h * dpr);
    };

    window.addEventListener("mousemove", handleMouseMove, { passive: true });
    window.addEventListener("resize", handleResize);

    let rafId = 0;
    const startTime = performance.now();

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const elapsed = (now - startTime) * 0.001;
      uniforms.uTime.value = elapsed;

      // Yumuşak inertia (lerp)
      currentMouse.x += (targetMouse.x - currentMouse.x) * 0.055;
      currentMouse.y += (targetMouse.y - currentMouse.y) * 0.055;
      uniforms.uMouse.value.set(currentMouse.x, currentMouse.y);

      const targetFocus = focusedRef.current ? 1 : 0;
      currentFocus += (targetFocus - currentFocus) * 0.07;
      uniforms.uFocus.value = currentFocus;

      renderer?.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("resize", handleResize);
      geometry.dispose();
      material.dispose();
      renderer?.dispose();
      if (renderer?.domElement && renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (fallbackCss) {
    return (
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{
          background:
            "radial-gradient(circle at 36% 42%, rgba(91,33,182,0.06) 0%, transparent 45%), radial-gradient(circle at 64% 42%, rgba(124,58,237,0.055) 0%, transparent 45%)",
        }}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    />
  );
}
