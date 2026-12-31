import type { NewsEvent } from "@/components/LifeChart";

export interface GoalAnalysisEntry {
  id: string;
  direction: "toward" | "away" | "neutral";
  score: number;
  reason: string;
  dominantArea: string;
  text: string;
  time: number;
}

export interface GoalAnalysisResult {
  summary: string;
  towardEntries: GoalAnalysisEntry[];
  awayEntries: GoalAnalysisEntry[];
  neutralEntries: GoalAnalysisEntry[];
  suggestions: string[];
  totalEvents: number;
  stateScore: number;
  history: number[];
}

type GoalCoachLanguage = "ru" | "en";

function normalizeGoalKey(goal: string | null | undefined): string {
  return (goal ?? "").replace(/\s+/g, " ").trim();
}

function dominantAreaLabel(event: NewsEvent, language: GoalCoachLanguage): string {
  const scores = [
    ["mental", Math.abs(event.impact.mental)],
    ["physical", Math.abs(event.impact.physical)],
    ["moral", Math.abs(event.impact.moral)],
    ["financial", Math.abs(event.impact.financial)],
  ] as const;
  const top = [...scores].sort((a, b) => b[1] - a[1])[0][0];
  const ru = { mental: "фокус", physical: "энергия", moral: "отношения", financial: "финансы" };
  const en = { mental: "focus", physical: "energy", moral: "relationships", financial: "finance" };
  return (language === "en" ? en : ru)[top];
}

/**
 * Resolves an event's direction and score against the user's goal.
 * Uses the stored AI evaluation (USER -> GOAL -> ACTION -> AI -> {direction, score, advice})
 * when available for the current goal, and falls back to a simple sign-based rule
 * (negative -> away, positive -> toward) for unscored events.
 */
export function resolveGoalEventScore(
  event: NewsEvent,
  goalText: string,
): { direction: "toward" | "away" | "neutral"; score: number; advice: string; aiScored: boolean } {
  const goalKey = normalizeGoalKey(goalText);
  const dir = event.goalDirection;
  const matchesGoal = !event.goalEvaluatedFor || normalizeGoalKey(event.goalEvaluatedFor) === goalKey;

  if (matchesGoal && (dir === "toward" || dir === "away" || dir === "neutral")) {
    const score = typeof event.goalScore === "number" && Number.isFinite(event.goalScore)
      ? event.goalScore
      : dir === "toward" ? 2 : dir === "away" ? -2 : 0;
    return {
      direction: dir,
      score,
      advice: event.goalAdvice?.trim() ?? "",
      aiScored: true,
    };
  }

  const isNegative = event.type === "negative";
  return {
    direction: isNegative ? "away" : "toward",
    score: isNegative ? -2 : 2,
    advice: "",
    aiScored: false,
  };
}

export function analyzeGoalProgress(
  goalText: string,
  events: NewsEvent[],
  language: GoalCoachLanguage = "ru",
): GoalAnalysisResult | null {
  const goalKey = normalizeGoalKey(goalText);
  if (!goalKey) {
    return null;
  }

  const sortedEvents = [...events].sort((a, b) => Number(a.time) - Number(b.time));
  let stateScore = 0;
  const history: number[] = [];

  const entries: GoalAnalysisEntry[] = sortedEvents.map((event) => {
    const resolved = resolveGoalEventScore(event, goalKey);
    stateScore = stateScore * 0.95 + resolved.score;
    history.push(stateScore);

    const fallbackReason = language === "en"
      ? (resolved.direction === "toward" ? "moves you closer to the goal" : resolved.direction === "away" ? "pulls you away from the goal" : "neutral for the goal")
      : (resolved.direction === "toward" ? "приближает к цели" : resolved.direction === "away" ? "отдаляет от цели" : "нейтрально для цели");

    return {
      id: event.id || `${event.time}-${event.text}`,
      direction: resolved.direction,
      score: resolved.score,
      reason: resolved.advice || fallbackReason,
      dominantArea: dominantAreaLabel(event, language),
      text: event.text,
      time: Number(event.time),
    };
  });

  const towardEntries = entries.filter((entry) => entry.direction === "toward").sort((a, b) => b.score - a.score);
  const awayEntries = entries.filter((entry) => entry.direction === "away").sort((a, b) => a.score - b.score);
  const neutralEntries = entries.filter((entry) => entry.direction === "neutral");

  const summary =
    entries.length === 0
      ? language === "en"
        ? "There are no events in this period yet."
        : "За этот отрезок пока нет событий."
      : towardEntries.length > awayEntries.length
        ? language === "en"
          ? "Overall movement in this period leans toward your goal."
          : "За этот отрезок движение в целом идёт к цели."
        : awayEntries.length > towardEntries.length
          ? language === "en"
            ? "Setbacks outweigh forward steps in this period."
            : "За этот отрезок откаты перевешивают шаги к цели."
          : language === "en"
            ? "Movement in this period is balanced between progress and setbacks."
            : "За этот отрезок шаги вперёд и откаты уравновешивают друг друга.";

  const suggestions = entries
    .map((entry) => entry.reason)
    .filter((reason, index, arr) => reason.length > 24 && arr.indexOf(reason) === index)
    .slice(-3);

  return {
    summary,
    towardEntries,
    awayEntries,
    neutralEntries,
    suggestions,
    totalEvents: entries.length,
    stateScore,
    history,
  };
}
