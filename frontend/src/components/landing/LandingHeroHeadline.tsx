"use client";

import { Cover } from "@/components/ui/cover";

export function LandingHeroHeadline() {
  return (
    <h1 className="lnd-hero-headline game-font relative z-20 mb-0 bg-gradient-to-b from-neutral-800 via-neutral-700 to-neutral-700 bg-clip-text py-1 text-3xl font-semibold leading-tight tracking-tight text-transparent sm:text-4xl md:text-5xl lg:text-6xl dark:from-neutral-200 dark:via-white dark:to-white">
      <span className="lnd-hero-headline__learn block bg-none text-neutral-800 sm:inline dark:text-white">
        Learn.{" "}
      </span>
      <span className="mt-1 block sm:mt-0 sm:inline">
        <Cover>Play. Level Up! 🚀</Cover>
      </span>
    </h1>
  );
}
