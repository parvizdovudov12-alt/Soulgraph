import { QUICK_EVENT_PRESETS, type QuickEventPreset } from "@shared/quickEvents";
import { useLanguage } from "@/lib/i18n";

interface QuickLogBarProps {
  onLog: (preset: QuickEventPreset) => void;
  disabled?: boolean;
  compact?: boolean;
  wrap?: boolean;
  dense?: boolean;
}

export function QuickLogBar({ onLog, disabled = false, compact = false, wrap = false, dense = false }: QuickLogBarProps) {
  const { language } = useLanguage();
  const copy =
    language === "ru"
      ? { title: "Быстрая запись", hint: "Одно нажатие — событие уже на графике. Своё событие по-прежнему через + и −." }
      : { title: "Quick log", hint: "One tap puts the event on the chart. Use + and − for a custom entry." };

  return (
    <section className={compact ? "min-w-0 bg-black px-2 py-1" : "min-w-0 rounded-sm border border-white/10 bg-black px-3 py-2.5"} data-testid="quick-log">
      {compact ? null : (
        <>
          <div className="flex items-baseline justify-between gap-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#8a94a6]">{copy.title}</p>
          </div>
          <p className="mt-1 text-[11px] leading-snug text-[#b8c0cc]">{copy.hint}</p>
        </>
      )}
      <div className={compact ? `flex min-w-0 pb-0.5 ${dense ? "gap-1" : "gap-1.5"} ${wrap ? "flex-wrap" : "overflow-x-auto"}` : "mt-2 flex min-w-0 flex-wrap gap-1.5"}>
        {QUICK_EVENT_PRESETS.map((preset) => {
          const positive = preset.type === "positive";
          return (
            <button
              key={preset.id}
              type="button"
              disabled={disabled}
              onClick={() => onLog(preset)}
              className={`shrink-0 rounded-full border font-medium transition disabled:opacity-50 ${dense ? "px-1.5 py-px text-[10px] leading-4" : compact ? "px-2 py-0.5 text-[11px]" : "px-3 py-1.5 text-xs"} ${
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
