import assert from "node:assert/strict";
import test from "node:test";
import { bollingerSeries, emaSeries, lastNumber, smaSeries } from "./chartIndicators.ts";

test("sma stays empty until the window is full", () => {
  assert.deepEqual(smaSeries([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
});

test("ema starts from the first window average", () => {
  const series = emaSeries([1, 2, 3, 4], 3);
  assert.equal(series[0], null);
  assert.equal(series[1], null);
  assert.equal(series[2], 2);
  assert.ok((series[3] ?? 0) > 2);
});

test("bollinger middle matches the sma and bands sit around it", () => {
  const values = [1, 2, 3, 4, 5, 6, 7];
  const bands = bollingerSeries(values, 3, 2);
  assert.equal(bands.middle[2], 2);
  assert.ok((bands.upper[2] ?? 0) > 2);
  assert.ok((bands.lower[2] ?? 0) < 2);
  assert.equal(lastNumber(bands.middle), bands.middle[6]);
});
