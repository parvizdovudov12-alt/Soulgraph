import assert from "node:assert/strict";
import { test } from "node:test";
import { assertResetAllowed, RESET_CONFIRM_FLAG } from "./reset-guard.mjs";

test("reset refuses production even with the confirmation flag", () => {
  const decision = assertResetAllowed({
    nodeEnv: "production",
    args: [RESET_CONFIRM_FLAG],
  });

  assert.equal(decision.ok, false);
  assert.match(decision.reason, /production/);
});

test("reset refuses to run without an explicit confirmation flag", () => {
  const decision = assertResetAllowed({
    nodeEnv: "development",
    args: [],
  });

  assert.equal(decision.ok, false);
  assert.match(decision.reason, /confirm-drop-users/);
});

test("reset is allowed outside production when the flag is present", () => {
  const decision = assertResetAllowed({
    nodeEnv: "development",
    args: [RESET_CONFIRM_FLAG],
  });

  assert.equal(decision.ok, true);
});
