"use client";

import { useEffect, useRef } from "react";
import { useTheme } from "@/lib/theme";

const THREE_CDN =
  "https://cdnjs.cloudflare.com/ajax/libs/three.js/r121/three.min.js";
const VANTA_BIRDS_CDN =
  "https://cdn.jsdelivr.net/npm/vanta@0.5.24/dist/vanta.birds.min.js";

const PRESETS = {
  light: {
    backgroundColor: 0xfef3e8,
    color1: 0x9333ea,
    color2: 0xf9731a,
    birdSize: 1.5,
  },
  dark: {
    backgroundColor: 0x0b1020,
    color1: 0x00eeff,
    color2: 0xffffff,
    birdSize: 1.25,
  },
} as const;

type VantaBirdsEffect = {
  destroy: () => void;
  resize?: () => void;
};

declare global {
  interface Window {
    THREE?: Record<string, unknown>;
    VANTA?: {
      BIRDS: (options: Record<string, unknown>) => VantaBirdsEffect;
    };
  }
}

let scriptsPromise: Promise<void> | null = null;

function loadVantaScripts(): Promise<void> {
  if (scriptsPromise) return scriptsPromise;

  scriptsPromise = (async () => {
    await loadScript(THREE_CDN);
    await loadScript(VANTA_BIRDS_CDN);
  })();

  return scriptsPromise;
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

export function LandingHeroVantaBirds() {
  const containerRef = useRef<HTMLDivElement>(null);
  const { isDark } = useTheme();

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) return;

    let effect: VantaBirdsEffect | null = null;
    let cancelled = false;
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;

    const init = async () => {
      if (cancelled) return;

      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      try {
        await loadVantaScripts();
        if (cancelled || !window.VANTA?.BIRDS) return;

        effect?.destroy();
        effect = null;

        const preset = isDark ? PRESETS.dark : PRESETS.light;
        const isMobile = rect.width < 640;

        effect = window.VANTA.BIRDS({
          el: container,
          mouseControls: true,
          touchControls: true,
          gyroControls: false,
          minHeight: 200,
          minWidth: 200,
          scale: isMobile ? 1.15 : 1.35,
          scaleMobile: 1.15,
          backgroundColor: preset.backgroundColor,
          color1: preset.color1,
          color2: preset.color2,
          birdSize: preset.birdSize,
          wingSpan: 35,
          speedLimit: 6.5,
          separation: 40,
          alignment: 18,
          cohesion: 18,
          quantity: 5,
        });
      } catch {
        /* hero copy still renders without birds */
      }
    };

    const onResize = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (effect?.resize) {
          effect.resize();
        } else {
          void init();
        }
      }, 120);
    };

    const observer = new ResizeObserver(onResize);
    observer.observe(container);
    void init();

    return () => {
      cancelled = true;
      if (resizeTimer) clearTimeout(resizeTimer);
      observer.disconnect();
      effect?.destroy();
    };
  }, [isDark]);

  return (
    <div
      ref={containerRef}
      className="lnd-hero-vanta"
      aria-hidden
    />
  );
}
