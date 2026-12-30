import assert from "node:assert/strict";
import test from "node:test";
import {
  parseUiMode,
  resolveDefaultUiMode,
  uiModeStorageKey,
  UI_MODE_EXISTING_USER_CUTOFF_MS,
} from "./uiMode.ts";

test("stored Lite or Pro wins over account age", () => {
  assert.equal(resolveDefaultUiMode({ stored: "lite", createdAt: "2025-01-01T00:00:00.000Z" }), "lite");
  assert.equal(resolveDefaultUiMode({ stored: "pro", createdAt: "2026-12-30T12:00:00.000Z" }), "pro");
});

test("existing accounts default to Pro", () => {
  assert.equal(
    resolveDefaultUiMode({ createdAt: new Date(UI_MODE_EXISTING_USER_CUTOFF_MS - 1) }),
    "pro",
  );
  assert.equal(resolveDefaultUiMode({ createdAt: "2026-01-15T08:00:00.000Z" }), "pro");
});

test("new accounts default to Lite", () => {
  assert.equal(
    resolveDefaultUiMode({ createdAt: new Date(UI_MODE_EXISTING_USER_CUTOFF_MS) }),
    "lite",
  );
  assert.equal(resolveDefaultUiMode({ createdAt: "2026-12-30T18:00:00.000Z" }), "lite");
  assert.equal(resolveDefaultUiMode({}), "lite");
});

test("prior local activity keeps the current Pro experience", () => {
  assert.equal(resolveDefaultUiMode({ hasPriorActivity: true }), "pro");
  assert.equal(
    resolveDefaultUiMode({ createdAt: "2026-12-30T18:00:00.000Z", hasPriorActivity: true }),
    "pro",
  );
});

test("storage keys stay per user and ignore unknown values", () => {
  assert.equal(uiModeStorageKey("user-1"), "soulgraph-ui-mode:user-1");
  assert.equal(uiModeStorageKey(null), "soulgraph-ui-mode");
  assert.equal(parseUiMode("lite"), "lite");
  assert.equal(parseUiMode("full"), null);
});
