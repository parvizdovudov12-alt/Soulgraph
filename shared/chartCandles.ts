import { bucketStart, type Timeframe } from "./chartTime.ts";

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

function pushGroup(map: Map<number, ChartPoint[]>, key: number, point: ChartPoint) {
  const group = map.get(key);
  if (group) group.push(point);
  else map.set(key, [point]);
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

  if ((points.length === 0 && events.length === 0) || isFlatZero(points, events)) {
    const end = now;
    const start = end - 60 * 60;
    return {
      emptyReason: "no-events",
      candles: [blankCandle(start, 0), blankCandle(end, 0)],
    };
  }

  const times = [...points.map((point) => point.time), ...events.map((event) => event.time)];
  const spanSeconds = times.length >= 2 ? Math.max(...times) - Math.min(...times) : 0;
  const pointsByBucket = new Map<number, ChartPoint[]>();
  const eventsByBucket = new Map<number, ChartEvent[]>();

  for (const point of points) {
    pushGroup(pointsByBucket, bucketStart(point.time, input.timeframe, spanSeconds), point);
  }
  for (const event of events) {
    const key = bucketStart(event.time, input.timeframe, spanSeconds);
    const group = eventsByBucket.get(key);
    if (group) group.push(event);
    else eventsByBucket.set(key, [event]);
  }

  const emitKeys = new Set(events.length > 0 ? Array.from(eventsByBucket.keys()) : Array.from(pointsByBucket.keys()));
  const orderedKeys = Array.from(new Set([...Array.from(pointsByBucket.keys()), ...Array.from(eventsByBucket.keys())])).sort((a, b) => a - b);
  let previousClose: number | null = null;
  let previousPoint: ChartPoint | null = null;
  const candles: LifeCandle[] = [];

  for (const key of orderedKeys) {
    const group = pointsByBucket.get(key) ?? [];
    const bucketEvents = eventsByBucket.get(key) ?? [];
    const emit = emitKeys.has(key);
    const impactTotal = bucketEvents.reduce((sum, event) => sum + impactSum(event.impact), 0);

    if (group.length === 0) {
      if (!emit) continue;
      const candle = blankCandle(key, previousClose ?? 0, previousPoint ?? undefined);
      candle.events = bucketEvents;
      candle.volume = bucketEvents.length;
      candle.impactTotal = impactTotal;
      candles.push(candle);
      continue;
    }

    const values = group.map((point) => weightedValue(point, input.weights));
    const open = previousClose ?? values[0];
    const sequence = previousClose === null ? values : [open, ...values];
    const last = group[group.length - 1];
    const close = values[values.length - 1];
    if (emit) {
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
        volume: bucketEvents.length,
        impactTotal,
        events: bucketEvents,
      });
    }
    previousClose = close;
    previousPoint = last;
  }

  if (candles.length === 0) {
    return { emptyReason: "outside-range", candles: [] };
  }

  return { emptyReason: "none", candles };
}
