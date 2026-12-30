import { useLanguage } from "@/lib/i18n";
import { useUiMode } from "@/lib/uiMode";

export default function UiModeSwitch({ compact = false, touch = false }: { compact?: boolean; touch?: boolean }) {
  const { language } = useLanguage();
  const { mode, setMode } = useUiMode();
  const liteLabel = language === "ru" ? "Лайт" : "Lite";
  const proLabel = language === "ru" ? "Про" : "Pro";
  const groupLabel = language === "ru" ? "Режим интерфейса" : "Interface mode";

  const shell = touch
    ? "inline-flex rounded-md border border-white/10 bg-[#12161d]/90 p-0.5"
    : compact
      ? "inline-flex rounded-md border border-white/10 bg-[#12161d]/90 p-0.5"
      : "inline-flex rounded-2xl border border-white/10 bg-[#12161d]/90 p-1";
  const item = touch
    ? "inline-flex min-h-10 min-w-10 items-center justify-center rounded px-2.5 text-[12px] font-semibold tracking-wide transition"
    : compact
      ? "rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wide transition"
      : "rounded-xl px-3 py-1.5 text-xs font-semibold tracking-[0.08em] transition";

  return (
    <div className={shell} role="group" aria-label={groupLabel} data-testid="ui-mode-switch">
      <button
        type="button"
        onClick={() => setMode("lite")}
        className={`${item} ${mode === "lite" ? "bg-[#f3b35a] text-[#111317]" : "text-white/70 hover:bg-white/5"}`}
        aria-pressed={mode === "lite"}
        data-testid="button-ui-mode-lite"
      >
        {liteLabel}
      </button>
      <button
        type="button"
        onClick={() => setMode("pro")}
        className={`${item} ${mode === "pro" ? "bg-[#f3b35a] text-[#111317]" : "text-white/70 hover:bg-white/5"}`}
        aria-pressed={mode === "pro"}
        data-testid="button-ui-mode-pro"
      >
        {proLabel}
      </button>
    </div>
  );
}
