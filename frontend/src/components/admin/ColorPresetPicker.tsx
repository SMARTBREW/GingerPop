"use client";

const PRESETS = [
  { name: "Peach", color: "#fff7ed", accent: "#ea580c" },
  { name: "Sky", color: "#eff6ff", accent: "#2563eb" },
  { name: "Mint", color: "#ecfdf5", accent: "#059669" },
  { name: "Lilac", color: "#f5f3ff", accent: "#7c3aed" },
  { name: "Rose", color: "#fff1f2", accent: "#e11d48" },
  { name: "Sand", color: "#fefce8", accent: "#ca8a04" },
] as const;

interface ColorPresetPickerProps {
  color: string;
  accent: string;
  onChange: (color: string, accent: string) => void;
}

export function ColorPresetPicker({ color, accent, onChange }: ColorPresetPickerProps) {
  const active =
    PRESETS.find((p) => p.color === color && p.accent === accent)?.name ?? null;

  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {PRESETS.map((preset) => (
        <button
          key={preset.name}
          type="button"
          onClick={() => onChange(preset.color, preset.accent)}
          className={`flex items-center gap-2 rounded-xl border-2 px-3 py-2.5 text-left transition ${
            active === preset.name
              ? "border-[#ea580c] bg-white shadow-sm dark:border-[var(--primary)]"
              : "border-[#fed7aa] bg-white/80 hover:border-[#fdba74] dark:border-[var(--border)] dark:bg-[var(--surface)]"
          }`}
        >
          <span
            className="h-8 w-8 shrink-0 rounded-lg border border-black/5"
            style={{ background: preset.color }}
            aria-hidden
          />
          <span className="text-sm font-bold text-[var(--kid-text)] dark:text-[var(--text)]">
            {preset.name}
          </span>
        </button>
      ))}
    </div>
  );
}
