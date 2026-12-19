/**
 * Автономный ИИ-советник «График Жизни».
 * Без Next.js, базы данных и прочих зависимостей фреймворка.
 * Нужны только TypeScript/JavaScript, Date и (опционально) fetch.
 */

export type TargetType = "weekly_hours" | "total_hours" | "count" | "deadline";
export type GoalStatus = "active" | "completed";
export type Tone = "good" | "warn" | "neutral";
export type AdviceSource = "engine" | "engine+llm";

export type AdvisorCategory = {
  id: string;
  name: string;
};

export type AdvisorAction = {
  id?: string;
  title?: string;
  categoryId: string;
  /** Дата действия, YYYY-MM-DD. */
  occurredOn: string;
  /** Время начала, HH:MM. Нужно для поиска пика энергии. */
  startTime?: string | null;
  durationMinutes: number;
  /** Оценка энергии и настроения, 1–5. */
  energyScore: number;
  note?: string | null;
  /** Прямая привязка действия к цели. */
  goalId?: string | null;
};

export type AdvisorProgressLog = {
  goalId: string;
  amount: number;
  loggedOn: string;
};

export type AdvisorGoal = {
  id: string;
  title: string;
  categoryId: string;
  targetType: TargetType;
  targetValue: number;
  deadline?: string | null;
  description?: string | null;
  status?: GoalStatus;
  /** ISO-дата или YYYY-MM-DD. Для цели «к сроку» отсчёт идёт с этой даты. */
  createdAt?: string;
};

export type Timeframe = {
  /** Включить действия с этой даты, YYYY-MM-DD. */
  from?: string;
  /** Включить действия по эту дату, YYYY-MM-DD. */
  to?: string;
};

export type AdvisorInput = {
  /** Опорная дата расчёта, YYYY-MM-DD. Обычно локальное «сегодня» пользователя. */
  today: string;
  categories: AdvisorCategory[];
  actions: AdvisorAction[];
  goals: AdvisorGoal[];
  /** Ручной прогресс целей, если он ведётся отдельно от журнала. */
  progressLogs?: AdvisorProgressLog[];
  /** Необязательное окно журнала. Если не задано, берутся все переданные действия. */
  timeframe?: Timeframe;
  /** Вопрос пользователя. Нужен только для askAdvisor. */
  question?: string;
};

export type GoalProgress = {
  current: number;
  target: number;
  ratio: number;
  unit: string;
  periodLabel: string;
  remaining: number;
  paceLabel: string;
};

export type ScoredGoal = AdvisorGoal & {
  status: GoalStatus;
  createdAt: string;
  progress: GoalProgress;
};

export type CategoryStat = {
  id: string;
  name: string;
  minutes: number;
  hours: number;
  share: number;
  avgEnergy: number;
  count: number;
};

export type LifeSnapshot = {
  today: string;
  actionCount: number;
  dayCount: number;
  totalMinutes: number;
  avgEnergy: number;
  last7Minutes: number;
  prev7Minutes: number;
  last7Energy: number;
  prev7Energy: number;
  streak: number;
  weekdayMinutes: number;
  weekendMinutes: number;
  restShare: number;
  workShare: number;
  goalAlignedShare: number;
  categories: CategoryStat[];
  bestEnergyCategory: CategoryStat | null;
  worstEnergyCategory: CategoryStat | null;
  peakSlot: string | null;
  lowEnergyDays: number;
  daysWithoutRest: number;
  goals: ScoredGoal[];
  activeGoals: ScoredGoal[];
  behindGoals: ScoredGoal[];
  strongestWeekday: string | null;
};

export type Observation = {
  title: string;
  detail: string;
  tone: Tone;
};

export type GoalAdvice = {
  title: string;
  assessment: string;
  recommendation: string;
};

export type AnalysisPayload = {
  headline: string;
  summary: string;
  observations: Observation[];
  leaks: Observation[];
  goals: GoalAdvice[];
  tomorrow: string[];
  weekPlan: string[];
  source: AdviceSource;
};

export type QaPayload = {
  answer: string;
  source: AdviceSource;
};

export type AdvisorOptions = {
  /** Если false, внешняя модель не вызывается. По умолчанию true. */
  enableLlm?: boolean;
  apiKeys?: {
    xai?: string;
    grok?: string;
    openai?: string;
  };
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

export type AnalysisResult = {
  analysis: AnalysisPayload;
  snapshot: LifeSnapshot;
  enhanced: boolean;
};

export type AskResult = {
  reply: QaPayload;
  snapshot: LifeSnapshot;
  enhanced: boolean;
};

const WEEKDAYS = ["понедельник", "вторник", "среда", "четверг", "пятница", "суббота", "воскресенье"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export async function analyzeLifeGraph(input: AdvisorInput, options: AdvisorOptions = {}): Promise<AnalysisResult> {
  const snapshot = prepareSnapshot(input);
  const local = analyzeSnapshot(snapshot);
  const enhanced = await enhanceAnalysis(local, snapshot, options);
  return { analysis: enhanced.payload, snapshot, enhanced: enhanced.enhanced };
}

export async function askAdvisor(input: AdvisorInput, options: AdvisorOptions = {}): Promise<AskResult> {
  const question = (input.question ?? "").trim();
  const snapshot = prepareSnapshot(input);
  const local = answerFromSnapshot(snapshot, question);
  const enhanced = await enhanceAnswer(local, snapshot, question, options);
  return { reply: enhanced.payload, snapshot, enhanced: enhanced.enhanced };
}

export function prepareSnapshot(input: AdvisorInput): LifeSnapshot {
  const today = requireDate(input.today, "today");
  const actions = filterActions(input.actions, input.timeframe, today);
  const goals = scoreGoals(input.goals, actions, input.progressLogs ?? [], today);
  return buildSnapshot(today, input.categories, actions, goals);
}

export function scoreGoals(
  goals: AdvisorGoal[],
  actions: AdvisorAction[],
  logs: AdvisorProgressLog[],
  today: string,
): ScoredGoal[] {
  return goals.map((goal) => {
    const createdAt = goal.createdAt?.slice(0, 10) || today;
    const scored: ScoredGoal = {
      ...goal,
      status: goal.status ?? "active",
      createdAt,
      deadline: goal.deadline ?? null,
      description: goal.description ?? null,
      progress: {
        current: 0,
        target: goal.targetValue,
        ratio: 0,
        unit: "",
        periodLabel: "",
        remaining: goal.targetValue,
        paceLabel: "",
      },
    };
    scored.progress = computeProgress(scored, actions, logs, today);
    return scored;
  });
}

export function computeProgress(
  goal: Pick<ScoredGoal, "id" | "categoryId" | "targetType" | "targetValue" | "deadline" | "createdAt">,
  actions: AdvisorAction[],
  logs: AdvisorProgressLog[],
  today: string,
): GoalProgress {
  const related = actions.filter((action) => action.categoryId === goal.categoryId || action.goalId === goal.id);
  const manual = logs.filter((log) => log.goalId === goal.id);
  const createdOn = goal.createdAt.slice(0, 10);
  const weekStart = startOfWeek(today);

  if (goal.targetType === "weekly_hours") {
    const weekActions = related.filter((action) => action.occurredOn >= weekStart && action.occurredOn <= today);
    const weekManual = manual
      .filter((log) => log.loggedOn >= weekStart && log.loggedOn <= today)
      .reduce((sum, log) => sum + log.amount, 0);
    const current = round1(hoursOf(weekActions) + weekManual);
    const weekday = weekdayIndex(today) + 1;
    const expected = round1((goal.targetValue * weekday) / 7);
    const pace =
      current + 0.05 >= expected
        ? "Темп недели выдерживается"
        : `К этому дню недели желательно около ${expected.toString().replace(".", ",")} ч`;
    return pack(current, goal.targetValue, "ч", "на этой неделе", pace);
  }

  if (goal.targetType === "count") {
    const manualSum = manual.reduce((sum, log) => sum + log.amount, 0);
    const current = round1(related.length + manualSum);
    return pack(current, goal.targetValue, "раз", "по журналу категории", remainingPace(current, goal.targetValue, "раз"));
  }

  const until = goal.targetType === "deadline" && goal.deadline ? goal.deadline : today;
  const windowEnd = until < today ? until : today;
  const inWindow =
    goal.targetType === "deadline"
      ? related.filter((action) => action.occurredOn >= createdOn && action.occurredOn <= windowEnd)
      : related;
  const manualSum = manual
    .filter((log) => (goal.targetType === "deadline" ? log.loggedOn >= createdOn && log.loggedOn <= windowEnd : true))
    .reduce((sum, log) => sum + log.amount, 0);
  const current = round1(hoursOf(inWindow) + manualSum);
  const period = goal.targetType === "deadline" ? "к сроку" : "всего";
  let pace = remainingPace(current, goal.targetValue, "ч");
  if (goal.targetType === "deadline" && goal.deadline) {
    const leftDays = Math.max(diffDays(today, goal.deadline), 0);
    const remain = Math.max(goal.targetValue - current, 0);
    if (leftDays === 0) {
      pace = remain <= 0 ? "Срок сегодня, цель закрыта" : "Срок сегодня, цель ещё не закрыта";
    } else {
      const perDay = round1(remain / leftDays);
      pace = `Осталось ${leftDays} дн., нужно около ${perDay.toString().replace(".", ",")} ч в день`;
    }
  }
  return pack(current, goal.targetValue, "ч", period, pace);
}

export function buildSnapshot(
  today: string,
  categories: AdvisorCategory[],
  actions: AdvisorAction[],
  goals: ScoredGoal[],
): LifeSnapshot {
  const byId = new Map(categories.map((category) => [category.id, category]));
  const days = new Set(actions.map((action) => action.occurredOn));
  const totalMinutes = sumMinutes(actions);
  const last7Start = addDays(today, -6);
  const prev7Start = addDays(today, -13);
  const prev7End = addDays(today, -7);
  const last7 = actions.filter((action) => action.occurredOn >= last7Start && action.occurredOn <= today);
  const prev7 = actions.filter((action) => action.occurredOn >= prev7Start && action.occurredOn <= prev7End);

  const categoryStats: CategoryStat[] = categories
    .map((category) => {
      const items = actions.filter((action) => action.categoryId === category.id);
      const minutes = sumMinutes(items);
      return {
        id: category.id,
        name: category.name,
        minutes,
        hours: minutes / 60,
        share: totalMinutes === 0 ? 0 : minutes / totalMinutes,
        avgEnergy: avgEnergy(items),
        count: items.length,
      };
    })
    .filter((item) => item.count > 0)
    .sort((a, b) => b.minutes - a.minutes);

  const named = (name: string) => categoryStats.find((item) => item.name === name);
  const rest = named("Отдых");
  const work = named("Работа");
  const goalCategoryIds = new Set(goals.filter((goal) => goal.status === "active").map((goal) => goal.categoryId));
  const alignedMinutes = sumMinutes(actions.filter((action) => goalCategoryIds.has(action.categoryId)));

  const energyByDay = new Map<string, number[]>();
  for (const action of actions) {
    const list = energyByDay.get(action.occurredOn) ?? [];
    list.push(action.energyScore);
    energyByDay.set(action.occurredOn, list);
  }
  let lowEnergyDays = 0;
  for (const scores of Array.from(energyByDay.values())) {
    const avg = scores.reduce((sum, value) => sum + value, 0) / scores.length;
    if (avg <= 2.6) lowEnergyDays += 1;
  }

  const restDays = new Set(
    actions.filter((action) => byId.get(action.categoryId)?.name === "Отдых").map((action) => action.occurredOn),
  );
  let daysWithoutRest = 0;
  for (const day of Array.from(days).sort()) {
    if (!restDays.has(day) && !isWeekend(day)) daysWithoutRest += 1;
  }

  const slotEnergy = { утро: [] as number[], день: [] as number[], вечер: [] as number[] };
  for (const action of actions) {
    const hour = hourOf(action.startTime ?? null);
    if (hour === null) continue;
    if (hour < 12) slotEnergy.утро.push(action.energyScore);
    else if (hour < 18) slotEnergy.день.push(action.energyScore);
    else slotEnergy.вечер.push(action.energyScore);
  }

  const weekdayHours = Array.from({ length: 7 }, () => 0);
  for (const action of actions) weekdayHours[weekdayIndex(action.occurredOn)] += action.durationMinutes;
  const maxWeekday = weekdayHours.indexOf(Math.max(...weekdayHours));
  const withEnergy = categoryStats.filter((item) => item.count >= 2);
  const activeGoals = goals.filter((goal) => goal.status === "active");

  return {
    today,
    actionCount: actions.length,
    dayCount: days.size,
    totalMinutes,
    avgEnergy: avgEnergy(actions),
    last7Minutes: sumMinutes(last7),
    prev7Minutes: sumMinutes(prev7),
    last7Energy: avgEnergy(last7),
    prev7Energy: avgEnergy(prev7),
    streak: computeStreak(days, today),
    weekdayMinutes: sumMinutes(actions.filter((action) => !isWeekend(action.occurredOn))),
    weekendMinutes: sumMinutes(actions.filter((action) => isWeekend(action.occurredOn))),
    restShare: rest?.share ?? 0,
    workShare: work?.share ?? 0,
    goalAlignedShare: totalMinutes === 0 ? 0 : alignedMinutes / totalMinutes,
    categories: categoryStats,
    bestEnergyCategory: [...withEnergy].sort((a, b) => b.avgEnergy - a.avgEnergy)[0] ?? null,
    worstEnergyCategory: [...withEnergy].sort((a, b) => a.avgEnergy - b.avgEnergy)[0] ?? null,
    peakSlot: bestSlot(slotEnergy),
    lowEnergyDays,
    daysWithoutRest,
    goals,
    activeGoals,
    behindGoals: activeGoals.filter((goal) => goal.progress.ratio < 0.75),
    strongestWeekday: actions.length ? WEEKDAYS[maxWeekday] : null,
  };
}

export function analyzeSnapshot(snapshot: LifeSnapshot): AnalysisPayload {
  if (snapshot.actionCount === 0) {
    return {
      headline: "Пока мало данных для графика жизни",
      summary:
        "Журнал пуст, поэтому выводы строить рано. Запишите несколько дней подряд: работу, семью, спорт, отдых и учёбу. Уже через неделю появятся баланс времени, энергия и прогресс целей.",
      observations: [
        {
          title: "Начните с короткой серии записей",
          detail: "Достаточно 3–5 действий в день. Важны не идеальные формулировки, а регулярность и честная оценка энергии.",
          tone: "neutral",
        },
      ],
      leaks: [],
      goals: [],
      tomorrow: [
        "Запишите утреннее состояние и первое важное дело.",
        "Отметьте хотя бы один блок отдыха или движения.",
        "Вечером коротко оцените энергию по каждому действию.",
      ],
      weekPlan: [
        "Ведите журнал каждый день, даже если день получился обычным.",
        "Поставьте одну цель на неделю в часах или количестве.",
        "В конце недели снова запустите анализ.",
      ],
      source: "engine",
    };
  }

  return {
    headline: headlineFor(snapshot),
    summary: summaryFor(snapshot),
    observations: buildObservations(snapshot),
    leaks: buildLeaks(snapshot),
    goals: buildGoalAdvice(snapshot),
    tomorrow: tomorrowPlan(snapshot),
    weekPlan: weekPlan(snapshot),
    source: "engine",
  };
}

export function answerFromSnapshot(snapshot: LifeSnapshot, question: string): QaPayload {
  const q = question.toLowerCase();
  if (snapshot.actionCount === 0) {
    return {
      answer:
        "В журнале пока нет действий, поэтому ответить по вашему графику нельзя. Добавьте несколько записей — и я разберу время, энергию и цели уже по фактам.",
      source: "engine",
    };
  }

  if (/(цел|план|успе|прогресс)/.test(q)) {
    if (snapshot.activeGoals.length === 0) {
      return {
        answer: "Активных целей сейчас нет. Создайте цель в нужной категории — прогресс начнёт считаться из журнала автоматически.",
        source: "engine",
      };
    }
    const lines = snapshot.activeGoals.map((goal) => {
      const current = goal.progress.current.toString().replace(".", ",");
      const target = goal.progress.target.toString().replace(".", ",");
      return `«${goal.title}»: ${current} из ${target} ${goal.progress.unit} (${goal.progress.periodLabel}). ${goal.progress.paceLabel}.`;
    });
    return { answer: `По текущим целям картина такая. ${lines.join(" ")}`, source: "engine" };
  }

  if (/(спорт|трен|здоров|бег|зал)/.test(q)) {
    return { answer: categoryAnswer(snapshot, "Спорт и здоровье", "спорту и здоровью"), source: "engine" };
  }
  if (/(семь)/.test(q)) {
    return { answer: categoryAnswer(snapshot, "Семья", "семье"), source: "engine" };
  }
  if (/(работ)/.test(q)) {
    return { answer: categoryAnswer(snapshot, "Работа", "работе"), source: "engine" };
  }
  if (/(отдых|сон|восстанов)/.test(q)) {
    return { answer: categoryAnswer(snapshot, "Отдых", "отдыху"), source: "engine" };
  }
  if (/(уч[её]б|развит|курс|книг)/.test(q)) {
    return { answer: categoryAnswer(snapshot, "Развитие", "развитию"), source: "engine" };
  }
  if (/(энерг|настроен|устал|сил)/.test(q)) {
    const best = snapshot.bestEnergyCategory;
    const worst = snapshot.worstEnergyCategory;
    return {
      answer: `Средняя энергия по журналу — ${energyText(snapshot.avgEnergy)} из 5. За последние 7 дней — ${energyText(snapshot.last7Energy)}. ${
        best ? `Больше всего поднимает «${best.name}» (${energyText(best.avgEnergy)}).` : ""
      } ${worst ? `Сильнее всего сажает «${worst.name}» (${energyText(worst.avgEnergy)}).` : ""} ${
        snapshot.peakSlot ? `Пик обычно приходится на ${snapshot.peakSlot}.` : ""
      } Дней с низкой энергией: ${snapshot.lowEnergyDays}.`,
      source: "engine",
    };
  }
  if (/(баланс|времен|час|распредел)/.test(q)) {
    const parts = snapshot.categories
      .slice(0, 5)
      .map((item) => `${item.name} — ${hoursText(item.minutes)} (${pct(item.share)})`);
    return {
      answer: `За весь журнал учтено ${hoursText(snapshot.totalMinutes)} в ${snapshot.actionCount} действиях. Распределение: ${parts.join("; ")}. Работа занимает ${pct(snapshot.workShare)}, отдых — ${pct(snapshot.restShare)}.`,
      source: "engine",
    };
  }
  if (/(завтра|недел)/.test(q)) {
    const plan = /(завтра)/.test(q) ? tomorrowPlan(snapshot) : weekPlan(snapshot);
    return { answer: plan.join(" "), source: "engine" };
  }

  return {
    answer: `${summaryFor(snapshot)} Если нужно, спросите отдельно про цели, энергию, спорт, семью, работу или план на завтра.`,
    source: "engine",
  };
}

export function buildAnalysisPrompt(local: AnalysisPayload, snapshot: LifeSnapshot): { system: string; user: string } {
  return {
    system: "Ты спокойный русскоязычный советник по ритму жизни. Опирайся только на переданные факты. Верни JSON без markdown.",
    user: `Локальный разбор и снимок данных:\n${JSON.stringify({ local, snapshot: compactSnapshot(snapshot) })}\n\nВерни JSON вида {"headline":"","summary":"","observations":[{"title":"","detail":"","tone":"good|warn|neutral"}],"leaks":[{"title":"","detail":"","tone":"good|warn|neutral"}],"goals":[{"title":"","assessment":"","recommendation":""}],"tomorrow":[""],"weekPlan":[""]}`,
  };
}

export function buildAskPrompt(local: QaPayload, snapshot: LifeSnapshot, question: string): { system: string; user: string } {
  return {
    system: "Ты русскоязычный советник. Отвечай коротко и по делу, только по данным пользователя.",
    user: `Вопрос: ${question}\nЛокальный ответ: ${local.answer}\nСнимок: ${JSON.stringify(compactSnapshot(snapshot))}\nВерни JSON {"answer":"..."}`,
  };
}

async function enhanceAnalysis(
  local: AnalysisPayload,
  snapshot: LifeSnapshot,
  options: AdvisorOptions,
): Promise<{ payload: AnalysisPayload; enhanced: boolean }> {
  const prompt = buildAnalysisPrompt(local, snapshot);
  const raw = await complete(prompt.system, prompt.user, options);
  if (!raw) return { payload: local, enhanced: false };
  try {
    const parsed = JSON.parse(extractJson(raw)) as Partial<AnalysisPayload>;
    if (!parsed.headline || !parsed.summary || !Array.isArray(parsed.observations)) {
      return { payload: local, enhanced: false };
    }
    return {
      payload: {
        headline: String(parsed.headline),
        summary: String(parsed.summary),
        observations: parsed.observations.slice(0, 6).map(normalizeObservation),
        leaks: Array.isArray(parsed.leaks) ? parsed.leaks.slice(0, 6).map(normalizeObservation) : local.leaks,
        goals: Array.isArray(parsed.goals)
          ? parsed.goals.slice(0, 8).map((goal) => ({
              title: String(goal.title ?? ""),
              assessment: String(goal.assessment ?? ""),
              recommendation: String(goal.recommendation ?? ""),
            }))
          : local.goals,
        tomorrow: Array.isArray(parsed.tomorrow) ? parsed.tomorrow.map(String).slice(0, 6) : local.tomorrow,
        weekPlan: Array.isArray(parsed.weekPlan) ? parsed.weekPlan.map(String).slice(0, 6) : local.weekPlan,
        source: "engine+llm",
      },
      enhanced: true,
    };
  } catch {
    return { payload: local, enhanced: false };
  }
}

async function enhanceAnswer(
  local: QaPayload,
  snapshot: LifeSnapshot,
  question: string,
  options: AdvisorOptions,
): Promise<{ payload: QaPayload; enhanced: boolean }> {
  const prompt = buildAskPrompt(local, snapshot, question);
  const raw = await complete(prompt.system, prompt.user, options);
  if (!raw) return { payload: local, enhanced: false };
  try {
    const parsed = JSON.parse(extractJson(raw)) as { answer?: string };
    if (!parsed.answer) return { payload: local, enhanced: false };
    return { payload: { answer: parsed.answer, source: "engine+llm" }, enhanced: true };
  } catch {
    return { payload: local, enhanced: false };
  }
}

async function complete(system: string, user: string, options: AdvisorOptions): Promise<string | null> {
  if (options.enableLlm === false) return null;
  const xai = firstKey(options.apiKeys?.xai, options.apiKeys?.grok, readEnv("XAI_API_KEY"), readEnv("GROK_API_KEY"));
  const openai = firstKey(options.apiKeys?.openai, readEnv("OPENAI_API_KEY"));
  if (!xai && !openai) return null;

  const endpoint = xai ? "https://api.x.ai/v1/chat/completions" : "https://api.openai.com/v1/chat/completions";
  const key = xai || openai;
  const model = xai ? "grok-3-mini" : "gpt-4o-mini";
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== "function") return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 12000);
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

function headlineFor(snapshot: LifeSnapshot): string {
  if (snapshot.behindGoals.length >= 2 && snapshot.workShare > 0.45) {
    return "Работа держит график, а цели и восстановление отстают";
  }
  if (snapshot.last7Energy >= 4 && snapshot.behindGoals.length === 0) {
    return "Неделя собрана ровно: энергия и цели держатся вместе";
  }
  if (snapshot.restShare < 0.08) {
    return "В графике мало отдыха — это уже видно по энергии";
  }
  return "График жизни читается: есть опора, есть зоны утечки времени";
}

function summaryFor(snapshot: LifeSnapshot): string {
  const delta = snapshot.last7Minutes - snapshot.prev7Minutes;
  const deltaText =
    snapshot.prev7Minutes === 0
      ? "сравнить с прошлой неделей пока не с чем"
      : Math.abs(delta) < 15
        ? "почти столько же, сколько неделей раньше"
        : delta > 0
          ? `на ${hoursText(delta)} больше, чем неделей раньше`
          : `на ${hoursText(Math.abs(delta))} меньше, чем неделей раньше`;
  return `В журнале ${snapshot.actionCount} действий за ${snapshot.dayCount} дн., всего ${hoursText(snapshot.totalMinutes)}. Средняя энергия — ${energyText(snapshot.avgEnergy)} из 5. За последние 7 дней записано ${hoursText(snapshot.last7Minutes)}, ${deltaText}. Серия ежедневных записей: ${snapshot.streak} дн. На категории с активными целями приходится ${pct(snapshot.goalAlignedShare)} времени.`;
}

function buildObservations(snapshot: LifeSnapshot): Observation[] {
  const items: Observation[] = [];
  const top = snapshot.categories[0];
  if (top) {
    items.push({
      title: `Главный объём — «${top.name}»`,
      detail: `На эту сферу ушло ${hoursText(top.minutes)}, это ${pct(top.share)} всего учтённого времени. Средняя энергия здесь ${energyText(top.avgEnergy)}.`,
      tone: top.share > 0.5 ? "warn" : "neutral",
    });
  }
  if (snapshot.bestEnergyCategory) {
    items.push({
      title: `Энергию поднимает «${snapshot.bestEnergyCategory.name}»`,
      detail: `Средняя оценка ${energyText(snapshot.bestEnergyCategory.avgEnergy)} из 5 при ${snapshot.bestEnergyCategory.count} ${recordWord(snapshot.bestEnergyCategory.count)}. Эти блоки стоит защищать в календаре, а не оставлять «если останется время».`,
      tone: "good",
    });
  }
  if (snapshot.streak >= 5) {
    items.push({
      title: `Серия записей: ${snapshot.streak} дн.`,
      detail: "Регулярный журнал уже позволяет видеть ритм недели, а не отдельные удачные дни.",
      tone: "good",
    });
  }
  if (snapshot.peakSlot) {
    items.push({
      title: `Самое бодрое время суток — ${snapshot.peakSlot}`,
      detail: "Именно туда лучше ставить сложную работу, тренировку или учёбу, а рутину сдвигать на более слабые часы.",
      tone: "neutral",
    });
  }
  if (snapshot.strongestWeekday) {
    items.push({
      title: `Самый насыщенный день — ${snapshot.strongestWeekday}`,
      detail: "Если в этот день энергия к вечеру падает, заранее оставьте короткий восстановительный блок.",
      tone: "neutral",
    });
  }
  return items.slice(0, 5);
}

function buildLeaks(snapshot: LifeSnapshot): Observation[] {
  const items: Observation[] = [];
  if (snapshot.workShare >= 0.42) {
    items.push({
      title: "Работа забирает слишком большую долю",
      detail: `Работа занимает ${pct(snapshot.workShare)} журнала. При такой доле семья, спорт и отдых начинают конкурировать за остаток дня.`,
      tone: "warn",
    });
  }
  if (snapshot.restShare < 0.1) {
    items.push({
      title: "Отдыха почти не видно",
      detail: `Отдых — только ${pct(snapshot.restShare)} времени. Без явных пауз энергия обычно проседает к середине недели.`,
      tone: "warn",
    });
  }
  if (snapshot.worstEnergyCategory && snapshot.worstEnergyCategory.avgEnergy <= 3) {
    items.push({
      title: `«${snapshot.worstEnergyCategory.name}» съедает силы`,
      detail: `Средняя энергия ${energyText(snapshot.worstEnergyCategory.avgEnergy)} при ${hoursText(snapshot.worstEnergyCategory.minutes)}. Имеет смысл укоротить блоки или ставить их после восстановления.`,
      tone: "warn",
    });
  }
  if (snapshot.daysWithoutRest >= 3) {
    items.push({
      title: "Будни без отдыха",
      detail: `В ${snapshot.daysWithoutRest} будних днях нет ни одной записи отдыха. Даже 20–30 минут без экрана меняют вечернюю энергию.`,
      tone: "warn",
    });
  }
  if (snapshot.last7Energy > 0 && snapshot.prev7Energy > 0 && snapshot.last7Energy + 0.25 < snapshot.prev7Energy) {
    items.push({
      title: "Энергия за неделю снизилась",
      detail: `Было ${energyText(snapshot.prev7Energy)}, стало ${energyText(snapshot.last7Energy)}. Проверьте длину рабочих блоков и наличие движения.`,
      tone: "warn",
    });
  }
  if (items.length === 0) {
    items.push({
      title: "Явных утечек немного",
      detail: "Баланс в целом держится. Следующий шаг — не добавлять хаос, а закрепить уже рабочие ритуалы.",
      tone: "good",
    });
  }
  return items;
}

function buildGoalAdvice(snapshot: LifeSnapshot): GoalAdvice[] {
  if (snapshot.activeGoals.length === 0) {
    return [
      {
        title: "Целей пока нет",
        assessment: "Журнал уже есть, но ему не к чему стремиться.",
        recommendation: "Поставьте одну недельную цель в часах — так график жизни станет измеримым.",
      },
    ];
  }
  return snapshot.activeGoals.map((goal) => {
    const current = goal.progress.current.toString().replace(".", ",");
    const target = goal.progress.target.toString().replace(".", ",");
    const done = goal.progress.ratio >= 1;
    return {
      title: goal.title,
      assessment: done
        ? `Цель закрыта по объёму: ${current} из ${target} ${goal.progress.unit}.`
        : `Сейчас ${current} из ${target} ${goal.progress.unit} (${goal.progress.periodLabel}). ${goal.progress.paceLabel}.`,
      recommendation: done
        ? "Зафиксируйте ритуал, который сработал, и не поднимайте планку сразу."
        : recommendationFor(goal),
    };
  });
}

function recommendationFor(goal: ScoredGoal): string {
  const left = goal.progress.remaining.toString().replace(".", ",");
  if (goal.targetType === "weekly_hours") {
    return `На этой неделе по цели «${goal.title}» не хватает ${left} ч. Поставьте 2–3 коротких блока в ближайшие дни, пока неделя не закончилась.`;
  }
  if (goal.targetType === "total_hours") {
    return `До полной цели «${goal.title}» осталось ${left} ч. Держите небольшой регулярный объём, а не один длинный рывок.`;
  }
  if (goal.targetType === "count") {
    return `До «${goal.title}» не хватает ${left} повторов. Отметьте ближайшие даты в журнале заранее.`;
  }
  return `До срока цели «${goal.title}» осталось ${left} ч. ${goal.progress.paceLabel}.`;
}

function tomorrowPlan(snapshot: LifeSnapshot): string[] {
  const plan: string[] = [];
  const behind = snapshot.behindGoals[0];
  if (behind) {
    plan.push(`Закройте часть отставания по цели «${behind.title}»: ${behind.progress.paceLabel.toLowerCase()}.`);
  } else {
    plan.push("Сохраните текущий ритм: один важный блок работы и один блок восстановления.");
  }
  if (snapshot.peakSlot === "утро") {
    plan.push("Сложную задачу поставьте на утро, пока энергия выше.");
  } else if (snapshot.peakSlot === "вечер") {
    plan.push("Вечер у вас бодрее обычного — туда можно поставить учёбу или спокойную тренировку.");
  } else {
    plan.push("Середину дня оставьте для задач, которые требуют ясной головы.");
  }
  if (snapshot.restShare < 0.1) {
    plan.push("Обязательно запишите 30–40 минут отдыха без экрана.");
  } else {
    plan.push("Оставьте вечерний семейный или личный блок и оцените энергию после него.");
  }
  plan.push("В конце дня внесите все действия в журнал, включая короткие.");
  return plan;
}

function weekPlan(snapshot: LifeSnapshot): string[] {
  const plan: string[] = [];
  for (const goal of snapshot.behindGoals.slice(0, 3)) {
    plan.push(
      `По цели «${goal.title}» доберите ${goal.progress.remaining.toString().replace(".", ",")} ${goal.progress.unit}: распределите это на ближайшие дни, а не на один рывок.`,
    );
  }
  if (snapshot.workShare >= 0.42) {
    plan.push("Ограничьте вечернюю работу: после 20:00 оставьте только лёгкие дела или учёбу не дольше 40 минут.");
  }
  const sport = snapshot.categories.find((item) => item.name === "Спорт и здоровье");
  if (!sport || sport.hours < 3) {
    plan.push("Поставьте три короткие тренировки по 30–45 минут — регулярность важнее длины.");
  }
  plan.push("Дважды за неделю сверьте график: часы по категориям, среднюю энергию и прогресс целей.");
  if (plan.length < 3) {
    plan.push("Сохраните семейные вечера и не отдавайте их рабочим хвостам.");
  }
  return plan.slice(0, 5);
}

function categoryAnswer(snapshot: LifeSnapshot, name: string, dative: string): string {
  const item = snapshot.categories.find((category) => category.name === name);
  if (!item) {
    return `По ${dative} в журнале пока нет записей. Добавьте хотя бы несколько действий — тогда можно будет говорить о ритме и энергии.`;
  }
  const relatedGoals = snapshot.activeGoals.filter((goal) => {
    const category = snapshot.categories.find((entry) => entry.id === goal.categoryId);
    return category?.name === name;
  });
  const goalText =
    relatedGoals.length === 0
      ? "Связанных активных целей нет."
      : relatedGoals
          .map(
            (goal) =>
              `Цель «${goal.title}»: ${goal.progress.current.toString().replace(".", ",")} из ${goal.progress.target.toString().replace(".", ",")} ${goal.progress.unit}.`,
          )
          .join(" ");
  return `По ${dative}: ${item.count} действий, ${hoursText(item.minutes)}, это ${pct(item.share)} журнала. Средняя энергия — ${energyText(item.avgEnergy)} из 5. ${goalText}`;
}

function filterActions(actions: AdvisorAction[], timeframe: Timeframe | undefined, today: string): AdvisorAction[] {
  const from = timeframe?.from;
  const to = timeframe?.to ?? today;
  return actions.filter((action) => {
    if (!DATE_RE.test(action.occurredOn)) return false;
    if (from && action.occurredOn < from) return false;
    if (to && action.occurredOn > to) return false;
    return true;
  });
}

function compactSnapshot(snapshot: LifeSnapshot) {
  return {
    today: snapshot.today,
    actionCount: snapshot.actionCount,
    totalMinutes: snapshot.totalMinutes,
    avgEnergy: snapshot.avgEnergy,
    last7Minutes: snapshot.last7Minutes,
    last7Energy: snapshot.last7Energy,
    streak: snapshot.streak,
    restShare: snapshot.restShare,
    workShare: snapshot.workShare,
    categories: snapshot.categories,
    goals: snapshot.activeGoals.map((goal) => ({
      title: goal.title,
      progress: goal.progress,
    })),
  };
}

function normalizeObservation(item: { title?: string; detail?: string; tone?: string }): Observation {
  const tone: Tone = item.tone === "good" || item.tone === "warn" ? item.tone : "neutral";
  return { title: String(item.title ?? ""), detail: String(item.detail ?? ""), tone };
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

function requireDate(value: string, field: string): string {
  if (!DATE_RE.test(value)) throw new Error(`${field} должен быть датой YYYY-MM-DD`);
  return value;
}

function parseLocalDate(value: string): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDays(value: string, days: number): string {
  const date = parseLocalDate(value);
  date.setDate(date.getDate() + days);
  return formatLocalDate(date);
}

function startOfWeek(value: string): string {
  const date = parseLocalDate(value);
  date.setDate(date.getDate() - weekdayIndex(value));
  return formatLocalDate(date);
}

function weekdayIndex(value: string): number {
  return (parseLocalDate(value).getDay() + 6) % 7;
}

function isWeekend(value: string): boolean {
  return weekdayIndex(value) >= 5;
}

function diffDays(from: string, to: string): number {
  return Math.round((parseLocalDate(to).getTime() - parseLocalDate(from).getTime()) / 86400000);
}

function hourOf(time: string | null): number | null {
  if (!time || !TIME_RE.test(time)) return null;
  return Number(time.slice(0, 2));
}

function sumMinutes(actions: AdvisorAction[]): number {
  return actions.reduce((sum, action) => sum + action.durationMinutes, 0);
}

function hoursOf(actions: AdvisorAction[]): number {
  return sumMinutes(actions) / 60;
}

function avgEnergy(actions: AdvisorAction[]): number {
  if (actions.length === 0) return 0;
  return actions.reduce((sum, action) => sum + action.energyScore, 0) / actions.length;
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

function bestSlot(slots: Record<string, number[]>): string | null {
  let best: string | null = null;
  let bestAvg = -1;
  for (const [name, values] of Object.entries(slots)) {
    if (values.length < 2) continue;
    const avg = values.reduce((sum, value) => sum + value, 0) / values.length;
    if (avg > bestAvg) {
      bestAvg = avg;
      best = name;
    }
  }
  return best;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function remainingPace(current: number, target: number, unit: string): string {
  const remain = Math.max(round1(target - current), 0);
  if (remain <= 0) return "Цель уже достигнута по объёму";
  return `Осталось ${remain.toString().replace(".", ",")} ${unit}`;
}

function pack(current: number, target: number, unit: string, periodLabel: string, paceLabel: string): GoalProgress {
  return {
    current,
    target,
    ratio: target <= 0 ? 0 : Math.min(current / target, 1.5),
    unit,
    periodLabel,
    remaining: Math.max(round1(target - current), 0),
    paceLabel,
  };
}

function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function hoursText(minutes: number): string {
  const hours = minutes / 60;
  if (hours < 10) return `${hours.toFixed(1).replace(".", ",")} ч`;
  return `${Math.round(hours)} ч`;
}

function energyText(value: number): string {
  return value.toFixed(1).replace(".", ",");
}

function recordWord(count: number): string {
  const n10 = count % 10;
  const n100 = count % 100;
  if (n10 === 1 && n100 !== 11) return "записи";
  return "записях";
}
