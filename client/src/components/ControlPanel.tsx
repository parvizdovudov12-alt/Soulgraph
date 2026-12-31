import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useLanguage } from "@/lib/i18n";
import { AiSubscriptionSection, PremiumButton, PremiumStatus, usePremiumModel } from "./control-panel/AiSubscriptionSection";
import { GoalSection } from "./control-panel/GoalSection";
import { LevelSection } from "./control-panel/LevelSection";
import { ProfileSection } from "./control-panel/ProfileSection";
import { getControlPanelText, getPeriodActionLabel, getPeriodShortLabel } from "./control-panel/translations";
import { useTwoFactor } from "./control-panel/useTwoFactor";
import type { ControlPanelProps } from "./control-panel/types";
import type { LifeAdvisorController } from "@/hooks/useLifeAdvisor";
import { usePeriodGoalAnalysis } from "@/hooks/usePeriodGoalAnalysis";
import { timeframeWindowSeconds } from "@shared/chartTime";
import type { NewsEvent } from "@/components/LifeChart";
export type { AiGoalAnalysisResult } from "./control-panel/types";

export default function ControlPanel({
  news,
  onAddPositiveNews,
  isAuthenticated,
  avatarUrl,
  tokenName,
  profileDisplayName,
  profileBio,
  twoFactorEnabled,
  goal,
  onGoalSave,
  onGoalComplete,
  isGoalCompleted,
  isSavingGoal,
  onProfileSave,
  isSavingProfile,
  goalAnalysis,
  goalMomentum,
  openGoalEditorToken = 0,
  analysisTimeframe,
  levelProgress,
  dailyTasks,
  todayKey,
  draftTask,
  draftTaskImpact,
  onDraftTaskChange,
  onDraftTaskImpactChange,
  onAddDailyTask,
  onCompleteDailyTask,
  onDeleteDailyTask,
  onToggleDailyTaskPin,
  onReorderDailyTasks,
  leading,
  footer,
  advisor,
}: ControlPanelProps & { leading?: ReactNode; footer?: ReactNode; advisor: LifeAdvisorController }) {
  const { language } = useLanguage();
  const [draftGoal, setDraftGoal] = useState(goal);
  const [draftDisplayName, setDraftDisplayName] = useState(profileDisplayName ?? "");
  const [draftBio, setDraftBio] = useState(profileBio ?? "");
  const [isEditingGoal, setIsEditingGoal] = useState(false);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [profileExpanded, setProfileExpanded] = useState(false);
  const [goalEditorKick, setGoalEditorKick] = useState(0);

  const t = useMemo(() => getControlPanelText(language, Boolean(goal.trim())), [goal, language]);
  const twoFactor = useTwoFactor(twoFactorEnabled, t);
  const premium = usePremiumModel(isAuthenticated);
  const periodEvents = useMemo<NewsEvent[]>(() => {
    const list = Array.isArray(news) ? (news as NewsEvent[]) : [];
    if (list.length === 0) return [];
    const windowSec = timeframeWindowSeconds(analysisTimeframe);
    if (windowSec === null) return list;
    const latest = Math.max(...list.map((e) => Number(e.time)));
    return list.filter((e) => Number(e.time) >= latest - windowSec);
  }, [news, analysisTimeframe]);
  const periodAnalysis = usePeriodGoalAnalysis({
    enabled: showAnalysis,
    isAuthenticated,
    goal,
    timeframe: analysisTimeframe,
    language,
    periodEvents,
  });

  useEffect(() => {
    setDraftGoal(goal);
  }, [goal]);

  useEffect(() => {
    setDraftDisplayName(profileDisplayName ?? "");
  }, [profileDisplayName]);

  useEffect(() => {
    setDraftBio(profileBio ?? "");
  }, [profileBio]);

  useEffect(() => {
    if (!openGoalEditorToken && !goalEditorKick) {
      return;
    }

    setIsEditingGoal(true);
    const frame = requestAnimationFrame(() => {
      document.getElementById("goal-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [openGoalEditorToken, goalEditorKick]);

  const periodActionLabel = useMemo(
    () => getPeriodActionLabel(analysisTimeframe, language),
    [analysisTimeframe, language],
  );
  const periodShortLabel = useMemo(
    () => getPeriodShortLabel(analysisTimeframe, language),
    [analysisTimeframe, language],
  );
  const levelRow = (
    <>
      <LevelSection t={t} levelProgress={levelProgress} trailing={<PremiumStatus model={premium} />} />
      {premium.hasError ? <p className="mt-1.5 text-[11px] leading-snug text-[#f6465d]">{premium.errorText}</p> : null}
    </>
  );

  return (
    <aside className="w-full border-t border-border bg-card p-3 md:p-4 lg:flex lg:h-full lg:min-h-0 lg:flex-col lg:overflow-hidden lg:border-l lg:border-t-0 lg:p-2.5">
      <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1 lg:gap-2.5 lg:overflow-y-auto">
        {leading ? <div className="hidden flex-col gap-4 lg:flex lg:shrink-0 lg:gap-2.5">{leading}</div> : null}
        <section className="overflow-hidden rounded-lg border border-white/10 bg-[#0b0e11] lg:shrink-0" data-testid="cabinet-card">
          <div className="px-3 py-2 lg:px-2.5 lg:py-1.5">
            {isAuthenticated ? (
              <ProfileSection
                t={t}
                avatarUrl={avatarUrl}
                tokenName={tokenName}
                profileDisplayName={profileDisplayName}
                profileBio={profileBio}
                draftDisplayName={draftDisplayName}
                setDraftDisplayName={setDraftDisplayName}
                draftBio={draftBio}
                setDraftBio={setDraftBio}
                isExpanded={profileExpanded}
                onToggleExpanded={() => setProfileExpanded((current) => !current)}
                isEditing={isEditingProfile}
                onEdit={() => setIsEditingProfile(true)}
                onCancelEdit={() => setIsEditingProfile(false)}
                onProfileSave={onProfileSave}
                isSavingProfile={isSavingProfile}
                twoFactor={twoFactor}
                headerTrailing={<PremiumButton model={premium} />}
              >
                {levelRow}
              </ProfileSection>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2">
                  <p className="min-w-0 truncate text-[13px] font-semibold text-white">{t.profile}</p>
                  <PremiumButton model={premium} />
                </div>
                {levelRow}
              </>
            )}
          </div>

          <GoalSection
            t={t}
            goal={goal}
            draftGoal={draftGoal}
            setDraftGoal={setDraftGoal}
            isEditingGoal={isEditingGoal}
            setIsEditingGoal={setIsEditingGoal}
            isSavingGoal={isSavingGoal}
            onGoalSave={onGoalSave}
            onGoalComplete={onGoalComplete}
            isGoalCompleted={isGoalCompleted}
            goalAnalysis={goalAnalysis}
            periodAnalysis={periodAnalysis}
            goalMomentum={goalMomentum}
            showAnalysis={showAnalysis}
            setShowAnalysis={setShowAnalysis}
            periodActionLabel={periodActionLabel}
            periodShortLabel={periodShortLabel}
            dailyTasks={dailyTasks}
            todayKey={todayKey}
            draftTask={draftTask}
            draftTaskImpact={draftTaskImpact}
            onDraftTaskChange={onDraftTaskChange}
            onDraftTaskImpactChange={onDraftTaskImpactChange}
            onAddDailyTask={onAddDailyTask}
            onCompleteDailyTask={onCompleteDailyTask}
            onDeleteDailyTask={onDeleteDailyTask}
            onToggleDailyTaskPin={onToggleDailyTaskPin}
            onReorderDailyTasks={onReorderDailyTasks}
          />

          <AiSubscriptionSection
            t={t}
            isAuthenticated={isAuthenticated}
            hasGoal={Boolean(goal.trim())}
            eventCount={Array.isArray(news) ? news.length : 0}
            onAddEvent={onAddPositiveNews}
            onSetGoal={() => setGoalEditorKick((current) => current + 1)}
            advisor={advisor}
          />
        </section>
      </div>
      {footer ? <div className="hidden shrink-0 pt-2 lg:block">{footer}</div> : null}
    </aside>
  );
}
