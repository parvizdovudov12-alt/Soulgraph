import type { AdvisorAction, AdvisorCategory, AdvisorGoal, AdvisorInput, AdvisorProgressLog } from "./ai-advisor";

export const SOULGRAPH_ADVISOR_CATEGORIES: AdvisorCategory[] = [
  { id: "work", name: "Работа" },
  { id: "family", name: "Семья" },
  { id: "sport", name: "Спорт и здоровье" },
  { id: "growth", name: "Развитие" },
  { id: "rest", name: "Отдых" },
  { id: "personal", name: "Личное" },
];

const DEFAULT_EVENT_MINUTES = 30;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface SoulgraphAdvisorEvent {
  id: string;
  time: number;
  type: string;
  text: string;
  impactMental: number;
  impactPhysical: number;
  impactMoral: number;
  impactFinancial: number;
  goalDirection?: string | null;
  goalScore?: number | null;
  goalAdvice?: string | null;
}

export interface SoulgraphAdvisorTask {
  id: string;
  text: string;
  impact: { mental: number; physical: number; moral: number; financial: number };
  completedDates: string[];
  missedDates?: string[];
  createdAt?: Date | string | null;
}

export interface SoulgraphAdvisorProfile {
  goal?: string | null;
  createdAt?: Date | string | null;
  updatedAt?: Date | string | null;
}

export interface SoulgraphAdvisorSource {
  today: string;
  timezoneOffsetMinutes?: number;
  events: SoulgraphAdvisorEvent[];
  tasks?: SoulgraphAdvisorTask[];
  profile?: SoulgraphAdvisorProfile | null;
  timeframe?: { from?: string; to?: string };
  question?: string;
}

const CATEGORY_KEYWORDS: Array<{ id: string; patterns: RegExp }> = [
  { id: "rest", patterns: /(отдых|сон|спал|спать|сплю|лёг|лег вовремя|восстан|пауза|без экрана|sleep|slept|rest|nap|bedtime)/i },
  { id: "sport", patterns: /(спорт|трен|бег|зал|прогул|зарядк|йог|фитнес|training|workout|\brun\b|gym|walk|yoga)/i },
  { id: "work", patterns: /(работ|карьер|бизнес|проект|офис|deep work|\bwork\b|career|\bjob\b)/i },
  { id: "family", patterns: /(семь|близк|друз|отнош|мама|папа|дет|people|family|friend)/i },
  { id: "growth", patterns: /(уч[её]б|учеб|книг|курс|развит|study|learn|\bread\b|course)/i },
];

export function isAdvisorDate(value: unknown): value is string {
  return typeof value === "string" && DATE_RE.test(value);
}

export function localToday(now = new Date(), timezoneOffsetMinutes?: number): string {
  return formatLocalDateTime(Math.floor(now.getTime() / 1000), timezoneOffsetMinutes).date;
}

export function formatLocalDateTime(unixSeconds: number, timezoneOffsetMinutes?: number): { date: string; time: string } {
  const date = Number.isFinite(timezoneOffsetMinutes)
    ? new Date(unixSeconds * 1000 - Number(timezoneOffsetMinutes) * 60_000)
    : new Date(unixSeconds * 1000);
  const useUtc = Number.isFinite(timezoneOffsetMinutes);
  const year = useUtc ? date.getUTCFullYear() : date.getFullYear();
  const month = String((useUtc ? date.getUTCMonth() : date.getMonth()) + 1).padStart(2, "0");
  const day = String(useUtc ? date.getUTCDate() : date.getDate()).padStart(2, "0");
  const hours = String(useUtc ? date.getUTCHours() : date.getHours()).padStart(2, "0");
  const minutes = String(useUtc ? date.getUTCMinutes() : date.getMinutes()).padStart(2, "0");
  return { date: `${year}-${month}-${day}`, time: `${hours}:${minutes}` };
}

export function parseDurationMinutes(text: string): number | null {
  const hoursMatch = text.match(/(\d+(?:[.,]\d+)?)\s*(?:ч(?:ас(?:а|ов)?)?|hours?|\bh\b)/i);
  if (hoursMatch) {
    const hours = Number(hoursMatch[1].replace(",", "."));
    if (Number.isFinite(hours) && hours > 0) {
      return clamp(Math.round(hours * 60), 5, 16 * 60);
    }
  }

  const minutesMatch = text.match(/(\d+)\s*(?:мин(?:ут[аы]?)?|minutes?|\bmin\b)/i);
  if (minutesMatch) {
    const minutes = Number(minutesMatch[1]);
    if (Number.isFinite(minutes) && minutes > 0) {
      return clamp(minutes, 5, 16 * 60);
    }
  }

  return null;
}

export function energyScoreFromEvent(event: Pick<SoulgraphAdvisorEvent, "type" | "impactMental" | "impactPhysical" | "impactMoral" | "impactFinancial">): number {
  const net = safeImpact(event.impactMental) + safeImpact(event.impactPhysical) + safeImpact(event.impactMoral) + safeImpact(event.impactFinancial);
  const negative = event.type === "negative" || net < 0;

  if (net === 0) {
    return negative ? 2 : 4;
  }

  if (negative) {
    return clamp(Math.round(2.5 + net / 20), 1, 3);
  }

  return clamp(Math.round(3.5 + net / 20), 3, 5);
}

export function classifyAdvisorCategory(text: string, impact: { mental: number; physical: number; moral: number; financial: number }): string {
  const normalized = text.trim();
  for (const entry of CATEGORY_KEYWORDS) {
    if (entry.patterns.test(normalized)) {
      return entry.id;
    }
  }

  const scores = [
    { id: "growth", value: Math.abs(safeImpact(impact.mental)) },
    { id: "sport", value: Math.abs(safeImpact(impact.physical)) },
    { id: "family", value: Math.abs(safeImpact(impact.moral)) },
    { id: "work", value: Math.abs(safeImpact(impact.financial)) },
  ].sort((a, b) => b.value - a.value);

  if (scores[0] && scores[0].value > 0 && scores[0].value > (scores[1]?.value ?? 0)) {
    return scores[0].id;
  }

  return "personal";
}

export function parseGoalTarget(goalText: string): Pick<AdvisorGoal, "targetType" | "targetValue" | "deadline"> {
  const text = goalText.trim();
  const deadlineMatch = text.match(/(\d{4}-\d{2}-\d{2})/);
  const weeklyHours = text.match(/(\d+(?:[.,]\d+)?)\s*(?:ч(?:ас(?:а|ов)?)?|hours?).{0,24}(?:в\s*недел|\/\s*нед|per week|a week)/i);
  if (weeklyHours) {
    return { targetType: "weekly_hours", targetValue: positiveNumber(weeklyHours[1], 1), deadline: deadlineMatch?.[1] ?? null };
  }

  const totalHours = text.match(/(\d+(?:[.,]\d+)?)\s*(?:ч(?:ас(?:а|ов)?)?|hours?)/i);
  if (totalHours) {
    return {
      targetType: deadlineMatch ? "deadline" : "total_hours",
      targetValue: positiveNumber(totalHours[1], 1),
      deadline: deadlineMatch?.[1] ?? null,
    };
  }

  const countMatch = text.match(/(\d+)\s*(?:раз(?:а)?|times?)/i) ?? text.match(/(\d+).{0,24}(?:раз(?:а)?|times)/i);
  if (countMatch) {
    return { targetType: "count", targetValue: positiveNumber(countMatch[1], 1), deadline: deadlineMatch?.[1] ?? null };
  }

  if (deadlineMatch) {
    return { targetType: "deadline", targetValue: 1, deadline: deadlineMatch[1] };
  }

  // Soulgraph stores a free-text goal without a numeric target.
  // Count related journal actions against a weekly cadence of one action per day.
  return { targetType: "count", targetValue: 7, deadline: null };
}

export function mapSoulgraphToAdvisorInput(source: SoulgraphAdvisorSource): AdvisorInput {
  const today = isAdvisorDate(source.today) ? source.today : localToday(new Date(), source.timezoneOffsetMinutes);
  const categories = [...SOULGRAPH_ADVISOR_CATEGORIES];
  const actions: AdvisorAction[] = [];

  for (const event of source.events) {
    if (!event || typeof event.id !== "string" || !Number.isFinite(event.time) || typeof event.text !== "string") {
      continue;
    }

    const text = event.text.replace(/\s+/g, " ").trim();
    if (!text) continue;

    const local = formatLocalDateTime(event.time, source.timezoneOffsetMinutes);
    if (local.date > today) continue;

    const impact = {
      mental: safeImpact(event.impactMental),
      physical: safeImpact(event.impactPhysical),
      moral: safeImpact(event.impactMoral),
      financial: safeImpact(event.impactFinancial),
    };

    actions.push({
      id: event.id.slice(0, 80),
      title: text.slice(0, 180),
      categoryId: classifyAdvisorCategory(text, impact),
      occurredOn: local.date,
      startTime: local.time,
      durationMinutes: parseDurationMinutes(text) ?? DEFAULT_EVENT_MINUTES,
      energyScore: energyScoreFromEvent({
        type: event.type,
        impactMental: impact.mental,
        impactPhysical: impact.physical,
        impactMoral: impact.moral,
        impactFinancial: impact.financial,
      }),
      note: event.type === "negative" ? "отрицательное событие" : "положительное событие",
    });
  }

  const goals: AdvisorGoal[] = [];
  const progressLogs: AdvisorProgressLog[] = [];
  const profileGoal = source.profile?.goal?.replace(/\s+/g, " ").trim() ?? "";

  if (profileGoal) {
    const parsed = parseGoalTarget(profileGoal);
    const categoryId = classifyAdvisorCategory(profileGoal, { mental: 0, physical: 0, moral: 0, financial: 0 });
    goals.push({
      id: "profile-goal",
      title: profileGoal.slice(0, 180),
      categoryId: categoryId === "personal" ? inferGoalCategoryFromActions(profileGoal, actions) : categoryId,
      targetType: parsed.targetType,
      targetValue: parsed.targetValue,
      deadline: parsed.deadline,
      createdAt: toDateStamp(source.profile?.createdAt) ?? today,
      status: "active",
      description: profileGoal.slice(0, 300),
    });
  }

  for (const task of source.tasks ?? []) {
    const title = task.text?.replace(/\s+/g, " ").trim();
    if (!title || typeof task.id !== "string") continue;

    const categoryId = `task:${task.id}`.slice(0, 80);
    categories.push({ id: categoryId, name: title.slice(0, 80) });
    const createdAt = toDateStamp(task.createdAt) ?? today;
    const weekTarget = weekdayCount(today);

    goals.push({
      id: `task:${task.id}`.slice(0, 80),
      title: title.slice(0, 180),
      categoryId,
      targetType: "count",
      targetValue: Math.max(weekTarget, 1),
      createdAt,
      status: "active",
      description: "Ежедневная задача Soulgraph",
    });

    for (const loggedOn of task.completedDates ?? []) {
      if (!isAdvisorDate(loggedOn) || loggedOn > today) continue;
      progressLogs.push({
        goalId: `task:${task.id}`.slice(0, 80),
        amount: 1,
        loggedOn,
      });
    }
  }

  return {
    today,
    categories,
    actions,
    goals,
    progressLogs,
    timeframe: source.timeframe,
    question: source.question,
  };
}

export function hintQuestionForEngine(question: string): string {
  const trimmed = question.trim();
  if (!trimmed) return trimmed;

  const hints: string[] = [];
  const lower = trimmed.toLowerCase();
  if (/(goal|plan|progress|target)/.test(lower)) hints.push("цель прогресс");
  if (/(sport|train|health|run|gym|workout)/.test(lower)) hints.push("спорт здоровье");
  if (/(family|kids|children)/.test(lower)) hints.push("семья");
  if (/(work|career|job)/.test(lower)) hints.push("работа");
  if (/(rest|sleep|recover)/.test(lower)) hints.push("отдых сон");
  if (/(study|learn|read|course)/.test(lower)) hints.push("учёба развитие");
  if (/(energy|mood|tired|fatigue)/.test(lower)) hints.push("энергия настроение");
  if (/(balance|time|hours|distribut)/.test(lower)) hints.push("баланс время");
  if (/(tomorrow)/.test(lower)) hints.push("завтра");
  if (/(week)/.test(lower)) hints.push("неделя");

  return hints.length > 0 ? `${trimmed} ${hints.join(" ")}` : trimmed;
}

function inferGoalCategoryFromActions(goalText: string, actions: AdvisorAction[]): string {
  const tokens = goalText.toLowerCase().split(/[^a-zа-я0-9]+/i).filter((token) => token.length > 3);
  const matched = actions.filter((action) => tokens.some((token) => (action.title ?? "").toLowerCase().includes(token)));
  if (matched.length === 0) return "personal";

  const counts = new Map<string, number>();
  for (const action of matched) {
    counts.set(action.categoryId, (counts.get(action.categoryId) ?? 0) + 1);
  }

  return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "personal";
}

function weekdayCount(today: string): number {
  const date = new Date(`${today}T00:00:00`);
  return ((date.getDay() + 6) % 7) + 1;
}

function toDateStamp(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return formatLocalDateTime(Math.floor(value.getTime() / 1000)).date;
  }
  if (typeof value === "string" && value.length >= 10 && DATE_RE.test(value.slice(0, 10))) {
    return value.slice(0, 10);
  }
  return null;
}

function safeImpact(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1000, Math.min(1000, Math.round(value)));
}

function positiveNumber(raw: string, fallback: number): number {
  const value = Number(raw.replace(",", "."));
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
