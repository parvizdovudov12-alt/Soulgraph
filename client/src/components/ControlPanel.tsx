import { useEffect, useMemo, useState } from "react";
import HumanStateModel from "./HumanStateModel";
import { useLanguage } from "@/lib/i18n";
import { GoalSection } from "./control-panel/GoalSection";
import { LevelSection } from "./control-panel/LevelSection";
import { PremiumSection } from "./control-panel/PremiumSection";
import { PortfolioSection } from "./control-panel/PortfolioSection";
import { ProfileSection } from "./control-panel/ProfileSection";
import { getControlPanelText, getPeriodActionLabel } from "./control-panel/translations";
import { useTwoFactor } from "./control-panel/useTwoFactor";
import type { ControlPanelProps } from "./control-panel/types";
export type { AiGoalAnalysisResult } from "./control-panel/types";

export default function ControlPanel({
  currentValues,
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
  aiGoalAnalysis,
  isLoadingAiGoalAnalysis,
  aiGoalAnalysisError,
  onRunAiAnalysis,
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
}: ControlPanelProps) {
  const { language } = useLanguage();
  const [draftGoal, setDraftGoal] = useState(goal);
  const [draftDisplayName, setDraftDisplayName] = useState(profileDisplayName ?? "");
  const [draftBio, setDraftBio] = useState(profileBio ?? "");
  const [isEditingGoal, setIsEditingGoal] = useState(false);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [profileExpanded, setProfileExpanded] = useState(false);
  const [goalSectionExpanded, setGoalSectionExpanded] = useState(true);

  const t = useMemo(() => getControlPanelText(language, Boolean(goal.trim())), [goal, language]);
  const twoFactor = useTwoFactor(twoFactorEnabled, t);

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
    if (!openGoalEditorToken) {
      return;
    }

    setGoalSectionExpanded(true);
    setIsEditingGoal(true);
    const frame = requestAnimationFrame(() => {
      document.getElementById("goal-section")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [openGoalEditorToken]);

  const periodActionLabel = useMemo(
    () => getPeriodActionLabel(analysisTimeframe, language),
    [analysisTimeframe, language],
  );

  const humanState = {
    mental: currentValues.mental > 0 ? "good" : "bad",
    spiritual: currentValues.moral > 0 ? "good" : "bad",
    financial: currentValues.financial > 0 ? "good" : "bad",
    physical: currentValues.physical > 0 ? "good" : "bad",
  } as const;

  return (
    <aside className="w-full border-t border-border bg-card p-3 md:p-4 lg:h-full lg:min-h-0 lg:border-l lg:border-t-0 lg:overflow-y-auto">
      <div className="space-y-4">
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
          />
        ) : null}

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
          goalMomentum={goalMomentum}
          showAnalysis={showAnalysis}
          setShowAnalysis={setShowAnalysis}
          periodActionLabel={periodActionLabel}
          isExpanded={goalSectionExpanded}
          setIsExpanded={setGoalSectionExpanded}
          aiGoalAnalysis={aiGoalAnalysis}
          isLoadingAiGoalAnalysis={isLoadingAiGoalAnalysis}
          aiGoalAnalysisError={aiGoalAnalysisError}
          onRunAiAnalysis={onRunAiAnalysis}
          eventCount={Array.isArray(news) ? news.length : 0}
          onAddEvent={onAddPositiveNews}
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

        <LevelSection t={t} levelProgress={levelProgress} />

        <PremiumSection isAuthenticated={isAuthenticated} />

        <section className="rounded-lg border border-border bg-background/50 p-2" data-testid="human-state-balance">
          <HumanStateModel {...humanState} />
        </section>

        <PortfolioSection isAuthenticated={isAuthenticated} />
      </div>
    </aside>
  );
}
