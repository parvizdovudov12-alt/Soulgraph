import { useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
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
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const copy =
    language === "ru"
      ? { title: "Быстрая запись", hint: "Одно нажатие — событие уже на графике. Своё событие по-прежнему через + и −.", more: "Прокрутить быстрые события" }
      : { title: "Quick log", hint: "One tap puts the event on the chart. Use + and − for a custom entry.", more: "Scroll quick events" };

  const horizontal = compact && !wrap;

  useEffect(() => {
    if (!horizontal) {
      setCanScrollRight(false);
      return;
    }
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      setCanScrollRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 8);
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      el.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [horizontal, language]);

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
      <div className="relative min-w-0">
        <div
          ref={scrollRef}
          className={compact ? `flex min-w-0 pb-0.5 ${dense ? "gap-1" : "gap-1.5"} ${wrap ? "flex-wrap" : "overflow-x-auto pr-7"}` : "mt-2 flex min-w-0 flex-wrap gap-1.5"}
        >
          {QUICK_EVENT_PRESETS.map((preset) => {
            const positive = preset.type === "positive";
            return (
              <button
                key={preset.id}
                type="button"
                disabled={disabled}
                onClick={() => onLog(preset)}
                className={`shrink-0 rounded-full border font-medium transition disabled:opacity-50 ${dense ? "px-1.5 py-0.5 text-[10px] leading-4" : compact ? "px-2.5 py-1 text-[11px] leading-4" : "px-3 py-1.5 text-xs"} ${
                  positive
                    ? "border-[#22ab94]/45 bg-[#22ab94]/12 text-[#d8fff0] hover:bg-[#22ab94]/22"
                    : "border-[#F23645]/40 bg-[#F23645]/10 text-[#ffd7db] hover:bg-[#F23645]/18"
                }`}
                data-testid={`button-quick-event-${preset.id}`}
              >
                <span className="mr-0.5 opacity-80">{positive ? "+" : "−"}</span>
                {preset.text[language]}
              </button>
            );
          })}
        </div>
        {horizontal && canScrollRight ? (
          <button
            type="button"
            onClick={() => scrollRef.current?.scrollBy({ left: 140, behavior: "smooth" })}
            aria-label={copy.more}
            title={copy.more}
            data-testid="button-quick-log-more"
            className="absolute inset-y-0 right-0 flex items-center bg-gradient-to-l from-black via-black/90 to-transparent pl-4 pr-0.5 text-[#848e9c] hover:text-white"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        ) : null}
      </div>
    </section>
  );
}
