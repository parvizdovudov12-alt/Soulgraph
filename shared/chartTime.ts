export type Timeframe = "1m" | "1D" | "1W" | "1M" | "3M" | "1Y" | "ALL";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

function toMoscowTime(timestamp: number): Date {
  return new Date(timestamp * 1000 + 3 * HOUR * 1000);
}

function moscowMidnightToUnix(year: number, month: number, day: number): number {
  const localMidnight = new Date(year, month, day);
  return Math.floor((localMidnight.getTime() - 3 * HOUR * 1000) / 1000);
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

export function getStartOfIntradayInterval(unixSeconds: number, intervalSeconds: number): number {
  const startOfDay = getStartOfDay(unixSeconds);
  const secondsSinceDayStart = Math.max(0, unixSeconds - startOfDay);
  return startOfDay + Math.floor(secondsSinceDayStart / intervalSeconds) * intervalSeconds;
}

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
      return HOUR;
    case "1W":
      return 4 * HOUR;
    case "1M":
    case "3M":
      return DAY;
    case "1Y":
      return 7 * DAY;
    case "ALL":
      if (spanSeconds <= 21 * DAY) return DAY;
      if (spanSeconds <= 200 * DAY) return 7 * DAY;
      return 30 * DAY;
  }
}

export function bucketStart(unixSeconds: number, timeframe: Timeframe, spanSeconds = 0): number {
  const size = candleBucketSeconds(timeframe, spanSeconds);
  if (size === DAY) return getStartOfDay(unixSeconds);
  if (size === 7 * DAY) return getStartOfWeek(unixSeconds);
  if (size >= 28 * DAY) return getStartOfMonth(unixSeconds);
  return getStartOfIntradayInterval(unixSeconds, size);
}

export function formatPeriodLabel(unixSeconds: number, timeframe: Timeframe): string {
  const moscowDate = toMoscowTime(unixSeconds);
  const day = moscowDate.getUTCDate().toString().padStart(2, "0");
  const month = (moscowDate.getUTCMonth() + 1).toString().padStart(2, "0");
  const year = moscowDate.getUTCFullYear();
  const hours = moscowDate.getUTCHours().toString().padStart(2, "0");
  const minutes = moscowDate.getUTCMinutes().toString().padStart(2, "0");

  if (timeframe === "1m") {
    return `${hours}:${minutes}`;
  }

  if (timeframe === "1D" || timeframe === "1W") {
    return `${day}.${month} ${hours}:${minutes}`;
  }

  return `${day}.${month}.${year}`;
}

export function timeframeButtonLabel(timeframe: Timeframe, language: "ru" | "en"): string {
  const labels = {
    ru: { "1m": "1мин", "1D": "1Д", "1W": "1Н", "1M": "1мес", "3M": "3мес", "1Y": "1Г", ALL: "Всё" },
    en: { "1m": "1m", "1D": "1D", "1W": "1W", "1M": "1M", "3M": "3M", "1Y": "1Y", ALL: "All" },
  } as const;
  return labels[language][timeframe];
}

export function timeframeButtonTitle(timeframe: Timeframe, language: "ru" | "en"): string {
  const labels = {
    ru: {
      "1m": "1 минута",
      "1D": "1 день",
      "1W": "1 неделя",
      "1M": "1 месяц",
      "3M": "3 месяца",
      "1Y": "1 год",
      ALL: "Всё время",
    },
    en: {
      "1m": "1 minute",
      "1D": "1 day",
      "1W": "1 week",
      "1M": "1 month",
      "3M": "3 months",
      "1Y": "1 year",
      ALL: "All",
    },
  } as const;
  return labels[language][timeframe];
}
