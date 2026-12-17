import {
  bucketStart,
  candleBucketSeconds,
  getStartOfDay,
  getStartOfMonth,
  getStartOfWeek,
  timeframeWindowSeconds,
  type Timeframe,
} from "./chartTime.ts";

export interface ChartWeights {
  mental: number;
  physical: number;
  moral: number;
  financial: number;
}

export interface ChartPoint {
  time: number;
  mental: number;
  physical: number;
  moral: number;
  financial: number;
}

export interface ChartEventImpact {
  mental: number;
  physical: number;
  moral: number;
  financial: number;
}

export interface ChartEvent {
  id?: string;
  time: number;
  type: "positive" | "negative";
  text: string;
  impact: ChartEventImpact;
}

export interface LifeCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  mental: number;
  physical: number;
  moral: number;
  financial: number;
  volume: number;
  impactTotal: number;
  events: ChartEvent[];
}

export interface LifeCandleSeries {
  candles: LifeCandle[];
  emptyReason: "none" | "no-events" | "outside-range";
}

export function weightedValue(point: ChartPoint, weights: ChartWeights): number {
  const total = weights.mental + weights.physical + weights.moral + weights.financial || 1;
  const value =
    (point.mental * weights.mental +
      point.physical * weights.physical +
      point.moral * weights.moral +
      point.financial * weights.financial) /
    total;
  return Number.isFinite(value) ? value : 0;
}

function impactSum(impact: ChartEventImpact): number {
  return impact.mental + impact.physical + impact.moral + impact.financial;
}

function dedupePoints(points: ChartPoint[]): ChartPoint[] {
  const byTime = new Map<number, ChartPoint>();
  for (const point of points) {
    if (!Number.isFinite(point.time)) continue;
    byTime.set(point.time, point);
  }
  return Array.from(byTime.values()).sort((a, b) => a.time - b.time);
}

function isFlatZero(points: ChartPoint[], events: ChartEvent[]): boolean {
  if (events.length > 0) return false;
  return points.every(
    (point) => point.mental === 0 && point.physical === 0 && point.moral === 0 && point.financial === 0,
  );
}

function blankCandle(time: number, price: number, components?: ChartPoint): LifeCandle {
  return {
    time,
    open: price,
    high: price,
    low: price,
    close: price,
    mental: components?.mental ?? 0,
    physical: components?.physical ?? 0,
    moral: components?.moral ?? 0,
    financial: components?.financial ?? 0,
    volume: 0,
    impactTotal: 0,
    events: [],
  };
}

const DAY_SECONDS = 24 * 60 * 60;

function nextBucketStart(time: number, timeframe: Timeframe, spanSeconds: number): number {
  const size = candleBucketSeconds(timeframe, spanSeconds);
  if (size >= 28 * DAY_SECONDS) return getStartOfMonth(time + 32 * DAY_SECONDS);
  if (size === 7 * DAY_SECONDS) return getStartOfWeek(time + 8 * DAY_SECONDS);
  if (size === DAY_SECONDS) return getStartOfDay(time + 26 * 60 * 60);
  return time + size;
}

function fillCandleWindow(
  candles: LifeCandle[],
  timeframe: Timeframe,
  spanSeconds: number,
  rangeStart: number,
  rangeEnd: number,
  carry: LifeCandle | null,
): LifeCandle[] {
  const byTime = new Map(candles.map((candle) => [candle.time, candle]));
  const filled: LifeCandle[] = [];
  let cursor = rangeStart;
  let previous = carry;
  let guard = 0;

  while (cursor <= rangeEnd && guard < 420) {
    const existing = byTime.get(cursor);
    if (existing) {
      filled.push(existing);
      previous = existing;
    } else {
      const price = previous?.close ?? 0;
      const blank = blankCandle(cursor, price, previous ?? undefined);
      filled.push(blank);
      previous = blank;
    }
    const next = nextBucketStart(cursor, timeframe, spanSeconds);
    if (next <= cursor) break;
    cursor = next;
    guard += 1;
  }

  return filled.length > 0 ? filled : candles;
}

export function candleChange(candle: LifeCandle, previous: LifeCandle | undefined) {
  const base = previous ? previous.close : candle.open;
  const change = candle.close - base;
  const changePercent = base === 0 ? (candle.close === 0 ? 0 : Math.sign(candle.close) * 100) : (change / Math.abs(base)) * 100;
  return { change, changePercent };
}

export function buildLifeCandles(input: {
  points: ChartPoint[];
  events: ChartEvent[];
  timeframe: Timeframe;
  weights: ChartWeights;
  now?: number;
}): LifeCandleSeries {
  const points = dedupePoints(input.points);
  const events = input.events
    .filter((event) => Number.isFinite(event.time))
    .sort((a, b) => a.time - b.time);
  const now = input.now ?? Math.floor(Date.now() / 1000);

  if (points.length === 0 && events.length === 0 || isFlatZero(points, events)) {
    const end = now;
    const start = end - 60 * 60;
    return {
      emptyReason: "no-events",
      candles: [blankCandle(start, 0), blankCandle(end, 0)],
    };
  }

  const latest = Math.max(points[points.length - 1]?.time ?? 0, events[events.length - 1]?.time ?? 0);
  const anchor = Math.max(latest, now);
  const windowSeconds = timeframeWindowSeconds(input.timeframe);
  const windowStart = windowSeconds === null ? Number.NEGATIVE_INFINITY : anchor - windowSeconds;
  const visiblePoints = points.filter((point) => point.time >= windowStart && point.time <= anchor);
  const visibleEvents = events.filter((event) => event.time >= windowStart && event.time <= anchor);
  const carry = [...points].reverse().find((point) => point.time < windowStart) ?? null;

  if (visiblePoints.length === 0 && visibleEvents.length === 0 && (windowSeconds === null || !carry)) {
    return { emptyReason: "outside-range", candles: [] };
  }

  const spanSource = visiblePoints.length > 0 ? visiblePoints : points;
  const dataSpan = spanSource.length >= 2 ? spanSource[spanSource.length - 1].time - spanSource[0].time : 0;
  const spanForBuckets = windowSeconds ?? dataSpan;
  const groups = new Map<number, ChartPoint[]>();

  for (const point of visiblePoints) {
    const key = bucketStart(point.time, input.timeframe, spanForBuckets);
    const group = groups.get(key);
    if (group) group.push(point);
    else groups.set(key, [point]);
  }

  for (const event of visibleEvents) {
    const key = bucketStart(event.time, input.timeframe, spanForBuckets);
    if (!groups.has(key)) groups.set(key, []);
  }

  const keys = Array.from(groups.keys()).sort((a, b) => a - b);
  let previousClose = carry ? weightedValue(carry, input.weights) : null;
  let previousPoint = carry;
  const candles: LifeCandle[] = [];

  for (const key of keys) {
    const group = groups.get(key) ?? [];
    if (group.length === 0) {
      const price = previousClose ?? 0;
      candles.push(blankCandle(key, price, previousPoint ?? undefined));
      continue;
    }

    const values = group.map((point) => weightedValue(point, input.weights));
    const open = previousClose ?? values[0];
    const sequence = previousClose === null ? values : [open, ...values];
    const last = group[group.length - 1];
    const close = values[values.length - 1];
    candles.push({
      time: key,
      open,
      high: Math.max(...sequence),
      low: Math.min(...sequence),
      close,
      mental: last.mental,
      physical: last.physical,
      moral: last.moral,
      financial: last.financial,
      volume: 0,
      impactTotal: 0,
      events: [],
    });
    previousClose = close;
    previousPoint = last;
  }

  const rangeEnd = bucketStart(anchor, input.timeframe, spanForBuckets);
  const firstReal = candles[0]?.time ?? rangeEnd;
  const windowBucket = windowSeconds === null
    ? firstReal
    : bucketStart(anchor - windowSeconds, input.timeframe, spanForBuckets);
  const fillWholeWindow = input.timeframe === "1m" || input.timeframe === "1D" || input.timeframe === "1W";
  const rangeStart = carry || fillWholeWindow ? windowBucket : firstReal;
  const seedPrice = carry
    ? weightedValue(carry, input.weights)
    : candles[0]?.open ?? 0;
  const carryCandle = blankCandle(rangeStart - 1, seedPrice, carry ?? candles[0] ?? undefined);
  const filled = fillCandleWindow(candles, input.timeframe, spanForBuckets, rangeStart, rangeEnd, carryCandle);

  for (const event of visibleEvents) {
    const key = bucketStart(event.time, input.timeframe, spanForBuckets);
    const candle = filled.find((item) => item.time === key)
      ?? [...filled].reverse().find((item) => item.time <= key)
      ?? filled[0];
    if (!candle) continue;
    candle.events.push(event);
    candle.volume += 1;
    candle.impactTotal += impactSum(event.impact);
  }

  return { emptyReason: "none", candles: filled };
}
