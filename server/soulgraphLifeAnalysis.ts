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
  classifyEvent,
  inferGoalStage,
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
  mistakes: string;
  nextSteps: string;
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
  goalDirection?: string | null;
  goalScore?: number | null;
  goalAdvice?: string | null;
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
  const localAnswer = buildLocalAskAnswer(journal, snapshot, localAnalysis, input.question);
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
      goalDirection: event.goalDirection ?? null,
      goalScore: typeof event.goalScore === "number" ? event.goalScore : null,
      goalAdvice: event.goalAdvice ?? null,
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
  const reasoning = toReasoningInput(journal, snapshot);
  const stage = inferGoalStage(reasoning);
  const pattern = readPattern(journal, snapshot, stage);

  if (snapshot.eventCount === 0) {
    return emptyAnalysis(journal);
  }

  return {
    mistakes: speakMistakes(journal, pattern),
    nextSteps: speakNextSteps(journal, pattern),
    source: "engine",
  };
}

export function buildAnalysisPrompt(
  local: SoulgraphLifeAnalysis,
  journal: PreparedJournal,
  snapshot: SoulgraphAnalysisSnapshot,
) {
  const languageLine = journal.language === "en"
    ? "Write in natural, sharp English, like a close friend talking to one person."
    : "Пиши живым русским на «ты», как умный близкий друг, который реально видит цель и привычки человека.";
  return {
    system: [
      "You are a sharp, warm, direct friend reviewing a Soulgraph life journal.",
      "The active goal is the anchor. Interpret every event through that goal when a goal is set.",
      "Talk like a real person in a direct message, not like a report, coach template, or robot.",
      "Answer exactly two questions and nothing else.",
      "1) What is going wrong right now: concrete mistakes, friction, or habits that slow the goal. Include indirect links through sleep, energy, focus, and execution gaps.",
      "2) What to do instead, right now: practical, stage-aware next steps.",
      "Do not quote or list the user's log entries back to them. Synthesize the pattern and speak plainly about cause and effect.",
      "Tell the user straight what specifically is not working and what concrete steps to take next.",
      "If core product work is done, the next stage is often showing the result to real people. If energy is depleted, talk about recovery first.",
      "No cliches, no motivational fluff, no robotic headers, no rigid template phrasing, no score talk.",
      "Use only the supplied facts. Do not invent events, scores, tasks, or habits.",
      "Each field should be 2-4 short conversational sentences. No bullet cards and no mini titles.",
      languageLine,
      "Return JSON only with string keys mistakes and nextSteps.",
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
    ? "Answer in natural, sharp English, like a close friend."
    : "Отвечай живым русским на «ты», как умный близкий друг.";
  return {
    system: [
      "You are a sharp, warm, direct friend answering a follow-up question about a Soulgraph journal.",
      "Keep the active goal as the anchor. Explain cause and effect, including indirect links through energy, sleep, focus, and stage of work.",
      "Talk like a real person in a direct message. Do not quote log entries back mechanically. Synthesize the pattern.",
      "If the question is about mistakes or the next step, answer those two questions directly.",
      "Use only the supplied facts. Do not invent events or progress.",
      "Be concrete, brief, and useful. No cliches, no robotic headers, no template phrases.",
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

function emptyAnalysis(journal: PreparedJournal): SoulgraphLifeAnalysis {
  const en = journal.language === "en";
  const goal = journal.goal;
  return {
    mistakes: en
      ? (goal
        ? `I cannot honestly say what is going wrong yet. The journal is empty, so there is nothing to compare with ${goal}.`
        : "I cannot name a mistake yet. There are no entries, so there is no real pattern to read.")
      : (goal
        ? `Пока рано говорить, что именно идёт не так. Журнал пустой, и мне не с чем сравнить движение к цели: ${goal}.`
        : "Пока рано называть ошибку. Записей нет, и реального рисунка тоже нет."),
    nextSteps: en
      ? (goal
        ? `Do one real step toward ${goal} today and write it down. After that I can tell you straight whether it actually moved you.`
        : "Do one concrete useful thing today and write it down. Without that I would only be guessing.")
      : (goal
        ? `Сделай сегодня один реальный шаг к цели и запиши его. После этого уже можно прямо сказать, сдвинуло ли это тебя.`
        : "Сделай сегодня одно конкретное полезное дело и запиши его. Без этого я буду только гадать."),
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
    const mistakes = normalizeProse(parsed.mistakes);
    const nextSteps = normalizeProse(parsed.nextSteps);
    if (!mistakes || !nextSteps) {
      return { payload: local, enhanced: false };
    }
    return {
      payload: {
        mistakes,
        nextSteps,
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
      goalDirection: event.goalDirection ?? undefined,
      goalScore: event.goalScore ?? undefined,
      goalAdvice: event.goalAdvice ?? undefined,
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
      mistakes: "",
      nextSteps: "",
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

function normalizeProse(value: unknown): string {
  if (typeof value === "string") return value.replace(/\s+/g, " ").trim().slice(0, 1600);
  if (!Array.isArray(value)) return "";
  return value
    .slice(0, 4)
    .map((item) => {
      if (typeof item === "string") return item.trim();
      const record = item && typeof item === "object" ? item as { title?: unknown; detail?: unknown } : {};
      return [record.title, record.detail].map((part) => String(part ?? "").trim()).filter(Boolean).join(". ");
    })
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1600);
}

interface JournalPattern {
  stage: ReturnType<typeof inferGoalStage>;
  lateSleep: boolean;
  repeatedLateSleep: boolean;
  scrolling: boolean;
  trained: boolean;
  built: boolean;
  pendingTasks: string[];
  weakSphere: SphereKey | null;
}

function readPattern(
  journal: PreparedJournal,
  snapshot: SoulgraphAnalysisSnapshot,
  stage: ReturnType<typeof inferGoalStage>,
): JournalPattern {
  const kinds = journal.events.map((event) => classifyEvent(event));
  const lateSleepCount = journal.events.filter((event) => isLateSleep(event)).length;
  const spheres = snapshot.last7Spheres.mental === 0 && snapshot.last7Spheres.physical === 0 && snapshot.last7Spheres.moral === 0 && snapshot.last7Spheres.financial === 0
    ? snapshot.spheres
    : snapshot.last7Spheres;
  const weakSphere = weakestSphere(spheres);
  return {
    stage,
    lateSleep: lateSleepCount > 0,
    repeatedLateSleep: lateSleepCount >= 2,
    scrolling: kinds.includes("procrastination"),
    trained: kinds.includes("training"),
    built: kinds.includes("ai_connect") || kinds.includes("product_build") || kinds.includes("deep_work"),
    pendingTasks: journal.tasks.filter((task) => task.pendingToday || task.overdue).map((task) => task.text),
    weakSphere: weakSphere && (snapshot.spheres[weakSphere] <= 0 || snapshot.last7Spheres[weakSphere] < 0) ? weakSphere : null,
  };
}

function speakMistakes(journal: PreparedJournal, pattern: JournalPattern): string {
  const en = journal.language === "en";
  const goal = journal.goal;
  const bits: string[] = [];

  if (pattern.lateSleep) {
    bits.push(en
      ? `You are knocking your sleep off track${pattern.repeatedLateSleep ? ", and this is already repeating" : ""}. The next day you do not have a clear head or real energy, so the work stalls.`
      : `Ты сейчас сбиваешь себе режим сна${pattern.repeatedLateSleep ? ", и это уже повторяется" : ""}. На следующий день нет нормальной головы и энергии, поэтому работа буксует.`);
  }
  if (pattern.scrolling) {
    bits.push(en
      ? "A chunk of your attention is leaking into scrolling, and that time never turns into a next step."
      : "Часть внимания утекает в ленту, и это время так и не превращается в следующий шаг.");
  }
  if (pattern.pendingTasks.length > 0) {
    bits.push(en
      ? "Open tasks are still hanging, so the goal moves in jerks instead of a steady line."
      : "У тебя ещё висят незакрытые задачи, поэтому цель двигается рывками, а не ровным ходом.");
  }
  if (pattern.stage === "distribute") {
    bits.push(en
      ? `The build has already moved${pattern.built ? "" : ""}, but you are still circling inside the product. ${goal ? `For ${goal}, ` : ""}that is no longer the bottleneck.`
      : `Сборка уже сдвинулась, а ты всё ещё крутишься внутри продукта. ${goal ? `Для цели ${goal} ` : ""}узкое место уже не в ещё одной внутренней доработке.`);
  }
  if (pattern.weakSphere === "physical" && !pattern.lateSleep) {
    bits.push(en
      ? "Your body is slipping, and without that base even the right work gets harder."
      : "Тело сейчас проседает, и без этой опоры даже правильная работа даётся тяжелее.");
  }
  if (bits.length === 0) {
    bits.push(en
      ? (goal
        ? `There is no sharp collapse, but ${goal} still needs a concrete next step. Without it a decent stretch quietly stalls.`
        : "There is no sharp collapse. The risk now is simply losing the rhythm you already have.")
      : (goal
        ? `Резкого провала нет, но по цели ${goal} всё равно нужен следующий конкретный шаг. Без него нормальный отрезок тихо останавливается.`
        : "Резкого провала нет. Риск сейчас простой: потерять ритм, который уже есть."));
  } else if (goal) {
    bits.push(en
      ? `That is what is knocking you off ${goal} right now.`
      : `Именно это сейчас сбивает тебя с цели ${goal}.`);
  }

  return bits.slice(0, 3).join(" ");
}

function speakNextSteps(journal: PreparedJournal, pattern: JournalPattern): string {
  const en = journal.language === "en";
  const goal = journal.goal;
  const bits: string[] = [];

  if (pattern.stage === "recover" || pattern.lateSleep) {
    bits.push(en
      ? "Do not push volume today. Close one short useful step, then go to bed on time so tomorrow you actually have a head for the real work."
      : "Сегодня не дави на объём. Закрой один короткий полезный шаг и ляг вовремя, иначе завтра снова не будет сил на нормальную работу.");
  } else if (pattern.stage === "distribute") {
    bits.push(en
      ? `Stop polishing the inside of the product. Pick one channel and get ${goal || "the result"} in front of a real person.`
      : `Хватит полировать продукт изнутри. Выбери один канал и покажи ${goal || "результат"} живому человеку.`);
  } else if (pattern.stage === "habit") {
    bits.push(en
      ? "Keep the short session you already proved you can repeat, and protect recovery so the habit does not snap."
      : "Держи короткую сессию, которую уже получается повторять, и береги восстановление, чтобы привычка не сорвалась.");
  } else if (pattern.pendingTasks.length > 0 || pattern.stage === "execute") {
    bits.push(en
      ? "Take the nearest open piece, shrink it to 20-40 minutes, and finish that before opening a new plan."
      : "Возьми ближайший открытый кусок, ужми его до 20-40 минут и закрой до новых планов.");
  } else {
    bits.push(en
      ? (goal
        ? `Do one concrete step that actually belongs to ${goal}, then write down how you felt. That is enough for today.`
        : "Do one concrete useful step and write it down. That is enough for today.")
      : (goal
        ? `Сделай один конкретный шаг, который прямо относится к цели ${goal}, и коротко запиши, как ты себя чувствовал. На сегодня этого хватит.`
        : "Сделай один конкретный полезный шаг и запиши его. На сегодня этого хватит."));
  }

  if (pattern.pendingTasks.length > 0 && pattern.stage !== "execute" && pattern.stage !== "recover") {
    bits.push(en
      ? "Also close the open daily tasks before you add anything new."
      : "И ещё закрой открытые ежедневные задачи, прежде чем добавлять что-то новое.");
  }
  if (!pattern.trained && /бег|трен|спорт|run|fitness|workout/i.test(goal)) {
    bits.push(en
      ? "If the goal is movement, put one short session on the calendar today instead of waiting for a perfect day."
      : "Если цель про движение, поставь сегодня одну короткую сессию, а не жди идеального дня.");
  }

  return bits.slice(0, 3).join(" ");
}

function isLateSleep(event: PreparedEvent): boolean {
  if (classifyEvent(event) === "sleep_late") return true;
  return (event.type === "negative" || event.impact.physical < 0) && /сон|sleep|ноч/i.test(event.text);
}

function buildLocalAskAnswer(
  journal: PreparedJournal,
  snapshot: SoulgraphAnalysisSnapshot,
  analysis: SoulgraphLifeAnalysis,
  question: string,
): string {
  const en = journal.language === "en";
  const q = question.toLowerCase();
  const goal = journal.goal;

  if (snapshot.eventCount === 0) {
    return analysis.nextSteps;
  }

  if (/(спорт|трен|здоров|бег|зал|sport|train|health|run|gym|workout)/i.test(q)) {
    const trained = journal.events.some((event) => classifyEvent(event) === "training");
    if (!trained) {
      return en
        ? `I do not see any training in the journal yet. ${goal ? `If you want ${goal}, ` : ""}even a short session would give you more energy for the main work.`
        : `По спорту в журнале пока пусто. ${goal ? `Если тебе важно ${goal}, ` : ""}даже короткая нагрузка вернёт силы на основную работу.`;
    }
    return en
      ? `You already have movement in the journal. That helps because a better physical state gives you more energy and a clearer head for the real work${goal ? ` on ${goal}` : ""}.`
      : `Движение в журнале уже есть. Это полезно: тело лучше держит нагрузку, и появляется больше сил и ясности для настоящей работы${goal ? ` по цели ${goal}` : ""}.`;
  }

  if (/(сон|отдых|sleep|rest|recover)/i.test(q)) {
    const late = journal.events.some((event) => isLateSleep(event));
    if (late) return analysis.mistakes;
    return en
      ? "I do not see a clear sleep pattern yet. Recovery still matters, because without it the next useful step gets heavier."
      : "По сну пока мало ясности. Восстановление всё равно важно: без него следующий полезный шаг даётся тяжелее.";
  }

  if (/(дальше|next|сегодня|today|завтра|tomorrow|делать|не так|wrong)/i.test(q)) {
    return `${analysis.mistakes} ${analysis.nextSteps}`;
  }

  return `${analysis.mistakes} ${analysis.nextSteps}`;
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
