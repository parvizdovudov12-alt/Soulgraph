export interface PulseEvent {
  time: number;
  type: "positive" | "negative" | string;
}

export interface DayPulse {
  key: string;
  weekdayIndex: number;
  positive: number;
  negative: number;
  logged: boolean;
}

export interface LifePulse {
  streak: number;
  loggedToday: boolean;
  weekPositive: number;
  weekNegative: number;
  days: DayPulse[];
}

export function localDayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addLocalDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setDate(next.getDate() + days);
  return next;
}

export function localDayKeyFromUnix(unixSeconds: number): string | null {
  if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) {
    return null;
  }

  const date = new Date(unixSeconds * 1000);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return localDayKey(date);
}

export function pluralDays(count: number, language: "ru" | "en"): string {
  if (language === "en") {
    return Math.abs(count) === 1 ? "day" : "days";
  }

  const abs = Math.abs(Math.trunc(count)) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return "дней";
  if (last === 1) return "день";
  if (last >= 2 && last <= 4) return "дня";
  return "дней";
}

export function computeLifePulse(events: PulseEvent[], now = new Date()): LifePulse {
  const loggedDays = new Map<string, { positive: number; negative: number }>();

  for (const event of events) {
    if (event.type !== "positive" && event.type !== "negative") {
      continue;
    }

    const key = localDayKeyFromUnix(event.time);
    if (!key) {
      continue;
    }

    const bucket = loggedDays.get(key) ?? { positive: 0, negative: 0 };
    if (event.type === "positive") {
      bucket.positive += 1;
    } else {
      bucket.negative += 1;
    }
    loggedDays.set(key, bucket);
  }

  const todayKey = localDayKey(now);
  const yesterdayKey = localDayKey(addLocalDays(now, -1));
  const anchor = loggedDays.has(todayKey) ? now : loggedDays.has(yesterdayKey) ? addLocalDays(now, -1) : null;

  let streak = 0;
  if (anchor) {
    let cursor = anchor;
    while (loggedDays.has(localDayKey(cursor))) {
      streak += 1;
      cursor = addLocalDays(cursor, -1);
    }
  }

  const days: DayPulse[] = [];
  let weekPositive = 0;
  let weekNegative = 0;

  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = addLocalDays(now, -offset);
    const key = localDayKey(date);
    const bucket = loggedDays.get(key) ?? { positive: 0, negative: 0 };
    weekPositive += bucket.positive;
    weekNegative += bucket.negative;
    days.push({
      key,
      weekdayIndex: date.getDay(),
      positive: bucket.positive,
      negative: bucket.negative,
      logged: bucket.positive + bucket.negative > 0,
    });
  }

  return {
    streak,
    loggedToday: loggedDays.has(todayKey),
    weekPositive,
    weekNegative,
    days,
  };
}
