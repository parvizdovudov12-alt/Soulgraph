import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useLanguage } from "@/lib/i18n";
import { AiSubscriptionSection } from "./control-panel/AiSubscriptionSection";
import { GoalSection } from "./control-panel/GoalSection";
import { LevelSection } from "./control-panel/LevelSection";
import { ProfileSection } from "./control-panel/ProfileSection";
import { getControlPanelText, getPeriodActionLabel } from "./control-panel/translations";
import { useTwoFactor } from "./control-panel/useTwoFactor";
import type { ControlPanelProps } from "./control-panel/types";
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
  leading,
}: ControlPanelProps & { leading?: ReactNode }) {
  const { language } = useLanguage();
  const [draftGoal, setDraftGoal] = useState(goal);
  const [draftDisplayName, setDraftDisplayName] = useState(profileDisplayName ?? "");
  const [draftBio, setDraftBio] = useState(profileBio ?? "");
  const [isEditingGoal, setIsEditingGoal] = useState(false);
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [profileExpanded, setProfileExpanded] = useState(false);
  const [goalSectionExpanded, setGoalSectionExpanded] = useState(true);
  const [goalEditorKick, setGoalEditorKick] = useState(0);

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
    if (!openGoalEditorToken && !goalEditorKick) {
      return;
    }

    setGoalSectionExpanded(true);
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

  return (
    <aside className="w-full border-t border-border bg-card p-3 md:p-4 lg:h-full lg:min-h-0 lg:border-l lg:border-t-0 lg:overflow-y-auto">
      <div className="flex flex-col gap-4">
        {leading ? <div className="order-1 hidden flex-col gap-4 lg:flex">{leading}</div> : null}
        {isAuthenticated ? (
          <div className="order-2 lg:order-3">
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
          </div>
        ) : null}

        <div className="order-3 lg:order-4">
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
        </div>

        <div className="order-4 lg:order-2">
        <AiSubscriptionSection
          t={t}
          isAuthenticated={isAuthenticated}
          hasGoal={Boolean(goal.trim())}
          eventCount={Array.isArray(news) ? news.length : 0}
          onRunAiAnalysis={onRunAiAnalysis}
          onAddEvent={onAddPositiveNews}
          onSetGoal={() => {
            setGoalSectionExpanded(true);
            setGoalEditorKick((current) => current + 1);
          }}
          aiGoalAnalysis={aiGoalAnalysis}
          isLoadingAiGoalAnalysis={isLoadingAiGoalAnalysis}
          aiGoalAnalysisError={aiGoalAnalysisError}
        />
        </div>

        <div className="order-5">
        <LevelSection t={t} levelProgress={levelProgress} />
        </div>
      </div>
    </aside>
  );
}
