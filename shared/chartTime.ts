export type Timeframe = "1m" | "1D" | "1W" | "1M" | "3M" | "1Y" | "ALL";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const MONTHS = {
  ru: ["янв.", "фев.", "мар.", "апр.", "май", "июн.", "июл.", "авг.", "сен.", "окт.", "ноя.", "дек."],
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
} as const;

function toMoscowTime(timestamp: number): Date {
  return new Date(timestamp * 1000 + 3 * HOUR * 1000);
}

function moscowMidnightToUnix(year: number, month: number, day: number): number {
  const localMidnight = new Date(year, month, day);
  return Math.floor((localMidnight.getTime() - 3 * HOUR * 1000) / 1000);
}

function moscowParts(unixSeconds: number) {
  const moscowDate = toMoscowTime(unixSeconds);
  return {
    day: moscowDate.getUTCDate().toString().padStart(2, "0"),
    month: (moscowDate.getUTCMonth() + 1).toString().padStart(2, "0"),
    monthIndex: moscowDate.getUTCMonth(),
    year: moscowDate.getUTCFullYear(),
    hours: moscowDate.getUTCHours().toString().padStart(2, "0"),
    minutes: moscowDate.getUTCMinutes().toString().padStart(2, "0"),
  };
}

export function getStartOfDay(unixSeconds: number): number {
  const moscowDate = toMoscowTime(unixSeconds);
  return moscowMidnightToUnix(moscowDate.getUTCFullYear(), moscowDate.getUTCMonth(), moscowDate.getUTCDate());
}

export function getStartOfWeek(unixSeconds: number): number {
  const moscowDate = toMoscowTime(unixSeconds);
  const dayOfWeek = moscowDate.getUTCDay();
  const daysToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  return moscowMidnightToUnix(
    moscowDate.getUTCFullYear(),
    moscowDate.getUTCMonth(),
    moscowDate.getUTCDate() - daysToMonday,
  );
}

export function getStartOfMonth(unixSeconds: number): number {
  const moscowDate = toMoscowTime(unixSeconds);
  return moscowMidnightToUnix(moscowDate.getUTCFullYear(), moscowDate.getUTCMonth(), 1);
}

export function getStartOfYear(unixSeconds: number): number {
  const moscowDate = toMoscowTime(unixSeconds);
  return moscowMidnightToUnix(moscowDate.getUTCFullYear(), 0, 1);
}

export function getStartOfIntradayInterval(unixSeconds: number, intervalSeconds: number): number {
  const startOfDay = getStartOfDay(unixSeconds);
  const secondsSinceDayStart = Math.max(0, unixSeconds - startOfDay);
  return startOfDay + Math.floor(secondsSinceDayStart / intervalSeconds) * intervalSeconds;
}

/** Lookback for period analysis. Candle grouping does not use this window. */
export function timeframeWindowSeconds(timeframe: Timeframe): number | null {
  switch (timeframe) {
    case "1m":
      return HOUR;
    case "1D":
      return DAY;
    case "1W":
      return 7 * DAY;
    case "1M":
      return 30 * DAY;
    case "3M":
      return 90 * DAY;
    case "1Y":
      return 365 * DAY;
    case "ALL":
      return null;
  }
}

export function timeframeToSeconds(timeframe: Timeframe): number {
  return timeframeWindowSeconds(timeframe) ?? Number.POSITIVE_INFINITY;
}

export function candleBucketSeconds(timeframe: Timeframe, spanSeconds: number): number {
  switch (timeframe) {
    case "1m":
      return MINUTE;
    case "1D":
      return DAY;
    case "1W":
      return 7 * DAY;
    case "1M":
    case "3M":
      return 30 * DAY;
    case "1Y":
      return 365 * DAY;
    case "ALL":
      if (spanSeconds <= 21 * DAY) return DAY;
      if (spanSeconds <= 200 * DAY) return 7 * DAY;
      return 30 * DAY;
  }
}

export function bucketStart(unixSeconds: number, timeframe: Timeframe, spanSeconds = 0): number {
  const size = candleBucketSeconds(timeframe, spanSeconds);
  if (timeframe === "1Y" || size >= 365 * DAY) return getStartOfYear(unixSeconds);
  if (size >= 28 * DAY) return getStartOfMonth(unixSeconds);
  if (size === 7 * DAY) return getStartOfWeek(unixSeconds);
  if (size === DAY) return getStartOfDay(unixSeconds);
  return getStartOfIntradayInterval(unixSeconds, size);
}

/** Sorted bucket starts for real timestamps. Empty periods are not inserted. */
export function uniqueBucketStarts(unixSeconds: number[], timeframe: Timeframe, spanSeconds = 0): number[] {
  const keys = new Set<number>();
  for (const time of unixSeconds) {
    if (!Number.isFinite(time)) continue;
    keys.add(bucketStart(time, timeframe, spanSeconds));
  }
  return Array.from(keys).sort((a, b) => a - b);
}

type LabelKind = "minute" | "day" | "month" | "year";

function labelKind(timeframe: Timeframe): LabelKind {
  switch (timeframe) {
    case "1m":
      return "minute";
    case "1M":
    case "3M":
      return "month";
    case "1Y":
      return "year";
    case "1D":
    case "1W":
    case "ALL":
      return "day";
  }
}

export function formatAxisLabel(unixSeconds: number, timeframe: Timeframe, language: "ru" | "en" = "ru"): string {
  const parts = moscowParts(unixSeconds);
  switch (labelKind(timeframe)) {
    case "minute":
      return `${parts.day}.${parts.month} ${parts.hours}:${parts.minutes}`;
    case "day":
      return `${parts.day}.${parts.month}`;
    case "month":
      return `${MONTHS[language][parts.monthIndex]} ${parts.year}`;
    case "year":
      return `${parts.year}`;
  }
}

export function formatPeriodLabel(unixSeconds: number, timeframe: Timeframe, language: "ru" | "en" = "ru"): string {
  const parts = moscowParts(unixSeconds);
  switch (labelKind(timeframe)) {
    case "minute":
      return `${parts.day}.${parts.month}.${parts.year} ${parts.hours}:${parts.minutes}`;
    case "day":
      return `${parts.day}.${parts.month}.${parts.year}`;
    case "month":
      return `${MONTHS[language][parts.monthIndex]} ${parts.year}`;
    case "year":
      return `${parts.year}`;
  }
}

export function timeframeButtonLabel(timeframe: Timeframe, language: "ru" | "en"): string {
  const labels = {
    ru: { "1m": "1мин", "1D": "Дни", "1W": "1Н", "1M": "Месяцы", "3M": "3мес", "1Y": "Года", ALL: "Всё" },
    en: { "1m": "1m", "1D": "Days", "1W": "1W", "1M": "Months", "3M": "3M", "1Y": "Years", ALL: "All" },
  } as const;
  return labels[language][timeframe];
}

export function timeframeButtonTitle(timeframe: Timeframe, language: "ru" | "en"): string {
  const labels = {
    ru: {
      "1m": "Минуты",
      "1D": "Дни",
      "1W": "Недели",
      "1M": "Месяцы",
      "3M": "3 месяца",
      "1Y": "Года",
      ALL: "Всё время",
    },
    en: {
      "1m": "Minutes",
      "1D": "Days",
      "1W": "Weeks",
      "1M": "Months",
      "3M": "3 months",
      "1Y": "Years",
      ALL: "All",
    },
  } as const;
  return labels[language][timeframe];
}
