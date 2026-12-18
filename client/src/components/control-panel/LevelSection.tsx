import type { ReactNode } from "react";
import { useLanguage } from "@/lib/i18n";
import type { LevelProgress } from "@/lib/levelSystem";
import type { ControlPanelText } from "./types";

interface LevelSectionProps {
  t: ControlPanelText;
  levelProgress: LevelProgress;
  trailing?: ReactNode;
}

export function LevelSection({ t, levelProgress, trailing }: LevelSectionProps) {
  const { language } = useLanguage();
  const levelLabel = language === "ru" ? `Ур. ${levelProgress.level}` : `Lv. ${levelProgress.level}`;
  const pill = `${levelLabel} · ${levelProgress.rankName} · ${levelProgress.xp}/${levelProgress.xpToNextLevel} XP`;
  const width = Math.max(levelProgress.progress > 0 ? 4 : 0, Math.min(100, levelProgress.progress));

  return (
    <div className="mt-1.5" data-testid="level-section">
      <div className="flex items-center justify-between gap-2">
        <p className="min-w-0 truncate text-[11px] leading-none text-[#848e9c]" title={`${pill}. ${t.levelHint}`}>
          {pill}
        </p>
        {trailing}
      </div>
      <div
        className="mt-1.5 h-0.5 overflow-hidden rounded-full bg-white/10"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(levelProgress.progress)}
        aria-label={`${t.levelProgress}: ${levelProgress.xp}/${levelProgress.xpToNextLevel} XP`}
        title={t.levelHint}
      >
        <div className="h-full rounded-full bg-[#f0b90b]" style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}
