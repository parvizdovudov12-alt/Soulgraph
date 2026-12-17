import assert from "node:assert/strict";
import test from "node:test";
import { buildLifeCandles, type ChartEvent, type ChartPoint, type ChartWeights } from "./chartCandles.ts";

const weights: ChartWeights = { mental: 1, physical: 1, moral: 1, financial: 1 };

function point(time: number, value: number): ChartPoint {
  return { time, mental: value, physical: value, moral: value, financial: value };
}

function event(time: number, id: string, type: "positive" | "negative", text: string, mental: number): ChartEvent {
  return {
    id,
    time,
    type,
    text,
    impact: { mental, physical: 0, moral: 0, financial: 0 },
  };
}

test("no events stay a flat zero series with no invented volume", () => {
  const series = buildLifeCandles({
    points: [point(1_700_000_000, 0)],
    events: [],
    timeframe: "1M",
    weights,
    now: 1_700_000_000,
  });

  assert.equal(series.emptyReason, "no-events");
  assert.equal(series.candles.length, 2);
  assert.ok(series.candles.every((candle) => candle.open === 0 && candle.high === 0 && candle.low === 0 && candle.close === 0 && candle.volume === 0));
});

test("candles use the real open high low close and do not invent wicks", () => {
  const start = 1_700_000_000;
  const series = buildLifeCandles({
    points: [point(start, 0), point(start + 10, 10), point(start + 20, 4)],
    events: [
      event(start + 10, "run", "positive", "Пробежка", 10),
      event(start + 20, "sleep", "negative", "Поздний сон", -6),
    ],
    timeframe: "1D",
    weights,
    now: start + 20,
  });

  assert.equal(series.emptyReason, "none");
  assert.ok(series.candles.length >= 20);
  const candle = series.candles.find((item) => item.volume === 2);
  assert.ok(candle);
  assert.equal(candle.open, 0);
  assert.equal(candle.high, 10);
  assert.equal(candle.low, 0);
  assert.equal(candle.close, 4);
  assert.deepEqual(candle.events.map((item) => item.id), ["run", "sleep"]);
  const quiet = series.candles.filter((item) => item.volume === 0);
  assert.ok(quiet.length > 0);
  assert.ok(quiet.every((item) => item.high === item.low));
});

test("hour buckets split a day and four-hour buckets merge them", () => {
  const start = 1_700_000_000;
  const points = [point(start, 0)];
  for (let hour = 1; hour <= 8; hour += 1) {
    points.push(point(start + hour * 60 * 60, hour));
  }

  const day = buildLifeCandles({ points, events: [], timeframe: "1D", weights, now: start + 8 * 60 * 60 });
  const week = buildLifeCandles({ points, events: [], timeframe: "1W", weights, now: start + 8 * 60 * 60 });

  const moves = (candles: typeof day.candles) => candles.filter((candle, index) => index > 0 && candle.close !== candles[index - 1].close).length;
  assert.ok(moves(day.candles) > moves(week.candles));
  assert.ok(day.candles.length >= 20);
  assert.ok(week.candles.length >= 40);
  assert.ok(day.candles.every((candle) => candle.volume === 0));
  const last = day.candles[day.candles.length - 1];
  assert.equal(last.close, 8);
  assert.equal(last.high, 8);
});

test("a one-day range keeps the carried value but does not draw older candles", () => {
  const now = 1_700_000_000;
  const series = buildLifeCandles({
    points: [point(now - 3 * 24 * 60 * 60, 9), point(now - 100, 3)],
    events: [event(now - 100, "today", "positive", "Запись", 3)],
    timeframe: "1D",
    weights,
    now,
  });

  assert.ok(series.candles.length >= 20);
  const candle = series.candles.find((item) => item.volume === 1);
  assert.ok(candle);
  assert.equal(candle.open, 9);
  assert.equal(candle.close, 3);
  assert.ok(series.candles.every((item) => item.time >= now - 26 * 60 * 60));
});

test("a quiet day still draws flat candles at the last real value", () => {
  const now = 1_700_000_000;
  const series = buildLifeCandles({
    points: [point(now - 10 * 24 * 60 * 60, 4)],
    events: [event(now - 10 * 24 * 60 * 60, "old", "positive", "Старое", 4)],
    timeframe: "1D",
    weights,
    now,
  });

  assert.equal(series.emptyReason, "none");
  assert.ok(series.candles.length >= 20);
  assert.ok(series.candles.every((candle) => candle.open === 4 && candle.high === 4 && candle.low === 4 && candle.close === 4 && candle.volume === 0));
});

test("one-minute candles keep OHLC, volume, and flat quiet minutes", () => {
  const now = 1_700_000_000;
  const first = now - 40 * 60;
  const second = first + 20;
  const later = now - 10 * 60;
  const series = buildLifeCandles({
    points: [point(first, 0), point(first + 5, 6), point(second, 2), point(later, 9)],
    events: [
      event(first + 5, "up", "positive", "Подъём", 6),
      event(second, "dip", "negative", "Спад", -4),
      event(later, "next", "positive", "Следующая", 7),
    ],
    timeframe: "1m",
    weights,
    now,
  });

  assert.equal(series.emptyReason, "none");
  assert.ok(series.candles.length >= 60 && series.candles.length <= 62);
  for (let index = 1; index < series.candles.length; index += 1) {
    assert.equal(series.candles[index].time - series.candles[index - 1].time, 60);
  }

  const busy = series.candles.find((candle) => candle.volume === 2);
  assert.ok(busy);
  assert.equal(busy.open, 0);
  assert.equal(busy.high, 6);
  assert.equal(busy.low, 0);
  assert.equal(busy.close, 2);
  assert.deepEqual(busy.events.map((item) => item.id), ["up", "dip"]);

  const next = series.candles.find((candle) => candle.events.some((item) => item.id === "next"));
  assert.ok(next);
  assert.equal(next.volume, 1);
  assert.equal(next.open, 2);
  assert.equal(next.close, 9);
  assert.notEqual(next.time, busy.time);

  const quiet = series.candles.filter((candle) => candle.volume === 0);
  assert.ok(quiet.length > 50);
  assert.ok(quiet.every((candle) => candle.open === candle.high && candle.high === candle.low && candle.low === candle.close));
});

test("daily and weekly ranges pick different buckets", () => {
  const start = 1_700_000_000;
  const points = [point(start, 1), point(start + 2 * 24 * 60 * 60, 4), point(start + 10 * 24 * 60 * 60, 6)];
  const month = buildLifeCandles({ points, events: [], timeframe: "3M", weights, now: start + 10 * 24 * 60 * 60 });
  const year = buildLifeCandles({ points, events: [], timeframe: "1Y", weights, now: start + 10 * 24 * 60 * 60 });

  assert.ok(month.candles.length >= 10);
  assert.ok(year.candles.length < month.candles.length);
  const stepped = month.candles.find((candle) => candle.close === 4);
  assert.equal(stepped?.open, 1);
});
