export const GOAL_WINDOW_SECONDS = 30 * 24 * 60 * 60;

export interface GoalMomentumInput {
  toward: number;
  away: number;
  neutral: number;
}

export interface GoalMomentum {
  percent: number;
  toward: number;
  away: number;
  neutral: number;
  directional: number;
  tone: "empty" | "forward" | "back" | "flat";
}

export interface GoalMomentumAnalysis {
  towardEntries: readonly unknown[];
  awayEntries: readonly unknown[];
  neutralEntries: readonly unknown[];
}

function count(value: number | undefined): number {
  if (!Number.isFinite(value) || !value || value < 0) {
    return 0;
  }

  return Math.floor(value);
}

export function computeGoalMomentum(input: GoalMomentumInput | null | undefined): GoalMomentum {
  const toward = count(input?.toward);
  const away = count(input?.away);
  const neutral = count(input?.neutral);
  const directional = toward + away;
  const total = directional + neutral;

  if (total === 0) {
    return { percent: 0, toward, away, neutral, directional, tone: "empty" };
  }

  if (directional === 0) {
    return { percent: 50, toward, away, neutral, directional, tone: "flat" };
  }

  const percent = Math.round((toward / directional) * 100);
  const tone = percent >= 60 ? "forward" : percent <= 40 ? "back" : "flat";
  return { percent, toward, away, neutral, directional, tone };
}

export function momentumFromAnalysis(analysis: GoalMomentumAnalysis | null | undefined): GoalMomentum {
  if (!analysis) {
    return computeGoalMomentum(null);
  }

  return computeGoalMomentum({
    toward: analysis.towardEntries.length,
    away: analysis.awayEntries.length,
    neutral: analysis.neutralEntries.length,
  });
}

export function eventsInRecentWindow<T extends { time: unknown }>(
  events: readonly T[],
  nowUnix: number,
  windowSeconds = GOAL_WINDOW_SECONDS,
): T[] {
  if (!Number.isFinite(nowUnix) || !Number.isFinite(windowSeconds) || windowSeconds < 0) {
    return [];
  }

  const cutoff = nowUnix - windowSeconds;
  return events.filter((event) => {
    const time = typeof event.time === "number" ? event.time : Number(event.time);
    return Number.isFinite(time) && time >= cutoff;
  });
}
