import type { AdvisorOptions } from "./ai-advisor";
import {
  formatLocalDateTime,
  isAdvisorDate,
  localToday,
  type SoulgraphAdvisorEvent,
  type SoulgraphAdvisorProfile,
  type SoulgraphAdvisorTask,
} from "./soulgraphAdvisorAdapter";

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

interface PreparedEvent {
  id: string;
  text: string;
  type: "positive" | "negative";
  date: string;
  time: number;
  impact: SphereScores;
  net: number;
}

interface PreparedJournal {
  today: string;
  language: AnalysisLanguage;
  events: PreparedEvent[];
  goal: string;
  tasks: Array<{ text: string; completedDates: string[]; missed: number }>;
}

const SPHERES: SphereKey[] = ["mental", "physical", "moral", "financial"];
const SPHERE_LABELS: Record<AnalysisLanguage, Record<SphereKey, string>> = {
  ru: {
    mental: "Ментальное",
    physical: "Физическое",
    moral: "Душевное",
    financial: "Финансовое",
  },
  en: {
    mental: "Mental",
    physical: "Physical",
    moral: "Spiritual",
    financial: "Financial",
  },
};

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
      text: text.slice(0, 180),
      type: event.type === "negative" ? "negative" : "positive",
      date: local.date,
      time: event.time,
      impact,
      net: impact.mental + impact.physical + impact.moral + impact.financial,
    });
  }

  events.sort((a, b) => a.time - b.time || a.id.localeCompare(b.id));

  return {
    today,
    language,
    events,
    goal: input.profile?.goal?.replace(/\s+/g, " ").trim().slice(0, 180) ?? "",
    tasks: (input.tasks ?? [])
      .map((task) => ({
        text: task.text?.replace(/\s+/g, " ").trim().slice(0, 120) ?? "",
        completedDates: (task.completedDates ?? []).filter((day) => isAdvisorDate(day) && day <= today),
        missed: 0,
      }))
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

  return {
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
  };
}

export function buildEngineAnalysis(journal: PreparedJournal, snapshot: SoulgraphAnalysisSnapshot): SoulgraphLifeAnalysis {
  const copy = journal.language === "en" ? EN : RU;
  if (snapshot.eventCount === 0) {
    return emptyAnalysis(copy, journal.goal);
  }

  const ranked = [...journal.events].sort((a, b) => b.net - a.net || b.time - a.time);
  const closerEvents = ranked.filter((event) => event.net > 0 || event.type === "positive").slice(0, 4);
  const furtherEvents = [...journal.events]
    .filter((event) => event.net < 0 || event.type === "negative")
    .sort((a, b) => a.net - b.net || b.time - a.time)
    .slice(0, 4);

  const strongest = strongestSphere(snapshot.spheres);
  const weakest = weakestSphere(snapshot.spheres);
  const last7Strongest = strongestSphere(snapshot.last7Spheres);
  const last7Weakest = weakestSphere(snapshot.last7Spheres);
  const repeatedNegatives = repeatedTexts(journal.events.filter((event) => event.type === "negative" || event.net < 0));
  const repeatedPositives = repeatedTexts(journal.events.filter((event) => event.type === "positive" || event.net > 0));
  const neglected = SPHERES.filter((sphere) => journal.events.every((event) => event.impact[sphere] === 0));
  const incompleteTasks = journal.tasks.filter((task) => !task.completedDates.includes(journal.today));

  const closer: SoulgraphAnalysisItem[] = closerEvents.map((event) => ({
    title: event.text,
    detail: copy.closerDetail(event, snapshot, journal.goal),
    eventId: event.id,
  }));
  if (closer.length === 0) {
    closer.push({
      title: copy.noCloserTitle,
      detail: copy.noCloserDetail,
    });
  } else if (snapshot.last7IndexDelta > 0) {
    closer.push({
      title: copy.weekLiftTitle,
      detail: copy.weekLiftDetail(snapshot.last7IndexDelta),
    });
  }

  const further: SoulgraphAnalysisItem[] = furtherEvents.map((event) => ({
    title: event.text,
    detail: copy.furtherDetail(event, journal.goal),
    eventId: event.id,
  }));
  if (further.length === 0) {
    further.push({
      title: copy.noFurtherTitle,
      detail: copy.noFurtherDetail,
    });
  } else if (snapshot.last7IndexDelta < 0) {
    further.push({
      title: copy.weekDropTitle,
      detail: copy.weekDropDetail(snapshot.last7IndexDelta),
    });
  }

  const attention: SoulgraphAnalysisItem[] = [];
  if (weakest && snapshot.spheres[weakest] < 0) {
    attention.push({
      title: copy.weakSphereTitle(weakest, journal.language),
      detail: copy.weakSphereDetail(weakest, snapshot.spheres[weakest], journal.language),
    });
  }
  if (snapshot.last7IndexDelta < snapshot.prev7IndexDelta && snapshot.eventCount >= 2) {
    attention.push({
      title: copy.slowdownTitle,
      detail: copy.slowdownDetail(snapshot.last7IndexDelta, snapshot.prev7IndexDelta),
    });
  }
  if (repeatedNegatives[0]) {
    attention.push({
      title: copy.repeatRiskTitle,
      detail: copy.repeatRiskDetail(repeatedNegatives[0].text, repeatedNegatives[0].count),
    });
  }
  if (neglected.length > 0 && snapshot.eventCount >= 3) {
    attention.push({
      title: copy.neglectedTitle,
      detail: copy.neglectedDetail(neglected.map((sphere) => SPHERE_LABELS[journal.language][sphere])),
    });
  }
  if (incompleteTasks.length > 0) {
    attention.push({
      title: copy.tasksTitle,
      detail: copy.tasksDetail(incompleteTasks.map((task) => task.text).slice(0, 3)),
    });
  }
  if (snapshot.eventCount < 4) {
    attention.push({
      title: copy.fewDataTitle,
      detail: copy.fewDataDetail(snapshot.eventCount),
    });
  }
  if (attention.length === 0) {
    attention.push({
      title: copy.keepWatchTitle,
      detail: copy.keepWatchDetail(last7Weakest, journal.language),
    });
  }

  const strengths: SoulgraphAnalysisItem[] = [];
  if (strongest && snapshot.spheres[strongest] > 0) {
    strengths.push({
      title: copy.strongSphereTitle(strongest, journal.language),
      detail: copy.strongSphereDetail(strongest, snapshot.spheres[strongest], journal.language),
    });
  }
  if (repeatedPositives[0]) {
    strengths.push({
      title: copy.repeatStrengthTitle,
      detail: copy.repeatStrengthDetail(repeatedPositives[0].text, repeatedPositives[0].count),
    });
  }
  if (snapshot.positiveCount > snapshot.negativeCount) {
    strengths.push({
      title: copy.positiveBiasTitle,
      detail: copy.positiveBiasDetail(snapshot.positiveCount, snapshot.negativeCount),
    });
  }
  if (snapshot.streak >= 3) {
    strengths.push({
      title: copy.streakTitle,
      detail: copy.streakDetail(snapshot.streak),
    });
  }
  if (strengths.length === 0) {
    strengths.push({
      title: copy.earlyStrengthTitle,
      detail: copy.earlyStrengthDetail(snapshot.eventCount),
    });
  }

  const weaknesses: SoulgraphAnalysisItem[] = [];
  if (weakest && snapshot.spheres[weakest] <= 0) {
    weaknesses.push({
      title: copy.weakSphereTitle(weakest, journal.language),
      detail: copy.weaknessSphereDetail(weakest, snapshot.spheres[weakest], journal.language),
    });
  }
  if (snapshot.negativeCount > 0) {
    weaknesses.push({
      title: copy.negativeLoadTitle,
      detail: copy.negativeLoadDetail(snapshot.negativeCount, snapshot.eventCount),
    });
  }
  if (last7Weakest && snapshot.last7Spheres[last7Weakest] < 0) {
    weaknesses.push({
      title: copy.recentWeakTitle(last7Weakest, journal.language),
      detail: copy.recentWeakDetail(last7Weakest, snapshot.last7Spheres[last7Weakest], journal.language),
    });
  }
  if (weaknesses.length === 0) {
    weaknesses.push({
      title: copy.mildWeakTitle,
      detail: copy.mildWeakDetail(last7Strongest, journal.language),
    });
  }

  return {
    headline: copy.headline(snapshot, journal.goal),
    summary: copy.summary(snapshot, journal.goal, journal.language),
    closer: closer.slice(0, 5),
    further: further.slice(0, 5),
    attention: attention.slice(0, 5),
    strengths: strengths.slice(0, 4),
    weaknesses: weaknesses.slice(0, 4),
    source: "engine",
  };
}

function emptyAnalysis(copy: typeof RU, goal: string): SoulgraphLifeAnalysis {
  return {
    headline: copy.emptyHeadline,
    summary: goal ? copy.emptySummaryGoal(goal) : copy.emptySummary,
    closer: [{ title: copy.emptyCloserTitle, detail: copy.emptyCloserDetail }],
    further: [{ title: copy.emptyFurtherTitle, detail: copy.emptyFurtherDetail }],
    attention: [{ title: copy.emptyAttentionTitle, detail: copy.emptyAttentionDetail }],
    strengths: [{ title: copy.emptyStrengthTitle, detail: copy.emptyStrengthDetail }],
    weaknesses: [{ title: copy.emptyWeakTitle, detail: copy.emptyWeakDetail }],
    source: "engine",
  };
}

async function enhanceAnalysis(
  local: SoulgraphLifeAnalysis,
  journal: PreparedJournal,
  snapshot: SoulgraphAnalysisSnapshot,
  options: AdvisorOptions,
): Promise<{ payload: SoulgraphLifeAnalysis; enhanced: boolean }> {
  const prompt = buildPrompt(local, journal, snapshot);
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
        headline: String(parsed.headline).slice(0, 180),
        summary: String(parsed.summary).slice(0, 700),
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

function buildPrompt(local: SoulgraphLifeAnalysis, journal: PreparedJournal, snapshot: SoulgraphAnalysisSnapshot) {
  const languageLine = journal.language === "en" ? "Write in English." : "Пиши по-русски.";
  return {
    system: [
      "You analyze a Soulgraph life journal.",
      "Use only the supplied facts. Do not invent events, scores, or habits.",
      "Answer four questions: what moves the user forward, what pulls them back, what to watch now, and the current strengths and weaknesses.",
      languageLine,
      "Return JSON only.",
    ].join(" "),
    user: JSON.stringify({
      language: journal.language,
      goal: journal.goal || null,
      snapshot,
      recentEvents: journal.events.slice(-16).map((event) => ({
        id: event.id,
        date: event.date,
        type: event.type,
        text: event.text,
        impact: event.impact,
        net: event.net,
      })),
      tasks: journal.tasks,
      localDraft: local,
      schema: {
        headline: "",
        summary: "",
        closer: [{ title: "", detail: "" }],
        further: [{ title: "", detail: "" }],
        attention: [{ title: "", detail: "" }],
        strengths: [{ title: "", detail: "" }],
        weaknesses: [{ title: "", detail: "" }],
      },
    }),
  };
}

async function complete(system: string, user: string, options: AdvisorOptions): Promise<string | null> {
  if (options.enableLlm === false) return null;

  const xai = firstKey(options.apiKeys?.xai, options.apiKeys?.grok, readEnv("XAI_API_KEY"), readEnv("GROK_API_KEY"));
  const openai = firstKey(options.apiKeys?.openai, readEnv("OPENAI_API_KEY"));
  if (!xai && !openai) return null;

  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") return null;

  const timeoutMs = options.timeoutMs ?? 15000;
  if (xai) {
    return completeChat(fetchImpl, "https://api.x.ai/v1/chat/completions", xai, "grok-3-mini", system, user, timeoutMs);
  }

  const model = readEnv("OPENAI_MODEL") || "gpt-4o-mini";
  const baseUrl = (readEnv("OPENAI_BASE_URL") || "https://api.openai.com/v1").replace(/\/$/, "");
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
        temperature: 0.3,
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
        title: String(record.title ?? "").trim().slice(0, 160),
        detail: String(record.detail ?? "").trim().slice(0, 400),
        eventId: typeof record.eventId === "string" ? record.eventId.slice(0, 80) : undefined,
      };
    })
    .filter((item) => item.title && item.detail);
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

function strongestSphere(spheres: SphereScores): SphereKey | null {
  return [...SPHERES].sort((a, b) => spheres[b] - spheres[a])[0] ?? null;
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

function signed(value: number): string {
  return `${value > 0 ? "+" : ""}${value}`;
}

function ruPlural(count: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.trunc(count)) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

function eventWord(count: number): string {
  return ruPlural(count, "событие", "события", "событий");
}

function dayWord(count: number): string {
  return ruPlural(count, "день", "дня", "дней");
}

function liftingWord(count: number): string {
  return ruPlural(count, "поднимающая запись", "поднимающие записи", "поднимающих записей");
}

function loweringWord(count: number): string {
  return ruPlural(count, "снижающая", "снижающие", "снижающих");
}

const RU = {
  emptyHeadline: "Пока мало данных для разбора",
  emptySummary: "Журнал пуст, поэтому выводы строить рано. Запишите несколько событий — и разбор покажет, что поднимает индекс, что его снижает, на что смотреть сейчас и какие стороны уже видны.",
  emptySummaryGoal: (goal: string) => `Журнал пуст, поэтому цель «${goal}» пока не с чем сравнить. Запишите первые действия — разбор сразу покажет, что приближает к цели и что отдаляет.`,
  emptyCloserTitle: "Начните с одного полезного действия",
  emptyCloserDetail: "Любая запись с положительным влиянием на ментальное, физическое, душевное или финансовое состояние станет первой опорой индекса.",
  emptyFurtherTitle: "Пока нечего считать откатом",
  emptyFurtherDetail: "Когда появятся отрицательные события, здесь будет видно, какие привычки и срывы тянут индекс вниз.",
  emptyAttentionTitle: "Сначала накопите факты",
  emptyAttentionDetail: "Добавьте 3–5 событий за ближайшие дни. Без журнала нельзя честно назвать риски и слабые зоны.",
  emptyStrengthTitle: "Сильные стороны ещё не проявились",
  emptyStrengthDetail: "Они появятся из повторяющихся полезных действий и сфер, которые стабильно растут.",
  emptyWeakTitle: "Слабые стороны пока скрыты",
  emptyWeakDetail: "После первых записей станет видно, какая сфера проседает и какие события это делают.",
  noCloserTitle: "Явного подъёма пока нет",
  noCloserDetail: "В журнале нет событий, которые заметно поднимают индекс. Нужен хотя бы один повторяемый полезный шаг.",
  noFurtherTitle: "Явного отката не видно",
  noFurtherDetail: "Отрицательных событий почти нет. Следите, чтобы полезный ритм не оборвался.",
  weekLiftTitle: "Индекс за 7 дней вырос",
  weekLiftDetail: (delta: number) => `За последнюю неделю сферы в сумме дали ${signed(delta)} к индексу жизни. Этот ритм стоит сохранить.`,
  weekDropTitle: "Индекс за 7 дней снизился",
  weekDropDetail: (delta: number) => `За последнюю неделю индекс изменился на ${signed(delta)}. Сначала остановите события, которые дают основной минус.`,
  weakSphereTitle: (sphere: SphereKey, language: AnalysisLanguage) => `Слабая зона: ${SPHERE_LABELS[language][sphere]}`,
  weakSphereDetail: (sphere: SphereKey, value: number, language: AnalysisLanguage) =>
    `${SPHERE_LABELS[language][sphere]} сейчас на ${signed(value)}. Это главный кандидат на внимание в ближайшие дни.`,
  weaknessSphereDetail: (sphere: SphereKey, value: number, language: AnalysisLanguage) =>
    `${SPHERE_LABELS[language][sphere]} отстаёт от остальных сфер (${signed(value)}). Пока эта зона не восстановится, общий индекс будет держаться ниже.`,
  slowdownTitle: "Темп недели замедлился",
  slowdownDetail: (last7: number, prev7: number) => `На этой неделе индекс сдвинулся на ${signed(last7)}, неделей раньше — на ${signed(prev7)}.`,
  repeatRiskTitle: "Повторяется один и тот же минус",
  repeatRiskDetail: (text: string, count: number) => `«${text}» встречалось ${count} раз. Повторяющийся срыв сильнее разового плохого дня.`,
  neglectedTitle: "Есть сферы без движения",
  neglectedDetail: (labels: string[]) => `В журнале почти нет влияния на: ${labels.join(", ")}. Эти зоны легко выпадают из внимания.`,
  tasksTitle: "Ежедневные задачи ещё не закрыты",
  tasksDetail: (tasks: string[]) => `Сегодня не отмечены: ${tasks.join("; ")}. Незакрытые задачи обычно совпадают с просадкой ритма.`,
  fewDataTitle: "Выборка ещё короткая",
  fewDataDetail: (count: number) => `Сейчас в разборе ${count} ${count === 1 ? "событие" : "события"}. Выводы предварительные, пока журнал не станет длиннее.`,
  keepWatchTitle: "Держите фокус на слабейшей сфере недели",
  keepWatchDetail: (sphere: SphereKey | null, language: AnalysisLanguage) =>
    sphere ? `Даже при ровном графике смотрите на ${SPHERE_LABELS[language][sphere]} — там запас прочности меньше.` : "Продолжайте записывать события, чтобы не потерять текущий ритм.",
  strongSphereTitle: (sphere: SphereKey, language: AnalysisLanguage) => `Сильная сторона: ${SPHERE_LABELS[language][sphere]}`,
  strongSphereDetail: (sphere: SphereKey, value: number, language: AnalysisLanguage) =>
    `${SPHERE_LABELS[language][sphere]} даёт лучший вклад в индекс (${signed(value)}). На эту опору можно ставить следующие шаги.`,
  repeatStrengthTitle: "Полезное действие уже повторяется",
  repeatStrengthDetail: (text: string, count: number) => `«${text}» записано ${count} раз. Повтор — признак рабочей привычки, а не случайного удачного дня.`,
  positiveBiasTitle: "Положительных событий больше",
  positiveBiasDetail: (positive: number, negative: number) => `В журнале ${positive} ${liftingWord(positive)} против ${negative} ${loweringWord(negative)}.`,
  streakTitle: "Есть серия записей",
  streakDetail: (streak: number) => `Журнал ведётся ${streak} дн. подряд. Регулярность сама по себе усиливает контроль над индексом.`,
  earlyStrengthTitle: "Первые записи уже дают опору",
  earlyStrengthDetail: (count: number) => `Даже ${count} ${count === 1 ? "событие показывает" : "события показывают"}, какие действия стоит повторять.`,
  negativeLoadTitle: "Отрицательные события ещё заметны",
  negativeLoadDetail: (negative: number, total: number) => `${negative} из ${total} записей снижают состояние. Их доля важнее отдельных удачных дней.`,
  recentWeakTitle: (sphere: SphereKey, language: AnalysisLanguage) => `На этой неделе просело ${SPHERE_LABELS[language][sphere]}`,
  recentWeakDetail: (sphere: SphereKey, value: number, language: AnalysisLanguage) =>
    `За 7 дней ${SPHERE_LABELS[language][sphere]} изменилось на ${signed(value)}. Это текущая слабая сторона, даже если общий график ещё держится.`,
  mildWeakTitle: "Критических провалов нет",
  mildWeakDetail: (sphere: SphereKey | null, language: AnalysisLanguage) =>
    sphere ? `Слабое место скорее в неравномерности: ${SPHERE_LABELS[language][sphere]} тянет график сильнее остальных.` : "Продолжайте отмечать и плюсы, и минусы, чтобы слабые зоны не остались незамеченными.",
  closerDetail: (event: PreparedEvent, snapshot: SoulgraphAnalysisSnapshot, goal: string) => {
    const spheres = changedSpheres(event, "ru");
    const goalBit = goal ? ` Это совпадает с движением к цели «${goal}».` : "";
    return `Событие поднимает индекс: ${spheres || "общее состояние"}. Сейчас индекс ${signed(snapshot.lifeIndex)}.${goalBit}`;
  },
  furtherDetail: (event: PreparedEvent, goal: string) => {
    const spheres = changedSpheres(event, "ru");
    const goalBit = goal ? ` На фоне цели «${goal}» это движение в сторону.` : "";
    return `Событие снижает индекс через ${spheres || "общее состояние"}.${goalBit}`;
  },
  headline: (snapshot: SoulgraphAnalysisSnapshot, goal: string) => {
    if (snapshot.lifeIndex > 0 && snapshot.last7IndexDelta >= 0) {
      return goal ? `Индекс растёт, цель «${goal}» получает опору` : "Индекс жизни держится в плюсе";
    }
    if (snapshot.lifeIndex < 0 || snapshot.last7IndexDelta < 0) {
      return "Индекс проседает: сначала остановите то, что тянет вниз";
    }
    return "График уже читается: есть и опора, и зоны риска";
  },
  summary: (snapshot: SoulgraphAnalysisSnapshot, goal: string, language: AnalysisLanguage) => {
    const strongest = strongestSphere(snapshot.spheres);
    const weakest = weakestSphere(snapshot.spheres);
    const goalBit = goal ? ` Цель: «${goal}».` : "";
    return `В журнале ${snapshot.eventCount} ${eventWord(snapshot.eventCount)} за ${snapshot.dayCount} ${dayWord(snapshot.dayCount)}. Индекс жизни ${signed(snapshot.lifeIndex)}. За 7 дней изменение ${signed(snapshot.last7IndexDelta)}. Сильнее всего ${strongest ? SPHERE_LABELS[language][strongest] : "нет данных"}, слабее всего ${weakest ? SPHERE_LABELS[language][weakest] : "нет данных"}.${goalBit}`;
  },
};

const EN: typeof RU = {
  emptyHeadline: "Not enough data for a review yet",
  emptySummary: "The journal is empty, so conclusions would be premature. Log a few events and the review will show what raises the index, what lowers it, what to watch now, and which strengths and weaknesses are already visible.",
  emptySummaryGoal: (goal: string) => `The journal is empty, so the goal “${goal}” has nothing to compare against yet. Log the first actions and the review will show what moves you closer and what pulls you away.`,
  emptyCloserTitle: "Start with one useful action",
  emptyCloserDetail: "Any entry that improves mental, physical, spiritual, or financial state becomes the first support for the index.",
  emptyFurtherTitle: "Nothing is pulling the index down yet",
  emptyFurtherDetail: "Once negative events appear, this section will show which habits and slips lower the index.",
  emptyAttentionTitle: "Collect facts first",
  emptyAttentionDetail: "Add 3–5 events over the next few days. Without a journal, risks and weak zones cannot be named honestly.",
  emptyStrengthTitle: "Strengths are not visible yet",
  emptyStrengthDetail: "They will appear from repeated useful actions and spheres that keep rising.",
  emptyWeakTitle: "Weak sides are still hidden",
  emptyWeakDetail: "After the first entries it will be clear which sphere is slipping and which events cause it.",
  noCloserTitle: "No clear lift yet",
  noCloserDetail: "The journal has no events that clearly raise the index. One repeatable useful step is enough to start.",
  noFurtherTitle: "No clear pullback yet",
  noFurtherDetail: "There are almost no negative events. Keep the useful rhythm from breaking.",
  weekLiftTitle: "The 7-day index rose",
  weekLiftDetail: (delta: number) => `Over the last week the spheres added ${signed(delta)} to the life index. Keep this rhythm.`,
  weekDropTitle: "The 7-day index fell",
  weekDropDetail: (delta: number) => `Over the last week the index changed by ${signed(delta)}. Stop the events that create the main minus first.`,
  weakSphereTitle: (sphere: SphereKey, language: AnalysisLanguage) => `Weak zone: ${SPHERE_LABELS[language][sphere]}`,
  weakSphereDetail: (sphere: SphereKey, value: number, language: AnalysisLanguage) =>
    `${SPHERE_LABELS[language][sphere]} is currently at ${signed(value)}. This is the main area to watch over the next few days.`,
  weaknessSphereDetail: (sphere: SphereKey, value: number, language: AnalysisLanguage) =>
    `${SPHERE_LABELS[language][sphere]} lags the other spheres (${signed(value)}). Until it recovers, the overall index will stay lower.`,
  slowdownTitle: "This week's pace slowed",
  slowdownDetail: (last7: number, prev7: number) => `This week the index moved by ${signed(last7)}; the week before it moved by ${signed(prev7)}.`,
  repeatRiskTitle: "The same minus keeps repeating",
  repeatRiskDetail: (text: string, count: number) => `“${text}” appeared ${count} times. A repeating slip matters more than one bad day.`,
  neglectedTitle: "Some spheres are not moving",
  neglectedDetail: (labels: string[]) => `The journal barely touches: ${labels.join(", ")}. These zones drop out of view easily.`,
  tasksTitle: "Daily tasks are still open",
  tasksDetail: (tasks: string[]) => `Not marked done today: ${tasks.join("; ")}. Open tasks often line up with a slipping rhythm.`,
  fewDataTitle: "The sample is still short",
  fewDataDetail: (count: number) => `This review uses ${count} event${count === 1 ? "" : "s"}. Treat the conclusions as preliminary until the journal grows.`,
  keepWatchTitle: "Keep watching the weakest sphere this week",
  keepWatchDetail: (sphere: SphereKey | null, language: AnalysisLanguage) =>
    sphere ? `Even with a steady chart, watch ${SPHERE_LABELS[language][sphere]} — that is where the margin is thinner.` : "Keep logging events so the current rhythm stays visible.",
  strongSphereTitle: (sphere: SphereKey, language: AnalysisLanguage) => `Strength: ${SPHERE_LABELS[language][sphere]}`,
  strongSphereDetail: (sphere: SphereKey, value: number, language: AnalysisLanguage) =>
    `${SPHERE_LABELS[language][sphere]} contributes the most to the index (${signed(value)}). Build the next steps on this support.`,
  repeatStrengthTitle: "A useful action is already repeating",
  repeatStrengthDetail: (text: string, count: number) => `“${text}” was logged ${count} times. Repetition is a working habit, not a lucky day.`,
  positiveBiasTitle: "Positive events outnumber the rest",
  positiveBiasDetail: (positive: number, negative: number) => `The journal has ${positive} lifting entries against ${negative} lowering ones.`,
  streakTitle: "There is a logging streak",
  streakDetail: (streak: number) => `The journal has been kept for ${streak} days in a row. Consistency itself improves control over the index.`,
  earlyStrengthTitle: "The first entries already give a foothold",
  earlyStrengthDetail: (count: number) => `Even ${count} event${count === 1 ? "" : "s"} already show which actions are worth repeating.`,
  negativeLoadTitle: "Negative events are still visible",
  negativeLoadDetail: (negative: number, total: number) => `${negative} of ${total} entries lower the state. Their share matters more than isolated good days.`,
  recentWeakTitle: (sphere: SphereKey, language: AnalysisLanguage) => `${SPHERE_LABELS[language][sphere]} slipped this week`,
  recentWeakDetail: (sphere: SphereKey, value: number, language: AnalysisLanguage) =>
    `Over 7 days ${SPHERE_LABELS[language][sphere]} changed by ${signed(value)}. This is the current weak side, even if the overall chart still holds.`,
  mildWeakTitle: "No critical collapse yet",
  mildWeakDetail: (sphere: SphereKey | null, language: AnalysisLanguage) =>
    sphere ? `The weaker spot is unevenness: ${SPHERE_LABELS[language][sphere]} pulls the chart more than the other spheres.` : "Keep logging both pluses and minuses so weak zones do not stay hidden.",
  closerDetail: (event: PreparedEvent, snapshot: SoulgraphAnalysisSnapshot, goal: string) => {
    const spheres = changedSpheres(event, "en");
    const goalBit = goal ? ` This lines up with the goal “${goal}”.` : "";
    return `This event raises the index through ${spheres || "overall state"}. The index is now ${signed(snapshot.lifeIndex)}.${goalBit}`;
  },
  furtherDetail: (event: PreparedEvent, goal: string) => {
    const spheres = changedSpheres(event, "en");
    const goalBit = goal ? ` Against the goal “${goal}”, this is a move away.` : "";
    return `This event lowers the index through ${spheres || "overall state"}.${goalBit}`;
  },
  headline: (snapshot: SoulgraphAnalysisSnapshot, goal: string) => {
    if (snapshot.lifeIndex > 0 && snapshot.last7IndexDelta >= 0) {
      return goal ? `The index is rising and supports “${goal}”` : "The life index is holding in positive territory";
    }
    if (snapshot.lifeIndex < 0 || snapshot.last7IndexDelta < 0) {
      return "The index is slipping: stop what pulls it down first";
    }
    return "The chart is readable: there is support and there are risk zones";
  },
  summary: (snapshot: SoulgraphAnalysisSnapshot, goal: string, language: AnalysisLanguage) => {
    const strongest = strongestSphere(snapshot.spheres);
    const weakest = weakestSphere(snapshot.spheres);
    const goalBit = goal ? ` Goal: “${goal}”.` : "";
    return `The journal has ${snapshot.eventCount} events across ${snapshot.dayCount} days. Life index ${signed(snapshot.lifeIndex)}. 7-day change ${signed(snapshot.last7IndexDelta)}. Strongest: ${strongest ? SPHERE_LABELS[language][strongest] : "n/a"}. Weakest: ${weakest ? SPHERE_LABELS[language][weakest] : "n/a"}.${goalBit}`;
  },
};

function changedSpheres(event: PreparedEvent, language: AnalysisLanguage): string {
  return SPHERES
    .filter((sphere) => event.impact[sphere] !== 0)
    .map((sphere) => `${SPHERE_LABELS[language][sphere]} ${signed(event.impact[sphere])}`)
    .join(", ");
}
