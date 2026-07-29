"use client";

import RubikParticles from "@/components/ui/RubikParticles";
import { useTheme } from "@/lib/theme";

export function LandingHeroCube({
  variant = "desktop",
}: {
  variant?: "desktop" | "mobile";
}) {
  const { isDark } = useTheme();

  return (
    <RubikParticles
      color={isDark ? "#ffffff" : "#6366f1"}
      cubeGrid={3}
      dotsPerFace={4}
      dragSensitivity={1}
      sizePercent={100}
      style={{
        width: "100%",
        height: variant === "desktop" ? 340 : 220,
        minWidth: variant === "desktop" ? 340 : 200,
      }}
    />
  );
}
