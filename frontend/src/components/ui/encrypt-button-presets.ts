import type { CSSProperties } from "react";
import type { EncryptButtonProps } from "./EncryptButton";
import type { ButtonSize, ButtonVariant } from "./button-presets";

const GAME_FONT: CSSProperties = {
  fontFamily: "var(--font-game), Fredoka, system-ui, sans-serif",
  fontWeight: 800,
  letterSpacing: "-0.01em",
};

type EncryptPreset = Pick<
  EncryptButtonProps,
  | "fill"
  | "textColor"
  | "hoverTextColor"
  | "rounded"
  | "sweep"
  | "sweepOptions"
  | "border"
  | "borderOptions"
  | "font"
  | "scrambleOptions"
>;

export const encryptVariantPresets: Record<ButtonVariant, EncryptPreset> = {
  primary: {
    font: GAME_FONT,
    rounded: 100,
    fill: "linear-gradient(135deg, #fff5eb 0%, #ffffff 100%)",
    textColor: "#c2410c",
    hoverTextColor: "#7c2d12",
    sweep: true,
    sweepOptions: { color: "#fed7aa", speed: 7, count: 2, width: 8 },
    border: true,
    borderOptions: { color: "#fb923c", width: 2 },
    scrambleOptions: { speed: 60, cycles: 4, chars: "!@#$%^&*():{};|,.<>/?" },
  },
  secondary: {
    font: GAME_FONT,
    rounded: 100,
    fill: "linear-gradient(135deg, #f5f3ff 0%, #ffffff 100%)",
    textColor: "#6d28d9",
    hoverTextColor: "#4c1d95",
    sweep: true,
    sweepOptions: { color: "#e9d5ff", speed: 7, count: 2, width: 8 },
    border: true,
    borderOptions: { color: "#a78bfa", width: 2 },
    scrambleOptions: { speed: 60, cycles: 4, chars: "!@#$%^&*():{};|,.<>/?" },
  },
  accent: {
    font: GAME_FONT,
    rounded: 100,
    fill: "linear-gradient(135deg, #fdf2f8 0%, #ffffff 100%)",
    textColor: "#be185d",
    hoverTextColor: "#9d174d",
    sweep: true,
    sweepOptions: { color: "#fce7f3", speed: 7, count: 2, width: 8 },
    border: true,
    borderOptions: { color: "#f472b6", width: 2 },
    scrambleOptions: { speed: 60, cycles: 4, chars: "!@#$%^&*():{};|,.<>/?" },
  },
  ghost: {
    font: GAME_FONT,
    rounded: 100,
    fill: "rgba(243, 244, 246, 0.75)",
    textColor: "#374151",
    hoverTextColor: "#1f2937",
    sweep: true,
    sweepOptions: { color: "#e5e7eb", speed: 8, count: 1, width: 6 },
    border: false,
    scrambleOptions: { speed: 50, cycles: 3, chars: "!@#$%^&*" },
  },
  danger: {
    font: GAME_FONT,
    rounded: 100,
    fill: "linear-gradient(135deg, #fef2f2 0%, #ffffff 100%)",
    textColor: "#b91c1c",
    hoverTextColor: "#7f1d1d",
    sweep: true,
    sweepOptions: { color: "#fecaca", speed: 7, count: 2, width: 8 },
    border: true,
    borderOptions: { color: "#f87171", width: 1.5 },
    scrambleOptions: { speed: 60, cycles: 4, chars: "!@#$%^&*" },
  },
  outline: {
    font: GAME_FONT,
    rounded: 100,
    fill: "rgba(255, 255, 255, 0.85)",
    textColor: "#6d28d9",
    hoverTextColor: "#5b21b6",
    sweep: true,
    sweepOptions: { color: "#ddd6fe", speed: 7, count: 2, width: 8 },
    border: true,
    borderOptions: { color: "#8b5cf6", width: 2 },
    scrambleOptions: { speed: 60, cycles: 4, chars: "!@#$%^&*" },
  },
};

export const encryptSizePresets: Record<
  ButtonSize,
  Pick<EncryptButtonProps, "paddingX" | "paddingY" | "font">
> = {
  sm: {
    paddingX: 20,
    paddingY: 10,
    font: { fontSize: 14 },
  },
  md: {
    paddingX: 28,
    paddingY: 14,
    font: { fontSize: 16 },
  },
  lg: {
    paddingX: 36,
    paddingY: 18,
    font: { fontSize: 18 },
  },
};
