import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "@/hooks/useAuth";
import { readLocalDashboardState } from "@/lib/localDashboardState";
import {
  parseUiMode,
  resolveDefaultUiMode,
  uiModeStorageKey,
  type UiMode,
} from "@shared/uiMode";

interface UiModeContextValue {
  mode: UiMode;
  isLite: boolean;
  setMode: (mode: UiMode) => void;
}

const UiModeContext = createContext<UiModeContextValue | null>(null);

function readStoredMode(userId?: string | null): UiMode | null {
  if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
    return null;
  }

  if (userId) {
    return parseUiMode(window.localStorage.getItem(uiModeStorageKey(userId)));
  }
  return parseUiMode(window.localStorage.getItem(uiModeStorageKey()));
}

function writeStoredMode(mode: UiMode, userId?: string | null) {
  if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
    return;
  }

  window.localStorage.setItem(uiModeStorageKey(), mode);
  if (userId) {
    window.localStorage.setItem(uiModeStorageKey(userId), mode);
  }
}

function hasPriorLocalActivity(): boolean {
  const local = readLocalDashboardState();
  return local.lastKnownEvents.length > 0 || local.pendingEvents.length > 0 || local.dailyTasks.length > 0;
}

function resolveModeForUser(userId?: string | null, createdAt?: Date | string | null): UiMode {
  return resolveDefaultUiMode({
    stored: readStoredMode(userId),
    createdAt,
    hasPriorActivity: hasPriorLocalActivity(),
  });
}

export function UiModeProvider({ children }: { children: ReactNode }) {
  const { user, isLoading } = useAuth();
  const [chosen, setChosen] = useState<UiMode | null>(() => readStoredMode());
  const resolved = resolveModeForUser(user?.id, user?.createdAt ?? null);
  const mode = chosen ?? resolved;

  useEffect(() => {
    setChosen(readStoredMode(user?.id));
  }, [user?.id]);

  useEffect(() => {
    if (isLoading || !user?.id) return;
    const next = chosen ?? resolveModeForUser(user.id, user.createdAt ?? null);
    writeStoredMode(next, user.id);
    if (!chosen) {
      setChosen(next);
    }
  }, [chosen, isLoading, user?.createdAt, user?.id]);

  const setMode = useCallback((next: UiMode) => {
    setChosen(next);
    writeStoredMode(next, user?.id);
  }, [user?.id]);

  const value = useMemo(
    () => ({
      mode,
      isLite: mode === "lite",
      setMode,
    }),
    [mode, setMode],
  );

  return <UiModeContext.Provider value={value}>{children}</UiModeContext.Provider>;
}

const fallbackUiMode: UiModeContextValue = {
  mode: "pro",
  isLite: false,
  setMode: () => {},
};

export function useUiMode() {
  return useContext(UiModeContext) ?? fallbackUiMode;
}
