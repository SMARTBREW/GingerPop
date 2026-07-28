"use client";

import Tetris from "@/components/ui/Tetris";
import { useTheme } from "@/lib/theme";

const TETRIS_PRESETS = {
  light: {
    boardColor: "rgba(167, 139, 250, 0.14)",
    colors: ["#F9731A", "#a78bfa", "#ec4899"],
  },
  dark: {
    boardColor: "rgba(255, 255, 255, 0.06)",
    colors: ["#F9731A", "#00EEFF", "#FFFFFF"],
  },
} as const;

export function LandingHeroTetris({
  variant = "desktop",
}: {
  variant?: "desktop" | "mobile";
}) {
  const { isDark } = useTheme();
  const preset = isDark ? TETRIS_PRESETS.dark : TETRIS_PRESETS.light;

  return (
    <div
      className={`lnd-hero-tetris lnd-hero-tetris--${variant}`}
      aria-hidden
    >
      <Tetris
        boardColor={preset.boardColor}
        colors={[...preset.colors]}
        movement={4}
        cellSize={variant === "desktop" ? 29 : 24}
        gap={1}
        rounded={16}
        dropSpeed={2}
      />

      <div className="lnd-hero-tetris__score">⭐ 240 pts</div>
      <div className="lnd-hero-tetris__lives">🔥 7 lives</div>
    </div>
  );
}
