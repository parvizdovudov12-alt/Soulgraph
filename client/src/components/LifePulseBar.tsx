import type { LifePulse } from "@shared/lifePulse";
import { pluralDays } from "@shared/lifePulse";
import { useLanguage } from "@/lib/i18n";

const WEEKDAY_LABELS = {
  ru: ["вс", "пн", "вт", "ср", "чт", "пт", "сб"],
  en: ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"],
} as const;

interface LifePulseBarProps {
  pulse: LifePulse;
}

function dayTone(day: LifePulse["days"][number]) {
  if (!day.logged) return "bg-white/10";
  if (day.positive > day.negative) return "bg-[#22AB94]";
  if (day.negative > day.positive) return "bg-[#F23645]";
  return "bg-[#F6C453]";
}

export function LifePulseBar({ pulse }: LifePulseBarProps) {
  const { language } = useLanguage();
  const labels = WEEKDAY_LABELS[language];
  const dayWord = pluralDays(pulse.streak, language);

  const copy =
    language === "ru"
      ? {
          streak: "Серия",
          week: "7 дней",
          quiet: "На этой неделе ещё тихо",
          start: "Один день подряд начнётся с сегодняшней записи.",
          kept: "Сегодня уже отмечено.",
          pending: "Сегодня ещё не отмечено. Запись сохранит серию.",
          first: "Первый день. Завтра серия станет длиннее.",
        }
      : {
          streak: "Streak",
          week: "7 days",
          quiet: "Quiet week so far",
          start: "One logged day starts the streak.",
          kept: "Today is already logged.",
          pending: "Nothing logged today yet. An entry keeps the streak.",
          first: "Day one. Tomorrow the streak grows.",
        };

  const hint =
    pulse.streak === 0
      ? copy.start
      : pulse.streak === 1 && pulse.loggedToday
        ? copy.first
        : pulse.loggedToday
          ? copy.kept
          : copy.pending;

  const weekLine =
    pulse.weekPositive + pulse.weekNegative === 0
      ? copy.quiet
      : null;

  return (
    <section
      className="rounded-sm border border-white/10 bg-black px-3 py-2.5 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]"
      data-testid="life-pulse"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#8a94a6]">{copy.streak}</p>
          <p className="mt-0.5 text-sm font-semibold">
            <span className="font-mono text-lg text-[#34f0bc]" data-testid="life-pulse-streak">{pulse.streak}</span>
            <span className="ml-1.5 text-[#d5ddd8]">{dayWord}</span>
          </p>
          <p className="mt-0.5 text-[11px] leading-snug text-[#b8c0cc]">{hint}</p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[#8a94a6]">{copy.week}</p>
          {weekLine ? (
            <p className="mt-1 max-w-[9rem] text-[11px] leading-snug text-[#b8c0cc]">{weekLine}</p>
          ) : (
            <p className="mt-1 font-mono text-sm" data-testid="life-pulse-week">
              <span className={pulse.weekPositive > 0 ? "text-[#22AB94]" : "text-[#8a94a6]"}>+{pulse.weekPositive}</span>
              <span className="text-[#8a94a6]"> / </span>
              <span className={pulse.weekNegative > 0 ? "text-[#F23645]" : "text-[#8a94a6]"}>−{pulse.weekNegative}</span>
            </p>
          )}
        </div>
      </div>
      <div className="mt-2.5 grid grid-cols-7 gap-1.5" data-testid="life-pulse-days">
        {pulse.days.map((day, index) => {
          const isToday = index === pulse.days.length - 1;
          return (
            <div key={day.key} className="flex min-w-0 flex-col items-center gap-1" title={day.key}>
              <div className={`h-1.5 w-full rounded-sm ${dayTone(day)} ${isToday ? "ring-1 ring-white/50" : ""}`} />
              <span className={`text-[10px] ${isToday ? "text-white" : "text-[#8a94a6]"}`}>{labels[day.weekdayIndex]}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
