import { useEffect, useState } from "react";
import { Reorder } from "framer-motion";
import { Check, ChevronDown, Pin, PinOff, Plus, Trash2 } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { momentumFromAnalysis, type GoalMomentum } from "@shared/goalMomentum";
import type { GoalAnalysisResult } from "@/lib/goalCoach";
import { useLanguage } from "@/lib/i18n";
import type { DailyTask, TaskImpact } from "@/lib/localDashboardState";
import type { ControlPanelText } from "./types";

interface GoalSectionProps {
  t: ControlPanelText;
  goal: string;
  draftGoal: string;
  setDraftGoal: (value: string) => void;
  isEditingGoal: boolean;
  setIsEditingGoal: (value: boolean) => void;
  isSavingGoal: boolean;
  onGoalSave: (goal: string) => void;
  onGoalComplete: () => void;
  isGoalCompleted: boolean;
  goalAnalysis: GoalAnalysisResult | null;
  goalMomentum: GoalMomentum;
  showAnalysis: boolean;
  setShowAnalysis: (value: (current: boolean) => boolean) => void;
  periodActionLabel: string;
  periodShortLabel: string;
  dailyTasks: DailyTask[];
  todayKey: string;
  draftTask: string;
  draftTaskImpact: TaskImpact;
  onDraftTaskChange: (task: string) => void;
  onDraftTaskImpactChange: (impact: TaskImpact) => void;
  onAddDailyTask: () => void;
  onCompleteDailyTask: (task: DailyTask) => void;
  onDeleteDailyTask: (taskId: string) => void;
  onToggleDailyTaskPin: (taskId: string) => void;
  onReorderDailyTasks: (taskIds: string[]) => void;
}

const actionButtonClass = "h-7 min-w-0 flex-1 truncate rounded-md border border-white/10 bg-[#1e2329] px-1.5 text-[11px] font-medium text-[#eaecef] transition hover:bg-[#2b3139] disabled:opacity-40";

export function GoalSection({
  t,
  goal,
  draftGoal,
  setDraftGoal,
  isEditingGoal,
  setIsEditingGoal,
  isSavingGoal,
  onGoalSave,
  onGoalComplete,
  isGoalCompleted,
  goalAnalysis,
  goalMomentum,
  showAnalysis,
  setShowAnalysis,
  periodActionLabel,
  periodShortLabel,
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
}: GoalSectionProps) {
  const { language } = useLanguage();
  const hasGoal = Boolean(goal.trim());
  const [showFullGoal, setShowFullGoal] = useState(false);
  const towardEntries = goalAnalysis?.towardEntries.slice(0, 3) ?? [];
  const awayEntries = goalAnalysis?.awayEntries.slice(0, 3) ?? [];
  const periodMomentum = momentumFromAnalysis(goalAnalysis);
  const editLabel = languageSafeSetGoal(t.setGoal, hasGoal);
  const shortEdit = !hasGoal ? (language === "ru" ? "Поставить" : "Set") : (language === "ru" ? "Изменить" : "Edit");
  const shortDone = isGoalCompleted
    ? (language === "ru" ? "✓ Достигнута" : "✓ Reached")
    : (language === "ru" ? "Выполнена" : "Complete");
  const percentLabel = !hasGoal || goalMomentum.tone === "empty" ? "—" : `${goalMomentum.percent}%`;

  return (
    <>
      <section id="goal-section" data-testid="goal-section" className="border-t border-white/10 px-3 py-2 lg:px-2.5 lg:py-1.5">
        <div className="flex items-baseline gap-2">
          <button
            type="button"
            onClick={() => hasGoal && goal.trim().length > 35 && setShowFullGoal((current) => !current)}
            disabled={!hasGoal}
            className="min-w-0 flex-1 truncate text-left text-[13px] font-semibold text-white disabled:cursor-default"
            data-testid="button-toggle-full-goal"
            title={goal.trim() || t.goalNotSet}
          >
            {goal.trim() || t.goalNotSet}
          </button>
          {hasGoal ? (
            <span className="shrink-0 font-mono text-[12px] leading-none text-white" data-testid="goal-momentum-percent">
              {percentLabel}
            </span>
          ) : null}
        </div>

        {hasGoal && showFullGoal ? (
          <div className="mt-1.5 rounded-md bg-white/[0.03] px-2 py-1.5 text-[12px] leading-snug text-[#eaecef]" data-testid="full-goal-text">
            {goal.trim()}
          </div>
        ) : null}

        {hasGoal ? <GoalMomentumBar momentum={goalMomentum} language={language} /> : null}

        <div className="mt-2 flex gap-1.5">
          <button
            type="button"
            onClick={() => setIsEditingGoal(true)}
            className={`${actionButtonClass} ${isEditingGoal ? "border-[#f0b90b]/70 text-[#f0b90b]" : ""}`}
            data-testid={hasGoal ? "button-edit-goal" : "button-open-goal-editor"}
            aria-label={editLabel}
            title={editLabel}
          >
            {shortEdit}
          </button>
          {hasGoal ? (
            <>
              <button
                type="button"
                onClick={onGoalComplete}
                disabled={isGoalCompleted}
                className={`${actionButtonClass} ${isGoalCompleted ? "border-[#20b26c]/40 bg-[#13281f] text-[#20b26c] disabled:opacity-90" : ""}`}
                data-testid="button-complete-goal"
                aria-pressed={isGoalCompleted}
                aria-label={isGoalCompleted ? (language === "ru" ? "Цель достигнута" : "Goal reached") : t.completeGoal}
                title={isGoalCompleted ? (language === "ru" ? "Цель достигнута" : "Goal reached") : t.completeGoal}
              >
                {shortDone}
              </button>
              <button
                type="button"
                onClick={() => setShowAnalysis((current) => !current)}
                className={`${actionButtonClass} ${showAnalysis ? "border-[#f0b90b]/70 text-[#f0b90b]" : ""}`}
                data-testid="button-run-goal-analysis"
                aria-expanded={showAnalysis}
                aria-label={periodActionLabel}
                title={periodActionLabel}
              >
                {periodShortLabel}
              </button>
            </>
          ) : null}
        </div>

        {isEditingGoal ? (
          <div className="mt-2 space-y-2">
            <Textarea
              value={draftGoal}
              onChange={(event) => setDraftGoal(event.target.value)}
              placeholder={t.goalPlaceholder}
              className="min-h-[72px] border-white/10 bg-black/40 text-[13px]"
              data-testid="textarea-goal"
            />
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => {
                  onGoalSave(draftGoal.trim());
                  setIsEditingGoal(false);
                }}
                disabled={isSavingGoal}
                className="h-7 rounded-md bg-[#f0b90b] px-3 text-[12px] font-semibold text-black disabled:opacity-50"
                data-testid="button-save-goal"
              >
                {isSavingGoal ? t.saving : t.save}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftGoal(goal);
                  setIsEditingGoal(false);
                }}
                className="h-7 rounded-md border border-white/10 px-3 text-[12px] text-[#eaecef]"
                data-testid="button-cancel-goal"
              >
                {t.cancel}
              </button>
            </div>
          </div>
        ) : null}

        {showAnalysis ? (
          <div className="mt-2 border-t border-white/10 pt-2">
            {!hasGoal ? (
              <p className="text-[12px] text-[#eaecef]">{t.noGoal}</p>
            ) : !goalAnalysis ? (
              <p className="text-[12px] text-[#eaecef]">{t.analysisEmpty}</p>
            ) : (
              <div className="space-y-2">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wide text-[#848e9c]">{t.direction}</p>
                  <p className="mt-1 text-[12px] leading-snug text-[#eaecef]">{goalAnalysis.summary}</p>
                </div>
                <GoalMomentumBar momentum={periodMomentum} language={language} scope="period" />
                <div className="grid gap-2">
                  <GoalEntries title={t.toward} tone="positive" entries={towardEntries} />
                  <GoalEntries title={t.away} tone="negative" entries={awayEntries} />
                </div>
              </div>
            )}
          </div>
        ) : null}
      </section>

      <DailyTasksPanel
        t={t}
        tasks={dailyTasks}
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
    </>
  );
}

function compactCaption(momentum: GoalMomentum, language: "ru" | "en", scope: "window" | "period") {
  const windowSuffix = language === "ru" ? "30д" : "30d";
  const periodSuffix = language === "ru" ? "отрезок" : "range";
  const suffix = scope === "window" ? windowSuffix : periodSuffix;

  if (momentum.tone === "empty") {
    return language === "ru" ? `нет событий · ${suffix}` : `no events · ${suffix}`;
  }

  if (momentum.directional === 0) {
    return language === "ru" ? `вне цели · ${suffix}` : `off goal · ${suffix}`;
  }

  return language === "ru"
    ? `${momentum.toward}/${momentum.directional} к цели · ${suffix}`
    : `${momentum.toward}/${momentum.directional} to goal · ${suffix}`;
}

function GoalMomentumBar({
  momentum,
  language,
  scope = "window",
}: {
  momentum: GoalMomentum;
  language: "ru" | "en";
  scope?: "window" | "period";
}) {
  const percent = momentum.tone === "empty" ? 0 : momentum.percent;

  return (
    <div className={scope === "window" ? "mt-1.5" : ""} data-testid={scope === "window" ? "goal-momentum" : "goal-momentum-period"}>
      {scope === "period" ? (
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-[#848e9c]">
            {language === "ru" ? "Этот отрезок" : "This range"}
          </p>
          <span className="font-mono text-[11px] text-white">{momentum.tone === "empty" ? "—" : `${momentum.percent}%`}</span>
        </div>
      ) : null}
      <div className="h-0.5 overflow-hidden rounded-full bg-white/10">
        <div className="h-full rounded-full bg-[#0ecb81]" style={{ width: `${percent}%` }} />
      </div>
      <p className="mt-1 text-[11px] leading-none text-[#848e9c]">{compactCaption(momentum, language, scope)}</p>
    </div>
  );
}

function languageSafeSetGoal(label: string, isEdit: boolean) {
  if (label === "Set goal" || label === "Edit goal") {
    return isEdit ? "Edit goal" : "Set goal";
  }

  return isEdit ? "Изменить цель" : "Поставить цель";
}

function DailyTasksPanel({
  t,
  tasks,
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
}: {
  t: ControlPanelText;
  tasks: DailyTask[];
  todayKey: string;
  draftTask: string;
  draftTaskImpact: TaskImpact;
  onDraftTaskChange: (task: string) => void;
  onDraftTaskImpactChange: (impact: TaskImpact) => void;
  onAddDailyTask: () => void;
  onCompleteDailyTask: (task: DailyTask) => void;
  onDeleteDailyTask: (taskId: string) => void;
  onToggleDailyTaskPin: (taskId: string) => void;
  onReorderDailyTasks: (taskIds: string[]) => void;
}) {
  const { language } = useLanguage();
  const [isTasksExpanded, setIsTasksExpanded] = useState(false);
  const [pendingDeleteTaskId, setPendingDeleteTaskId] = useState<string | null>(null);
  const [draggedTaskId, setDraggedTaskId] = useState<string | null>(null);
  const [reorderTaskIds, setReorderTaskIds] = useState<string[]>([]);
  const impactItems = [
    { key: "mental" as const, label: t.focus },
    { key: "physical" as const, label: t.energy },
    { key: "moral" as const, label: t.relationships },
    { key: "financial" as const, label: t.finance },
  ];

  const hasTaskImpact = Object.values(draftTaskImpact).some((value) => value !== 0);
  const sortedTasks = [...tasks].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.orderIndex !== b.orderIndex) return a.orderIndex - b.orderIndex;
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  });
  const pinTaskLabel = t.pinTask ?? "Закрепить задачу";
  const unpinTaskLabel = t.unpinTask ?? "Открепить задачу";

  const completedTodayCount = tasks.filter((task) => task.completedDates.includes(todayKey)).length;
  const overdueCount = tasks.filter((task) => (task.missedDates ?? []).length > 0).length;

  const sortedTaskIds = sortedTasks.map((task) => task.id);
  const orderedTasks = reorderTaskIds.length === sortedTasks.length
    ? reorderTaskIds.map((taskId) => sortedTasks.find((task) => task.id === taskId)).filter((task): task is DailyTask => Boolean(task))
    : sortedTasks;

  useEffect(() => {
    setReorderTaskIds(sortedTaskIds);
  }, [sortedTaskIds.join("|")]);

  const finishDrag = (taskIds = reorderTaskIds) => {
    setDraggedTaskId(null);
    onReorderDailyTasks(taskIds);
  };

  return (
    <div>
      <button
        type="button"
        onClick={() => setIsTasksExpanded((current) => !current)}
        className="flex w-full items-center gap-2 border-t border-white/10 px-3 py-2 text-left lg:px-2.5 lg:py-1.5"
        data-testid="button-toggle-daily-tasks"
        aria-expanded={isTasksExpanded}
        aria-label={isTasksExpanded ? t.collapse : t.expand}
      >
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-white">
          {t.tasks} ({completedTodayCount}/{tasks.length})
        </span>
        {overdueCount > 0 ? <span className="shrink-0 text-[11px] text-[#f6465d]">{overdueCount} {t.overdueTasks}</span> : null}
        <ChevronDown className={`h-4 w-4 shrink-0 text-[#848e9c] transition-transform duration-200 ${isTasksExpanded ? "rotate-180" : ""}`} />
      </button>

      {isTasksExpanded ? (
        <div className="space-y-2 px-3 pb-2.5">
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              onAddDailyTask();
            }}
          >
            <div className="flex gap-1.5">
              <input
                value={draftTask}
                onChange={(event) => onDraftTaskChange(event.target.value)}
                placeholder={t.taskPlaceholder}
                className="min-w-0 flex-1 rounded-md border border-white/10 bg-black/40 px-2.5 py-1.5 text-[13px] text-white outline-none transition focus:border-[#f0b90b]"
                data-testid="input-daily-task"
              />
              <button
                type="submit"
                disabled={!draftTask.trim()}
                aria-label={t.addTask}
                data-testid="button-add-daily-task"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#f0b90b] text-black disabled:opacity-40"
              >
                <Plus className="h-4 w-4" />
              </button>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between gap-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-[#848e9c]">{t.taskImpact}</p>
                <span className="text-[10px] text-[#848e9c]">
                  {hasTaskImpact ? `${Object.values(draftTaskImpact).filter((value) => value !== 0).length}/4` : t.noImpact}
                </span>
              </div>
              <div className="grid grid-cols-4 gap-1">
                {impactItems.map((item) => (
                  <label key={item.key} className="min-w-0 space-y-0.5">
                    <span className="block truncate text-[10px] text-[#848e9c]">{item.label}</span>
                    <input
                      type="number"
                      min={-1000}
                      max={1000}
                      step={1}
                      value={draftTaskImpact[item.key]}
                      onChange={(event) => {
                        const value = Number(event.target.value);
                        onDraftTaskImpactChange({
                          ...draftTaskImpact,
                          [item.key]: Number.isFinite(value) ? Math.max(-1000, Math.min(1000, Math.round(value))) : 0,
                        });
                      }}
                      className="h-7 w-full rounded-md border border-white/10 bg-black/40 px-1 text-[12px] text-white outline-none transition focus:border-[#f0b90b]"
                      data-testid={`input-task-impact-${item.key}`}
                    />
                  </label>
                ))}
              </div>
            </div>
          </form>

          {tasks.length > 0 ? (
            <Reorder.Group axis="y" values={reorderTaskIds} onReorder={setReorderTaskIds} className="space-y-1.5">
              {orderedTasks.map((task) => {
                const completedToday = task.completedDates.includes(todayKey);
                const isOverdue = (task.missedDates ?? []).length > 0;

                return (
                  <Reorder.Item
                    key={task.id}
                    value={task.id}
                    data-daily-task-id={task.id}
                    layout
                    transition={{ type: "spring", stiffness: 520, damping: 38, mass: 0.7 }}
                    whileDrag={{ scale: 1.01, zIndex: 20 }}
                    onDragStart={() => setDraggedTaskId(task.id)}
                    onDragEnd={() => finishDrag()}
                    className={`flex cursor-grab touch-none select-none items-center gap-1.5 rounded-md border p-1.5 active:cursor-grabbing ${
                      draggedTaskId === task.id
                        ? "relative z-20 border-[#f0b90b]/50 bg-[#1e2329] shadow-[0_10px_24px_rgba(0,0,0,0.35)]"
                        : isOverdue
                          ? "border-[#f6465d]/40 bg-[#2a1518]"
                          : task.pinned
                            ? "border-[#f0b90b]/35 bg-[#f0b90b]/10"
                            : "border-white/10 bg-white/[0.03]"
                    }`}
                    title="Зажми и перетащи задачу"
                    data-testid={`daily-task-row-${task.id}`}
                  >
                    <button
                      type="button"
                      data-no-task-drag="true"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={() => onCompleteDailyTask(task)}
                      disabled={completedToday && !isOverdue}
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition ${
                        isOverdue
                          ? "border-[#f6465d]/40 bg-[#f6465d]/10 text-[#f6465d]"
                          : completedToday
                            ? "border-[#20b26c]/40 bg-[#13281f] text-[#20b26c]"
                            : "border-white/10 bg-white/5 text-[#848e9c] hover:text-white"
                      }`}
                      aria-label={isOverdue ? t.overdueTask : completedToday ? t.doneToday : t.completeTask}
                      data-testid={`button-complete-task-${task.id}`}
                    >
                      <Check className="h-3.5 w-3.5" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className={`whitespace-normal break-words text-[13px] leading-snug ${completedToday && !isOverdue ? "text-[#848e9c] line-through" : "text-white"}`}>{task.text}</p>
                      <p className={`mt-0.5 whitespace-normal break-words text-[10px] leading-snug ${isOverdue ? "text-[#f6465d]" : "text-[#848e9c]"}`}>
                        {isOverdue ? `${t.overdueTask}: ${task.missedDates[0]}` : completedToday ? t.doneToday : t.completeTask} - {formatTaskImpact(task.impact, t)}
                      </p>
                    </div>
                    <button
                      type="button"
                      data-no-task-drag="true"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={() => onToggleDailyTaskPin(task.id)}
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition ${
                        task.pinned
                          ? "border-[#f0b90b]/40 bg-[#f0b90b]/10 text-[#f0b90b]"
                          : "border-white/10 bg-white/5 text-[#848e9c] hover:text-white"
                      }`}
                      aria-label={task.pinned ? unpinTaskLabel : pinTaskLabel}
                      title={task.pinned ? unpinTaskLabel : pinTaskLabel}
                      data-testid={`button-pin-task-${task.id}`}
                    >
                      {task.pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      data-no-task-drag="true"
                      onPointerDown={(event) => event.stopPropagation()}
                      onClick={() => setPendingDeleteTaskId(task.id)}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/5 text-[#848e9c] transition hover:text-white"
                      aria-label={t.deleteTask}
                      data-testid={`button-delete-task-${task.id}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </Reorder.Item>
                );
              })}
            </Reorder.Group>
          ) : (
            <p className="text-[12px] text-[#848e9c]">{t.noTasks}</p>
          )}
        </div>
      ) : null}
      <AlertDialog open={Boolean(pendingDeleteTaskId)} onOpenChange={(open) => { if (!open) setPendingDeleteTaskId(null); }}>
        <AlertDialogContent data-testid="dialog-delete-task">
          <AlertDialogHeader>
            <AlertDialogTitle>{language === "ru" ? "Удалить задачу?" : "Delete task?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {language === "ru" ? "Ежедневная задача будет удалена." : "This daily task will be deleted."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{language === "ru" ? "Отмена" : "Cancel"}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingDeleteTaskId) onDeleteDailyTask(pendingDeleteTaskId);
                setPendingDeleteTaskId(null);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              data-testid="button-confirm-delete-task"
            >
              {language === "ru" ? "Удалить" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function formatTaskImpact(impact: TaskImpact, t: ControlPanelText) {
  const labels = [
    { key: "mental" as const, label: t.focus },
    { key: "physical" as const, label: t.energy },
    { key: "moral" as const, label: t.relationships },
    { key: "financial" as const, label: t.finance },
  ];
  const parts = labels
    .filter((item) => impact[item.key] !== 0)
    .map((item) => `${item.label} ${impact[item.key] > 0 ? "+" : ""}${impact[item.key]}`);

  return parts.length > 0 ? parts.join(", ") : t.noImpact;
}

function GoalEntries({
  title,
  tone,
  entries,
}: {
  title: string;
  tone: "positive" | "negative";
  entries: NonNullable<GoalAnalysisResult>["towardEntries"];
}) {
  const toneClasses = tone === "positive"
    ? "border-[#20b26c]/30 bg-[#13281f] text-[#20b26c]"
    : "border-[#f6465d]/30 bg-[#2a1518] text-[#f6465d]";

  return (
    <div className={`rounded-md border p-2.5 ${toneClasses}`}>
      <p className="text-[10px] font-semibold uppercase tracking-wide">{title}</p>
      <div className="mt-1.5 space-y-1.5">
        {entries.length > 0 ? (
          entries.map((entry) => (
            <div key={entry.id} className="text-[12px] text-[#eaecef]">
              <div className="font-medium">{entry.text}</div>
              <div className="text-[11px] text-[#848e9c]">{entry.reason}</div>
            </div>
          ))
        ) : (
          <p className="text-[12px] text-[#848e9c]">-</p>
        )}
      </div>
    </div>
  );
}
