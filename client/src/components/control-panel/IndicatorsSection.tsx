import type { StateKey, StateValues, VisibleStates } from "./types";

interface IndicatorItem {
  key: StateKey;
  label: string;
  color: string;
}

interface IndicatorsSectionProps {
  title: string;
  items: IndicatorItem[];
  values: StateValues;
  visibleStates: VisibleStates;
  onToggleState: (state: StateKey) => void;
  layout?: "cards" | "inline";
}

function formatValue(value: number) {
  const rounded = Math.round(value);
  if (rounded > 0) return `+${rounded}`;
  return String(rounded);
}

export function IndicatorsSection({ title, items, values, visibleStates, onToggleState, layout = "cards" }: IndicatorsSectionProps) {
  if (layout === "inline") {
    return (
      <div className="ml-auto hidden min-w-0 max-w-[58%] items-center gap-1 overflow-x-auto lg:flex" data-testid="indicators-pills">
        {items.map((item) => {
          const active = visibleStates[item.key];
          const value = values[item.key];
          const tone = value > 0 ? "text-[#20B26C]" : value < 0 ? "text-[#EF454A]" : "text-[#eaecef]";
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onToggleState(item.key)}
              className="flex h-6 shrink-0 items-center gap-1 rounded-full bg-[#1e2329] px-2 text-left"
              style={active ? { boxShadow: `inset 0 -2px 0 ${item.color}` } : undefined}
              data-testid={`indicator-pill-${item.key}`}
              aria-pressed={active}
              title={item.label}
            >
              <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: item.color, opacity: active ? 1 : 0.35 }} />
              <span className="text-[10px] font-medium uppercase tracking-wide text-[#848e9c]">{item.label}</span>
              <span className={`font-mono text-[11px] font-semibold leading-none ${tone}`}>{formatValue(value)}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="px-3 pb-1 lg:hidden" data-testid="indicators-bar">
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-[#848e9c]">{title}</p>
      <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
        {items.map((item) => {
          const active = visibleStates[item.key];
          const value = values[item.key];
          const tone = value > 0 ? "text-[#20B26C]" : value < 0 ? "text-[#EF454A]" : "text-[#eaecef]";
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onToggleState(item.key)}
              className="min-h-10 min-w-0 rounded-md bg-[#1e2329] px-1.5 py-1 text-left transition"
              style={active ? { boxShadow: `inset 0 -2px 0 ${item.color}` } : undefined}
              data-testid={`indicator-${item.key}`}
              aria-pressed={active}
              title={item.label}
            >
              <span className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: item.color, opacity: active ? 1 : 0.35 }} />
                <span className="truncate text-[10px] font-medium uppercase tracking-wide text-[#848e9c]">{item.label}</span>
              </span>
              <span className={`mt-0.5 block font-mono text-[13px] font-semibold leading-none ${tone}`}>{formatValue(value)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
