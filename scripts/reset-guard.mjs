export const RESET_CONFIRM_FLAG = "--confirm-drop-users";

export function assertResetAllowed({ nodeEnv, args, confirmFlag = RESET_CONFIRM_FLAG }) {
  if (nodeEnv === "production") {
    return {
      ok: false,
      reason: "Refusing to drop users while NODE_ENV=production.",
    };
  }

  if (!Array.isArray(args) || !args.includes(confirmFlag)) {
    return {
      ok: false,
      reason: `Refusing to drop public.users. Re-run with ${confirmFlag} only when you intend to delete every user and related data.`,
    };
  }

  return { ok: true, reason: "" };
}
