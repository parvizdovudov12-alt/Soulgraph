import assert from "node:assert/strict";
import test from "node:test";
import { buildLifeCandles, type ChartEvent, type ChartPoint, type ChartWeights, type LifeCandle } from "./chartCandles.ts";
import { bucketStart, uniqueBucketStarts, type Timeframe } from "./chartTime.ts";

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

function moscow(year: number, month: number, day: number, hour = 12, minute = 0): number {
  return Math.floor(Date.UTC(year, month, day, hour - 3, minute, 0) / 1000);
}

function assertGapless(candles: LifeCandle[], timeframe: Timeframe) {
  assert.equal(candles.length > 0, true);
  for (let index = 1; index < candles.length; index += 1) {
    assert.ok(candles[index].time > candles[index - 1].time);
    assert.equal(candles[index].open, candles[index - 1].close);
  }
  assert.ok(candles.every((candle) => candle.volume > 0 && candle.events.length === candle.volume));
  const eventTimes = candles.flatMap((candle) => candle.events.map((item) => item.time));
  assert.deepEqual(candles.map((candle) => candle.time), uniqueBucketStarts(eventTimes, timeframe));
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

test("candles use the real open high low close and do not invent quiet buckets", () => {
  const start = moscow(2026, 5, 2, 9, 0);
  const series = buildLifeCandles({
    points: [point(start, 0), point(start + 10, 10), point(start + 20, 4)],
    events: [
      event(start + 10, "run", "positive", "Пробежка", 10),
      event(start + 20, "sleep", "negative", "Поздний сон", -6),
    ],
    timeframe: "1D",
    weights,
    now: start + 40 * 24 * 60 * 60,
  });

  assert.equal(series.emptyReason, "none");
  assert.equal(series.candles.length, 1);
  const candle = series.candles[0];
  assert.equal(candle.open, 0);
  assert.equal(candle.high, 10);
  assert.equal(candle.low, 0);
  assert.equal(candle.close, 4);
  assert.equal(candle.volume, 2);
  assert.deepEqual(candle.events.map((item) => item.id), ["run", "sleep"]);
  assert.equal(candle.time, bucketStart(start, "1D"));
});

test("day grouping merges one day and week grouping merges a week, without filler bars", () => {
  const monday = moscow(2026, 0, 5, 9, 0);
  const wednesday = moscow(2026, 0, 7, 18, 0);
  const nextMonday = moscow(2026, 0, 12, 11, 0);
  const points = [point(monday, 1), point(wednesday, 4), point(nextMonday, 8)];
  const events = [
    event(monday, "mon", "positive", "Понедельник", 1),
    event(wednesday, "wed", "positive", "Среда", 3),
    event(nextMonday, "next", "positive", "Следующий", 4),
  ];

  const days = buildLifeCandles({ points, events, timeframe: "1D", weights, now: nextMonday + 30 * 24 * 60 * 60 });
  const weeks = buildLifeCandles({ points, events, timeframe: "1W", weights, now: nextMonday + 30 * 24 * 60 * 60 });

  assertGapless(days.candles, "1D");
  assertGapless(weeks.candles, "1W");
  assert.equal(days.candles.length, 3);
  assert.equal(weeks.candles.length, 2);
  assert.equal(days.candles[1].time - days.candles[0].time, 2 * 24 * 60 * 60);
  assert.equal(days.candles[2].time - days.candles[1].time, 5 * 24 * 60 * 60);
  assert.equal(weeks.candles[0].volume, 2);
  assert.equal(weeks.candles[0].close, 4);
  assert.equal(weeks.candles[1].open, 4);
  assert.equal(weeks.candles[1].close, 8);
});

test("older events stay on the chart when later days also have events", () => {
  const older = moscow(2026, 2, 1, 8, 0);
  const recent = moscow(2026, 2, 4, 19, 30);
  const series = buildLifeCandles({
    points: [point(older - 1, 0), point(older, 9), point(recent, 3)],
    events: [
      event(older, "old", "positive", "Старое", 9),
      event(recent, "today", "positive", "Запись", 3),
    ],
    timeframe: "1D",
    weights,
    now: recent,
  });

  assertGapless(series.candles, "1D");
  assert.equal(series.candles.length, 2);
  assert.equal(series.candles[0].close, 9);
  assert.equal(series.candles[1].open, 9);
  assert.equal(series.candles[1].close, 3);
  assert.equal(series.candles[1].volume, 1);
  assert.ok(series.candles[0].time < recent - 2 * 24 * 60 * 60);
});

test("a quiet stretch does not draw flat filler candles", () => {
  const old = moscow(2025, 4, 2, 15, 0);
  const series = buildLifeCandles({
    points: [point(old - 1, 0), point(old, 4)],
    events: [event(old, "old", "positive", "Старое", 4)],
    timeframe: "1D",
    weights,
    now: old + 10 * 24 * 60 * 60,
  });

  assert.equal(series.emptyReason, "none");
  assert.equal(series.candles.length, 1);
  assert.equal(series.candles[0].close, 4);
  assert.equal(series.candles[0].volume, 1);
  assert.equal(series.candles[0].time, bucketStart(old, "1D"));
});

test("one-minute candles keep OHLC and omit quiet minutes", () => {
  const now = moscow(2026, 6, 20, 14, 0);
  const first = moscow(2026, 6, 18, 9, 15);
  const second = first + 20;
  const later = moscow(2026, 6, 18, 11, 5);
  const series = buildLifeCandles({
    points: [point(first - 1, 0), point(first, 0), point(first + 5, 6), point(second, 2), point(later, 9)],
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
  assertGapless(series.candles, "1m");
  assert.equal(series.candles.length, 2);
  assert.ok(series.candles[1].time - series.candles[0].time > 60);

  const busy = series.candles[0];
  assert.equal(busy.volume, 2);
  assert.equal(busy.open, 0);
  assert.equal(busy.high, 6);
  assert.equal(busy.low, 0);
  assert.equal(busy.close, 2);
  assert.deepEqual(busy.events.map((item) => item.id), ["up", "dip"]);

  const next = series.candles[1];
  assert.equal(next.volume, 1);
  assert.equal(next.open, 2);
  assert.equal(next.close, 9);
  assert.equal(next.events[0]?.id, "next");
  assert.equal(series.candles.filter((candle) => candle.volume === 0).length, 0);
});

test("months and years group real events and skip the empty periods between them", () => {
  const jan = moscow(2024, 0, 10, 11, 0);
  const march = moscow(2024, 2, 3, 16, 30);
  const nextYear = moscow(2026, 11, 1, 9, 5);
  const points = [point(jan, 1), point(march, 4), point(nextYear, 9)];
  const events = [
    event(jan, "jan", "positive", "Январь", 1),
    event(march, "mar", "positive", "Март", 3),
    event(nextYear, "year", "positive", "Год", 5),
  ];
  const months = buildLifeCandles({ points, events, timeframe: "1M", weights, now: nextYear });
  const years = buildLifeCandles({ points, events, timeframe: "1Y", weights, now: nextYear });

  assertGapless(months.candles, "1M");
  assertGapless(years.candles, "1Y");
  assert.equal(months.candles.length, 3);
  assert.equal(years.candles.length, 2);
  assert.equal(years.candles[0].volume, 2);
  assert.equal(years.candles[0].open, 1);
  assert.equal(years.candles[0].close, 4);
  assert.equal(years.candles[1].open, 4);
  assert.equal(years.candles[1].close, 9);
  assert.ok(months.candles[1].time - months.candles[0].time > 40 * 24 * 60 * 60);
  assert.ok(!months.candles.some((candle) => candle.time === bucketStart(moscow(2024, 1, 1), "1M")));
  assert.ok(!years.candles.some((candle) => candle.time === bucketStart(moscow(2025, 5, 1), "1Y")));
});
