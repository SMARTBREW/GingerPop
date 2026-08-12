"use client";

const SUBJECT_ICONS = ["📚", "🔢", "🌍", "⚽", "🎨", "🔬", "📖", "🧮", "🎵", "💻", "🏛️", "🌱"] as const;

interface IconPickerProps {
  value: string;
  onChange: (emoji: string) => void;
}

export function IconPicker({ value, onChange }: IconPickerProps) {
  return (
    <div className="flex flex-wrap gap-2">
      {SUBJECT_ICONS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          onClick={() => onChange(emoji)}
          className={`flex h-12 w-12 items-center justify-center rounded-xl border-2 text-2xl transition ${
            value === emoji
              ? "border-[#ea580c] bg-[#ffedd5] shadow-sm"
              : "border-[#fed7aa] bg-white hover:border-[#fdba74] dark:border-[var(--border)] dark:bg-[var(--surface)]"
          }`}
          aria-label={`Use ${emoji} icon`}
          aria-pressed={value === emoji}
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}
