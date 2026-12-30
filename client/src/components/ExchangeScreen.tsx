import { useMemo, useState, type ReactNode } from "react";
import { Maximize2, X } from "lucide-react";
import LifeChart, { type NewsEvent, type StateData } from "@/components/LifeChart";
import NewsPopup from "@/components/NewsPopup";
import { formatMoscowDateTime } from "@/lib/dateUtils";
import { LifePulseBar } from "@/components/LifePulseBar";
import { QuickLogBar } from "@/components/QuickLogBar";
import { WelcomeCard } from "@/components/WelcomeCard";
import { IndicatorsSection } from "@/components/control-panel/IndicatorsSection";
import type { StateKey, StateValues } from "@/components/control-panel/types";
import { buildLifeCandles, candleChange } from "@shared/chartCandles";
import type { LifePulse } from "@shared/lifePulse";
import type { GoalMomentum } from "@shared/goalMomentum";
import type { QuickEventPreset } from "@shared/quickEvents";
import type { Timeframe } from "@/lib/dateUtils";
import { useLanguage } from "@/lib/i18n";
import { useUiMode } from "@/lib/uiMode";
import UiModeSwitch from "@/components/UiModeSwitch";

type DeskTab = "chart" | "overview" | "data" | "feed";

export function ExchangeActionDock({
  onQuickLog,
  quickDisabled,
  onPositive,
  onNegative,
  onAnalyzeAi,
  aiLoading = false,
  className = "",
  testIdSuffix = "",
}: {
  onQuickLog: (preset: QuickEventPreset) => void;
  quickDisabled?: boolean;
  onPositive: () => void;
  onNegative: () => void;
  onAnalyzeAi?: () => void;
  aiLoading?: boolean;
  className?: string;
  testIdSuffix?: string;
}) {
  const { language } = useLanguage();

  const dense = testIdSuffix === "-desktop";
  const good = language === "ru" ? "+ Хорошее" : "+ Good";
  const bad = language === "ru" ? "− Плохое" : "− Bad";
  const analyze = language === "ru" ? "Анализ AI" : "AI analysis";
  const analyzing = language === "ru" ? "Анализ…" : "Analyzing…";

  return (
    <div className={className} data-testid={`exchange-action-dock${testIdSuffix}`}>
      <QuickLogBar compact dense={dense} wrap={dense} onLog={onQuickLog} disabled={quickDisabled} />
      <div className={dense ? "flex shrink-0 items-center gap-1.5 px-2 pb-2 pt-1" : "flex shrink-0 items-center gap-1.5 px-3 pb-[max(0.6rem,env(safe-area-inset-bottom))] pt-1"}>
        <button type="button" className={`${dense ? "h-8 text-[12px]" : "h-11 text-[14px]"} min-w-0 flex-1 whitespace-nowrap rounded-full bg-[#20b26c] px-2 font-semibold text-black`} onClick={onPositive} data-testid={`button-exchange-positive${testIdSuffix}`}>
          {good}
        </button>
        {onAnalyzeAi ? (
          <button
            type="button"
            className={`${dense ? "h-8 min-w-[4.6rem] px-1.5 text-[10px]" : "h-11 min-w-[5.4rem] px-2 text-[11px]"} shrink-0 whitespace-nowrap rounded-full border border-[#f0b90b]/55 bg-[#2a2410] font-semibold text-[#f0b90b] disabled:opacity-60`}
            onClick={onAnalyzeAi}
            disabled={aiLoading}
            aria-busy={aiLoading}
            aria-label={analyze}
            data-testid={`button-exchange-ai-analysis${testIdSuffix}`}
          >
            {aiLoading ? analyzing : analyze}
          </button>
        ) : null}
        <button type="button" className={`${dense ? "h-8 text-[12px]" : "h-11 text-[14px]"} min-w-0 flex-1 whitespace-nowrap rounded-full bg-[#f6465d] px-2 font-semibold text-white`} onClick={onNegative} data-testid={`button-exchange-negative${testIdSuffix}`}>
          {bad}
        </button>
      </div>
    </div>
  );
}

interface ExchangeScreenProps {
  tokenName: string;
  data: StateData[];
  news: NewsEvent[];
  weights: { mental: number; physical: number; moral: number; financial: number };
  timeframe: Timeframe;
  onTimeframeChange: (timeframe: Timeframe) => void;
  visibleStates: { mental: boolean; physical: boolean; moral: boolean; financial: boolean };
  currentValues: StateValues;
  onToggleState: (state: StateKey) => void;
  goalHighlights?: { towardIds: string[]; awayIds: string[] };
  onDeleteEvent?: (eventId: string) => void;
  onDeleteAllDayEvents?: (eventIds: string[], onSuccess?: () => void) => void;
  isDeletingMultiple?: boolean;
  pulse: LifePulse;
  goal: string;
  goalMomentum: GoalMomentum;
  notice?: string | null;
  onQuickLog: (preset: QuickEventPreset) => void;
  quickDisabled?: boolean;
  onPositive: () => void;
  onNegative: () => void;
  onAnalyzeAi?: () => void;
  aiLoading?: boolean;
  onFullscreen?: () => void;
  chartFocused?: boolean;
  afterChart?: ReactNode;
  tools?: ReactNode;
  onSetGoal?: () => void;
  levelLabel?: string;
  children?: ReactNode;
}

export function ExchangeScreen({
  tokenName,
  data,
  news,
  weights,
  timeframe,
  onTimeframeChange,
  visibleStates,
  currentValues,
  onToggleState,
  goalHighlights,
  onDeleteEvent,
  onDeleteAllDayEvents,
  isDeletingMultiple,
  pulse,
  goal,
  goalMomentum,
  notice,
  onQuickLog,
  quickDisabled,
  onPositive,
  onNegative,
  onAnalyzeAi,
  aiLoading,
  onFullscreen,
  chartFocused = false,
  afterChart,
  tools,
  onSetGoal,
  levelLabel,
  children,
}: ExchangeScreenProps) {
  const { language } = useLanguage();
  const { isLite } = useUiMode();
  const [tab, setTab] = useState<DeskTab>("chart");
  const [selectedFeedEvent, setSelectedFeedEvent] = useState<NewsEvent | null>(null);
  const [noticeVisible, setNoticeVisible] = useState(true);

  const quote = useMemo(() => {
    const series = buildLifeCandles({
      points: data.map((point) => ({
        time: Number(point.time),
        mental: point.mental,
        physical: point.physical,
        moral: point.moral,
        financial: point.financial,
      })),
      events: news.map((event) => ({
        id: event.id,
        time: Number(event.time),
        type: event.type,
        text: event.text,
        impact: event.impact,
      })),
      timeframe,
      weights,
      now: Math.floor(Date.now() / 1000),
    });
    const last = series.candles[series.candles.length - 1];
    const previous = series.candles.length > 1 ? series.candles[series.candles.length - 2] : undefined;
    const change = last ? candleChange(last, previous) : { change: 0, changePercent: 0 };
    const high = series.candles.reduce((max, candle) => Math.max(max, candle.high), last?.high ?? 0);
    const low = series.candles.reduce((min, candle) => Math.min(min, candle.low), last?.low ?? 0);
    const events = series.candles.reduce((sum, candle) => sum + candle.volume, 0);
    return {
      close: last?.close ?? 0,
      change: change.change,
      changePercent: change.changePercent,
      high,
      low,
      events,
      empty: series.emptyReason !== "none",
    };
  }, [data, news, timeframe, weights]);

  const indicatorItems = useMemo(
    () => [
      { key: "mental" as const, label: language === "ru" ? "Ментальное" : "Mental", color: "#b388ff" },
      { key: "physical" as const, label: language === "ru" ? "Физическое" : "Physical", color: "#58b8ff" },
      { key: "moral" as const, label: language === "ru" ? "Душевное" : "Spiritual", color: "#f4c259" },
      { key: "financial" as const, label: language === "ru" ? "Финансовое" : "Financial", color: "#34c98b" },
    ],
    [language],
  );

  const up = quote.change >= 0;
  const priceColor = quote.empty ? "text-white" : up ? "text-[#20b26c]" : "text-[#f6465d]";
  const copy = language === "ru"
    ? {
        title: "График",
        instrument: "Индекс жизни",
        badge: "ЖИЗНЬ",
        chart: "График",
        overview: "Обзор",
        stats: "Данные",
        feed: "Лента",
        high: "МАКС",
        low: "МИН",
        events: "СОБЫТИЯ",
        good: "+ Хорошее",
        bad: "− Плохое",
        impact: "Сила",
        goalEmpty: "Цель ещё не задана",
        momentum: "Курс к цели",
        emptyFeed: "Событий пока нет",
        level: "Уровень",
      }
    : {
        title: "Chart",
        instrument: "Life index",
        badge: "LIFE",
        chart: "Chart",
        overview: "Overview",
        stats: "Data",
        feed: "Feed",
        high: "HIGH",
        low: "LOW",
        events: "EVENTS",
        good: "+ Good",
        bad: "− Bad",
        impact: "Impact",
        goalEmpty: "No goal yet",
        momentum: "Goal course",
        emptyFeed: "No events yet",
        level: "Level",
      };

  const tabs: Array<{ id: DeskTab; label: string }> = [
    { id: "chart", label: copy.chart },
    { id: "overview", label: copy.overview },
    ...(isLite ? [] : [{ id: "data" as const, label: copy.stats }]),
    { id: "feed", label: copy.feed },
  ];

  const changeText = `${quote.change > 0 ? "+" : ""}${quote.change.toFixed(2)} ${quote.changePercent > 0 ? "+" : ""}${quote.changePercent.toFixed(2)}%`;
  const liteChangeText = `${quote.change > 0 ? "↑ +" : quote.change < 0 ? "↓ " : "→ "}${quote.change.toFixed(2)}`;
  const activeTab = isLite && tab === "data" ? "chart" : tab;

  return (
    <section className={`flex min-h-0 flex-col bg-black text-white lg:h-full ${chartFocused ? "h-[100dvh]" : "min-h-[100dvh] lg:min-h-0"}`} data-testid="exchange-screen" data-ui-mode={isLite ? "lite" : "pro"}>
      <header className="sticky top-0 z-30 flex min-h-11 shrink-0 items-center gap-0.5 bg-black px-[max(0.25rem,env(safe-area-inset-left))] pt-[env(safe-area-inset-top)] pr-[max(0.25rem,env(safe-area-inset-right))] lg:static lg:hidden">
        <h2 className="min-w-0 flex-1 truncate pl-2 text-left text-[15px] font-semibold">{copy.title}</h2>
        <div className="ml-auto flex shrink-0 items-center">
          {tools}
          {isLite ? null : (
            <button type="button" className="flex h-10 w-10 shrink-0 items-center justify-center text-white" onClick={onFullscreen} data-testid="button-exchange-fullscreen" aria-label="Fullscreen">
              <Maximize2 className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      <div className="flex items-center justify-between gap-2 px-3 pb-1 lg:hidden" data-testid="exchange-mobile-title">
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setTab("chart")}>
          <span className="flex items-center gap-1 text-[18px] font-semibold leading-none">
            <span className="truncate">{tokenName || copy.instrument}</span>
          </span>
          <span className="mt-0.5 block truncate text-[11px] text-[#848e9c]">{copy.instrument}</span>
        </button>
        <div className="flex shrink-0 items-center gap-1.5">
          <div className="rounded-md bg-[#13281f] px-2 py-1 text-center leading-tight whitespace-nowrap">
            <div className="text-[10px] font-semibold text-[#20b26c]">{copy.badge}</div>
            <div className="font-mono text-[11px] text-[#20b26c]" data-testid="exchange-badge">{pulse.streak}</div>
          </div>
          <UiModeSwitch touch />
        </div>
      </div>

      <div className="hidden h-9 shrink-0 items-center gap-3 overflow-x-auto border-b border-white/10 px-3 lg:flex">
        <button type="button" className="flex min-w-0 shrink items-baseline gap-1.5 text-left" onClick={() => setTab("chart")}>
          <span className="truncate text-[15px] font-semibold leading-none">{tokenName || copy.instrument}</span>
          <span className="hidden truncate text-[10px] text-[#848e9c] xl:inline">{copy.instrument}</span>
        </button>
        <div className="flex shrink-0 items-baseline gap-2">
          <div className={`font-mono text-[18px] font-semibold leading-none ${priceColor}`} data-testid="exchange-price-desktop">
            {quote.close.toFixed(2)}
          </div>
          <div className={`font-mono text-[11px] leading-none ${priceColor}`}>{isLite ? liteChangeText : changeText}</div>
        </div>
        {isLite ? null : (
        <div className="flex shrink-0 items-center gap-2 font-mono text-[10px] leading-none text-[#848e9c]">
          <span>{copy.high} <span className="text-white">{quote.high.toFixed(2)}</span></span>
          <span>{copy.low} <span className="text-white">{quote.low.toFixed(2)}</span></span>
          <span>{copy.events} <span className="text-white">{quote.events}</span></span>
        </div>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <UiModeSwitch compact />
          <div className="rounded bg-[#13281f] px-1.5 py-0.5 text-center leading-none">
            <div className="text-[9px] font-semibold text-[#20b26c]">{copy.badge}</div>
            <div className="font-mono text-[10px] text-[#20b26c]">{pulse.streak}</div>
          </div>
          <button type="button" className="flex h-7 w-7 items-center justify-center text-white" onClick={onFullscreen} aria-label="Fullscreen">
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="flex shrink-0 items-end gap-2.5 overflow-x-auto border-b border-white/10 px-3 text-[13px] max-[359px]:gap-1 max-[359px]:px-2 lg:h-8 lg:items-center lg:gap-2 lg:overflow-x-auto lg:text-[12px]">
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`relative min-h-10 min-w-10 shrink-0 px-0.5 pb-2 lg:flex lg:h-8 lg:min-h-0 lg:min-w-0 lg:items-center lg:px-0 lg:pb-0 ${activeTab === item.id ? "font-semibold text-white" : "text-[#848e9c]"}`}
            onClick={() => setTab(item.id)}
            data-testid={`button-exchange-tab-${item.id}`}
          >
            {item.label}
            {activeTab === item.id ? <span className="absolute inset-x-0 -bottom-px h-0.5 bg-[#f7a600] lg:bottom-0" /> : null}
          </button>
        ))}
        <IndicatorsSection
          layout="inline"
          title={language === "ru" ? "Показатели" : "Indicators"}
          items={indicatorItems}
          values={currentValues}
          visibleStates={visibleStates}
          onToggleState={onToggleState}
        />
      </div>

      <div className={`lg:flex lg:min-h-0 lg:flex-1 lg:flex-col ${chartFocused ? "flex min-h-0 flex-1 flex-col overflow-hidden" : "lg:overflow-hidden"}`} data-testid="exchange-scroll">
      {activeTab === "chart" ? (
        <>
          <div className={isLite && chartFocused ? "hidden" : "contents"}>
          <div className="flex items-start justify-between gap-3 px-3 py-1.5 lg:hidden">
            <div>
              <div className={`font-mono text-[26px] font-semibold leading-none ${priceColor}`} data-testid="exchange-price">
                {quote.close.toFixed(2)}
              </div>
              <div className={`mt-1 font-mono text-[12px] ${priceColor}`}>
                {isLite ? liteChangeText : changeText}
              </div>
            </div>
            {isLite ? null : (
            <dl className="grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 text-right font-mono text-[11px]">
              <dt className="text-[#848e9c]">{copy.high}</dt>
              <dd>{quote.high.toFixed(2)}</dd>
              <dt className="text-[#848e9c]">{copy.low}</dt>
              <dd>{quote.low.toFixed(2)}</dd>
              <dt className="text-[#848e9c]">{copy.events}</dt>
              <dd data-testid="exchange-event-count">{quote.events}</dd>
            </dl>
            )}
          </div>
          {notice && noticeVisible ? (
            <div className="mx-3 mb-1 flex shrink-0 items-start gap-1.5 rounded bg-[#1a1408] py-1 pl-2.5 pr-1 text-[11px] leading-snug text-[#f0b90b] max-[359px]:mx-2 lg:mb-0 lg:mt-1 lg:items-center lg:py-0.5" data-testid="exchange-notice">
              <p className="min-w-0 flex-1 break-words py-0.5">{notice}</p>
              <button
                type="button"
                onClick={() => setNoticeVisible(false)}
                aria-label={language === "ru" ? "Закрыть уведомление" : "Close notice"}
                title={language === "ru" ? "Закрыть" : "Close"}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-[#848e9c] hover:bg-white/5 hover:text-white lg:h-6 lg:w-6"
              >
                <X className="h-4 w-4 lg:h-3.5 lg:w-3.5" />
              </button>
            </div>
          ) : null}
          <IndicatorsSection
            title={language === "ru" ? "Показатели" : "Indicators"}
            items={indicatorItems}
            values={currentValues}
            visibleStates={visibleStates}
            onToggleState={onToggleState}
          />
          </div>
          <div className={chartFocused ? "flex min-h-[320px] flex-1 flex-col" : "flex h-[min(44dvh,440px)] min-h-[360px] shrink-0 flex-col lg:h-auto lg:min-h-0 lg:flex-1"}>
            <LifeChart
              presentation="bybit"
              onFullscreen={onFullscreen}
              chartFocused={chartFocused}
              data={data}
              news={news}
              weights={weights}
              visibleStates={visibleStates}
              tokenName={tokenName}
              timeframe={timeframe}
              onTimeframeChange={onTimeframeChange}
              goalHighlights={goalHighlights}
              onDeleteEvent={onDeleteEvent}
              onDeleteAllDayEvents={onDeleteAllDayEvents}
              isDeletingMultiple={isDeletingMultiple}
            />
          </div>
          <div className={isLite && chartFocused ? "hidden" : "lg:hidden"}>{afterChart}</div>
        </>
      ) : null}

      {activeTab === "overview" ? (
        <div className="space-y-3 px-3 py-3">
          <LifePulseBar pulse={pulse} />
          <div className="rounded-md border border-white/10 px-3 py-2">
            <p className="text-[11px] uppercase tracking-wide text-[#848e9c]">{copy.momentum}</p>
            <p className="mt-1 text-sm">{goal.trim() || copy.goalEmpty}</p>
            <p className="mt-1 font-mono text-[#20b26c]" data-testid="exchange-goal-percent">
              {goalMomentum.directional === 0 ? "—" : (language === "ru" ? `${goalMomentum.toward} из ${goalMomentum.directional} к цели · ${goalMomentum.percent}%` : `${goalMomentum.toward} of ${goalMomentum.directional} toward goal · ${goalMomentum.percent}%`)}
            </p>
            {onSetGoal ? (
              <button type="button" className="mt-2 text-[12px] text-[#f0b90b]" onClick={onSetGoal}>{language === "ru" ? "Изменить цель" : "Edit goal"}</button>
            ) : null}
          </div>
          {news.length === 0 && onSetGoal ? (
            <WelcomeCard hasGoal={Boolean(goal.trim())} onSetGoal={onSetGoal} onCustomEvent={onPositive} />
          ) : null}
          {children}
        </div>
      ) : null}

      {activeTab === "data" ? (
        <div className="space-y-2 px-3 py-3 text-sm" data-testid="exchange-data-tab">
          {levelLabel ? <p className="text-[#848e9c]">{copy.level}: <span className="font-semibold text-white">{levelLabel}</span></p> : null}
          <div className="grid grid-cols-3 gap-2 rounded-md border border-white/10 bg-white/[0.02] p-2.5 font-mono text-xs">
            <div>
              <p className="text-[10px] text-[#848e9c]">{copy.high}</p>
              <p className="mt-0.5 text-white">{quote.high.toFixed(2)}</p>
            </div>
            <div>
              <p className="text-[10px] text-[#848e9c]">{copy.low}</p>
              <p className="mt-0.5 text-white">{quote.low.toFixed(2)}</p>
            </div>
            <div>
              <p className="text-[10px] text-[#848e9c]">{copy.events}</p>
              <p className="mt-0.5 text-white">{quote.events}</p>
            </div>
          </div>
          {indicatorItems.map((item) => {
            const val = Math.round(currentValues[item.key]);
            const valText = val > 0 ? `+${val}` : String(val);
            const valColor = val > 0 ? "text-[#20b26c]" : val < 0 ? "text-[#f6465d]" : "text-white";
            return (
              <div key={item.key} className="flex items-center justify-between border-b border-white/5 py-2">
                <span className="flex items-center gap-2 text-[#d8dee9]">
                  <span className="h-2 w-2 rounded-full" style={{ background: item.color }} />
                  {item.label}
                </span>
                <span className={`font-mono font-semibold ${valColor}`}>{valText}</span>
              </div>
            );
          })}
        </div>
      ) : null}

      {activeTab === "feed" ? (
        <div className="px-3 py-2" data-testid="exchange-feed">
          {news.length === 0 ? <p className="text-sm text-[#848e9c]">{copy.emptyFeed}</p> : null}
          {news.slice().reverse().slice(0, 40).map((event) => (
            <button
              key={event.id ?? `${event.time}-${event.text}`}
              type="button"
              onClick={() => setSelectedFeedEvent(event)}
              className="flex w-full items-start justify-between gap-3 border-b border-white/5 py-2.5 text-left text-[13px] transition hover:bg-white/[0.03]"
              data-testid={`feed-event-${event.id ?? event.time}`}
            >
              <span className={`min-w-0 flex-1 ${event.type === "positive" ? "text-[#20b26c]" : "text-[#f6465d]"}`}>
                {event.type === "positive" ? "↑" : "↓"} {event.text}
              </span>
              <span className="shrink-0 font-mono text-[11px] text-[#848e9c]">
                {formatMoscowDateTime(Number(event.time), language)}
              </span>
            </button>
          ))}
        </div>
      ) : null}
      {selectedFeedEvent ? (
        <NewsPopup
          events={[selectedFeedEvent]}
          position={{ x: Math.round(window.innerWidth / 2), y: 120 }}
          onClose={() => setSelectedFeedEvent(null)}
          onDelete={onDeleteEvent ? (eventId) => {
            onDeleteEvent(eventId);
            setSelectedFeedEvent(null);
          } : undefined}
        />
      ) : null}
      </div>

      <ExchangeActionDock
        className={chartFocused ? "shrink-0 bg-black" : "fixed inset-x-0 bottom-0 z-30 bg-black lg:hidden"}
        onQuickLog={onQuickLog}
        quickDisabled={quickDisabled}
        onPositive={onPositive}
        onNegative={onNegative}
        onAnalyzeAi={onAnalyzeAi}
        aiLoading={aiLoading}
      />
      <p className="sr-only">{copy.impact}</p>
    </section>
  );
}
