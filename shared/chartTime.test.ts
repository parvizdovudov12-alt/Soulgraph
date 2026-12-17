import assert from "node:assert/strict";
import test from "node:test";
import {
  candleBucketSeconds,
  formatPeriodLabel,
  timeframeButtonLabel,
  timeframeWindowSeconds,
} from "./chartTime.ts";

test("1-minute label cannot be confused with 1 month", () => {
  assert.equal(timeframeButtonLabel("1m", "ru"), "1мин");
  assert.equal(timeframeButtonLabel("1M", "ru"), "1мес");
  assert.equal(timeframeButtonLabel("3M", "ru"), "3мес");
  assert.notEqual(timeframeButtonLabel("1m", "ru").toLowerCase(), timeframeButtonLabel("1M", "ru").toLowerCase());
  assert.equal(timeframeButtonLabel("1m", "en"), "1m");
  assert.equal(timeframeButtonLabel("1M", "en"), "1M");
  assert.equal(candleBucketSeconds("1m", 0), 60);
  assert.equal(timeframeWindowSeconds("1m"), 60 * 60);
});

test("1-minute axis labels are clock time", () => {
  assert.match(formatPeriodLabel(1_700_000_000, "1m"), /^\d{2}:\d{2}$/);
});
