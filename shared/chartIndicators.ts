export function smaSeries(values: number[], period: number): Array<number | null> {
  if (period < 1) return values.map(() => null);
  return values.map((_, index) => {
    if (index < period - 1) return null;
    let sum = 0;
    for (let cursor = index - period + 1; cursor <= index; cursor += 1) sum += values[cursor];
    return sum / period;
  });
}

export function emaSeries(values: number[], period: number): Array<number | null> {
  if (period < 1 || values.length === 0) return values.map(() => null);
  const multiplier = 2 / (period + 1);
  const result: Array<number | null> = values.map(() => null);
  let seed = 0;
  const seedCount = Math.min(period, values.length);
  for (let index = 0; index < seedCount; index += 1) seed += values[index];
  let previous = seed / seedCount;
  result[seedCount - 1] = previous;
  for (let index = seedCount; index < values.length; index += 1) {
    previous = (values[index] - previous) * multiplier + previous;
    result[index] = previous;
  }
  return result;
}

export function bollingerSeries(values: number[], period = 20, multiplier = 2) {
  const middle = smaSeries(values, period);
  const upper: Array<number | null> = values.map(() => null);
  const lower: Array<number | null> = values.map(() => null);
  for (let index = period - 1; index < values.length; index += 1) {
    const mid = middle[index];
    if (mid == null) continue;
    let variance = 0;
    for (let cursor = index - period + 1; cursor <= index; cursor += 1) {
      const delta = values[cursor] - mid;
      variance += delta * delta;
    }
    const deviation = Math.sqrt(variance / period);
    upper[index] = mid + multiplier * deviation;
    lower[index] = mid - multiplier * deviation;
  }
  return { upper, middle, lower };
}

export function macdSeries(values: number[], fast = 12, slow = 26, signalPeriod = 9) {
  const fastLine = emaSeries(values, fast);
  const slowLine = emaSeries(values, slow);
  const macd = values.map((_, index) => {
    const fastValue = fastLine[index];
    const slowValue = slowLine[index];
    if (fastValue == null || slowValue == null) return null;
    return fastValue - slowValue;
  });
  const filled = macd.map((value) => value ?? 0);
  const signal = emaSeries(filled, signalPeriod).map((value, index) => (macd[index] == null ? null : value));
  const histogram = macd.map((value, index) => (value == null || signal[index] == null ? null : value - (signal[index] as number)));
  return { macd, signal, histogram };
}

export function kdjSeries(highs: number[], lows: number[], closes: number[], period = 9) {
  const k: Array<number | null> = closes.map(() => null);
  const d: Array<number | null> = closes.map(() => null);
  let previousK = 50;
  let previousD = 50;
  for (let index = 0; index < closes.length; index += 1) {
    if (index < period - 1) continue;
    let highest = -Infinity;
    let lowest = Infinity;
    for (let cursor = index - period + 1; cursor <= index; cursor += 1) {
      highest = Math.max(highest, highs[cursor]);
      lowest = Math.min(lowest, lows[cursor]);
    }
    const span = highest - lowest;
    const rsv = span === 0 ? 50 : ((closes[index] - lowest) / span) * 100;
    previousK = (2 / 3) * previousK + (1 / 3) * rsv;
    previousD = (2 / 3) * previousD + (1 / 3) * previousK;
    k[index] = previousK;
    d[index] = previousD;
  }
  return { k, d };
}

export function parabolicSar(highs: number[], lows: number[], step = 0.02, maxStep = 0.2): Array<number | null> {
  const result: Array<number | null> = highs.map(() => null);
  if (highs.length < 2) return result;
  let rising = highs[1] >= highs[0];
  let extreme = rising ? highs[0] : lows[0];
  let acceleration = step;
  let sar = rising ? lows[0] : highs[0];
  result[0] = sar;

  for (let index = 1; index < highs.length; index += 1) {
    sar = sar + acceleration * (extreme - sar);
    if (rising) {
      const priorLow = Math.min(lows[index - 1], index > 1 ? lows[index - 2] : lows[index - 1]);
      sar = Math.min(sar, priorLow);
      if (lows[index] < sar) {
        rising = false;
        sar = extreme;
        extreme = lows[index];
        acceleration = step;
      } else if (highs[index] > extreme) {
        extreme = highs[index];
        acceleration = Math.min(maxStep, acceleration + step);
      }
    } else {
      const priorHigh = Math.max(highs[index - 1], index > 1 ? highs[index - 2] : highs[index - 1]);
      sar = Math.max(sar, priorHigh);
      if (highs[index] > sar) {
        rising = true;
        sar = extreme;
        extreme = highs[index];
        acceleration = step;
      } else if (lows[index] < extreme) {
        extreme = lows[index];
        acceleration = Math.min(maxStep, acceleration + step);
      }
    }
    result[index] = sar;
  }
  return result;
}

export function lastNumber(values: Array<number | null>): number | null {
  for (let index = values.length - 1; index >= 0; index -= 1) {
    if (values[index] != null) return values[index];
  }
  return null;
}
