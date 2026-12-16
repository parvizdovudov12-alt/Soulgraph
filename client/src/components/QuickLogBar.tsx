import { QUICK_EVENT_PRESETS, type QuickEventPreset } from "@shared/quickEvents";
import { useLanguage } from "@/lib/i18n";

interface QuickLogBarProps {
  onLog: (preset: QuickEventPreset) => void;
  disabled?: boolean;
}

export function QuickLogBar({ onLog, disabled = false }: QuickLogBarProps) {
  const { language } = useLanguage();
  const copy =
    language === "ru"
      ? { title: "Быстрая запись", hint: "Одно нажатие — событие уже на графике. Своё событие по-прежнему через + и −." }
      : { title: "Quick log", hint: "One tap puts the event on the chart. Use + and − for a custom entry." };

  return (
    <section className="min-w-0 rounded-sm border border-white/10 bg-black px-3 py-2.5" data-testid="quick-log">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#8a94a6]">{copy.title}</p>
      </div>
      <p className="mt-1 text-[11px] leading-snug text-[#b8c0cc]">{copy.hint}</p>
      <div className="mt-2 flex min-w-0 flex-wrap gap-1.5">
        {QUICK_EVENT_PRESETS.map((preset) => {
          const positive = preset.type === "positive";
          return (
            <button
              key={preset.id}
              type="button"
              disabled={disabled}
              onClick={() => onLog(preset)}
              className={`rounded-full border px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
                positive
                  ? "border-[#22ab94]/45 bg-[#22ab94]/12 text-[#d8fff0] hover:bg-[#22ab94]/22"
                  : "border-[#F23645]/40 bg-[#F23645]/10 text-[#ffd7db] hover:bg-[#F23645]/18"
              }`}
              data-testid={`button-quick-event-${preset.id}`}
            >
              {preset.text[language]}
            </button>
          );
        })}
      </div>
    </section>
  );
}
