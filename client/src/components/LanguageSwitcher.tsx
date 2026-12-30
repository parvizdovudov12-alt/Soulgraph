import { useLanguage } from "@/lib/i18n";

export default function LanguageSwitcher({ compact = false, touch = false }: { compact?: boolean; touch?: boolean }) {
  const { language, setLanguage } = useLanguage();
  const shell = touch
    ? "inline-flex rounded-md border border-white/10 bg-[#12161d]/90 p-0.5"
    : compact
      ? "inline-flex rounded-md border border-white/10 bg-[#12161d]/90 p-0.5"
      : "inline-flex rounded-2xl border border-white/10 bg-[#12161d]/90 p-1 shadow-[0_18px_40px_rgba(0,0,0,0.35)] backdrop-blur-md";
  const item = touch
    ? "inline-flex min-h-10 min-w-10 items-center justify-center rounded px-2 text-[11px] font-semibold tracking-wide transition"
    : compact
      ? "rounded px-1.5 py-0.5 text-[10px] font-semibold tracking-wide transition"
      : "rounded-xl px-3 py-1.5 text-xs font-semibold tracking-[0.14em] transition";

  return (
    <div className={shell}>
      <button
        type="button"
        onClick={() => setLanguage("ru")}
        className={`${item} ${language === "ru" ? "bg-[#f3b35a] text-[#111317]" : "text-white/70 hover:bg-white/5"}`}
        data-testid="button-language-ru"
      >
        RU
      </button>
      <button
        type="button"
        onClick={() => setLanguage("en")}
        className={`${item} ${language === "en" ? "bg-[#f3b35a] text-[#111317]" : "text-white/70 hover:bg-white/5"}`}
        data-testid="button-language-en"
      >
        EN
      </button>
    </div>
  );
}
