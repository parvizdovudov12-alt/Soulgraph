export type UiMode = "lite" | "pro";

export const UI_MODE_STORAGE_KEY = "soulgraph-ui-mode";

/** Accounts created before this instant keep the current full Pro interface. */
export const UI_MODE_EXISTING_USER_CUTOFF_MS = Date.parse("2026-12-30T00:00:00.000Z");

export function isUiMode(value: unknown): value is UiMode {
  return value === "lite" || value === "pro";
}

export function uiModeStorageKey(userId?: string | null): string {
  return userId ? `${UI_MODE_STORAGE_KEY}:${userId}` : UI_MODE_STORAGE_KEY;
}

export function parseUiMode(value: unknown): UiMode | null {
  return isUiMode(value) ? value : null;
}

export function createdAtMs(createdAt: Date | string | number | null | undefined): number | null {
  if (createdAt == null || createdAt === "") return null;
  if (createdAt instanceof Date) {
    const time = createdAt.getTime();
    return Number.isFinite(time) ? time : null;
  }
  if (typeof createdAt === "number") {
    return Number.isFinite(createdAt) ? createdAt : null;
  }
  const time = Date.parse(createdAt);
  return Number.isFinite(time) ? time : null;
}

export function resolveDefaultUiMode(input: {
  stored?: unknown;
  createdAt?: Date | string | number | null;
  hasPriorActivity?: boolean;
}): UiMode {
  const stored = parseUiMode(input.stored);
  if (stored) return stored;

  const created = createdAtMs(input.createdAt);
  if (created != null && created < UI_MODE_EXISTING_USER_CUTOFF_MS) {
    return "pro";
  }

  if (input.hasPriorActivity) {
    return "pro";
  }

  return "lite";
}

export function isLiteMode(mode: UiMode): boolean {
  return mode === "lite";
}
