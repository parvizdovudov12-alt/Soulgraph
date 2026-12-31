import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AreaSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  TrackingModeExitMode,
  createChart,
  createTextWatermark,
  type IChartApi,
  type ISeriesApi,
  type AutoscaleInfo,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { Expand, Minus, Plus, Shrink, ArrowRightToLine, HelpCircle } from "lucide-react";
import NewsPopup from "./NewsPopup";
import { formatPeriodLabel, type Timeframe } from "@/lib/dateUtils";
import { useLanguage } from "@/lib/i18n";
import { useUiMode } from "@/lib/uiMode";
import { buildLifeCandles, candleChange, type ChartEvent, type LifeCandle } from "@shared/chartCandles";
import { bollingerSeries, emaSeries, kdjSeries, lastNumber, macdSeries, parabolicSar, smaSeries } from "@shared/chartIndicators";
import { formatAxisLabel, timeframeButtonLabel, timeframeButtonTitle } from "@shared/chartTime";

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
  goalDirection?: "toward" | "away" | "neutral" | null;
  goalScore?: number | null;
  goalAdvice?: string | null;
  goalEvaluatedFor?: string | null;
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
  presentation?: "classic" | "bybit";
  children?: ReactNode;
  onFullscreen?: () => void;
  chartFocused?: boolean;
}

type ChartView = "candles" | "line" | "area";
type GoalDirection = "toward" | "away" | "mixed";
type OverlayKey = "ma" | "ema" | "boll" | "sar";
type BottomStudy = "mavol" | "macd" | "kdj";

const MA_COLORS = { ma7: "#f0b90b", ma14: "#b388ff", ma28: "#5b8def" } as const;

const TIMEFRAMES: Timeframe[] = ["1m", "1D", "1W", "1M", "1Y"];
const BAR_MIN = 3;
const LONG_PRESS_MS = 450;
const LONG_PRESS_TOLERANCE = 9;

function axisLabelChars(timeframe: Timeframe): number {
  switch (timeframe) {
    case "1m":
      return 10;
    case "1M":
    case "3M":
      return 9;
    case "1Y":
      return 4;
    default:
      return 6;
  }
}

function axisLabelWidth(timeframe: Timeframe): number {
  return Math.ceil((((11 + 4) * 5) / 8) * axisLabelChars(timeframe));
}

function timeframeTestId(option: Timeframe) {
  return option === "1m" ? "1min" : option.toLowerCase();
}
const UP = "#20B26C";
const DOWN = "#EF454A";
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

function studyLine(candles: LifeCandle[], values: Array<number | null>) {
  const points: { time: UTCTimestamp; value: number }[] = [];
  candles.forEach((candle, index) => {
    const value = values[index];
    if (value == null || !Number.isFinite(value)) return;
    points.push({ time: candle.time as UTCTimestamp, value });
  });
  return points;
}

function formatSigned(value: number, digits = 2) {
  const text = value.toFixed(digits);
  return value > 0 ? `+${text}` : text;
}

function nearestCandleTime(time: Time, candles: LifeCandle[]): number {
  const unix = asUnix(time);
  if (candles.length === 0) return unix;
  let nearest = candles[0].time;
  let best = Math.abs(nearest - unix);
  for (const candle of candles) {
    const delta = Math.abs(candle.time - unix);
    if (delta < best) {
      nearest = candle.time;
      best = delta;
    }
  }
  return nearest;
}

function showCandlesProportionally(chart: IChartApi, _count: number, _width: number, timeframe: Timeframe) {
  const spacing = Math.min(150, Math.max(BAR_MIN, axisLabelWidth(timeframe)));
  chart.timeScale().applyOptions({
    barSpacing: spacing,
    minBarSpacing: BAR_MIN,
    maxBarSpacing: 150,
    rightOffset: 0.8,
    tickMarkMaxCharacterLength: axisLabelChars(timeframe),
  });
  try {
    chart.timeScale().scrollToPosition(0.8, false);
  } catch {
    chart.timeScale().fitContent();
  }
}

function fitEntireChart(chart: IChartApi, count: number) {
  if (count === 0) return;
  const timeScale = chart.timeScale();
  const width = Math.max(1, timeScale.width());
  timeScale.applyOptions({
    minBarSpacing: Math.min(BAR_MIN, width / (count + Math.max(2, count * 0.06))),
    maxBarSpacing: width,
    rightOffset: 0,
  });
  timeScale.fitContent();
  // Keep the full width of the first and last candles inside the chart.
  const padding = Math.max(0.5, count * 0.03);
  timeScale.setVisibleLogicalRange({ from: -padding, to: count - 1 + padding });
}

export default function LifeChart({
  data,
  visibleStates,
  weights,
  news,
  chartType = "candlestick",
  tokenName,
  timeframe = "1D",
  onTimeframeChange,
  onDeleteEvent,
  onDeleteAllDayEvents,
  isDeletingMultiple = false,
  goalHighlights,
  presentation = "classic",
  children,
  onFullscreen,
  chartFocused = false,
}: LifeChartProps) {
  const { language } = useLanguage();
  const { isLite } = useUiMode();
  const simplified = isLite;
  const [view, setView] = useState<ChartView>(chartType === "line" ? "line" : "candles");
  const [overlays, setOverlays] = useState<Record<OverlayKey, boolean>>({ ma: true, ema: false, boll: false, sar: false });
  const [bottomStudy, setBottomStudy] = useState<BottomStudy>("mavol");
  const [showStudyHelp, setShowStudyHelp] = useState(false);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [rings, setRings] = useState<Array<{ key: string; x: number; y: number; direction: GoalDirection }>>([]);
  const [extremes, setExtremes] = useState<{ high: { x: number; y: number; value: number }; low: { x: number; y: number; value: number } } | null>(null);
  const [selectedNews, setSelectedNews] = useState<NewsEvent[]>([]);
  const [popupPosition, setPopupPosition] = useState({ x: 0, y: 0 });

  const chartContainerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const mainSeriesRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<"Histogram"> | null>(null);
  const studySeriesRef = useRef<Record<string, ISeriesApi<"Line"> | null>>({});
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
  const previousFocusRef = useRef(false);
  const normalViewRef = useRef<{
    chart: IChartApi;
    timeframe: Timeframe;
    range: { from: number; to: number } | null;
    minBarSpacing: number;
    maxBarSpacing: number;
    rightOffset: number;
  } | null>(null);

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

  const displayView: ChartView = built.emptyReason === "no-events" ? "line" : simplified ? "candles" : view;
  const priceScaleMargins = simplified ? { top: 0.08, bottom: 0.08 } : { top: 0.08, bottom: 0.26 };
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
      setExtremes(null);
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
    const priced = candlesRef.current.filter((candle) => Number.isFinite(candle.high) && Number.isFinite(candle.low));
    if (priced.length === 0) {
      setExtremes(null);
      return;
    }
    let highCandle = priced[0];
    let lowCandle = priced[0];
    for (const candle of priced) {
      if (candle.high > highCandle.high) highCandle = candle;
      if (candle.low < lowCandle.low) lowCandle = candle;
    }
    const highX = chart.timeScale().timeToCoordinate(highCandle.time as UTCTimestamp);
    const highY = series.priceToCoordinate(highCandle.high);
    const lowX = chart.timeScale().timeToCoordinate(lowCandle.time as UTCTimestamp);
    const lowY = series.priceToCoordinate(lowCandle.low);
    if (highX === null || highY === null || lowX === null || lowY === null) {
      setExtremes(null);
      return;
    }
    setExtremes({
      high: { x: highX, y: highY, value: highCandle.high },
      low: { x: lowX, y: lowY, value: lowCandle.low },
    });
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

  const clearOnlyEventsRef = useRef(() => setSelectedNews([]));

  const openChartEventsRef = useRef(openEvents);
  openChartEventsRef.current = openEvents;
  const clearChartEventsRef = useRef(() => {});
  clearChartEventsRef.current = () => {
    setSelectedNews([]);
    setHoverTime(null);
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
        background: { type: ColorType.Solid, color: "#000000" },
        textColor: MUTED,
        fontSize: 11,
        fontFamily: "'Inter', system-ui, sans-serif",
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: "rgba(255,255,255,0.04)" },
        horzLines: { color: "rgba(255,255,255,0.04)" },
      },
      crosshair: {
        mode: CrosshairMode.Hidden,
        vertLine: {
          color: "rgba(132,142,156,0.65)",
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: "#1e2329",
          labelVisible: false,
        },
        horzLine: {
          color: "rgba(132,142,156,0.65)",
          width: 1,
          style: LineStyle.Dashed,
          labelBackgroundColor: "#1e2329",
          labelVisible: false,
        },
      },
      timeScale: {
        borderColor: "rgba(255,255,255,0.06)",
        timeVisible: timeframe === "1m",
        secondsVisible: false,
        tickMarkFormatter: (time: Time) => formatAxisLabel(nearestCandleTime(time, candlesRef.current), timeframe, language),
        rightOffset: 1,
        barSpacing: axisLabelWidth(timeframe),
        minBarSpacing: BAR_MIN,
        maxBarSpacing: axisLabelWidth(timeframe),
        tickMarkMaxCharacterLength: axisLabelChars(timeframe),
        shiftVisibleRangeOnNewBar: true,
      },
      rightPriceScale: {
        borderColor: "rgba(255,255,255,0.08)",
        scaleMargins: priceScaleMargins,
      },
      localization: {
        locale: language === "ru" ? "ru-RU" : "en-US",
        timeFormatter: (time: Time) => formatPeriodLabel(nearestCandleTime(time, candlesRef.current), timeframe, language),
      },
      trackingMode: {
        exitMode: TrackingModeExitMode.OnTouchEnd,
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
        borderVisible: false,
        wickVisible: true,
        wickUpColor: UP,
        wickDownColor: DOWN,
        priceLineVisible: true,
        lastValueVisible: true,
        priceLineWidth: 1,
        priceLineColor: UP,
        priceLineStyle: LineStyle.Dashed,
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
        priceLineStyle: LineStyle.Dashed,
        priceFormat,
      });
    } else {
      mainSeriesRef.current = chart.addSeries(LineSeries, {
        color: GOLD,
        lineWidth: 2,
        priceLineVisible: true,
        lastValueVisible: true,
        priceLineColor: GOLD,
        priceLineStyle: LineStyle.Dashed,
        crosshairMarkerVisible: true,
        crosshairMarkerRadius: 4,
        priceFormat,
      });
    }

    mainSeriesRef.current.priceScale().applyOptions({
      scaleMargins: priceScaleMargins,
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
    const addStudy = (id: string, color: string, scale: "right" | "volume", style: LineStyle = LineStyle.Solid) => {
      studySeriesRef.current[id] = chart.addSeries(LineSeries, {
        color,
        lineWidth: 1,
        lineStyle: style,
        priceScaleId: scale === "volume" ? "volume" : undefined,
        priceLineVisible: false,
        lastValueVisible: false,
        crosshairMarkerVisible: false,
        visible: false,
      });
    };
    addStudy("ma7", MA_COLORS.ma7, "right");
    addStudy("ma14", MA_COLORS.ma14, "right");
    addStudy("ma28", MA_COLORS.ma28, "right");
    addStudy("ema", "#ff9f0a", "right");
    addStudy("bollMid", "#d1d4dc", "right");
    addStudy("bollUp", "#848e9c", "right", LineStyle.Dashed);
    addStudy("bollDown", "#848e9c", "right", LineStyle.Dashed);
    addStudy("sar", "#f7f7f7", "right", LineStyle.Dotted);
    addStudy("vol5", "#f0b90b", "volume");
    addStudy("vol10", "#b388ff", "volume");
    addStudy("macd", "#5b8def", "volume");
    addStudy("signal", "#f0b90b", "volume");
    addStudy("k", "#f0b90b", "volume");
    addStudy("d", "#b388ff", "volume");
    if (chart.panes()[0]) {
      createTextWatermark(chart.panes()[0], {
        horzAlign: "center",
        vertAlign: "center",
        lines: [{ text: "SOULGRAPH", color: "rgba(255,255,255,0.055)", fontSize: 34, fontStyle: "bold" }],
      });
    }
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
    let gesture: {
      pointerId: number;
      pointerType: string;
      startX: number;
      startY: number;
      timer: number | null;
      active: boolean;
      cancelled: boolean;
      selectedTime: number | null;
    } | null = null;
    let suppressClick = false;

    const clearTimer = () => {
      if (gesture?.timer != null) {
        window.clearTimeout(gesture.timer);
        gesture.timer = null;
      }
    };

    const selectAt = (clientX: number, clientY: number, clamp: boolean) => {
      if (!gesture) return;
      const rect = container.getBoundingClientRect();
      const pane = chart.paneSize(0);
      let x = clientX - rect.left;
      const y = clientY - rect.top;
      if (!clamp && (x < 0 || y < 0 || x > pane.width || y > pane.height)) return;
      x = Math.max(0, Math.min(x, pane.width));
      const logical = chart.timeScale().coordinateToLogical(x);
      if (logical === null) return;
      const candles = candlesRef.current;
      const index = Math.round(logical);
      const candle = candles[clamp ? Math.max(0, Math.min(index, candles.length - 1)) : index];
      if (!candle) return;
      const series = mainSeriesRef.current;
      if (series) chart.setCrosshairPosition(candle.close, candle.time as UTCTimestamp, series);
      setHoverTime(candle.time);
      if (gesture.selectedTime !== candle.time) {
        gesture.selectedTime = candle.time;
        if (candle.events.length > 0) {
          openChartEventsRef.current(candle.events, clientX, clientY);
        } else {
          clearOnlyEventsRef.current();
        }
      }
    };

    const finishGesture = () => {
      clearTimer();
      if (gesture?.active) {
        chart.clearCrosshairPosition();
        clearChartEventsRef.current();
        chart.applyOptions({
          crosshair: { mode: CrosshairMode.Hidden },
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
        suppressClick = true;
        if (container.hasPointerCapture(gesture.pointerId)) {
          container.releasePointerCapture(gesture.pointerId);
        }
      }
      gesture = null;
    };

    const cancelGesture = () => {
      if (!gesture) return;
      clearTimer();
      if (!gesture.active) gesture.cancelled = true;
    };

    const onPointerDown = (event: PointerEvent) => {
      suppressClick = false;
      // Recover if the previous gesture ended outside the page.
      if (gesture && event.isPrimary) finishGesture();
      if (gesture) {
        if (gesture.pointerId !== event.pointerId) {
          finishGesture();
          gesture = {
            pointerId: event.pointerId,
            pointerType: event.pointerType,
            startX: event.clientX,
            startY: event.clientY,
            timer: null,
            active: false,
            cancelled: true,
            selectedTime: null,
          };
        }
        return;
      }
      if (!container.contains(event.target as Node)) return;
      if (!event.isPrimary || event.button !== 0) return;
      gesture = {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        startX: event.clientX,
        startY: event.clientY,
        timer: null,
        active: false,
        cancelled: false,
        selectedTime: null,
      };
      gesture.timer = window.setTimeout(() => {
        if (!gesture || gesture.cancelled) return;
        gesture.timer = null;
        const rect = container.getBoundingClientRect();
        const pane = chart.paneSize(0);
        const x = gesture.startX - rect.left;
        const y = gesture.startY - rect.top;
        if (x < 0 || y < 0 || x > pane.width || y > pane.height) {
          gesture.cancelled = true;
          return;
        }
        gesture.active = true;
        chart.applyOptions({
          crosshair: { mode: CrosshairMode.Magnet },
          handleScroll: {
            mouseWheel: true,
            pressedMouseMove: false,
            horzTouchDrag: false,
            vertTouchDrag: false,
          },
          handleScale: {
            axisPressedMouseMove: false,
            mouseWheel: true,
            pinch: false,
          },
        });
        try {
          container.setPointerCapture(gesture.pointerId);
        } catch {
          // The pointer may already have been released.
        }
        selectAt(gesture.startX, gesture.startY, false);
      }, LONG_PRESS_MS);
    };

    const movedTooFar = (event: PointerEvent) =>
      gesture !== null &&
      Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) > LONG_PRESS_TOLERANCE;

    const onPointerMove = (event: PointerEvent) => {
      if (!gesture || gesture.pointerId !== event.pointerId || gesture.cancelled) return;
      if (gesture.active) {
        selectAt(event.clientX, event.clientY, true);
      } else if (movedTooFar(event)) {
        cancelGesture();
      }
    };

    const onPointerUp = (event: PointerEvent) => {
      if (!gesture) return;
      if (gesture.pointerId === event.pointerId) {
        if (gesture.active) selectAt(event.clientX, event.clientY, true);
        finishGesture();
      } else if (gesture.cancelled && event.isPrimary) {
        finishGesture();
      }
    };

    const onPointerCancel = (event: PointerEvent) => {
      if (!gesture) return;
      if (gesture.pointerId === event.pointerId || gesture.cancelled) finishGesture();
    };

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length > 1 && gesture) {
        finishGesture();
      }
    };

    const onTouchCancel = () => {
      finishGesture();
    };

    const onTouchMove = (event: TouchEvent) => {
      if (!gesture) return;
      if (gesture.active) {
        if (event.cancelable) event.preventDefault();
        event.stopPropagation();
        return;
      }
      const touch = event.touches[0];
      if (
        touch &&
        Math.hypot(touch.clientX - gesture.startX, touch.clientY - gesture.startY) > LONG_PRESS_TOLERANCE
      ) {
        cancelGesture();
      }
    };

    const preventChartDrag = (event: MouseEvent) => {
      if (gesture?.active && gesture.pointerType === "mouse") {
        event.stopPropagation();
      }
    };

    const onContextMenu = (event: Event) => {
      event.preventDefault();
    };

    const onClickCapture = (event: MouseEvent) => {
      if (!suppressClick) return;
      suppressClick = false;
      const target = event.target as Element | null;
      if (target?.closest('[data-testid="chart-container"], [data-testid="popup-news"]')) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    const onWheel = () => cancelGesture();
    const onBlur = () => finishGesture();

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerUp, true);
    window.addEventListener("pointercancel", onPointerCancel, true);
    window.addEventListener("click", onClickCapture, true);
    window.addEventListener("blur", onBlur);
    container.addEventListener("touchstart", onTouchStart, { passive: true, capture: true });
    container.addEventListener("touchmove", onTouchMove, { passive: false });
    container.addEventListener("touchcancel", onTouchCancel);
    container.addEventListener("mousemove", preventChartDrag, true);
    container.addEventListener("contextmenu", onContextMenu);
    container.addEventListener("wheel", onWheel, { passive: true });

    const cleanupGestures = () => {
      finishGesture();
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerup", onPointerUp, true);
      window.removeEventListener("pointercancel", onPointerCancel, true);
      window.removeEventListener("click", onClickCapture, true);
      window.removeEventListener("blur", onBlur);
      container.removeEventListener("touchstart", onTouchStart, true);
      container.removeEventListener("touchmove", onTouchMove);
      container.removeEventListener("touchcancel", onTouchCancel);
      container.removeEventListener("mousemove", preventChartDrag, true);
      container.removeEventListener("contextmenu", onContextMenu);
      container.removeEventListener("wheel", onWheel);
    };

    preserveRangeRef.current = false;

    return () => {
      cleanupGestures();
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRange);
      chart.remove();
      chartRef.current = null;
      mainSeriesRef.current = null;
      volumeSeriesRef.current = null;
      studySeriesRef.current = {};
    };
  }, [displayView, language, simplified, timeframe]);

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

    const closes = candles.map((candle) => candle.close);
    const highs = candles.map((candle) => candle.high);
    const lows = candles.map((candle) => candle.low);
    const volumes = candles.map((candle) => candle.volume);
    const ma7 = smaSeries(closes, 7);
    const ma14 = smaSeries(closes, 14);
    const ma28 = smaSeries(closes, 28);
    const ema = emaSeries(closes, 7);
    const bands = bollingerSeries(closes, 20, 2);
    const sar = parabolicSar(highs, lows);
    const vol5 = smaSeries(volumes, 5);
    const vol10 = smaSeries(volumes, 10);
    const macd = macdSeries(closes);
    const kdj = kdjSeries(highs, lows, closes);
    const show = (id: string, visible: boolean, values: Array<number | null>) => {
      const series = studySeriesRef.current[id];
      if (!series) return;
      series.applyOptions({ visible });
      series.setData(visible ? studyLine(candles, values) : []);
    };
    show("ma7", !simplified && overlays.ma, ma7);
    show("ma14", !simplified && overlays.ma, ma14);
    show("ma28", !simplified && overlays.ma, ma28);
    show("ema", !simplified && overlays.ema, ema);
    show("bollMid", !simplified && overlays.boll, bands.middle);
    show("bollUp", !simplified && overlays.boll, bands.upper);
    show("bollDown", !simplified && overlays.boll, bands.lower);
    show("sar", !simplified && overlays.sar, sar);
    show("vol5", !simplified && bottomStudy === "mavol", vol5);
    show("vol10", !simplified && bottomStudy === "mavol", vol10);
    show("macd", !simplified && bottomStudy === "macd", macd.macd);
    show("signal", !simplified && bottomStudy === "macd", macd.signal);
    show("k", !simplified && bottomStudy === "kdj", kdj.k);
    show("d", !simplified && bottomStudy === "kdj", kdj.d);
    if (simplified) {
      volumeSeries.applyOptions({ visible: false });
      volumeSeries.setData([]);
    } else if (bottomStudy === "macd") {
      volumeSeries.applyOptions({ visible: true });
      volumeSeries.setData(candles.flatMap((candle, index) => {
        const value = macd.histogram[index];
        if (value == null) return [];
        return [{
          time: candle.time as UTCTimestamp,
          value,
          color: value >= 0 ? "rgba(32,178,108,0.7)" : "rgba(239,69,74,0.7)",
        }];
      }));
    } else if (bottomStudy === "kdj") {
      volumeSeries.applyOptions({ visible: false });
      volumeSeries.setData([]);
    } else {
      volumeSeries.applyOptions({ visible: true });
      volumeSeries.setData(candles.filter((candle) => candle.volume > 0).map((candle) => ({
        time: candle.time as UTCTimestamp,
        value: candle.volume,
        color: candleIsUp(candle) ? UP : DOWN,
      })));
    }

    (Object.keys(STATE_COLORS) as Array<keyof typeof STATE_COLORS>).forEach((key) => {
      indicatorSeriesRef.current[key]?.setData(candles.map((candle) => ({
        time: candle.time as UTCTimestamp,
        value: candle[key],
      })));
    });

    const last = candles[candles.length - 1];
    if (last && displayView === "candles") {
      const up = candleIsUp(last);
      mainSeries.applyOptions({
        priceLineColor: up ? UP : DOWN,
        priceLineStyle: LineStyle.Dashed,
        upColor: UP,
        downColor: DOWN,
      });
    } else if (last) {
      mainSeries.applyOptions({
        priceLineColor: changeUp ? UP : DOWN,
        priceLineStyle: LineStyle.Dashed,
      });
    }

    const chartWidth = chartContainerRef.current?.clientWidth ?? 360;
    if (chartFocused) {
      if (built.emptyReason === "no-events") {
        mainSeries.priceScale().applyOptions({ autoScale: false });
        mainSeries.priceScale().setVisibleRange({ from: -20, to: 20 });
      }
      fitEntireChart(chart, candles.length);
    } else if (built.emptyReason === "no-events") {
      mainSeries.priceScale().applyOptions({ autoScale: false });
      mainSeries.priceScale().setVisibleRange({ from: -20, to: 20 });
      showCandlesProportionally(chart, candles.length, chartWidth, timeframe);
    } else if (!preserveRangeRef.current || !logicalRange) {
      mainSeries.priceScale().applyOptions({ autoScale: true });
      showCandlesProportionally(chart, candles.length, chartWidth, timeframe);
    } else if (atEnd) {
      chart.timeScale().applyOptions({ minBarSpacing: BAR_MIN, maxBarSpacing: axisLabelWidth(timeframe) });
      chart.timeScale().scrollToRealTime();
    } else {
      chart.timeScale().setVisibleLogicalRange(logicalRange);
    }

    preserveRangeRef.current = true;
    requestAnimationFrame(() => updateRingsRef.current());
  }, [awayIds, bottomStudy, built, displayView, overlays, simplified, timeframe, towardIds]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const timeScale = chart.timeScale();
    let frame = 0;

    if (chartFocused) {
      if (!previousFocusRef.current) {
        const options = timeScale.options();
        normalViewRef.current = {
          chart,
          timeframe,
          range: timeScale.getVisibleLogicalRange(),
          minBarSpacing: options.minBarSpacing,
          maxBarSpacing: options.maxBarSpacing,
          rightOffset: options.rightOffset,
        };
      }
      previousFocusRef.current = true;

      const fit = () => {
        if (chartRef.current !== chart) return;
        fitEntireChart(chart, candlesRef.current.length);
        if (built.emptyReason !== "no-events") {
          mainSeriesRef.current?.priceScale().applyOptions({ autoScale: true });
        }
      };
      fit();
      frame = requestAnimationFrame(fit);
      let lastWidth = timeScale.width();
      const onSize = (width: number) => {
        if (width === lastWidth) return;
        lastWidth = width;
        fit();
      };
      timeScale.subscribeSizeChange(onSize);
      return () => {
        cancelAnimationFrame(frame);
        try {
          timeScale.unsubscribeSizeChange(onSize);
        } catch {
          // The chart may already have been removed when changing timeframe.
        }
      };
    }

    if (previousFocusRef.current) {
      previousFocusRef.current = false;
      const saved = normalViewRef.current;
      normalViewRef.current = null;
      const restore = () => {
        if (chartRef.current !== chart) return;
        if (saved && saved.chart === chart && saved.timeframe === timeframe && saved.range) {
          timeScale.applyOptions({
            minBarSpacing: saved.minBarSpacing,
            maxBarSpacing: saved.maxBarSpacing,
            rightOffset: saved.rightOffset,
          });
          timeScale.setVisibleLogicalRange(saved.range);
        } else {
          timeScale.applyOptions({ rightOffset: 0.8 });
          showCandlesProportionally(chart, candlesRef.current.length, chartContainerRef.current?.clientWidth ?? 360, timeframe);
        }
      };
      restore();
      frame = requestAnimationFrame(restore);
      return () => cancelAnimationFrame(frame);
    }
  }, [chartFocused, displayView, language, simplified, timeframe]);

  useEffect(() => {
    (Object.keys(STATE_COLORS) as Array<keyof typeof STATE_COLORS>).forEach((key) => {
      indicatorSeriesRef.current[key]?.applyOptions({
        visible: visibleStates[key],
        autoscaleInfoProvider: indicatorAutoscale(visibleStates[key]),
      });
    });
  }, [visibleStates]);

  const studyReadout = useMemo(() => {
    const closes = built.candles.map((candle) => candle.close);
    const volumes = built.candles.map((candle) => candle.volume);
    return {
      ma7: lastNumber(smaSeries(closes, 7)),
      ma14: lastNumber(smaSeries(closes, 14)),
      ma28: lastNumber(smaSeries(closes, 28)),
      vol5: lastNumber(smaSeries(volumes, 5)),
      vol10: lastNumber(smaSeries(volumes, 10)),
    };
  }, [built.candles]);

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
  const formatStudy = (value: number | null) => (value == null ? "—" : value.toFixed(2));
  const maLegend = (
    <>
      <span className="shrink-0 text-[#eaecef]" data-testid="chart-candle-time">
        {activeCandle ? formatPeriodLabel(activeCandle.time, timeframe, language) : "—"}
      </span>
      <span className="shrink-0 text-[#848e9c]">{copy.open} <span className="text-[#eaecef]">{(activeCandle?.open ?? 0).toFixed(2)}</span></span>
      <span className="shrink-0 text-[#848e9c]">{copy.high} <span className="text-[#20b26c]">{(activeCandle?.high ?? 0).toFixed(2)}</span></span>
      <span className="shrink-0 text-[#848e9c]">{copy.low} <span className="text-[#ef454a]">{(activeCandle?.low ?? 0).toFixed(2)}</span></span>
      <span className="shrink-0 text-[#848e9c]">{copy.close} <span className={changeUp ? "text-[#20b26c]" : "text-[#ef454a]"}>{(activeCandle?.close ?? 0).toFixed(2)}</span></span>
      <span className="text-[#f0b90b]">MA7: {formatStudy(studyReadout.ma7)}</span>
      <span className="text-[#b388ff]">MA14: {formatStudy(studyReadout.ma14)}</span>
      <span className="text-[#5b8def]">MA28: {formatStudy(studyReadout.ma28)}</span>
    </>
  );
  const overlayButtons: Array<{ id: OverlayKey; label: string; hint: string }> = language === "ru"
    ? [
        { id: "ma", label: "MA", hint: "Скользящее среднее — общий тренд" },
        { id: "ema", label: "EMA", hint: "Быстрое среднее — реакция на свежие события" },
        { id: "boll", label: "BOLL", hint: "Коридор обычных колебаний" },
        { id: "sar", label: "SAR", hint: "Точки возможного разворота" },
      ]
    : [
        { id: "ma", label: "MA", hint: "Moving average — overall trend" },
        { id: "ema", label: "EMA", hint: "Fast average — reacts to recent events" },
        { id: "boll", label: "BOLL", hint: "Normal range channel" },
        { id: "sar", label: "SAR", hint: "Potential reversal points" },
      ];
  const bottomButtons: Array<{ id: BottomStudy; label: string; hint: string }> = language === "ru"
    ? [
        { id: "mavol", label: "MAVOL", hint: "Количество событий по дням" },
        { id: "macd", label: "MACD", hint: "Сила и направление импульса" },
        { id: "kdj", label: "KDJ", hint: "Индикатор перегрева и усталости" },
      ]
    : [
        { id: "mavol", label: "MAVOL", hint: "Event activity per period" },
        { id: "macd", label: "MACD", hint: "Trend momentum strength" },
        { id: "kdj", label: "KDJ", hint: "Overbought / fatigue oscillator" },
      ];

  return (
    <div className={presentation === "bybit" ? "relative flex h-full min-h-0 flex-1 flex-col bg-black" : "flex h-[68vh] min-h-[460px] flex-col overflow-hidden rounded-sm border border-white/10 bg-[#0b0e11] shadow-[0_18px_70px_rgba(0,0,0,0.45)] sm:h-[62vh] lg:h-full lg:min-h-0"} data-testid="life-chart">
      {presentation === "bybit" && !simplified ? (
        <>
          <div className="flex shrink-0 items-center gap-2 px-3 py-1 text-[12px] text-[#848e9c] max-[359px]:gap-1 max-[359px]:px-2 lg:h-7 lg:px-2 lg:py-0">
            <span className="hidden shrink-0 sm:inline">{language === "ru" ? "Группа" : "Group"}</span>
            <div className="flex min-w-0 gap-3 overflow-x-auto max-[359px]:gap-2">
              {TIMEFRAMES.map((option) => (
                <button
                  key={option}
                  type="button"
                  className={`shrink-0 py-1 ${timeframe === option ? "font-semibold text-white" : ""}`}
                  onClick={() => onTimeframeChange?.(option)}
                  data-testid={`button-chart-timeframe-${timeframeTestId(option)}`}
                  title={timeframeButtonTitle(option, language)}
                >
                  {timeframeButtonLabel(option, language)}
                </button>
              ))}
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-1 max-[359px]:gap-0">
              <button type="button" className="flex h-7 w-7 items-center justify-center text-[#848e9c] lg:h-6 lg:w-6" onClick={() => zoomChart("out")} data-testid="button-chart-zoom-out" title={copy.zoomOut} aria-label={copy.zoomOut}><Minus className="h-3.5 w-3.5" /></button>
              <button type="button" className="flex h-7 w-7 items-center justify-center text-[#848e9c] lg:h-6 lg:w-6" onClick={() => zoomChart("in")} data-testid="button-chart-zoom-in" title={copy.zoomIn} aria-label={copy.zoomIn}><Plus className="h-3.5 w-3.5" /></button>
              <button type="button" className="flex h-7 w-7 items-center justify-center text-[#848e9c] lg:h-6 lg:w-6" onClick={goToLatest} data-testid="button-chart-latest" title={copy.latest} aria-label={copy.latest}><ArrowRightToLine className="h-3.5 w-3.5" /></button>
            </div>
          </div>
          <div className="flex shrink-0 gap-3 overflow-x-auto px-3 pb-1 font-mono text-[11px] lg:hidden" data-testid="chart-ma-legend" style={{ visibility: hoverTime !== null ? "hidden" : undefined }}>
            {maLegend}
          </div>
        </>
      ) : null}
      {presentation === "bybit" && simplified ? (
        <div className="flex shrink-0 items-center gap-2 px-3 py-1 text-[12px] text-[#848e9c] max-[359px]:gap-1 max-[359px]:px-2 lg:h-6 lg:px-2 lg:py-0" data-testid="chart-lite-timeframes">
          <div className="flex min-w-0 gap-3 overflow-x-auto max-[359px]:gap-2">
            {TIMEFRAMES.map((option) => (
              <button
                key={option}
                type="button"
                className={`shrink-0 ${timeframe === option ? "font-semibold text-white" : ""}`}
                onClick={() => onTimeframeChange?.(option)}
                data-testid={`button-chart-timeframe-${timeframeTestId(option)}`}
                title={timeframeButtonTitle(option, language)}
              >
                {timeframeButtonLabel(option, language)}
              </button>
            ))}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1 max-[359px]:gap-0">
            <button type="button" className="flex h-7 w-7 items-center justify-center text-[#848e9c] lg:h-6 lg:w-6" onClick={() => zoomChart("out")} data-testid="button-chart-zoom-out" title={copy.zoomOut} aria-label={copy.zoomOut}><Minus className="h-3.5 w-3.5" /></button>
            <button type="button" className="flex h-7 w-7 items-center justify-center text-[#848e9c] lg:h-6 lg:w-6" onClick={() => zoomChart("in")} data-testid="button-chart-zoom-in" title={copy.zoomIn} aria-label={copy.zoomIn}><Plus className="h-3.5 w-3.5" /></button>
            {onFullscreen ? (
              <button
                type="button"
                className="flex h-7 w-7 items-center justify-center text-[#848e9c] lg:h-6 lg:w-6"
                onClick={onFullscreen}
                data-testid="button-chart-fullscreen"
                title={chartFocused ? (language === "ru" ? "Свернуть график" : "Exit full chart") : (language === "ru" ? "Показать график полностью" : "Show full chart")}
                aria-label={chartFocused ? (language === "ru" ? "Свернуть график" : "Exit full chart") : (language === "ru" ? "Показать график полностью" : "Show full chart")}
                aria-pressed={chartFocused}
              >
                {chartFocused ? <Shrink className="h-3.5 w-3.5" /> : <Expand className="h-3.5 w-3.5" />}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {presentation === "classic" && !simplified ? (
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
                  data-testid={`button-chart-timeframe-${timeframeTestId(option)}`}
                  title={timeframeButtonTitle(option, language)}
                >
                  {timeframeButtonLabel(option, language)}
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {viewOptions.map((option) => (
            <button
              key={option.id}
              type="button"
              className={`h-7 shrink-0 rounded px-2 text-[11px] font-semibold ${view === option.id ? "bg-[#f7a600]/15 text-[#f7a600]" : "text-[#848e9c] hover:text-white"}`}
              onClick={() => {
                preserveRangeRef.current = false;
                setView(option.id);
              }}
              data-testid={`button-chart-view-${option.id}`}
            >
              {option.label}
            </button>
          ))}
          <button type="button" className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-white/10 text-[#d8dee9] hover:border-[#f7a600]/70" onClick={() => zoomChart("out")} title={copy.zoomOut} aria-label={copy.zoomOut} data-testid="button-chart-zoom-out">
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button type="button" className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-white/10 text-[#d8dee9] hover:border-[#f7a600]/70" onClick={() => zoomChart("in")} title={copy.zoomIn} aria-label={copy.zoomIn} data-testid="button-chart-zoom-in">
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button type="button" className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-white/10 text-[#d8dee9] hover:border-[#f7a600]/70" onClick={fitChart} title={copy.fit} aria-label={copy.fit}>
            <Expand className="h-3.5 w-3.5" />
          </button>
          <button type="button" className="h-7 shrink-0 whitespace-nowrap rounded border border-white/10 px-2 text-[11px] font-semibold text-[#d8dee9] hover:border-[#f7a600]/70" onClick={goToLatest} data-testid="button-chart-latest">
            {copy.latest}
          </button>
        </div>
      </div>
      ) : null}

      <div className={`relative min-h-0 flex-1 ${presentation === "bybit" ? "bg-black" : "min-h-[280px] bg-[#0b0e11]"}`}>
        <div
          ref={chartContainerRef}
          className="absolute inset-0 select-none"
          style={{ touchAction: "pan-y", WebkitTouchCallout: "none", WebkitUserSelect: "none" }}
          data-testid="chart-container"
        />
        {presentation === "bybit" && !simplified ? (
          <div className="pointer-events-none absolute left-2 right-16 top-1 z-20 hidden gap-3 overflow-hidden whitespace-nowrap font-mono text-[10px] leading-none lg:flex" style={{ visibility: hoverTime !== null ? "hidden" : undefined }}>
            {maLegend}
          </div>
        ) : null}
        {presentation === "bybit" && !simplified && extremes ? (
          <>
            <div className="pointer-events-none absolute z-20 -translate-y-1/2 font-mono text-[10px] text-[#c5c8ce]" style={{ left: Math.max(4, extremes.high.x - 72), top: extremes.high.y }} data-testid="chart-high-label">
              <span className="border-b border-dashed border-white/40 pr-3">{extremes.high.value.toFixed(1)}</span>
            </div>
            <div className="pointer-events-none absolute z-20 -translate-y-1/2 font-mono text-[10px] text-[#c5c8ce]" style={{ left: Math.max(4, extremes.low.x - 72), top: extremes.low.y }} data-testid="chart-low-label">
              <span className="border-b border-dashed border-white/40 pr-3">{extremes.low.value.toFixed(1)}</span>
            </div>
          </>
        ) : null}

        <div className="pointer-events-none absolute left-2 right-16 top-2 z-20 sm:left-3 sm:right-24">
          {presentation === "classic" && !simplified ? (
          <div className="font-mono text-[11px] leading-5 text-[#848e9c] sm:text-xs" data-testid="chart-ohlc" style={{ visibility: hoverTime !== null ? "hidden" : undefined }}>
            <span className="mr-2 font-sans text-[13px] font-semibold text-white">{tokenName}</span>
            <span className="mr-2 text-[#aeb4bf]">{timeframeButtonLabel(timeframe, language)}</span>
            <span className="mr-2 text-[#eaecef]" data-testid="chart-candle-time">
              {activeCandle ? formatPeriodLabel(activeCandle.time, timeframe, language) : "—"}
            </span>
            <span>{copy.open}</span> <span className="text-[#eaecef]">{(activeCandle?.open ?? 0).toFixed(2)}</span>
            <span className="ml-2">{copy.high}</span> <span className="text-[#20b26c]">{(activeCandle?.high ?? 0).toFixed(2)}</span>
            <span className="ml-2">{copy.low}</span> <span className="text-[#ef454a]">{(activeCandle?.low ?? 0).toFixed(2)}</span>
            <span className="ml-2">{copy.close}</span>{" "}
            <span className={changeUp ? "text-[#20b26c]" : "text-[#ef454a]"}>{(activeCandle?.close ?? 0).toFixed(2)}</span>
            <span className={`ml-2 ${changeUp ? "text-[#20b26c]" : "text-[#ef454a]"}`}>
              {formatSigned(change.change)} ({formatSigned(change.changePercent)}%)
            </span>
          </div>
          ) : null}
          {built.emptyReason === "no-events" ? <div className="mt-1 text-[11px] text-[#848e9c]">{copy.flat}</div> : null}
        </div>

        {!simplified && bottomStudy === "mavol" && activeCandle && activeCandle.volume > 0 ? (
          <div className="pointer-events-none absolute bottom-[22%] left-2 z-20 flex gap-2 font-mono text-[10px]" data-testid="chart-volume" style={{ visibility: hoverTime !== null ? "hidden" : undefined }}>
            <span className="text-[#848e9c]">VOLUME <span className={candleIsUp(activeCandle) ? "text-[#20b26c]" : "text-[#ef454a]"}>{activeCandle.volume}</span></span>
            {presentation === "bybit" ? <span className="text-[#f0b90b]">MA5: {formatStudy(studyReadout.vol5)}</span> : null}
            {presentation === "bybit" ? <span className="text-[#b388ff]">MA10: {formatStudy(studyReadout.vol10)}</span> : null}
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

      {presentation === "bybit" && !simplified ? (
        <>
          <div className="flex shrink-0 items-center gap-2.5 overflow-x-auto border-t border-white/10 px-3 py-1 text-[11px] font-semibold lg:h-8 lg:gap-2 lg:px-2 lg:py-0" data-testid="chart-indicator-tabs">
            {overlayButtons.map((button) => (
              <button
                key={button.id}
                type="button"
                className={`min-h-[28px] shrink-0 px-0.5 ${overlays[button.id] ? "text-[#f0b90b]" : "text-[#848e9c]"}`}
                onClick={() => setOverlays((current) => ({ ...current, [button.id]: !current[button.id] }))}
                title={button.hint}
                data-testid={`button-study-${button.id}`}
              >
                {button.label}
              </button>
            ))}
            <span className="h-3 w-px shrink-0 bg-white/15" />
            {bottomButtons.map((button) => (
              <button
                key={button.id}
                type="button"
                className={`min-h-[28px] shrink-0 px-0.5 ${bottomStudy === button.id ? "text-white" : "text-[#848e9c]"}`}
                onClick={() => setBottomStudy(button.id)}
                title={button.hint}
                data-testid={`button-study-${button.id}`}
              >
                {button.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowStudyHelp((current) => !current)}
              aria-expanded={showStudyHelp}
              aria-label={language === "ru" ? "Что означают индикаторы" : "What indicators mean"}
              title={language === "ru" ? "Что означают индикаторы" : "What indicators mean"}
              data-testid="button-study-help"
              className={`ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded ${showStudyHelp ? "bg-white/10 text-[#f0b90b]" : "text-[#848e9c] hover:text-white"}`}
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
          </div>
          {showStudyHelp ? (
            <div className="relative z-20 grid grid-cols-1 gap-1 border-t border-white/10 bg-[#0b0e11] px-3 py-2 text-[11px] text-[#b8c0cc] sm:grid-cols-2" data-testid="study-help-panel">
              {[...overlayButtons, ...bottomButtons].map((item) => (
                <div key={item.id} className="flex gap-1.5">
                  <span className="shrink-0 font-mono font-semibold text-[#f0b90b]">{item.label}</span>
                  <span>— {item.hint}</span>
                </div>
              ))}
            </div>
          ) : null}
        </>
      ) : null}
      {children}

      {selectedNews.length > 0 ? (
        <NewsPopup
          readOnly
          events={selectedNews}
          onClose={() => setSelectedNews([])}
          onDelete={onDeleteEvent ? (eventId) => {
            onDeleteEvent(eventId);
            setSelectedNews([]);
          } : undefined}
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
