import type { AdvisorOptions } from "./ai-advisor";
import {
  formatLocalDateTime,
  isAdvisorDate,
  localToday,
  type SoulgraphAdvisorEvent,
  type SoulgraphAdvisorProfile,
  type SoulgraphAdvisorTask,
} from "./soulgraphAdvisorAdapter";
import {
  buildAskAnswer,
  inferGoalStage,
  rankCloser,
  rankFurther,
  reasoningCopy,
  stageAdvice,
  type GoalReasoningInput,
  type ReasoningTask,
} from "./soulgraphGoalReasoning";

export type AnalysisLanguage = "ru" | "en";
export type SphereKey = "mental" | "physical" | "moral" | "financial";
export type AdviceSource = "engine" | "engine+llm";

export interface SoulgraphAnalysisItem {
  title: string;
  detail: string;
  eventId?: string;
}

export interface SoulgraphLifeAnalysis {
  headline: string;
  summary: string;
  closer: SoulgraphAnalysisItem[];
  further: SoulgraphAnalysisItem[];
  attention: SoulgraphAnalysisItem[];
  strengths: SoulgraphAnalysisItem[];
  weaknesses: SoulgraphAnalysisItem[];
  source: AdviceSource;
}

export interface SphereScores {
  mental: number;
  physical: number;
  moral: number;
  financial: number;
}

export interface SoulgraphAnalysisSnapshot {
  today: string;
  eventCount: number;
  dayCount: number;
  positiveCount: number;
  negativeCount: number;
  lifeIndex: number;
  last7IndexDelta: number;
  prev7IndexDelta: number;
  spheres: SphereScores;
  last7Spheres: SphereScores;
  streak: number;
  goal: string | null;
  stage: string;
  pendingTaskCount: number;
  overdueTaskCount: number;
}

export interface SoulgraphAnalysisInput {
  today: string;
  timezoneOffsetMinutes?: number;
  language?: AnalysisLanguage;
  events: SoulgraphAdvisorEvent[];
  tasks?: SoulgraphAdvisorTask[];
  profile?: SoulgraphAdvisorProfile | null;
}

export interface SoulgraphAnalysisResult {
  analysis: SoulgraphLifeAnalysis;
  snapshot: SoulgraphAnalysisSnapshot;
  enhanced: boolean;
}

export interface SoulgraphAskResult {
  reply: {
    answer: string;
    source: AdviceSource;
  };
  snapshot: SoulgraphAnalysisSnapshot;
  enhanced: boolean;
}

interface PreparedEvent {
  id: string;
  text: string;
  type: "positive" | "negative";
  date: string;
  time: number;
  impact: SphereScores;
  net: number;
}

export interface PreparedJournal {
  today: string;
  language: AnalysisLanguage;
  events: PreparedEvent[];
  goal: string;
  goalCreatedAt: string | null;
  goalUpdatedAt: string | null;
  goalHorizon: string | null;
  tasks: ReasoningTask[];
}

const SPHERES: SphereKey[] = ["mental", "physical", "moral", "financial"];
const MAX_EVENT_TEXT = 280;
const MAX_GOAL_TEXT = 300;
const LLM_TIMEOUT_MS = 25000;
const LLM_MAX_TOKENS = 2800;

export function readAnalysisLanguage(value: unknown): AnalysisLanguage {
  return value === "en" ? "en" : "ru";
}

export async function analyzeSoulgraphLife(
  input: SoulgraphAnalysisInput,
  options: AdvisorOptions = {},
): Promise<SoulgraphAnalysisResult> {
  const journal = prepareJournal(input);
  const snapshot = buildSnapshot(journal);
  const local = buildEngineAnalysis(journal, snapshot);
  const enhanced = await enhanceAnalysis(local, journal, snapshot, options);
  return { analysis: enhanced.payload, snapshot, enhanced: enhanced.enhanced };
}

export async function askSoulgraphAdvisor(
  input: SoulgraphAnalysisInput & { question: string },
  options: AdvisorOptions = {},
): Promise<SoulgraphAskResult> {
  const journal = prepareJournal(input);
  const snapshot = buildSnapshot(journal);
  const localAnalysis = buildEngineAnalysis(journal, snapshot);
  const localAnswer = buildAskAnswer(toReasoningInput(journal, snapshot), input.question, localAnalysis);
  const enhanced = await enhanceAnswer(localAnswer, journal, snapshot, localAnalysis, input.question, options);
  return {
    reply: enhanced.payload,
    snapshot,
    enhanced: enhanced.enhanced,
  };
}

export function prepareJournal(input: SoulgraphAnalysisInput): PreparedJournal {
  const today = isAdvisorDate(input.today) ? input.today : localToday(new Date(), input.timezoneOffsetMinutes);
  const language = readAnalysisLanguage(input.language);
  const events: PreparedEvent[] = [];

  for (const event of input.events) {
    if (!event || typeof event.id !== "string" || !Number.isFinite(event.time) || typeof event.text !== "string") {
      continue;
    }
    const text = event.text.replace(/\s+/g, " ").trim();
    if (!text) continue;
    const local = formatLocalDateTime(event.time, input.timezoneOffsetMinutes);
    if (local.date > today) continue;
    const impact = {
      mental: safeImpact(event.impactMental),
      physical: safeImpact(event.impactPhysical),
      moral: safeImpact(event.impactMoral),
      financial: safeImpact(event.impactFinancial),
    };
    events.push({
      id: event.id.slice(0, 80),
      text: text.slice(0, MAX_EVENT_TEXT),
      type: event.type === "negative" ? "negative" : "positive",
      date: local.date,
      time: event.time,
      impact,
      net: impact.mental + impact.physical + impact.moral + impact.financial,
    });
  }

  events.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));
  const goal = input.profile?.goal?.replace(/\s+/g, " ").trim().slice(0, MAX_GOAL_TEXT) ?? "";

  return {
    today,
    language,
    events,
    goal,
    goalCreatedAt: toDateStamp(input.profile?.createdAt),
    goalUpdatedAt: toDateStamp(input.profile?.updatedAt),
    goalHorizon: parseGoalHorizon(goal),
    tasks: (input.tasks ?? [])
      .map((task) => {
        const text = task.text?.replace(/\s+/g, " ").trim().slice(0, 160) ?? "";
        const completedDates = (task.completedDates ?? []).filter((day) => isAdvisorDate(day) && day <= today);
        const missedDates = (task.missedDates ?? []).filter((day) => isAdvisorDate(day) && day <= today);
        const completedToday = completedDates.includes(today);
        return {
          text,
          completedDates,
          missedDates,
          completedToday,
          pendingToday: text.length > 0 && !completedToday,
          overdue: missedDates.length > 0,
        };
      })
      .filter((task) => task.text.length > 0),
  };
}

export function buildSnapshot(journal: PreparedJournal): SoulgraphAnalysisSnapshot {
  const spheres = accumulate(journal.events);
  const last7Start = addDays(journal.today, -6);
  const prev7Start = addDays(journal.today, -13);
  const prev7End = addDays(journal.today, -7);
  const last7 = journal.events.filter((event) => event.date >= last7Start && event.date <= journal.today);
  const prev7 = journal.events.filter((event) => event.date >= prev7Start && event.date <= prev7End);
  const days = new Set(journal.events.map((event) => event.date));
  const snapshot: SoulgraphAnalysisSnapshot = {
    today: journal.today,
    eventCount: journal.events.length,
    dayCount: days.size,
    positiveCount: journal.events.filter((event) => event.type === "positive" || event.net > 0).length,
    negativeCount: journal.events.filter((event) => event.type === "negative" || event.net < 0).length,
    lifeIndex: lifeIndexOf(spheres),
    last7IndexDelta: lifeIndexOf(accumulate(last7)),
    prev7IndexDelta: lifeIndexOf(accumulate(prev7)),
    spheres,
    last7Spheres: accumulate(last7),
    streak: computeStreak(days, journal.today),
    goal: journal.goal || null,
    stage: "start",
    pendingTaskCount: journal.tasks.filter((task) => task.pendingToday).length,
    overdueTaskCount: journal.tasks.filter((task) => task.overdue).length,
  };
  snapshot.stage = inferGoalStage(toReasoningInput(journal, snapshot));
  return snapshot;
}

export function buildEngineAnalysis(journal: PreparedJournal, snapshot: SoulgraphAnalysisSnapshot): SoulgraphLifeAnalysis {
  const copy = reasoningCopy(journal.language);
  const reasoning = toReasoningInput(journal, snapshot);
  const stage = inferGoalStage(reasoning);
  const advice = stageAdvice(reasoning, stage);

  if (snapshot.eventCount === 0) {
    return emptyAnalysis(journal, advice);
  }

  const closerJudged = rankCloser(journal.events, journal.goal, journal.language).slice(0, 4);
  const furtherJudged = rankFurther(journal.events, journal.goal, journal.language).slice(0, 4);
  const repeatedPositives = repeatedTexts(closerJudged.map((item) => item.event));
  const repeatedNegatives = repeatedTexts(furtherJudged.map((item) => item.event));
  const pendingTasks = journal.tasks.filter((task) => task.pendingToday || task.overdue);
  const supportEvent = closerJudged.find((item) => item.kind === "training" || item.kind === "sleep_good" || item.kind === "rest");
  const directEvent = closerJudged.find((item) => item.kind === "ai_connect" || item.kind === "product_build" || item.kind === "deep_work" || item.kind === "marketing" || item.kind === "training");

  const closer: SoulgraphAnalysisItem[] = closerJudged.map((item) => ({
    title: item.title,
    detail: item.detail,
    eventId: item.event.id,
  }));
  if (closer.length === 0) {
    closer.push({
      title: journal.language === "en" ? "No clear step toward the goal yet" : "Пока нет явного шага к цели",
      detail: journal.goal
        ? (journal.language === "en"
          ? `The latest entries do not yet show a clear move toward “${journal.goal}”. One concrete action on the goal itself will change that.`
          : `В последних записях пока нет ясного хода к «${journal.goal}». Ситуацию меняет одно конкретное действие по самой цели.`)
        : (journal.language === "en"
          ? "The journal has no clear lift yet. One repeatable useful step is enough to start."
          : "В журнале пока нет явного подъёма. Для старта хватит одного повторяемого полезного шага."),
    });
  }

  const further: SoulgraphAnalysisItem[] = furtherJudged.map((item) => ({
    title: item.title,
    detail: item.detail,
    eventId: item.event.id,
  }));
  if (further.length === 0) {
    further.push({
      title: journal.language === "en" ? "No clear pullback yet" : "Явного отката не видно",
      detail: journal.goal
        ? (journal.language === "en"
          ? `The journal does not yet show a habit that clearly pulls away from “${journal.goal}”. Keep logging slips honestly so a leak cannot hide.`
          : `В журнале пока нет привычки, которая явно отдаляет от «${journal.goal}». Срывы тоже стоит записывать, иначе утечка останется незаметной.`)
        : (journal.language === "en"
          ? "There are almost no negative events. Keep the useful rhythm from breaking."
          : "Отрицательных событий почти нет. Следите, чтобы полезный ритм не оборвался."),
    });
  }

  const attention: SoulgraphAnalysisItem[] = [
    { title: advice.title, detail: advice.detail },
  ];
  if (pendingTasks.length > 0 && stage !== "execute") {
    attention.push({
      title: journal.language === "en" ? "Close the open daily tasks" : "Закройте открытые ежедневные задачи",
      detail: copy.weakTasks(pendingTasks.map((task) => task.text).slice(0, 3), journal.goal),
    });
  }
  if (repeatedNegatives[0] && stage !== "recover") {
    attention.push({
      title: journal.language === "en" ? "Stop the repeating leak" : "Остановите повторяющуюся утечку",
      detail: copy.weakLeak(repeatedNegatives[0].text, repeatedNegatives[0].count, journal.goal),
    });
  }
  if (snapshot.eventCount < 4) {
    attention.push({
      title: journal.language === "en" ? "The sample is still short" : "Выборка ещё короткая",
      detail: journal.language === "en"
        ? `This review uses ${snapshot.eventCount} event${snapshot.eventCount === 1 ? "" : "s"}. The next few honest entries will make the stage and the next step much clearer.`
        : `Сейчас в разборе ${snapshot.eventCount} ${snapshot.eventCount === 1 ? "событие" : snapshot.eventCount < 5 ? "события" : "событий"}. Ещё несколько честных записей сделают этап и следующий шаг гораздо яснее.`,
    });
  }

  const strengths: SoulgraphAnalysisItem[] = [];
  if (repeatedPositives[0]) {
    strengths.push({
      title: journal.language === "en" ? "A useful action is already repeating" : "Полезное действие уже повторяется",
      detail: copy.strengthHabit(repeatedPositives[0].text, repeatedPositives[0].count, journal.goal),
    });
  }
  if (directEvent) {
    strengths.push({
      title: journal.language === "en" ? "There is a direct foothold" : "Есть прямая опора",
      detail: copy.strengthDirect(directEvent.title, journal.goal),
    });
  }
  if (supportEvent && supportEvent.title !== directEvent?.title) {
    strengths.push({
      title: journal.language === "en" ? "Recovery is feeding the work" : "Восстановление кормит работу",
      detail: copy.strengthSupport(supportEvent.title, journal.goal),
    });
  }
  if (snapshot.streak >= 3) {
    strengths.push({
      title: journal.language === "en" ? "The journal is consistent" : "Журнал держится регулярно",
      detail: copy.strengthStreak(snapshot.streak, journal.goal),
    });
  }
  if (strengths.length === 0) {
    strengths.push({
      title: journal.language === "en" ? "The first entries already give a foothold" : "Первые записи уже дают опору",
      detail: closer[0]?.detail ?? (journal.language === "en"
        ? "Even a short journal already shows which actions are worth repeating."
        : "Даже короткий журнал уже показывает, какие действия стоит повторять."),
    });
  }

  const weaknesses: SoulgraphAnalysisItem[] = [];
  if (repeatedNegatives[0]) {
    weaknesses.push({
      title: journal.language === "en" ? "The same leak keeps returning" : "Одна и та же утечка возвращается",
      detail: copy.weakLeak(repeatedNegatives[0].text, repeatedNegatives[0].count, journal.goal),
    });
  } else if (furtherJudged[0]) {
    weaknesses.push({
      title: furtherJudged[0].title,
      detail: furtherJudged[0].detail,
      eventId: furtherJudged[0].event.id,
    });
  }
  if (pendingTasks.length > 0) {
    weaknesses.push({
      title: journal.language === "en" ? "Execution is still open" : "Исполнение ещё открыто",
      detail: copy.weakTasks(pendingTasks.map((task) => task.text).slice(0, 3), journal.goal),
    });
  }
  const weakest = weakestSphere(snapshot.last7Spheres.mental === 0 && snapshot.last7Spheres.physical === 0 && snapshot.last7Spheres.moral === 0 && snapshot.last7Spheres.financial === 0
    ? snapshot.spheres
    : snapshot.last7Spheres);
  if (weakest && (snapshot.spheres[weakest] <= 0 || snapshot.last7Spheres[weakest] < 0)) {
    weaknesses.push({
      title: journal.language === "en" ? "A supporting sphere is slipping" : "Проседает опорная сфера",
      detail: copy.weakSphere(weakest, journal.goal),
    });
  }
  if (stage === "distribute") {
    weaknesses.push({
      title: journal.language === "en" ? "The next stage is still untouched" : "Следующий этап ещё не начат",
      detail: copy.weakStage(journal.goal),
    });
  }
  if (weaknesses.length === 0) {
    weaknesses.push({
      title: journal.language === "en" ? "The risk is losing the current rhythm" : "Риск сейчас — потерять текущий ритм",
      detail: journal.goal
        ? (journal.language === "en"
          ? `There is no sharp collapse, but the goal “${journal.goal}” still needs the next concrete step. Without it, a good week quietly stalls.`
          : `Резкого провала нет, но цели «${journal.goal}» всё равно нужен следующий конкретный шаг. Без него хорошая неделя тихо останавливается.`)
        : (journal.language === "en"
          ? "There is no sharp collapse. Keep logging both pluses and minuses so a quiet leak does not stay hidden."
          : "Резкого провала нет. Продолжайте отмечать и плюсы, и минусы, чтобы тихая утечка не осталась незамеченной."),
    });
  }

  return {
    headline: copy.headline(journal.goal, stage, closerJudged[0]?.title ?? ""),
    summary: copy.summary({
      goal: journal.goal,
      eventCount: snapshot.eventCount,
      dayCount: snapshot.dayCount,
      closer: closerJudged[0]?.title ?? "",
      further: furtherJudged[0]?.title ?? "",
      stageTitle: advice.title,
    }),
    closer: closer.slice(0, 5),
    further: further.slice(0, 5),
    attention: attention.slice(0, 5),
    strengths: strengths.slice(0, 4),
    weaknesses: weaknesses.slice(0, 4),
    source: "engine",
  };
}

export function buildAnalysisPrompt(
  local: SoulgraphLifeAnalysis,
  journal: PreparedJournal,
  snapshot: SoulgraphAnalysisSnapshot,
) {
  const languageLine = journal.language === "en"
    ? "Write in natural, sharp English."
    : "Пиши живым, точным русским языком.";
  return {
    system: [
      "You are a strategic mentor reviewing a Soulgraph life journal.",
      "The active goal is the anchor. Interpret every event through that goal when a goal is set.",
      "Explain real human cause and effect: how and why a specific action moves the person closer to or further from the goal.",
      "Include indirect links. Training can help a product goal because better physical state restores energy and mental clarity for deep work. Late sleep pulls away because sleep debt drains tomorrow's focus and willpower.",
      "A direct product milestone, such as connecting AI, moves the goal closer because a core capability is now live.",
      "Do not merely restate sphere scores or write templates like 'the event raises the index' or 'this matches the goal'.",
      "Infer the current stage from recent accomplishments, completed tasks, and goal progress. Then give concrete next steps.",
      "If core product work is done, the next stage is often marketing, distribution, or first users. If energy is depleted, advise recovery. If execution is stuck, break the bottleneck into a short next action.",
      "Tie strengths and weaknesses to habits, consistency, leverage, and recurring leaks that help or hold back the goal.",
      "Use only the supplied facts. Do not invent events, scores, tasks, or habits.",
      "Each detail should be 1-3 concrete sentences. Avoid fluff and repeated openings.",
      languageLine,
      "Return JSON only with keys headline, summary, closer, further, attention, strengths, weaknesses.",
    ].join(" "),
    user: JSON.stringify(buildContextPayload(journal, snapshot, local)),
  };
}

export function buildAskPrompt(
  localAnswer: string,
  journal: PreparedJournal,
  snapshot: SoulgraphAnalysisSnapshot,
  analysis: SoulgraphLifeAnalysis,
  question: string,
) {
  const languageLine = journal.language === "en"
    ? "Answer in natural, sharp English."
    : "Отвечай живым, точным русским языком.";
  return {
    system: [
      "You are a strategic mentor answering a follow-up question about a Soulgraph journal.",
      "Keep the active goal as the anchor. Explain cause and effect, including indirect links through energy, sleep, focus, and stage of work.",
      "Use only the supplied facts. Do not invent events or progress.",
      "Be concrete, brief, and useful. No score regurgitation and no template phrases.",
      languageLine,
      "Return JSON only: {\"answer\":\"...\"}.",
    ].join(" "),
    user: JSON.stringify({
      question,
      localAnswer,
      context: buildContextPayload(journal, snapshot, analysis),
    }),
  };
}

function emptyAnalysis(journal: PreparedJournal, advice: { title: string; detail: string }): SoulgraphLifeAnalysis {
  const en = journal.language === "en";
  return {
    headline: en ? "Not enough data for a review yet" : "Пока мало данных для разбора",
    summary: advice.detail,
    closer: [{
      title: en ? "Start with one useful action" : "Начните с одного полезного действия",
      detail: journal.goal
        ? (en
          ? `Log the first real step toward “${journal.goal}”. After that the review can say whether the action moved you closer.`
          : `Запишите первый реальный шаг к «${journal.goal}». После этого разбор сможет сказать, приблизило ли действие к цели.`)
        : (en
          ? "Any honest entry becomes the first fact the review can reason from."
          : "Любая честная запись станет первым фактом, от которого можно рассуждать."),
    }],
    further: [{
      title: en ? "Nothing is pulling you away yet" : "Пока нечего считать откатом",
      detail: en
        ? "Once slips appear, this section will explain how they steal the next useful step."
        : "Когда появятся срывы, здесь будет видно, как именно они отнимают следующий полезный шаг.",
    }],
    attention: [{ title: advice.title, detail: advice.detail }],
    strengths: [{
      title: en ? "Strengths are not visible yet" : "Сильные стороны ещё не проявились",
      detail: en
        ? "They will appear from repeated useful actions that actually feed the goal."
        : "Они появятся из повторяющихся полезных действий, которые реально кормят цель.",
    }],
    weaknesses: [{
      title: en ? "Weak sides are still hidden" : "Слабые стороны пока скрыты",
      detail: en
        ? "After the first entries it will be clear which habit or missing stage holds progress back."
        : "После первых записей станет видно, какая привычка или какой незакрытый этап держит прогресс.",
    }],
    source: "engine",
  };
}

async function enhanceAnalysis(
  local: SoulgraphLifeAnalysis,
  journal: PreparedJournal,
  snapshot: SoulgraphAnalysisSnapshot,
  options: AdvisorOptions,
): Promise<{ payload: SoulgraphLifeAnalysis; enhanced: boolean }> {
  const prompt = buildAnalysisPrompt(local, journal, snapshot);
  const raw = await complete(prompt.system, prompt.user, options);
  if (!raw) return { payload: local, enhanced: false };

  try {
    const parsed = JSON.parse(extractJson(raw)) as Partial<SoulgraphLifeAnalysis>;
    const closer = normalizeItems(parsed.closer);
    const further = normalizeItems(parsed.further);
    const attention = normalizeItems(parsed.attention);
    const strengths = normalizeItems(parsed.strengths);
    const weaknesses = normalizeItems(parsed.weaknesses);
    if (!parsed.headline || !parsed.summary || closer.length === 0 || further.length === 0 || attention.length === 0 || strengths.length === 0 || weaknesses.length === 0) {
      return { payload: local, enhanced: false };
    }
    return {
      payload: {
        headline: String(parsed.headline).slice(0, 220),
        summary: String(parsed.summary).slice(0, 1200),
        closer,
        further,
        attention,
        strengths,
        weaknesses,
        source: "engine+llm",
      },
      enhanced: true,
    };
  } catch {
    return { payload: local, enhanced: false };
  }
}

async function enhanceAnswer(
  localAnswer: string,
  journal: PreparedJournal,
  snapshot: SoulgraphAnalysisSnapshot,
  analysis: SoulgraphLifeAnalysis,
  question: string,
  options: AdvisorOptions,
): Promise<{ payload: { answer: string; source: AdviceSource }; enhanced: boolean }> {
  const prompt = buildAskPrompt(localAnswer, journal, snapshot, analysis, question);
  const raw = await complete(prompt.system, prompt.user, options);
  if (!raw) return { payload: { answer: localAnswer, source: "engine" }, enhanced: false };
  try {
    const parsed = JSON.parse(extractJson(raw)) as { answer?: unknown };
    const answer = String(parsed.answer ?? "").trim();
    if (!answer) return { payload: { answer: localAnswer, source: "engine" }, enhanced: false };
    return { payload: { answer: answer.slice(0, 1600), source: "engine+llm" }, enhanced: true };
  } catch {
    return { payload: { answer: localAnswer, source: "engine" }, enhanced: false };
  }
}

function buildContextPayload(
  journal: PreparedJournal,
  snapshot: SoulgraphAnalysisSnapshot,
  local: SoulgraphLifeAnalysis,
) {
  const completedTasks = journal.tasks.filter((task) => task.completedToday).map((task) => task.text);
  const pendingTasks = journal.tasks.filter((task) => task.pendingToday).map((task) => task.text);
  const overdueTasks = journal.tasks.filter((task) => task.overdue).map((task) => ({
    text: task.text,
    missedDates: task.missedDates,
  }));

  return {
    language: journal.language,
    today: journal.today,
    goal: journal.goal
      ? {
          title: journal.goal,
          description: journal.goal,
          createdAt: journal.goalCreatedAt,
          updatedAt: journal.goalUpdatedAt,
          horizon: journal.goalHorizon,
          stage: snapshot.stage,
        }
      : null,
    snapshot: {
      eventCount: snapshot.eventCount,
      dayCount: snapshot.dayCount,
      lifeIndex: snapshot.lifeIndex,
      last7IndexDelta: snapshot.last7IndexDelta,
      prev7IndexDelta: snapshot.prev7IndexDelta,
      spheres: snapshot.spheres,
      last7Spheres: snapshot.last7Spheres,
      streak: snapshot.streak,
      pendingTaskCount: snapshot.pendingTaskCount,
      overdueTaskCount: snapshot.overdueTaskCount,
    },
    recentEvents: journal.events.slice(-40).map((event) => ({
      id: event.id,
      date: event.date,
      type: event.type,
      text: event.text,
      impact: event.impact,
      net: event.net,
    })),
    tasks: {
      completedToday: completedTasks,
      pendingToday: pendingTasks,
      overdue: overdueTasks,
      history: journal.tasks.map((task) => ({
        text: task.text,
        completedDates: task.completedDates.slice(-14),
        missedDates: task.missedDates.slice(-14),
      })),
    },
    localDraft: local,
    schema: {
      headline: "",
      summary: "",
      closer: [{ title: "", detail: "", eventId: "" }],
      further: [{ title: "", detail: "", eventId: "" }],
      attention: [{ title: "", detail: "" }],
      strengths: [{ title: "", detail: "" }],
      weaknesses: [{ title: "", detail: "" }],
    },
  };
}

async function complete(system: string, user: string, options: AdvisorOptions): Promise<string | null> {
  if (options.enableLlm === false) return null;

  const xai = firstKey(options.apiKeys?.xai, options.apiKeys?.grok, readEnv("XAI_API_KEY"), readEnv("GROK_API_KEY"));
  const openai = firstKey(options.apiKeys?.openai, readEnv("OPENAI_API_KEY"));
  if (!xai && !openai) return null;

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") return null;

  const timeoutMs = options.timeoutMs ?? LLM_TIMEOUT_MS;
  if (xai) {
    return completeChat(fetchImpl, "https://api.x.ai/v1/chat/completions", xai, "grok-3-mini", system, user, timeoutMs);
  }

  const model = readEnv("OPENAI_MODEL") || "gpt-4o-mini";
  const baseUrl = openaiBaseUrl();
  const chat = await completeChat(fetchImpl, `${baseUrl}/chat/completions`, openai, model, system, user, timeoutMs);
  if (chat) return chat;
  return completeResponses(fetchImpl, `${baseUrl}/responses`, openai, model, system, user, timeoutMs);
}

async function completeChat(
  fetchImpl: typeof fetch,
  endpoint: string,
  key: string,
  model: string,
  system: string,
  user: string,
  timeoutMs: number,
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.4,
        max_tokens: LLM_MAX_TOKENS,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    return data.choices?.[0]?.message?.content ?? null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function completeResponses(
  fetchImpl: typeof fetch,
  endpoint: string,
  key: string,
  model: string,
  system: string,
  user: string,
  timeoutMs: number,
): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        max_output_tokens: LLM_MAX_TOKENS,
        input: [
          { role: "system", content: [{ type: "input_text", text: system }] },
          { role: "user", content: [{ type: "input_text", text: user }] },
        ],
      }),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return extractResponsesText(await response.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractResponsesText(responseJson: unknown): string | null {
  if (!responseJson || typeof responseJson !== "object") return null;
  const record = responseJson as {
    output_text?: unknown;
    output?: Array<{ content?: Array<{ text?: unknown }> }>;
  };
  if (typeof record.output_text === "string" && record.output_text.trim()) {
    return record.output_text;
  }
  const parts: string[] = [];
  for (const item of record.output ?? []) {
    for (const part of item.content ?? []) {
      if (typeof part?.text === "string") parts.push(part.text);
    }
  }
  const text = parts.join("").trim();
  return text || null;
}

function normalizeItems(value: unknown): SoulgraphAnalysisItem[] {
  if (!Array.isArray(value)) return [];
  return value
    .slice(0, 5)
    .map((item) => {
      const record = item && typeof item === "object" ? item as { title?: unknown; detail?: unknown; eventId?: unknown } : {};
      return {
        title: String(record.title ?? "").trim().slice(0, 180),
        detail: String(record.detail ?? "").trim().slice(0, 900),
        eventId: typeof record.eventId === "string" ? record.eventId.slice(0, 80) : undefined,
      };
    })
    .filter((item) => item.title && item.detail);
}

function toReasoningInput(journal: PreparedJournal, snapshot: SoulgraphAnalysisSnapshot): GoalReasoningInput {
  return {
    language: journal.language,
    today: journal.today,
    goal: journal.goal,
    events: journal.events,
    tasks: journal.tasks,
    last7Spheres: snapshot.last7Spheres,
    spheres: snapshot.spheres,
    last7IndexDelta: snapshot.last7IndexDelta,
    prev7IndexDelta: snapshot.prev7IndexDelta,
    streak: snapshot.streak,
  };
}

function accumulate(events: PreparedEvent[]): SphereScores {
  return events.reduce<SphereScores>((acc, event) => ({
    mental: clampScore(acc.mental + event.impact.mental),
    physical: clampScore(acc.physical + event.impact.physical),
    moral: clampScore(acc.moral + event.impact.moral),
    financial: clampScore(acc.financial + event.impact.financial),
  }), { mental: 0, physical: 0, moral: 0, financial: 0 });
}

function lifeIndexOf(spheres: SphereScores): number {
  return round1((spheres.mental + spheres.physical + spheres.moral + spheres.financial) / 4);
}

function weakestSphere(spheres: SphereScores): SphereKey | null {
  return [...SPHERES].sort((a, b) => spheres[a] - spheres[b])[0] ?? null;
}

function repeatedTexts(events: PreparedEvent[]): Array<{ text: string; count: number }> {
  const counts = new Map<string, number>();
  for (const event of events) {
    const key = event.text.toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .filter(([, count]) => count >= 2)
    .map(([text, count]) => ({ text, count }))
    .sort((a, b) => b.count - a.count);
}

function computeStreak(days: Set<string>, today: string): number {
  let cursor = days.has(today) ? today : addDays(today, -1);
  if (!days.has(cursor)) return 0;
  let streak = 0;
  while (days.has(cursor)) {
    streak += 1;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

function addDays(value: string, days: number): string {
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function extractJson(text: string): string {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end === -1) return text;
  return text.slice(start, end + 1);
}

function openaiBaseUrl(): string {
  return (readEnv("OPENAI_BASE_URL") || "https://api.openai.com/v1").replace(/\/$/, "");
}

function readEnv(name: string): string {
  const proc = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  return proc?.env?.[name]?.trim() ?? "";
}

function firstKey(...values: Array<string | undefined>): string {
  for (const value of values) {
    const trimmed = value?.trim() ?? "";
    if (trimmed) return trimmed;
  }
  return "";
}

function safeImpact(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-1000, Math.min(1000, Math.round(value)));
}

function clampScore(value: number): number {
  return Math.max(-1000, Math.min(1000, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function parseGoalHorizon(goal: string): string | null {
  const match = goal.match(/(\d{4}-\d{2}-\d{2})/);
  return match?.[1] ?? null;
}

function toDateStamp(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return formatLocalDateTime(Math.floor(value.getTime() / 1000)).date;
  }
  if (typeof value === "string" && value.length >= 10 && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    return value.slice(0, 10);
  }
  return null;
}
