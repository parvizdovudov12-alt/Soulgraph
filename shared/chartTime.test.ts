import assert from "node:assert/strict";
import test from "node:test";
import {
  bucketStart,
  candleBucketSeconds,
  formatAxisLabel,
  formatPeriodLabel,
  timeframeButtonLabel,
  timeframeWindowSeconds,
  uniqueBucketStarts,
} from "./chartTime.ts";

function moscow(year: number, month: number, day: number, hour = 0, minute = 0): number {
  return Math.floor(Date.UTC(year, month, day, hour - 3, minute, 0) / 1000);
}

test("1-minute label cannot be confused with months", () => {
  assert.equal(timeframeButtonLabel("1m", "ru"), "1мин");
  assert.equal(timeframeButtonLabel("1D", "ru"), "Дни");
  assert.equal(timeframeButtonLabel("1M", "ru"), "Месяцы");
  assert.equal(timeframeButtonLabel("1Y", "ru"), "Года");
  assert.equal(timeframeButtonLabel("1W", "ru"), "1Н");
  assert.notEqual(timeframeButtonLabel("1m", "ru").toLowerCase(), timeframeButtonLabel("1M", "ru").toLowerCase());
  assert.equal(timeframeButtonLabel("1m", "en"), "1m");
  assert.equal(timeframeButtonLabel("1D", "en"), "Days");
  assert.equal(timeframeButtonLabel("1M", "en"), "Months");
  assert.equal(timeframeButtonLabel("1Y", "en"), "Years");
  assert.equal(candleBucketSeconds("1m", 0), 60);
  assert.equal(candleBucketSeconds("1D", 0), 24 * 60 * 60);
  assert.equal(candleBucketSeconds("1M", 0), 30 * 24 * 60 * 60);
  assert.equal(candleBucketSeconds("1Y", 0), 365 * 24 * 60 * 60);
  assert.equal(timeframeWindowSeconds("1m"), 60 * 60);
});

test("axis and crosshair labels keep the exact Moscow date and time", () => {
  const stamp = moscow(2026, 11, 15, 18, 45);
  assert.equal(formatAxisLabel(stamp, "1m"), "15.12 18:45");
  assert.equal(formatPeriodLabel(stamp, "1m"), "15.12.2026 18:45");
  assert.equal(formatAxisLabel(stamp, "1D"), "15.12");
  assert.equal(formatPeriodLabel(stamp, "1D"), "15.12.2026");
  assert.equal(formatAxisLabel(stamp, "1W"), "15.12");
  assert.equal(formatPeriodLabel(stamp, "1W"), "15.12.2026");
  assert.equal(formatAxisLabel(stamp, "1M"), "дек. 2026");
  assert.equal(formatPeriodLabel(stamp, "1M"), "дек. 2026");
  assert.equal(formatPeriodLabel(stamp, "1M", "en"), "Dec 2026");
  assert.equal(formatAxisLabel(stamp, "1Y"), "2026");
  assert.equal(formatPeriodLabel(stamp, "1Y"), "2026");
});

test("buckets align to the minute, day, month, and year that contain the event", () => {
  const stamp = moscow(2026, 11, 15, 18, 45);
  assert.equal(bucketStart(stamp, "1m"), moscow(2026, 11, 15, 18, 45));
  assert.equal(bucketStart(stamp + 20, "1m"), bucketStart(stamp, "1m"));
  assert.notEqual(bucketStart(stamp + 90, "1m"), bucketStart(stamp, "1m"));
  assert.equal(bucketStart(stamp, "1D"), moscow(2026, 11, 15, 0, 0));
  assert.equal(bucketStart(moscow(2026, 11, 15, 1, 0), "1D"), bucketStart(stamp, "1D"));
  assert.equal(bucketStart(stamp, "1M"), moscow(2026, 11, 1, 0, 0));
  assert.equal(bucketStart(stamp, "1Y"), moscow(2026, 0, 1, 0, 0));
  assert.notEqual(bucketStart(moscow(2026, 11, 31, 23, 0), "1Y"), bucketStart(moscow(2027, 0, 1, 0, 5), "1Y"));
});

test("grouping skips empty minutes, days, months, and years", () => {
  const times = [
    moscow(2024, 11, 31, 23, 50),
    moscow(2026, 0, 2, 10, 1),
    moscow(2026, 0, 2, 10, 1) + 30,
    moscow(2026, 0, 5, 8, 0),
    moscow(2026, 2, 1, 12, 0),
    moscow(2026, 11, 15, 18, 45),
  ];

  const minutes = uniqueBucketStarts(times, "1m");
  const days = uniqueBucketStarts(times, "1D");
  const months = uniqueBucketStarts(times, "1M");
  const years = uniqueBucketStarts(times, "1Y");

  assert.deepEqual(minutes, [
    bucketStart(times[0], "1m"),
    bucketStart(times[1], "1m"),
    bucketStart(times[3], "1m"),
    bucketStart(times[4], "1m"),
    bucketStart(times[5], "1m"),
  ]);
  assert.equal(days.length, 5);
  assert.equal(months.length, 4);
  assert.deepEqual(years, [bucketStart(times[0], "1Y"), bucketStart(times[1], "1Y")]);

  for (const buckets of [minutes, days, months, years]) {
    for (let index = 1; index < buckets.length; index += 1) {
      assert.ok(buckets[index] > buckets[index - 1]);
    }
  }

  assert.ok(minutes[1] - minutes[0] > 60);
  assert.equal(days[2] - days[1], 3 * 24 * 60 * 60);
  assert.ok(months[1] - months[0] > 40 * 24 * 60 * 60);
  assert.ok(years[1] - years[0] > 365 * 24 * 60 * 60);
});
