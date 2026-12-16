import assert from "node:assert/strict";
import { test } from "node:test";
import { addLocalDays, computeLifePulse, localDayKey, pluralDays, type PulseEvent } from "./lifePulse.ts";

function unixOn(base: Date, dayOffset: number, hour = 12): number {
  const date = addLocalDays(base, dayOffset);
  date.setHours(hour, 0, 0, 0);
  return Math.floor(date.getTime() / 1000);
}

function event(base: Date, dayOffset: number, type: PulseEvent["type"]): PulseEvent {
  return { time: unixOn(base, dayOffset), type };
}

test("streak counts consecutive days through today", () => {
  const now = new Date(2026, 11, 16, 15, 0, 0);
  const pulse = computeLifePulse(
    [event(now, 0, "positive"), event(now, -1, "negative"), event(now, -2, "positive")],
    now,
  );

  assert.equal(pulse.streak, 3);
  assert.equal(pulse.loggedToday, true);
  assert.equal(pulse.days.length, 7);
  assert.equal(pulse.days[6].key, localDayKey(now));
  assert.equal(pulse.days[6].logged, true);
  assert.equal(pulse.days[0].key, localDayKey(addLocalDays(now, -6)));
});

test("streak stays alive through yesterday and resets after a gap", () => {
  const now = new Date(2026, 11, 16, 9, 30, 0);
  const pending = computeLifePulse([event(now, -1, "positive"), event(now, -2, "positive")], now);
  assert.equal(pending.streak, 2);
  assert.equal(pending.loggedToday, false);

  const broken = computeLifePulse([event(now, -2, "positive")], now);
  assert.equal(broken.streak, 0);
  assert.equal(broken.loggedToday, false);
});

test("week summary ignores events older than seven local days", () => {
  const now = new Date(2026, 5, 10, 18, 0, 0);
  const pulse = computeLifePulse(
    [
      event(now, 0, "positive"),
      event(now, -3, "negative"),
      event(now, -6, "positive"),
      event(now, -7, "positive"),
      { time: Number.NaN, type: "positive" },
      { time: 0, type: "negative" },
    ],
    now,
  );

  assert.equal(pulse.weekPositive, 2);
  assert.equal(pulse.weekNegative, 1);
  assert.equal(pulse.streak, 1);
});

test("several events on one day still count as a single streak day", () => {
  const now = new Date(2026, 0, 2, 22, 0, 0);
  const pulse = computeLifePulse(
    [event(now, 0, "positive"), event(now, 0, "negative"), event(now, -1, "positive")],
    now,
  );

  assert.equal(pulse.streak, 2);
  assert.equal(pulse.weekPositive, 2);
  assert.equal(pulse.weekNegative, 1);
  assert.equal(pulse.days[6].positive, 1);
  assert.equal(pulse.days[6].negative, 1);
});

test("russian day pluralization", () => {
  assert.equal(pluralDays(1, "ru"), "день");
  assert.equal(pluralDays(2, "ru"), "дня");
  assert.equal(pluralDays(5, "ru"), "дней");
  assert.equal(pluralDays(11, "ru"), "дней");
  assert.equal(pluralDays(21, "ru"), "день");
  assert.equal(pluralDays(1, "en"), "day");
  assert.equal(pluralDays(3, "en"), "days");
});
