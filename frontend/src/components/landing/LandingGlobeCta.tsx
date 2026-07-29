"use client";

import { Globe3D, type GlobeMarker } from "@/components/ui/3d-globe";
import { Button } from "@/components/ui/Button";

const markers: GlobeMarker[] = [
  { lat: 40.7128, lng: -74.006, src: "https://assets.aceternity.com/avatars/1.webp", label: "New York" },
  { lat: 51.5074, lng: -0.1278, src: "https://assets.aceternity.com/avatars/2.webp", label: "London" },
  { lat: 35.6762, lng: 139.6503, src: "https://assets.aceternity.com/avatars/3.webp", label: "Tokyo" },
  { lat: -33.8688, lng: 151.2093, src: "https://assets.aceternity.com/avatars/4.webp", label: "Sydney" },
  { lat: 48.8566, lng: 2.3522, src: "https://assets.aceternity.com/avatars/5.webp", label: "Paris" },
  { lat: 28.6139, lng: 77.209, src: "https://assets.aceternity.com/avatars/6.webp", label: "New Delhi" },
  { lat: 55.7558, lng: 37.6173, src: "https://assets.aceternity.com/avatars/7.webp", label: "Moscow" },
  { lat: -22.9068, lng: -43.1729, src: "https://assets.aceternity.com/avatars/8.webp", label: "Rio de Janeiro" },
  { lat: 31.2304, lng: 121.4737, src: "https://assets.aceternity.com/avatars/9.webp", label: "Shanghai" },
  { lat: 25.2048, lng: 55.2708, src: "https://assets.aceternity.com/avatars/10.webp", label: "Dubai" },
  { lat: -34.6037, lng: -58.3816, src: "https://assets.aceternity.com/avatars/11.webp", label: "Buenos Aires" },
  { lat: 1.3521, lng: 103.8198, src: "https://assets.aceternity.com/avatars/12.webp", label: "Singapore" },
  { lat: 37.5665, lng: 126.978, src: "https://assets.aceternity.com/avatars/13.webp", label: "Seoul" },
];

export function LandingGlobeCta() {
  return (
    <div className="lnd-globe-cta relative h-[420px] w-full overflow-hidden rounded-[2rem] border-[3.5px] border-[#c4b5fd] bg-gradient-to-br from-[#faf5ff] via-[#ede9fe] to-[#fce7f3] shadow-[0_8px_0_#a78bfa] dark:border-transparent dark:bg-neutral-950 dark:shadow-none dark:ring-1 dark:ring-white/10 md:h-[440px]">
      <div className="relative z-10 max-w-xl p-4 text-left md:max-w-2xl md:p-12 lg:max-w-3xl">
        <h2 className="game-font mb-4 max-w-2xl text-balance text-2xl font-extrabold tracking-tight text-neutral-900 md:text-5xl lg:text-6xl dark:text-white">
          Ready to play? 🎯
        </h2>
        <p className="mt-2 max-w-lg text-balance text-base text-neutral-600 md:mt-8 md:text-lg dark:text-neutral-400">
          Check your inbox for your quest link, or try a practice round first and meet your quiz buddy!
        </p>

        <div className="mt-4 flex flex-wrap gap-4 md:mt-8">
          <Button href="/subjects" variant="primary" size="lg">
            🎮 Start Practice Quest
          </Button>
          <Button href="/login" variant="secondary" size="lg">
            🔐 Sign in
          </Button>
        </div>
      </div>

      <div className="pointer-events-none absolute -right-64 -bottom-[22rem] z-0 h-[640px] w-[640px] md:-right-56 md:-bottom-[20rem] md:h-[720px] md:w-[720px]">
        <Globe3D
          className="h-full w-full"
          markers={markers}
          config={{
            bumpScale: 5,
            autoRotateSpeed: 0.3,
          }}
        />
      </div>
    </div>
  );
}
