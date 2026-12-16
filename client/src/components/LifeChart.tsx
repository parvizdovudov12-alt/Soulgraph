import { useEffect, useMemo, useRef, useState } from "react";
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type AutoscaleInfo,
  type ISeriesMarkersPluginApi,
  type SeriesMarker,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { Expand, Minus, Plus } from "lucide-react";
import NewsPopup from "./NewsPopup";
import { formatPeriodLabel, type Timeframe } from "@/lib/dateUtils";
import { useLanguage } from "@/lib/i18n";
import { buildLifeCandles, candleChange, type ChartEvent, type LifeCandle } from "@shared/chartCandles";
import { timeframeButtonLabel } from "@shared/chartTime";

export interface StateData {
  time: Time;
  mental: number;
  physical: number;
  moral: number;
  financial: number;
  ohlc?: {
    open: number;
    high: number;
    low: number;
    close: number;
  };
}

export interface NewsEvent {
  id?: string;
  time: Time;
  type: "positive" | "negative";
  text: string;
  impact: {
    mental: number;
    physical: number;
    moral: number;
    financial: number;
  };
  media?: {
    type: "image" | "video";
    url: string;
  }[];
  groupedEvents?: NewsEvent[];
}

interface LifeChartProps {
  data: StateData[];
  visibleStates: {
    mental: boolean;
    physical: boolean;
    moral: boolean;
    financial: boolean;
  };
  weights: {
    mental: number;
    physical: number;
    moral: number;
    financial: number;
  };
  news: NewsEvent[];
  chartType?: "line" | "candlestick";
  tokenName: string;
  timeframe?: Timeframe;
  onTimeframeChange?: (timeframe: Timeframe) => void;
  onDeleteEvent?: (eventId: string) => void;
  onDeleteAllDayEvents?: (eventIds: string[], onSuccess?: () => void) => void;
  isDeletingMultiple?: boolean;
  goalHighlights?: {
    towardIds: string[];
    awayIds: string[];
  };
}

type ChartView = "candles" | "line" | "area";
type GoalDirection = "toward" | "away" | "mixed";

const TIMEFRAMES: Timeframe[] = ["1D", "1W", "1M", "3M", "1Y", "ALL"];
const UP = "#20b26c";
const DOWN = "#ef454a";
const GOLD = "#f7a600";
const GRID = "rgba(255,255,255,0.045)";
const MUTED = "#848e9c";

const STATE_COLORS = {
  mental: "#b388ff",
  physical: "#58b8ff",
  moral: "#f4c259",
  financial: "#34c98b",
} as const;

function asUnix(time: Time): number {
  return typeof time === "number" ? time : 0;
}

function goalDirection(events: ChartEvent[], towardIds: ReadonlySet<string>, awayIds: ReadonlySet<string>): GoalDirection | null {
  let toward = false;
  let away = false;
  for (const event of events) {
    if (!event.id) continue;
    if (towardIds.has(event.id)) toward = true;
    if (awayIds.has(event.id)) away = true;
  }
  if (toward && away) return "mixed";
  if (toward) return "toward";
  if (away) return "away";
  return null;
}

function candleIsUp(candle: LifeCandle) {
  if (candle.impactTotal !== 0) return candle.impactTotal > 0;
  return candle.close >= candle.open;
}

function indicatorAutoscale(visible: boolean) {
  return (baseImplementation: () => AutoscaleInfo | null) => (visible ? baseImplementation() : null);
}

function formatSigned(value: number, digits = 2) {
  const text = value.toFixed(digits);
  return value > 0 ? `+${text}` : text;
}

export default function LifeChart({
  data,
  visibleStates,
  weights,
  news,
  chartType = "candlestick",
  tokenName,
  timeframe = "ALL",
  onTimeframeChange,
  onDeleteEvent,
  onDeleteAllDayEvents,
  isDeletingMultiple = false,
  goalHighlights,
}: LifeChartProps) {
  const { language } = useLanguage();
  const [view, setView] = useState<ChartView>(chartType === "line" ? "line" : "candles");
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [rings, setRings] = useState<Array<{ key: string; x: number; y: number; direction: GoalDirection }>>([]);
  const [selectedNews, setSelectedNews] = useState<NewsEvent[]>([]);
  const [popupPosition, setPopupPosition] = useState({ x: 0, y: 0 });

  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const markersRef = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const indicatorSeriesRef = useRef<Record<keyof typeof STATE_COLORS, ISeriesApi<"Line"> | null>>({
    mental: null,
    physical: null,
    moral: null,
    financial: null,
  });
  const candlesRef = useRef<LifeCandle[]>([]);
  const newsByIdRef = useRef(new Map<string, NewsEvent>());
  const updateRingsRef = useRef<() => void>(() => {});
  const preserveRangeRef = useRef(false);

  const towardIds = useMemo(() => new Set(goalHighlights?.towardIds ?? []), [goalHighlights]);
  const awayIds = useMemo(() => new Set(goalHighlights?.awayIds ?? []), [goalHighlights]);

  const built = useMemo(() => {
    const points = data.map((point) => ({
      time: asUnix(point.time),
      mental: point.mental,
      physical: point.physical,
      moral: point.moral,
      financial: point.financial,
    }));
    const events: ChartEvent[] = news.map((event) => ({
      id: event.id,
      time: asUnix(event.time),
      type: event.type,
      text: event.text,
      impact: event.impact,
    }));
    return buildLifeCandles({
      points,
      events,
      timeframe,
      weights,
      now: Math.floor(Date.now() / 1000),
    });
  }, [data, news, timeframe, weights.financial, weights.mental, weights.moral, weights.physical]);

  const displayView: ChartView = built.emptyReason === "no-events" ? "line" : view;
  const activeCandle = useMemo(() => {
    if (hoverTime !== null) {
      return built.candles.find((candle) => candle.time === hoverTime) ?? null;
    }
    return built.candles[built.candles.length - 1] ?? null;
  }, [built.candles, hoverTime]);
  const previousCandle = useMemo(() => {
    if (!activeCandle) return undefined;
    const index = built.candles.findIndex((candle) => candle.time === activeCandle.time);
    return index > 0 ? built.candles[index - 1] : undefined;
  }, [activeCandle, built.candles]);
  const change = activeCandle ? candleChange(activeCandle, previousCandle) : { change: 0, changePercent: 0 };
  const changeUp = change.change >= 0;

  candlesRef.current = built.candles;
  newsByIdRef.current = new Map(news.filter((event) => event.id).map((event) => [event.id as string, event]));

  updateRingsRef.current = () => {
    const chart = chartRef.current;
    const series = mainSeriesRef.current;
    if (!chart || !series) {
      setRings([]);
      return;
    }

    const next: Array<{ key: string; x: number; y: number; direction: GoalDirection }> = [];
    for (const candle of candlesRef.current) {
      const direction = goalDirection(candle.events, towardIds, awayIds);
      if (!direction) continue;
      const x = chart.timeScale().timeToCoordinate(candle.time as UTCTimestamp);
      const y = series.priceToCoordinate(direction === "away" ? candle.low : candle.high);
      if (x === null || y === null) continue;
      next.push({ key: `${candle.time}-${direction}`, x, y, direction });
    }
    setRings(next);
  };

  const openEvents = (events: ChartEvent[], clientX: number, clientY: number) => {
    const popupEvents = events
      .map((event) => (event.id ? newsByIdRef.current.get(event.id) : undefined))
      .filter((event): event is NewsEvent => Boolean(event));
    const fallback = events.map((event) => ({
      id: event.id,
      time: event.time as Time,
      type: event.type,
      text: event.text,
      impact: event.impact,
    }));
    const visible = popupEvents.length > 0 ? popupEvents : fallback;
    if (visible.length === 0) return;
    setSelectedNews(visible);
    setPopupPosition({ x: clientX, y: clientY });
  };

  const fitChart = () => {
    try {
      chartRef.current?.timeScale().fitContent();
    } catch {
      // The chart can still be mounting.
    }
  };

  const goToLatest = () => {
    try {
      chartRef.current?.timeScale().scrollToRealTime();
    } catch {
      fitChart();
    }
  };

  const zoomChart = (direction: "in" | "out") => {
    const timeScale = chartRef.current?.timeScale();
    const visibleRange = timeScale?.getVisibleLogicalRange();
    if (!timeScale || !visibleRange) {
      fitChart();
      return;
    }

    const center = (visibleRange.from + visibleRange.to) / 2;
    const currentSpan = Math.max(visibleRange.to - visibleRange.from, 2);
    const nextSpan = currentSpan * (direction === "in" ? 0.72 : 1.4);
    const total = Math.max(candlesRef.current.length, 2);
    const clamped = Math.min(Math.max(nextSpan, 4), total + 8);
    try {
      timeScale.setVisibleLogicalRange({
        from: center - clamped / 2,
        to: center + clamped / 2,
      });
    } catch {
      fitChart();
    }
  };

  useEffect(() => {
    const container = chartContainerRef.current;
    if (!container) return;

    const chart = createChart(container, {
      width: container.clientWidth,
      height: container.clientHeight,
      autoSize: true,
      layout: {
        background: { type: ColorType.Solid, color: "#0b0e11" },
        textColor: MUTED,
        fontSize: 11,
        fontFamily: "'Inter', system-ui, sans-serif",
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: GRID },
        horzLines: { color: GRID },
      },
      crosshair: {
        mode: CrosshairMode.Magnet,
        vertLine: {
          color: "rgba(255,255,255,0.22)",
          width: 1,
          style: 3,
          labelBackgroundColor: "#1e2329",
        },
        horzLine: {
          color: "rgba(255,255,255,0.16)",
          width: 1,
          style: 3,
          labelBackgroundColor: "#1e2329",
        },
      },
      timeScale: {
        borderColor: "rgba(255,255,255,0.08)",
        timeVisible: timeframe === "1D" || timeframe === "1W",
        secondsVisible: false,
        rightOffset: 4,
        barSpacing: 12,
        minBarSpacing: 4,
        maxBarSpacing: 22,
        shiftVisibleRangeOnNewBar: true,
      },
      rightPriceScale: {
        borderColor: "rgba(255,255,255,0.08)",
        scaleMargins: { top: 0.08, bottom: 0.26 },
      },
      localization: {
        timeFormatter: (timestamp: number) => formatPeriodLabel(timestamp, timeframe, language),
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        axisPressedMouseMove: true,
        mouseWheel: true,
        pinch: true,
      },
    });

    chartRef.current = chart;
    const priceFormat = { type: "price" as const, precision: 2, minMove: 0.01 };

    if (displayView === "candles") {
      mainSeriesRef.current = chart.addSeries(CandlestickSeries, {
        upColor: UP,
        downColor: DOWN,
        borderUpColor: UP,
        borderDownColor: DOWN,
        wickUpColor: UP,
        wickDownColor: DOWN,
        priceLineVisible: true,
        lastValueVisible: true,
        priceLineColor: UP,
        priceFormat,
      });
    } else if (displayView === "area") {
      mainSeriesRef.current = chart.addSeries(AreaSeries, {
        lineColor: GOLD,
        topColor: "rgba(247,166,0,0.32)",
        bottomColor: "rgba(247,166,0,0.02)",
        lineWidth: 2,
        priceLineVisible: true,
        lastValueVisible: true,
        priceLineColor: GOLD,
        priceFormat,
      });
    } else {
      mainSeriesRef.current = chart.addSeries(LineSeries, {
        color: GOLD,
        lineWidth: 2,
        priceLineVisible: true,
        lastValueVisible: true,
        priceLineColor: GOLD,
        crosshairMarkerVisible: true,
        crosshairMarkerRadius: 4,
        priceFormat,
      });
    }

    mainSeriesRef.current.priceScale().applyOptions({
      scaleMargins: { top: 0.08, bottom: 0.26 },
    });
    volumeSeriesRef.current = chart.addSeries(HistogramSeries, {
      priceFormat: { type: "volume" },
      priceScaleId: "volume",
      lastValueVisible: false,
      priceLineVisible: false,
      base: 0,
    });
    chart.priceScale("volume").applyOptions({
      scaleMargins: { top: 0.78, bottom: 0 },
      visible: false,
      borderVisible: false,
    });
    markersRef.current = createSeriesMarkers(mainSeriesRef.current, []);

    (Object.keys(STATE_COLORS) as Array<keyof typeof STATE_COLORS>).forEach((key) => {
      indicatorSeriesRef.current[key] = chart.addSeries(LineSeries, {
        color: STATE_COLORS[key],
        lineWidth: 2,
        visible: visibleStates[key],
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        autoscaleInfoProvider: indicatorAutoscale(visibleStates[key]),
      });
    });

    const onRange = () => updateRingsRef.current();
    chart.timeScale().subscribeVisibleLogicalRangeChange(onRange);
    chart.subscribeCrosshairMove((param) => {
      if (!param.time || !param.point) {
        setHoverTime(null);
        return;
      }
      const time = asUnix(param.time as Time);
      setHoverTime(candlesRef.current.some((candle) => candle.time === time) ? time : null);
    });
    chart.subscribeClick((param) => {
      if (!param.time || !param.point || !chartContainerRef.current) return;
      const time = asUnix(param.time as Time);
      const candle = candlesRef.current.find((item) => item.time === time);
      if (!candle || candle.events.length === 0) return;
      const rect = chartContainerRef.current.getBoundingClientRect();
      openEvents(candle.events, rect.left + param.point.x, rect.top + param.point.y);
    });

    preserveRangeRef.current = false;

    return () => {
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange);
      chart.remove();
      chartRef.current = null;
      mainSeriesRef.current = null;
      volumeSeriesRef.current = null;
      markersRef.current = null;
    };
  }, [displayView, language, timeframe]);

  useEffect(() => {
    const chart = chartRef.current;
    const mainSeries = mainSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    if (!chart || !mainSeries || !volumeSeries) return;

    const logicalRange = preserveRangeRef.current ? chart.timeScale().getVisibleLogicalRange() : null;
    const atEnd = logicalRange ? logicalRange.to >= candlesRef.current.length - 2 : true;
    const candles = built.candles;

    if (displayView === "candles") {
      mainSeries.setData(candles.map((candle) => ({
        time: candle.time as UTCTimestamp,
        open: candle.open,
        high: candle.high,
        low: candle.low,
        close: candle.close,
      })));
    } else {
      mainSeries.setData(candles.map((candle) => ({
        time: candle.time as UTCTimestamp,
        value: candle.close,
      })));
    }

    volumeSeries.setData(candles.filter((candle) => candle.volume > 0).map((candle) => ({
      time: candle.time as UTCTimestamp,
      value: candle.volume,
      color: candleIsUp(candle) ? "rgba(32,178,108,0.5)" : "rgba(239,69,74,0.5)",
    })));

    (Object.keys(STATE_COLORS) as Array<keyof typeof STATE_COLORS>).forEach((key) => {
      indicatorSeriesRef.current[key]?.setData(candles.map((candle) => ({
        time: candle.time as UTCTimestamp,
        value: candle[key],
      })));
    });

    const last = candles[candles.length - 1];
    if (last && displayView === "candles") {
      const up = last.close >= last.open;
      mainSeries.applyOptions({
        priceLineColor: up ? UP : DOWN,
        upColor: UP,
        downColor: DOWN,
      });
    }

    const markers: SeriesMarker<Time>[] = candles
      .filter((candle) => candle.events.length > 0)
      .map((candle) => {
        const direction = goalDirection(candle.events, towardIds, awayIds);
        const up = candleIsUp(candle);
        const color = direction === "mixed" ? GOLD : direction === "away" ? DOWN : up ? UP : DOWN;
        return {
          time: candle.time as UTCTimestamp,
          position: up ? "aboveBar" : "belowBar",
          color,
          shape: up ? "arrowUp" : "arrowDown",
          text: direction === "toward" ? "к цели" : direction === "away" ? "от цели" : direction === "mixed" ? "±" : "",
        };
      });
    markersRef.current?.setMarkers(markers);

    const sparseBars = timeframe === "1D" ? 16 : timeframe === "1W" ? 18 : 0;
    if (built.emptyReason === "no-events") {
      mainSeries.priceScale().applyOptions({ autoScale: false });
      mainSeries.priceScale().setVisibleRange({ from: -20, to: 20 });
      chart.timeScale().fitContent();
    } else if (!preserveRangeRef.current || !logicalRange) {
      mainSeries.priceScale().applyOptions({ autoScale: true });
      if (sparseBars > 0 && candles.length < sparseBars) {
        chart.timeScale().setVisibleLogicalRange({
          from: candles.length - sparseBars,
          to: candles.length + 3,
        });
      } else {
        chart.timeScale().fitContent();
      }
    } else if (atEnd) {
      chart.timeScale().scrollToRealTime();
    } else {
      chart.timeScale().setVisibleLogicalRange(logicalRange);
    }

    preserveRangeRef.current = true;
    requestAnimationFrame(() => updateRingsRef.current());
  }, [awayIds, built, displayView, timeframe, towardIds]);

  useEffect(() => {
    (Object.keys(STATE_COLORS) as Array<keyof typeof STATE_COLORS>).forEach((key) => {
      indicatorSeriesRef.current[key]?.applyOptions({
        visible: visibleStates[key],
        autoscaleInfoProvider: indicatorAutoscale(visibleStates[key]),
      });
    });
  }, [visibleStates]);

  const copy = language === "ru"
    ? {
        candles: "Свечи",
        line: "Линия",
        area: "Область",
        latest: "К последней",
        fit: "Весь график",
        zoomIn: "Приблизить",
        zoomOut: "Отдалить",
        open: "О",
        high: "М",
        low: "Мин",
        close: "З",
        events: "События",
        emptyRange: "Нет событий за этот период",
        flat: "Нет событий — линия на нуле",
        toward: "Зелёная обводка — ближе к цели",
        away: "Красная обводка — дальше от цели",
      }
    : {
        candles: "Candles",
        line: "Line",
        area: "Area",
        latest: "Latest",
        fit: "Fit",
        zoomIn: "Zoom in",
        zoomOut: "Zoom out",
        open: "O",
        high: "H",
        low: "L",
        close: "C",
        events: "Events",
        emptyRange: "No events in this range",
        flat: "No events — flat at zero",
        toward: "Green ring — closer to the goal",
        away: "Red ring — further from the goal",
      };

  const viewOptions: Array<{ id: ChartView; label: string }> = [
    { id: "candles", label: copy.candles },
    { id: "line", label: copy.line },
    { id: "area", label: copy.area },
  ];
  const hasGoalHighlights = towardIds.size > 0 || awayIds.size > 0;
  const hoveredEvents = hoverTime !== null ? activeCandle?.events ?? [] : [];

  return (
    <div className="flex h-[68vh] min-h-[460px] flex-col overflow-hidden rounded-sm border border-white/10 bg-[#0b0e11] shadow-[0_18px_70px_rgba(0,0,0,0.45)] sm:h-[62vh] lg:h-full lg:min-h-0" data-testid="life-chart">
      <div className="flex shrink-0 flex-col gap-1 border-b border-white/10 bg-[#0b0e11] px-2 py-1.5 sm:flex-row sm:items-center sm:justify-between sm:px-3">
        <div className="min-w-0 overflow-x-auto">
          <div className="flex w-max items-center gap-1 text-[12px] font-semibold text-[#848e9c]">
            {TIMEFRAMES.map((option) => {
              const active = timeframe === option;
              return (
                <button
                  key={option}
                  type="button"
                  className={`h-7 shrink-0 rounded px-2 transition hover:text-white ${active ? "bg-white/[0.08] text-white shadow-[inset_0_-2px_0_#f7a600]" : ""}`}
                  onClick={() => onTimeframeChange?.(option)}
                  data-testid={`button-chart-timeframe-${option.toLowerCase()}`}
                >
                  {timeframeButtonLabel(option, language)}
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {viewOptions.map((option) => (
            <button
              key={option.id}
              type="button"
              className={`h-7 rounded px-2 text-[11px] font-semibold ${view === option.id ? "bg-[#f7a600]/15 text-[#f7a600]" : "text-[#848e9c] hover:text-white"}`}
              onClick={() => {
                preserveRangeRef.current = false;
                setView(option.id);
              }}
              data-testid={`button-chart-view-${option.id}`}
            >
              {option.label}
            </button>
          ))}
          <button type="button" className="flex h-7 w-7 items-center justify-center rounded border border-white/10 text-[#d8dee9] hover:border-[#f7a600]/70" onClick={() => zoomChart("out")} title={copy.zoomOut} data-testid="button-chart-zoom-out">
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button type="button" className="flex h-7 w-7 items-center justify-center rounded border border-white/10 text-[#d8dee9] hover:border-[#f7a600]/70" onClick={() => zoomChart("in")} title={copy.zoomIn} data-testid="button-chart-zoom-in">
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button type="button" className="flex h-7 w-7 items-center justify-center rounded border border-white/10 text-[#d8dee9] hover:border-[#f7a600]/70" onClick={fitChart} title={copy.fit}>
            <Expand className="h-3.5 w-3.5" />
          </button>
          <button type="button" className="h-7 rounded border border-white/10 px-2 text-[11px] font-semibold text-[#d8dee9] hover:border-[#f7a600]/70" onClick={goToLatest} data-testid="button-chart-latest">
            {copy.latest}
          </button>
        </div>
      </div>

      <div className="relative min-h-0 flex-1 bg-[#0b0e11]">
        <div
          ref={chartContainerRef}
          className="absolute inset-0"
          style={{ touchAction: "none" }}
          data-testid="chart-container"
        />
        <div className="pointer-events-none absolute bottom-7 right-0 z-20 h-[24%] w-16 bg-[#0b0e11]" aria-hidden />

        <div className="pointer-events-none absolute left-2 right-16 top-2 z-20 sm:left-3 sm:right-24" data-testid="chart-ohlc">
          <div className="font-mono text-[11px] leading-5 text-[#848e9c] sm:text-xs">
            <span className="mr-2 font-sans text-[13px] font-semibold text-white">{tokenName}</span>
            <span className="mr-2 text-[#aeb4bf]">{timeframeButtonLabel(timeframe, language)}</span>
            <span>{copy.open}</span> <span className="text-[#eaecef]">{(activeCandle?.open ?? 0).toFixed(2)}</span>
            <span className="ml-2">{copy.high}</span> <span className="text-[#20b26c]">{(activeCandle?.high ?? 0).toFixed(2)}</span>
            <span className="ml-2">{copy.low}</span> <span className="text-[#ef454a]">{(activeCandle?.low ?? 0).toFixed(2)}</span>
            <span className="ml-2">{copy.close}</span>{" "}
            <span className={changeUp ? "text-[#20b26c]" : "text-[#ef454a]"}>{(activeCandle?.close ?? 0).toFixed(2)}</span>
            <span className={`ml-2 ${changeUp ? "text-[#20b26c]" : "text-[#ef454a]"}`}>
              {formatSigned(change.change)} ({formatSigned(change.changePercent)}%)
            </span>
          </div>
          {hoveredEvents.length > 0 ? (
            <div className="mt-1 max-w-md rounded border border-white/10 bg-[#12161c]/95 px-2 py-1.5 text-[11px] text-[#eaecef] shadow-lg" data-testid="chart-event-legend">
              <div className="mb-1 text-[#848e9c]">{copy.events}: {hoveredEvents.length}</div>
              {hoveredEvents.slice(0, 4).map((event, index) => (
                <div key={`${event.id ?? event.text}-${index}`} className="truncate">
                  <span className={event.type === "positive" ? "text-[#20b26c]" : "text-[#ef454a]"}>{event.type === "positive" ? "↑" : "↓"}</span>{" "}
                  {event.text}
                </div>
              ))}
              {hoveredEvents.length > 4 ? <div className="text-[#848e9c]">+{hoveredEvents.length - 4}</div> : null}
            </div>
          ) : null}
          {built.emptyReason === "no-events" ? <div className="mt-1 text-[11px] text-[#848e9c]">{copy.flat}</div> : null}
        </div>

        {activeCandle && activeCandle.volume > 0 ? (
          <div className="pointer-events-none absolute bottom-[19%] left-3 z-20 font-mono text-[11px] text-[#848e9c]" data-testid="chart-volume">
            {copy.events} <span className={candleIsUp(activeCandle) ? "text-[#20b26c]" : "text-[#ef454a]"}>{activeCandle.volume}</span>
          </div>
        ) : null}

        <div className="pointer-events-none absolute inset-0 z-10">
          {rings.map((ring) => (
            <div
              key={ring.key}
              className="absolute h-4 w-4 rounded-full border-2"
              style={{
                left: ring.x,
                top: ring.y,
                transform: "translate(-50%, -50%)",
                borderColor: ring.direction === "toward" ? UP : ring.direction === "away" ? DOWN : GOLD,
                boxShadow: ring.direction === "toward"
                  ? "0 0 12px rgba(32,178,108,0.85)"
                  : ring.direction === "away"
                    ? "0 0 12px rgba(239,69,74,0.85)"
                    : "0 0 12px rgba(247,166,0,0.75)",
              }}
              data-goal-direction={ring.direction}
            />
          ))}
        </div>

        {hasGoalHighlights ? (
          <div className="pointer-events-none absolute bottom-7 right-3 z-20 hidden max-w-xs rounded border border-white/10 bg-black/75 px-2 py-1 text-[10px] sm:block" data-testid="chart-ai-legend">
            <div className="text-[#20b26c]">{copy.toward}</div>
            <div className="text-[#ef454a]">{copy.away}</div>
          </div>
        ) : null}

        {built.emptyReason === "outside-range" ? (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center px-6 text-center text-sm text-[#848e9c]" data-testid="chart-empty-range">
            {copy.emptyRange}
          </div>
        ) : null}
      </div>

      {selectedNews.length > 0 ? (
        <NewsPopup
          events={selectedNews}
          onClose={() => setSelectedNews([])}
          onDelete={(eventId) => {
            onDeleteEvent?.(eventId);
            setSelectedNews([]);
          }}
          onDeleteAll={onDeleteAllDayEvents ? () => {
            const eventIds = selectedNews.map((event) => event.id).filter((id): id is string => Boolean(id));
            onDeleteAllDayEvents(eventIds, () => setSelectedNews([]));
          } : undefined}
          isDeleting={isDeletingMultiple}
          position={popupPosition}
        />
      ) : null}
    </div>
  );
}
