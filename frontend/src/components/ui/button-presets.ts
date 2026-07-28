import type { CSSProperties } from "react";
import type { WaterButtonProps } from "./WaterButton";

const GAME_FONT: CSSProperties = {
  fontFamily: "var(--font-game), Fredoka, system-ui, sans-serif",
  fontWeight: 800,
  letterSpacing: "-0.01em",
};

export type ButtonVariant =
  | "primary"
  | "secondary"
  | "accent"
  | "ghost"
  | "danger"
  | "outline";

export type ButtonSize = "sm" | "md" | "lg";

type Preset = Pick<
  WaterButtonProps,
  | "glass"
  | "baseColor"
  | "glassMode"
  | "waterColor"
  | "waterAmount"
  | "textColor"
  | "border"
  | "borderOptions"
  | "shadow"
  | "shadowOptions"
  | "font"
  | "rounded"
>;

/** Originkit dark water buttons — matches preview: frost 15, tint rgba(0,0,0,0.12), no solid base. */
const DARK_WATER_BASE: Pick<Preset, "waterAmount" | "textColor" | "glass"> = {
  waterAmount: 69,
  textColor: "#000000",
  glass: { tint: "rgba(0, 0, 0, 0.12)", blur: 40, frost: 15 },
};

export const variantPresets: Record<ButtonVariant, Preset> = {
  primary: {
    font: GAME_FONT,
    rounded: 100,
    textColor: "#ffffff",
    glass: { tint: "rgba(255, 107, 53, 0.18)", blur: 24, frost: 12 },
    waterColor: "#00EEFF",
    waterAmount: 55,
    border: true,
    borderOptions: { color: "rgba(232, 93, 4, 0.75)", stroke: 2 },
    shadow: true,
    shadowOptions: { color: "#c44d00", intensity: 65 },
  },
  secondary: {
    font: GAME_FONT,
    rounded: 100,
    textColor: "#ffffff",
    glass: { tint: "rgba(124, 58, 237, 0.16)", blur: 24, frost: 12 },
    waterColor: "#c4b5fd",
    waterAmount: 50,
    border: true,
    borderOptions: { color: "rgba(109, 40, 217, 0.7)", stroke: 2 },
    shadow: true,
    shadowOptions: { color: "#6d28d9", intensity: 55 },
  },
  accent: {
    font: GAME_FONT,
    rounded: 100,
    textColor: "#ffffff",
    glass: { tint: "rgba(236, 72, 153, 0.16)", blur: 28, frost: 14 },
    waterColor: "#f9a8d4",
    waterAmount: 52,
    border: true,
    borderOptions: { color: "rgba(219, 39, 119, 0.65)", stroke: 2 },
    shadow: true,
    shadowOptions: { color: "#be185d", intensity: 50 },
  },
  ghost: {
    font: GAME_FONT,
    rounded: 100,
    textColor: "#4b5563",
    glass: { tint: "rgba(0, 0, 0, 0.06)", blur: 16, frost: 8 },
    waterColor: "#a5b4fc",
    waterAmount: 35,
    border: false,
    shadow: false,
  },
  danger: {
    font: GAME_FONT,
    rounded: 100,
    textColor: "#dc2626",
    glass: { tint: "rgba(239, 68, 68, 0.1)", blur: 20, frost: 10 },
    waterColor: "#fca5a5",
    waterAmount: 40,
    border: true,
    borderOptions: { color: "rgba(220, 38, 38, 0.5)", stroke: 1.5 },
    shadow: true,
    shadowOptions: { color: "#991b1b", intensity: 35 },
  },
  outline: {
    font: GAME_FONT,
    rounded: 100,
    textColor: "#7c3aed",
    glass: { tint: "rgba(124, 58, 237, 0.08)", blur: 20, frost: 6 },
    waterColor: "#a78bfa",
    waterAmount: 38,
    border: true,
    borderOptions: { color: "rgba(124, 58, 237, 0.75)", stroke: 2 },
    shadow: false,
  },
};

/** Dark mode: black glass cap + bright water fill (~70%) + readable text on water. */
export const darkVariantPresets: Record<ButtonVariant, Preset> = {
  primary: {
    ...DARK_WATER_BASE,
    font: GAME_FONT,
    rounded: 100,
    waterColor: "#00EEFF",
    border: true,
    borderOptions: { color: "rgba(120, 120, 120, 0.7)", stroke: 1 },
    shadow: true,
    shadowOptions: { color: "#141A1F", intensity: 0 },
  },
  secondary: {
    ...DARK_WATER_BASE,
    font: GAME_FONT,
    rounded: 100,
    waterColor: "#a78bfa",
    border: true,
    borderOptions: { color: "rgba(167, 139, 250, 0.55)", stroke: 1 },
    shadow: true,
    shadowOptions: { color: "#141A1F", intensity: 0 },
  },
  accent: {
    ...DARK_WATER_BASE,
    font: GAME_FONT,
    rounded: 100,
    waterColor: "#f472b6",
    border: true,
    borderOptions: { color: "rgba(244, 114, 182, 0.55)", stroke: 1 },
    shadow: true,
    shadowOptions: { color: "#141A1F", intensity: 0 },
  },
  ghost: {
    ...DARK_WATER_BASE,
    font: GAME_FONT,
    rounded: 100,
    waterAmount: 55,
    waterColor: "#94a3b8",
    border: false,
    shadow: false,
  },
  danger: {
    ...DARK_WATER_BASE,
    font: GAME_FONT,
    rounded: 100,
    waterColor: "#f87171",
    border: true,
    borderOptions: { color: "rgba(248, 113, 113, 0.55)", stroke: 1 },
    shadow: true,
    shadowOptions: { color: "#141A1F", intensity: 0 },
  },
  outline: {
    ...DARK_WATER_BASE,
    font: GAME_FONT,
    rounded: 100,
    waterColor: "#818cf8",
    border: true,
    borderOptions: { color: "rgba(129, 140, 248, 0.65)", stroke: 1.5 },
    shadow: false,
  },
};

export const sizePresets: Record<
  ButtonSize,
  Pick<WaterButtonProps, "paddingX" | "paddingY" | "font">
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
