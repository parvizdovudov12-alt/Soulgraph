import type { AnalysisLanguage, SphereKey, SphereScores } from "./soulgraphLifeAnalysis";

export type GoalKind = "product" | "fitness" | "learning" | "finance" | "relationships" | "generic";
export type EventKind =
  | "ai_connect"
  | "product_build"
  | "marketing"
  | "training"
  | "sleep_late"
  | "sleep_good"
  | "deep_work"
  | "learning"
  | "social"
  | "rest"
  | "procrastination"
  | "generic";
export type GoalStage =
  | "empty"
  | "start"
  | "build"
  | "distribute"
  | "execute"
  | "recover"
  | "habit"
  | "momentum";
export type GoalDirection = "closer" | "further" | "mixed";

export interface ReasoningEvent {
  id: string;
  text: string;
  type: "positive" | "negative";
  date: string;
  time: number;
  impact: SphereScores;
  net: number;
}

export interface ReasoningTask {
  text: string;
  completedDates: string[];
  missedDates: string[];
  completedToday: boolean;
  pendingToday: boolean;
  overdue: boolean;
}

export interface GoalReasoningInput {
  language: AnalysisLanguage;
  today: string;
  goal: string;
  events: ReasoningEvent[];
  tasks: ReasoningTask[];
  last7Spheres: SphereScores;
  spheres: SphereScores;
  last7IndexDelta: number;
  prev7IndexDelta: number;
  streak: number;
}

export interface EventJudgement {
  event: ReasoningEvent;
  kind: EventKind;
  direction: GoalDirection;
  relevance: number;
  title: string;
  detail: string;
}

export interface StageAdvice {
  stage: GoalStage;
  title: string;
  detail: string;
}

const GOAL_PATTERNS: Array<{ kind: GoalKind; pattern: RegExp }> = [
  { kind: "product", pattern: /(соулграф|soulgraph|продукт|приложен|стартап|mvp|бизнес|запуст|додел|релиз|launch|app\b|product|startup|ship)/i },
  { kind: "fitness", pattern: /(бег|трен|спорт|похуд|форм[аыеу]|здоров|высып|сон|run|fitness|workout|gym|sleep)/i },
  { kind: "learning", pattern: /(уч[её]б|учеб|курс|язык|книг|экзамен|study|learn|course|exam)/i },
  { kind: "finance", pattern: /(деньг|доход|финанс|накоп|зарплат|инвест|money|income|save|invest)/i },
  { kind: "relationships", pattern: /(отнош|семь|друз|любов|брак|family|friend|relationship)/i },
];

const EVENT_PATTERNS: Array<{ kind: EventKind; pattern: RegExp }> = [
  { kind: "ai_connect", pattern: /(подключ\w*.{0,12}(ии|ai|нейро)|интегр\w*.{0,12}(ии|ai)|connect(ed)?\s+(the\s+)?ai|openai|gpt|llm|нейросет)/i },
  { kind: "marketing", pattern: /(маркет|реклам|пост(инг)?|контент|лендинг|продвиж|seo|аудитор|пользовател|юзер|рассылк|трафик|охват|marketing|launch|users?|growth|audience)/i },
  { kind: "product_build", pattern: /(соулграф|soulgraph|фич|релиз|задепло|выкат|mvp|продукт|код|баг|фикс|собрал|додел|deploy|ship|feature|build|release)/i },
  { kind: "sleep_late", pattern: /(лёг спать|лег спать|легла спать|три ночи|3 ночи|в\s*[123]\s*ночи|поздно л[её]г|недосып|не выспал|late sleep|slept at\s*[123]|3\s*a\.?m)/i },
  { kind: "sleep_good", pattern: /(лёг вовремя|лег вовремя|выспал|ранний сон|лёг до|лег до|sleep(t)? early|good sleep)/i },
  { kind: "training", pattern: /(трен|спорт|бег|зал|прогул|зарядк|йог|фитнес|workout|gym|\brun\b|walk|yoga)/i },
  { kind: "deep_work", pattern: /(глубок\w*\s+работ|deep work|фокус|сосредото|написал код|закрыл задач|сделал фич)/i },
  { kind: "learning", pattern: /(уч[её]б|учеб|книг|курс|прочитал|разобрал|study|learn|\bread\b|course)/i },
  { kind: "social", pattern: /(семь|близк|друз|отнош|встретил|созвон с|family|friend)/i },
  { kind: "rest", pattern: /(отдых|пауза|без экрана|восстанов|прогулка без|rest|nap|break)/i },
  { kind: "procrastination", pattern: /(лент[ауе]|скрол|залип|прокраст|ютуб|tiktok|youtube|doomscroll|соцсет)/i },
];

export function classifyGoal(goal: string): GoalKind {
  const text = goal.trim();
  if (!text) return "generic";
  for (const entry of GOAL_PATTERNS) {
    if (entry.pattern.test(text)) return entry.kind;
  }
  return "generic";
}

export function classifyEvent(event: Pick<ReasoningEvent, "text" | "type" | "impact">): EventKind {
  for (const entry of EVENT_PATTERNS) {
    if (entry.pattern.test(event.text)) return entry.kind;
  }
  if (event.impact.physical !== 0 && Math.abs(event.impact.physical) >= Math.abs(event.impact.mental) && Math.abs(event.impact.physical) >= Math.abs(event.impact.financial)) {
    return event.type === "negative" || event.impact.physical < 0 ? "sleep_late" : "training";
  }
  if (event.impact.mental > 0 && event.impact.financial > 0) return "deep_work";
  return "generic";
}

export function judgeEvent(event: ReasoningEvent, goal: string, language: AnalysisLanguage): EventJudgement {
  const kind = classifyEvent(event);
  const goalKind = classifyGoal(goal);
  const direction = directionOf(event, kind, goalKind, goal);
  const relevance = relevanceOf(event, kind, goalKind, goal, direction);
  return {
    event,
    kind,
    direction,
    relevance,
    title: event.text,
    detail: explainEvent(event, kind, goalKind, goal, direction, language),
  };
}

export function inferGoalStage(input: GoalReasoningInput): GoalStage {
  if (input.events.length === 0) return "empty";

  const recent = recentEvents(input.events, input.today, 14);
  const kinds = recent.map((event) => classifyEvent(event));
  const goalKind = classifyGoal(input.goal);
  const depleted = isEnergyDepleted(input, recent, kinds);
  const built = kinds.some((kind) => kind === "product_build" || kind === "ai_connect" || kind === "deep_work");
  const marketed = kinds.some((kind) => kind === "marketing");
  const trained = kinds.filter((kind) => kind === "training").length;
  const pending = input.tasks.filter((task) => task.pendingToday || task.overdue).length;
  const workish = kinds.filter((kind) => kind === "deep_work" || kind === "product_build" || kind === "ai_connect").length;

  if (depleted) return "recover";
  if (goalKind === "product" && built && !marketed) return "distribute";
  if (goalKind === "product" && !built) return input.events.length < 3 ? "start" : "build";
  if (goalKind === "fitness" && trained >= 2) return "habit";
  if (pending > 0 && workish === 0) return "execute";
  if (input.events.length < 3) return "start";
  if (input.last7IndexDelta > 0 && input.streak >= 3) return "momentum";
  return "execute";
}

export function stageAdvice(input: GoalReasoningInput, stage = inferGoalStage(input)): StageAdvice {
  const copy = input.language === "en" ? EN : RU;
  const goal = input.goal.trim();
  const recent = recentEvents(input.events, input.today, 10);
  const latestBuild = [...recent].reverse().find((event) => {
    const kind = classifyEvent(event);
    return kind === "ai_connect" || kind === "product_build" || kind === "deep_work";
  });
  const pending = input.tasks.filter((task) => task.pendingToday || task.overdue).map((task) => task.text);
  const lateSleep = recent.filter((event) => classifyEvent(event) === "sleep_late").at(-1);

  return {
    stage,
    title: copy.stageTitle[stage],
    detail: copy.stageDetail(stage, {
      goal,
      latestBuild: latestBuild?.text ?? "",
      pending,
      lateSleep: lateSleep?.text ?? "",
      weakest: weakestSphere(input.last7Spheres),
    }),
  };
}

export function rankCloser(events: ReasoningEvent[], goal: string, language: AnalysisLanguage): EventJudgement[] {
  return events
    .map((event) => judgeEvent(event, goal, language))
    .filter((item) => item.direction === "closer" || (item.direction === "mixed" && item.event.net >= 0 && item.event.type !== "negative"))
    .sort((a, b) => b.relevance - a.relevance || b.event.time - a.event.time);
}

export function rankFurther(events: ReasoningEvent[], goal: string, language: AnalysisLanguage): EventJudgement[] {
  return events
    .map((event) => judgeEvent(event, goal, language))
    .filter((item) => item.direction === "further" || item.event.type === "negative" || item.event.net < 0)
    .sort((a, b) => b.relevance - a.relevance || a.event.net - b.event.net || b.event.time - a.event.time);
}

export function buildAskAnswer(input: GoalReasoningInput, question: string, analysis: {
  headline: string;
  summary: string;
  closer: Array<{ title: string; detail: string }>;
  further: Array<{ title: string; detail: string }>;
  attention: Array<{ title: string; detail: string }>;
}): string {
  const copy = input.language === "en" ? EN : RU;
  const q = question.toLowerCase();
  const goal = input.goal.trim();

  if (input.events.length === 0) {
    return goal ? copy.askEmptyGoal(goal) : copy.askEmpty;
  }

  if (/(дальше|next|сегодня|today|завтра|tomorrow|вниман|делать)/i.test(q)) {
    const next = analysis.attention[0];
    return next ? copy.askNext(goal, next.title, next.detail) : analysis.summary;
  }

  if (/(спорт|трен|здоров|бег|зал|sport|train|health|run|gym|workout)/i.test(q)) {
    const training = input.events.filter((event) => classifyEvent(event) === "training");
    if (training.length === 0) return copy.askNoTraining(goal);
    const last = training.at(-1)!;
    const judged = judgeEvent(last, goal, input.language);
    return copy.askTraining(training.length, last.text, judged.detail);
  }

  if (/(сон|отдых|sleep|rest|recover)/i.test(q)) {
    const sleep = [...input.events].reverse().find((event) => {
      const kind = classifyEvent(event);
      return kind === "sleep_late" || kind === "sleep_good" || kind === "rest";
    });
    if (!sleep) return copy.askNoSleep(goal);
    return judgeEvent(sleep, goal, input.language).detail;
  }

  if (/(цел|goal|прогресс|progress|план|plan)/i.test(q)) {
    const closer = analysis.closer[0];
    const further = analysis.further[0];
    const next = analysis.attention[0];
    return copy.askGoal({
      goal,
      headline: analysis.headline,
      closer: closer ? `${closer.title}: ${closer.detail}` : "",
      further: further ? `${further.title}: ${further.detail}` : "",
      next: next ? `${next.title}: ${next.detail}` : "",
    });
  }

  const bits = [analysis.summary];
  if (analysis.closer[0]) bits.push(`${copy.askCloserLead} ${analysis.closer[0].title}: ${analysis.closer[0].detail}`);
  if (analysis.attention[0]) bits.push(`${copy.askNextLead} ${analysis.attention[0].detail}`);
  return bits.join(" ");
}

function directionOf(event: ReasoningEvent, kind: EventKind, goalKind: GoalKind, goal: string): GoalDirection {
  if (kind === "sleep_late" || kind === "procrastination") return "further";
  if (event.type === "negative" || event.net < 0) {
    if (kind === "training" && goalKind === "fitness") return "further";
    return "further";
  }

  if (overlapsGoal(event.text, goal)) return "closer";
  if (kind === "ai_connect" || kind === "product_build" || kind === "marketing") {
    return goalKind === "product" || goalKind === "generic" || goalKind === "finance" ? "closer" : "mixed";
  }
  if (kind === "training" || kind === "sleep_good" || kind === "rest") return "closer";
  if (kind === "deep_work" || kind === "learning") return "closer";
  if (event.type === "positive" || event.net > 0) return "closer";
  return "mixed";
}

function relevanceOf(
  event: ReasoningEvent,
  kind: EventKind,
  goalKind: GoalKind,
  goal: string,
  direction: GoalDirection,
): number {
  let score = Math.abs(event.net) + (direction === "mixed" ? 0 : 4);
  if (overlapsGoal(event.text, goal)) score += 12;
  if (goalKind === "product" && (kind === "ai_connect" || kind === "product_build" || kind === "marketing" || kind === "deep_work")) score += 10;
  if (goalKind === "product" && (kind === "training" || kind === "sleep_late" || kind === "sleep_good")) score += 7;
  if (goalKind === "fitness" && (kind === "training" || kind === "sleep_late" || kind === "sleep_good")) score += 10;
  if (kind === "procrastination" || kind === "sleep_late") score += 6;
  return score;
}

function explainEvent(
  event: ReasoningEvent,
  kind: EventKind,
  goalKind: GoalKind,
  goal: string,
  direction: GoalDirection,
  language: AnalysisLanguage,
): string {
  const copy = language === "en" ? EN : RU;
  const goalBit = goal.trim();
  return copy.explain({
    text: event.text,
    kind,
    goalKind,
    goal: goalBit,
    direction,
    type: event.type,
  });
}

function overlapsGoal(eventText: string, goal: string): boolean {
  const tokens = goal.toLowerCase().split(/[^a-zа-я0-9]+/i).filter((token) => token.length > 3);
  if (tokens.length === 0) return false;
  const haystack = eventText.toLowerCase();
  return tokens.some((token) => haystack.includes(token));
}

function recentEvents(events: ReasoningEvent[], today: string, days: number): ReasoningEvent[] {
  const start = addDays(today, -(days - 1));
  return events.filter((event) => event.date >= start && event.date <= today);
}

function isEnergyDepleted(input: GoalReasoningInput, recent: ReasoningEvent[], kinds: EventKind[]): boolean {
  const lateSleep = kinds.filter((kind) => kind === "sleep_late").length;
  const physicalDrop = input.last7Spheres.physical < 0 || input.last7Spheres.mental < 0;
  const recentNegatives = recent.filter((event) => event.type === "negative" || event.net < 0).length;
  return lateSleep >= 1 || (physicalDrop && recentNegatives >= 2);
}

function weakestSphere(spheres: SphereScores): SphereKey {
  return (["mental", "physical", "moral", "financial"] as SphereKey[])
    .sort((a, b) => spheres[a] - spheres[b])[0] ?? "mental";
}

function ruPlural(count: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.trunc(count)) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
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

interface ExplainInput {
  text: string;
  kind: EventKind;
  goalKind: GoalKind;
  goal: string;
  direction: GoalDirection;
  type: "positive" | "negative";
}

interface StageDetailInput {
  goal: string;
  latestBuild: string;
  pending: string[];
  lateSleep: string;
  weakest: SphereKey;
}

const SPHERE_RU: Record<SphereKey, string> = {
  mental: "ментальное состояние",
  physical: "физическое состояние",
  moral: "душевное состояние",
  financial: "финансы",
};

const SPHERE_EN: Record<SphereKey, string> = {
  mental: "mental state",
  physical: "physical state",
  moral: "spiritual state",
  financial: "finances",
};

const RU = {
  explain: (input: ExplainInput) => {
    const goal = input.goal ? `цели «${input.goal}»` : "текущего курса";
    if (input.direction === "further") {
      if (input.kind === "sleep_late") {
        return `«${input.text}» отдаляет от ${goal}: недосып съедает завтрашний фокус и силу воли, без которых ключевые задачи обычно срываются.`;
      }
      if (input.kind === "procrastination") {
        return `«${input.text}» уводит в сторону от ${goal}: время и внимание ушли туда, откуда нет следующего шага по цели.`;
      }
      if (input.kind === "training") {
        return `«${input.text}» сейчас скорее отдаляет от ${goal}: сорванная или тяжёлая нагрузка забирает восстановление, а без него падает качество работы.`;
      }
      return `«${input.text}» отдаляет от ${goal}: после такого спада обычно хуже держится режим, и следующий полезный шаг даётся тяжелее.`;
    }

    if (input.kind === "ai_connect") {
      return input.goal
        ? `«${input.text}» прямо приближает к ${goal}: ключевая возможность продукта уже работает, и цель сдвинулась по существу, а не только по графику.`
        : `«${input.text}» — прямой шаг вперёд: важная возможность уже подключена и может работать на результат.`;
    }
    if (input.kind === "product_build" || input.kind === "deep_work") {
      return input.goal
        ? `«${input.text}» приближает к ${goal}: это конкретная работа по самой цели, после которой остаётся измеримый кусок сделанного.`
        : `«${input.text}» собирает прогресс: после такой работы остаётся понятный результат, а не только ощущение занятости.`;
    }
    if (input.kind === "marketing") {
      return input.goal
        ? `«${input.text}» приближает к ${goal}: продукт или навык начинает доходить до людей, без этого даже готовая работа почти не двигает цель.`
        : `«${input.text}» расширяет охват: без выхода к людям результат часто остаётся внутри журнала.`;
    }
    if (input.kind === "training") {
      if (input.goalKind === "fitness") {
        return `«${input.text}» прямо приближает к ${goal}: это и есть повторяемое действие, из которого цель собирается.`;
      }
      return input.goal
        ? `«${input.text}» приближает к ${goal} косвенно: тело лучше держит нагрузку, возвращаются силы и ясность для глубокой работы и мозгового штурма.`
        : `«${input.text}» поднимает запас сил: после движения обычно легче держать фокус и доводить дела до конца.`;
    }
    if (input.kind === "sleep_good" || input.kind === "rest") {
      return input.goal
        ? `«${input.text}» приближает к ${goal}: восстановление возвращает внимание и терпение, без которых длинная цель быстро рассыпается.`
        : `«${input.text}» возвращает ресурс: на следующий день проще держать ритм и не срываться в мелкие утечки.`;
    }
    if (input.kind === "learning") {
      return input.goal
        ? `«${input.text}» приближает к ${goal}: появляется знание или навык, которым потом закрывается следующий практический шаг.`
        : `«${input.text}» усиливает понимание: после такой записи проще выбрать следующий конкретный шаг.`;
    }
    if (input.kind === "social") {
      return input.goal
        ? `«${input.text}» поддерживает ${goal}: живой контакт снижает внутренний шум и помогает не выгореть по дороге.`
        : `«${input.text}» держит опору в людях: без этого даже сильный рабочий ритм быстро становится хрупким.`;
    }
    return input.goal
      ? `«${input.text}» приближает к ${goal}: запись улучшает состояние, из которого проще сделать следующий полезный шаг, а не откладывать его.`
      : `«${input.text}» улучшает текущее состояние и делает следующий полезный шаг реалистичнее.`;
  },
  stageTitle: {
    empty: "Сначала появятся факты",
    start: "Цель ещё на старте",
    build: "Сейчас этап сборки",
    distribute: "Пора выводить результат к людям",
    execute: "Узкое место — исполнение",
    recover: "Сначала вернуть силы",
    habit: "Привычка уже собирается",
    momentum: "Есть ход, его важно не расплескать",
  } satisfies Record<GoalStage, string>,
  stageDetail: (stage: GoalStage, input: StageDetailInput) => {
    const goal = input.goal ? `«${input.goal}»` : "текущей цели";
    if (stage === "empty") {
      return input.goal
        ? `Журнал пуст, поэтому ${goal} пока не с чем сравнить. Запишите 3–5 реальных действий — тогда будет видно, что приближает и что отдаляет.`
        : "Журнал пуст. Запишите несколько действий подряд, иначе любой совет будет общим.";
    }
    if (stage === "recover") {
      const sleep = input.lateSleep ? ` Последний срыв режима: «${input.lateSleep}».` : "";
      return `Сейчас важнее восстановиться, чем давить на объём.${sleep} Пока сон и энергия проседают, даже правильные задачи по ${goal} будут делаться хуже. Сегодня лучше закрыть один короткий шаг и лечь вовремя.`;
    }
    if (stage === "distribute") {
      const built = input.latestBuild ? ` Недавно уже сделано: «${input.latestBuild}».` : "";
      return `Базовая сборка уже сдвинулась.${built} Следующий логичный этап для ${goal} — не ещё одна внутренняя доработка ради доработки, а маркетинг, дистрибуция и первые живые пользователи. Выберите один канал и доведите его до конкретного касания с человеком.`;
    }
    if (stage === "build") {
      return `По ${goal} сейчас этап сборки. Держите один главный кусок работы в день и записывайте его отдельно: так будет видно, что продукт реально продвигается, а не только обсуждается.`;
    }
    if (stage === "execute") {
      const tasks = input.pending.length > 0 ? ` Сегодня ещё открыты: ${input.pending.slice(0, 3).join("; ")}.` : "";
      return `Движение есть, но исполнение проседает.${tasks} Разбейте ближайший шаг по ${goal} до действия на 20–40 минут и закройте его до новых планов.`;
    }
    if (stage === "habit") {
      return `Повторяющиеся тренировки уже держат ${goal}. Теперь защитите восстановление и не пропускайте следующую короткую сессию — регулярность здесь важнее героизма.`;
    }
    if (stage === "momentum") {
      return `Последние дни дают ход к ${goal}. Не расширяйте фронт: повторите то действие, которое уже сработало, и уберите один повторяющийся минус.`;
    }
    return input.goal
      ? `Цель ${goal} уже можно вести по журналу. Сделайте сегодня один шаг, который прямо относится к ней, и одну запись о состоянии — так следующий разбор будет точнее.`
      : "Сделайте один конкретный полезный шаг и запишите его. Без свежих фактов совет останется общим.";
  },
  askEmpty: "В журнале пока нет событий, поэтому ответить по фактам нельзя. Добавьте несколько записей — и разбор покажет, что двигает вас вперёд.",
  askEmptyGoal: (goal: string) => `Цель «${goal}» уже есть, а журнала ещё нет. Запишите первое действие — тогда можно будет сказать, приближает оно или отдаляет.`,
  askGoal: (input: { goal: string; headline: string; closer: string; further: string; next: string }) => {
    const parts = [input.goal ? `По цели «${input.goal}»: ${input.headline}.` : input.headline];
    if (input.closer) parts.push(`Приближает: ${input.closer}`);
    if (input.further) parts.push(`Отдаляет: ${input.further}`);
    if (input.next) parts.push(`Дальше: ${input.next}`);
    return parts.join(" ");
  },
  askNoTraining: (goal: string) =>
    goal
      ? `В журнале пока нет тренировок. Если цель — «${goal}», даже короткая нагрузка полезна: она возвращает силы на основную работу.`
      : "В журнале пока нет тренировок. Добавьте хотя бы одну короткую запись о движении.",
  askTraining: (count: number, last: string, detail: string) =>
    `По спорту в журнале ${count} ${count === 1 ? "запись" : "записи"}. Последняя — «${last}». ${detail}`,
  askNoSleep: (goal: string) =>
    goal
      ? `Про сон и отдых записей пока нет. Для цели «${goal}» это важно: без восстановления падает качество следующих шагов.`
      : "Про сон и отдых записей пока нет. Добавьте хотя бы одну — по ней будет видно, держится ли восстановление.",
  askNext: (goal: string, title: string, detail: string) =>
    goal
      ? `По цели «${goal}» следующий шаг такой: ${title}. ${detail}`
      : `Следующий шаг такой: ${title}. ${detail}`,
  askCloserLead: "Сейчас сильнее всего приближает",
  askNextLead: "На что смотреть дальше:",
  strengthHabit: (text: string, count: number, goal: string) =>
    goal
      ? `«${text}» повторялось ${count} раз. Это уже не случайный день, а привычка, которая кормит цель «${goal}».`
      : `«${text}» повторялось ${count} раз. Повтор важнее разового удачного дня.`,
  strengthDirect: (text: string, goal: string) =>
    goal
      ? `«${text}» — прямая опора цели «${goal}». Такие записи стоит защищать в календаре, а не оставлять на остаток дня.`
      : `«${text}» даёт понятный результат. На такие действия можно ставить следующий шаг.`,
  strengthSupport: (text: string, goal: string) =>
    goal
      ? `«${text}» держит ресурс для цели «${goal}». Пока тело и голова в порядке, основная работа идёт чище.`
      : `«${text}» держит ресурс. Это тихая, но рабочая опора ритма.`,
  strengthStreak: (streak: number, goal: string) =>
    goal
      ? `Журнал ведётся ${streak} дн. подряд. Для цели «${goal}» это значит, что прогресс уже можно видеть, а не угадывать.`
      : `Журнал ведётся ${streak} дн. подряд. Регулярность сама по себе делает картину честнее.`,
  weakLeak: (text: string, count: number, goal: string) =>
    goal
      ? `«${text}» повторялось ${count} раз. Это утечка: каждый такой день отнимает у цели «${goal}» следующий ясный отрезок работы.`
      : `«${text}» повторялось ${count} раз. Повторяющийся срыв сильнее одного плохого дня.`,
  weakTasks: (tasks: string[], goal: string) =>
    goal
      ? `Не закрыты задачи: ${tasks.join("; ")}. Пока они висят, цель «${goal}» двигается рывками, а не ровным ходом.`
      : `Не закрыты задачи: ${tasks.join("; ")}. Открытый хвост обычно съедает внимание сильнее новой идеи.`,
  weakSphere: (sphere: SphereKey, goal: string) =>
    goal
      ? `Сейчас проседает ${SPHERE_RU[sphere]}. Для цели «${goal}» это слабое место: без этой опоры даже правильные действия дают меньший эффект.`
      : `Сейчас проседает ${SPHERE_RU[sphere]}. Пока эта зона не восстановится, общий ритм будет держаться хуже.`,
  weakStage: (goal: string) =>
    goal
      ? `Слабое место сейчас не в отсутствии усилий, а в этапе: по цели «${goal}» уже пора переводить сделанное в следующий внешний шаг.`
      : "Слабое место сейчас в том, что усилия ещё не сложились в следующий понятный шаг.",
  headline: (goal: string, stage: GoalStage, closerTitle: string) => {
    if (!goal) {
      if (stage === "recover") return "Сначала верните силы — иначе ритм снова сорвётся";
      return closerTitle ? `Журнал уже показывает опору: «${closerTitle}»` : "График читается: есть и опора, и утечки";
    }
    if (stage === "distribute") return `Сборка сдвинулась: для «${goal}» пора выходить к людям`;
    if (stage === "recover") return `Цель «${goal}» упирается в восстановление, а не в новый план`;
    if (stage === "build") return `«${goal}» сейчас собирается конкретными рабочими шагами`;
    if (stage === "habit") return `«${goal}» держится на повторяющихся действиях`;
    if (stage === "momentum") return `По «${goal}» есть ход — его важно закрепить`;
    if (closerTitle) return `«${closerTitle}» двигает цель «${goal}»`;
    return `Цель «${goal}» уже можно разбирать по журналу`;
  },
  summary: (input: {
    goal: string;
    eventCount: number;
    dayCount: number;
    closer: string;
    further: string;
    stageTitle: string;
  }) => {
    const goalBit = input.goal ? ` Цель — «${input.goal}».` : "";
    const closerBit = input.closer ? ` Сейчас ближе всего ведёт «${input.closer}».` : "";
    const furtherBit = input.further ? ` Сильнее всего тянет назад «${input.further}».` : " Явного отката в последних записях мало.";
    return `В журнале ${input.eventCount} ${ruPlural(input.eventCount, "событие", "события", "событий")} за ${input.dayCount} ${ruPlural(input.dayCount, "день", "дня", "дней")}.${goalBit}${closerBit}${furtherBit} Текущий этап: ${input.stageTitle.toLowerCase()}.`;
  },
};

const EN = {
  explain: (input: ExplainInput) => {
    const goal = input.goal ? `the goal “${input.goal}”` : "the current course";
    if (input.direction === "further") {
      if (input.kind === "sleep_late") {
        return `“${input.text}” pulls away from ${goal}: sleep debt drains tomorrow’s focus and willpower, which is exactly what key tasks need.`;
      }
      if (input.kind === "procrastination") {
        return `“${input.text}” pulls away from ${goal}: time and attention went somewhere that does not create a next step.`;
      }
      if (input.kind === "training") {
        return `“${input.text}” currently pulls away from ${goal}: a broken or overly hard session steals recovery, and work quality drops after that.`;
      }
      return `“${input.text}” pulls away from ${goal}: after a dip like this the routine is harder to hold, and the next useful step costs more.`;
    }

    if (input.kind === "ai_connect") {
      return input.goal
        ? `“${input.text}” moves you directly toward ${goal}: a core product capability is now live, so the goal advanced in substance, not only on the chart.`
        : `“${input.text}” is a direct step forward: an important capability is now connected and can work toward a result.`;
    }
    if (input.kind === "product_build" || input.kind === "deep_work") {
      return input.goal
        ? `“${input.text}” moves you toward ${goal}: this is concrete work on the goal itself, and a measurable piece is now done.`
        : `“${input.text}” creates real progress: the work leaves a visible result, not just a feeling of being busy.`;
    }
    if (input.kind === "marketing") {
      return input.goal
        ? `“${input.text}” moves you toward ${goal}: the product or skill starts reaching people, and without that even finished work barely advances the goal.`
        : `“${input.text}” expands reach: without contact with people, the result often stays inside the journal.`;
    }
    if (input.kind === "training") {
      if (input.goalKind === "fitness") {
        return `“${input.text}” moves you directly toward ${goal}: this is the repeatable action the goal is built from.`;
      }
      return input.goal
        ? `“${input.text}” moves you toward ${goal} indirectly: the body holds load better, and energy plus mental clarity return for deep work and brainstorming.`
        : `“${input.text}” restores capacity: after movement it is usually easier to keep focus and finish things.`;
    }
    if (input.kind === "sleep_good" || input.kind === "rest") {
      return input.goal
        ? `“${input.text}” moves you toward ${goal}: recovery returns attention and patience, and a long goal falls apart without them.`
        : `“${input.text}” restores resource: the next day is easier to keep on rhythm.`;
    }
    if (input.kind === "learning") {
      return input.goal
        ? `“${input.text}” moves you toward ${goal}: you gain knowledge or skill that can close the next practical step.`
        : `“${input.text}” sharpens understanding, which makes the next concrete step easier to choose.`;
    }
    if (input.kind === "social") {
      return input.goal
        ? `“${input.text}” supports ${goal}: real contact lowers inner noise and helps you avoid burning out on the way.`
        : `“${input.text}” keeps a human support line: without it even a strong work rhythm becomes fragile.`;
    }
    return input.goal
      ? `“${input.text}” moves you toward ${goal}: the entry improves the state from which the next useful step is easier to take.`
      : `“${input.text}” improves the current state and makes the next useful step more realistic.`;
  },
  stageTitle: {
    empty: "Facts need to come first",
    start: "The goal is still at the start",
    build: "This is the building stage",
    distribute: "It is time to take the result to people",
    execute: "The bottleneck is execution",
    recover: "Restore energy first",
    habit: "The habit is already forming",
    momentum: "There is momentum worth protecting",
  } satisfies Record<GoalStage, string>,
  stageDetail: (stage: GoalStage, input: StageDetailInput) => {
    const goal = input.goal ? `“${input.goal}”` : "the current goal";
    if (stage === "empty") {
      return input.goal
        ? `The journal is empty, so ${goal} has nothing to compare against yet. Log 3–5 real actions and the review can show what moves you closer and what pulls you away.`
        : "The journal is empty. Log a few actions in a row, otherwise any advice stays generic.";
    }
    if (stage === "recover") {
      const sleep = input.lateSleep ? ` The latest sleep slip: “${input.lateSleep}”.` : "";
      return `Right now recovery matters more than volume.${sleep} While sleep and energy are down, even the right tasks for ${goal} will be done worse. Close one short step today and go to bed on time.`;
    }
    if (stage === "distribute") {
      const built = input.latestBuild ? ` Recently completed: “${input.latestBuild}”.` : "";
      return `The core build has already moved.${built} The next logical stage for ${goal} is marketing, distribution, and the first real users. Pick one channel and take it to a concrete human contact.`;
    }
    if (stage === "build") {
      return `For ${goal} this is still the building stage. Keep one main piece of work per day and log it separately, so progress stays visible.`;
    }
    if (stage === "execute") {
      const tasks = input.pending.length > 0 ? ` Still open today: ${input.pending.slice(0, 3).join("; ")}.` : "";
      return `There is movement, but execution is slipping.${tasks} Break the next step for ${goal} into a 20–40 minute action and close it before adding new plans.`;
    }
    if (stage === "habit") {
      return `Repeated training is already holding ${goal}. Protect recovery and do not skip the next short session — consistency matters more than heroics here.`;
    }
    if (stage === "momentum") {
      return `The last few days are moving ${goal} forward. Do not widen the front: repeat the action that already worked and remove one repeating minus.`;
    }
    return input.goal
      ? `The goal ${goal} can already be tracked in the journal. Take one step that belongs to it today, plus one note about your state.`
      : "Take one concrete useful step and log it. Without fresh facts the advice stays generic.";
  },
  askEmpty: "The journal has no events yet, so a factual answer is not possible. Log a few entries and the review can show what moves you forward.",
  askEmptyGoal: (goal: string) => `The goal “${goal}” is set, but the journal is still empty. Log the first action and it will be possible to say whether it moves you closer or away.`,
  askGoal: (input: { goal: string; headline: string; closer: string; further: string; next: string }) => {
    const parts = [input.goal ? `For the goal “${input.goal}”: ${input.headline}.` : input.headline];
    if (input.closer) parts.push(`Moving closer: ${input.closer}`);
    if (input.further) parts.push(`Pulling away: ${input.further}`);
    if (input.next) parts.push(`Next: ${input.next}`);
    return parts.join(" ");
  },
  askNoTraining: (goal: string) =>
    goal
      ? `The journal has no training yet. If the goal is “${goal}”, even a short session helps: it returns energy for the main work.`
      : "The journal has no training yet. Add at least one short note about movement.",
  askTraining: (count: number, last: string, detail: string) =>
    `The journal has ${count} training ${count === 1 ? "entry" : "entries"}. The latest is “${last}”. ${detail}`,
  askNoSleep: (goal: string) =>
    goal
      ? `There are no sleep or rest entries yet. For the goal “${goal}” this matters: without recovery the next steps get worse.`
      : "There are no sleep or rest entries yet. Add at least one so recovery becomes visible.",
  askNext: (goal: string, title: string, detail: string) =>
    goal
      ? `For the goal “${goal}”, the next step is: ${title}. ${detail}`
      : `The next step is: ${title}. ${detail}`,
  askCloserLead: "The strongest current lift is",
  askNextLead: "What to watch next:",
  strengthHabit: (text: string, count: number, goal: string) =>
    goal
      ? `“${text}” appeared ${count} times. This is already a habit that feeds the goal “${goal}”, not a lucky day.`
      : `“${text}” appeared ${count} times. Repetition matters more than one good day.`,
  strengthDirect: (text: string, goal: string) =>
    goal
      ? `“${text}” is a direct support for the goal “${goal}”. Protect actions like this in the calendar instead of leaving them for leftover time.`
      : `“${text}” leaves a clear result. The next step can stand on actions like this.`,
  strengthSupport: (text: string, goal: string) =>
    goal
      ? `“${text}” keeps the resource for the goal “${goal}”. When body and mind are in better shape, the main work is cleaner.`
      : `“${text}” keeps the resource. It is a quiet but working support for the rhythm.`,
  strengthStreak: (streak: number, goal: string) =>
    goal
      ? `The journal has been kept for ${streak} days in a row. For the goal “${goal}” this means progress can be seen, not guessed.`
      : `The journal has been kept for ${streak} days in a row. Consistency itself makes the picture more honest.`,
  weakLeak: (text: string, count: number, goal: string) =>
    goal
      ? `“${text}” appeared ${count} times. This is a leak: each such day takes the next clear work block away from the goal “${goal}”.`
      : `“${text}” appeared ${count} times. A repeating slip matters more than one bad day.`,
  weakTasks: (tasks: string[], goal: string) =>
    goal
      ? `Open tasks: ${tasks.join("; ")}. While they hang, the goal “${goal}” moves in jerks instead of a steady pace.`
      : `Open tasks: ${tasks.join("; ")}. An open tail usually eats more attention than a new idea.`,
  weakSphere: (sphere: SphereKey, goal: string) =>
    goal
      ? `${SPHERE_EN[sphere]} is slipping. For the goal “${goal}” this is the weak spot: without that support even the right actions land softer.`
      : `${SPHERE_EN[sphere]} is slipping. Until it recovers, the overall rhythm will hold worse.`,
  weakStage: (goal: string) =>
    goal
      ? `The weak spot is the stage, not a lack of effort: for the goal “${goal}” it is time to turn finished work into the next outward step.`
      : "The weak spot is that the effort has not yet become the next clear step.",
  headline: (goal: string, stage: GoalStage, closerTitle: string) => {
    if (!goal) {
      if (stage === "recover") return "Restore energy first, or the rhythm will slip again";
      return closerTitle ? `The journal already shows a foothold: “${closerTitle}”` : "The chart is readable: there is support and there are leaks";
    }
    if (stage === "distribute") return `The build has moved: for “${goal}” it is time to reach people`;
    if (stage === "recover") return `The goal “${goal}” is blocked by recovery, not by a new plan`;
    if (stage === "build") return `“${goal}” is being assembled through concrete work steps`;
    if (stage === "habit") return `“${goal}” is holding through repeated actions`;
    if (stage === "momentum") return `“${goal}” has momentum worth locking in`;
    if (closerTitle) return `“${closerTitle}” moves the goal “${goal}”`;
    return `The goal “${goal}” can already be reviewed from the journal`;
  },
  summary: (input: {
    goal: string;
    eventCount: number;
    dayCount: number;
    closer: string;
    further: string;
    stageTitle: string;
  }) => {
    const goalBit = input.goal ? ` Goal: “${input.goal}”.` : "";
    const closerBit = input.closer ? ` The strongest current lift is “${input.closer}”.` : "";
    const furtherBit = input.further ? ` The strongest pullback is “${input.further}”.` : " There is little clear pullback in the latest entries.";
    return `The journal has ${input.eventCount} event${input.eventCount === 1 ? "" : "s"} across ${input.dayCount} day${input.dayCount === 1 ? "" : "s"}.${goalBit}${closerBit}${furtherBit} Current stage: ${input.stageTitle.toLowerCase()}.`;
  },
};

export function reasoningCopy(language: AnalysisLanguage) {
  return language === "en" ? EN : RU;
}
