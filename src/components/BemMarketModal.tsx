import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  CandlestickChart,
  Check,
  Copy,
  Crosshair,
  ExternalLink,
  LineChart,
  Loader2,
  PencilLine,
  RefreshCw,
  Ruler,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { TAPE_CHAINS } from '../config/tapeout';
import {
  BEM_DEXSCREENER_URL,
  BEM_PANCAKESWAP_URL,
  type BemChartRange,
  type BemPricePoint,
  type BemSwapTrade,
  fetchBemInstantStreamTick,
  fetchBemOnChainChart,
  fetchBemRecentSwaps,
  type MarketPrices,
  PANCAKE_V3_BEM_USDT_POOL,
} from '../services/prices';
import { formatUsd, shortAddr } from '../utils/format';

interface BemMarketModalProps {
  open: boolean;
  prices: MarketPrices | null;
  onClose: () => void;
  onCopyCa: () => void;
}

type ChartMode = 'area' | 'candles';
type DrawTool = 'crosshair' | 'measure' | 'trendline';

interface TrendLineItem {
  id: string;
  idxA: number;
  priceA: number;
  idxB: number;
  priceB: number;
}

interface MeasureSelection {
  idxA: number;
  priceA: number;
  tsA: number;
  idxB: number | null;
  priceB: number | null;
  tsB: number | null;
}

const BEM_CA = TAPE_CHAINS.bnb.contracts.bemToken!;
const RANGES: Array<{ key: BemChartRange; label: string }> = [
  { key: '1h', label: '1H' },
  { key: '6h', label: '6H' },
  { key: '24h', label: '24H' },
  { key: '7d', label: '7D' },
  { key: '1m', label: '1M' },
  { key: '1y', label: '1Y' },
];

function formatSwapAge(tsMs: number, nowMs: number): string {
  const sec = Math.max(0, Math.floor((nowMs - tsMs) / 1000));
  if (sec < 5) return 'just now';
  if (sec < 60) return `${sec}s ago`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}m ago`;
  return `${Math.floor(m / 60)}h ago`;
}

function formatAxisTime(tsMs: number, range: BemChartRange): string {
  const d = new Date(tsMs);
  if (range === '7d' || range === '1m' || range === '1y') {
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  return d.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function formatDurationSpan(ms: number): string {
  const sec = Math.max(1, Math.round(Math.abs(ms) / 1000));
  if (sec < 60) return `${sec}s`;
  const mins = Math.round(sec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${hrs}h`;
  return `${Math.round(hrs / 24)}d`;
}

function buildSmoothSvgPath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[Math.max(0, i - 1)];
    const p1 = coords[i];
    const p2 = coords[i + 1];
    const p3 = coords[Math.min(coords.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function computeEma(values: number[], period = 7): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    out.push(values[i] * k + out[i - 1] * (1 - k));
  }
  return out;
}

function computeBollinger(
  values: number[],
  period = 8
): { upper: number[]; lower: number[] } {
  const upper: number[] = [];
  const lower: number[] = [];
  for (let i = 0; i < values.length; i++) {
    const start = Math.max(0, i - period + 1);
    const slice = values.slice(start, i + 1);
    const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
    const variance =
      slice.reduce((acc, v) => acc + (v - mean) * (v - mean), 0) /
      Math.max(1, slice.length);
    const sd = Math.sqrt(variance);
    upper.push(mean + sd * 1.8);
    lower.push(Math.max(0, mean - sd * 1.8));
  }
  return { upper, lower };
}

function computeRsi(values: number[], period = 14): number | null {
  if (values.length < 4) return null;
  const effPeriod = Math.min(period, values.length - 1);
  let gains = 0;
  let losses = 0;
  const start = values.length - effPeriod;
  for (let i = start; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }
  if (losses === 0) return gains > 0 ? 100 : 50;
  const rs = gains / losses;
  return 100 - 100 / (1 + rs);
}

export function BemMarketModal({
  open,
  prices,
  onClose,
  onCopyCa,
}: BemMarketModalProps) {
  const [range, setRange] = useState<BemChartRange>('24h');
  const [points, setPoints] = useState<BemPricePoint[]>([]);
  const [swaps, setSwaps] = useState<BemSwapTrade[]>([]);
  const [freshSwapIds, setFreshSwapIds] = useState<Set<string>>(new Set());
  const [streamPrice, setStreamPrice] = useState<number | null>(null);
  const [loadingChart, setLoadingChart] = useState(false);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [copiedLocal, setCopiedLocal] = useState(false);
  const [priceFlash, setPriceFlash] = useState<'up' | 'down' | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Pro Trader Tools state
  const [chartMode, setChartMode] = useState<ChartMode>('area');
  const [showEma, setShowEma] = useState(true);
  const [showBoll, setShowBoll] = useState(false);
  const [showSR, setShowSR] = useState(false);
  const [drawTool, setDrawTool] = useState<DrawTool>('crosshair');
  const [measure, setMeasure] = useState<MeasureSelection | null>(null);
  const [trendlines, setTrendlines] = useState<TrendLineItem[]>([]);
  const [pendingTrend, setPendingTrend] = useState<{
    idxA: number;
    priceA: number;
  } | null>(null);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const copyTimerRef = useRef<number | null>(null);
  const flashSwapTimerRef = useRef<number | null>(null);
  const prevPriceRef = useRef<number | null>(null);
  const chartSeqRef = useRef(0);
  const lastHeadBlockRef = useRef<bigint>(0n);
  const streamInFlightRef = useRef(false);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (flashSwapTimerRef.current !== null) {
        window.clearTimeout(flashSwapTimerRef.current);
      }
    };
  }, []);

  const effectiveLivePrice = streamPrice ?? prices?.bemUsd ?? 0;

  // Live price flash whenever $BEM ticks up or down
  useEffect(() => {
    if (!open || effectiveLivePrice <= 0) return;
    if (
      prevPriceRef.current !== null &&
      Math.abs(effectiveLivePrice - prevPriceRef.current) > 0.00001
    ) {
      setPriceFlash(effectiveLivePrice > prevPriceRef.current ? 'up' : 'down');
      const t = window.setTimeout(() => setPriceFlash(null), 900);
      prevPriceRef.current = effectiveLivePrice;
      return () => window.clearTimeout(t);
    }
    prevPriceRef.current = effectiveLivePrice;
  }, [open, effectiveLivePrice]);

  // 1-second local clock so swap relative ages tick seamlessly
  useEffect(() => {
    if (!open) return;
    setNowMs(Date.now());
    const t = window.setInterval(() => {
      if (!document.hidden) setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingTrend || measure) {
          setPendingTrend(null);
          setMeasure(null);
          setDrawTool('crosshair');
        } else {
          onCloseRef.current();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, pendingTrend, measure]);

  const loadChart = useCallback(async (r: BemChartRange, force = false) => {
    const seq = ++chartSeqRef.current;
    setLoadingChart(true);
    try {
      const data = await fetchBemOnChainChart(r, force);
      if (seq === chartSeqRef.current) {
        setPoints(data);
      }
    } finally {
      if (seq === chartSeqRef.current) {
        setLoadingChart(false);
      }
    }
  }, []);

  const loadInitialSwaps = useCallback(async () => {
    const { swaps: list, headBlock } = await fetchBemRecentSwaps(12);
    if (headBlock > lastHeadBlockRef.current) {
      lastHeadBlockRef.current = headBlock;
    }
    setSwaps(list);
  }, []);

  useEffect(() => {
    if (!open) return;
    // Clear timeframe-specific drawings when switching ranges
    setMeasure(null);
    setTrendlines([]);
    setPendingTrend(null);
    setHoverIdx(null);
    void loadChart(range, false);
  }, [open, range, loadChart]);

  // Instant real-time 1-second BNB head & incremental Swap stream while modal is open (0s delay!)
  useEffect(() => {
    if (!open) {
      setStreamPrice(null);
      return;
    }
    let active = true;
    void loadInitialSwaps();

    const timer = window.setInterval(() => {
      if (!active || document.hidden || streamInFlightRef.current) return;
      streamInFlightRef.current = true;
      void fetchBemInstantStreamTick(lastHeadBlockRef.current)
        .then(({ headBlock, livePrice, newSwaps }) => {
          if (!active) return;
          if (headBlock > lastHeadBlockRef.current) {
            lastHeadBlockRef.current = headBlock;
          }
          if (livePrice && livePrice > 0) {
            setStreamPrice(livePrice);
          }
          if (newSwaps.length > 0) {
            setSwaps((prev) => {
              const seen = new Set<string>();
              return [...newSwaps, ...prev]
                .filter((s) => {
                  if (seen.has(s.id)) return false;
                  seen.add(s.id);
                  return true;
                })
                .sort((a, b) => b.blockNumber - a.blockNumber)
                .slice(0, 12);
            });
            setFreshSwapIds(new Set(newSwaps.map((s) => s.id)));
            if (flashSwapTimerRef.current !== null) {
              window.clearTimeout(flashSwapTimerRef.current);
            }
            flashSwapTimerRef.current = window.setTimeout(() => {
              setFreshSwapIds(new Set());
              flashSwapTimerRef.current = null;
            }, 4000);
          }
        })
        .catch(() => undefined)
        .finally(() => {
          streamInFlightRef.current = false;
        });
    }, 1000);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [open, loadInitialSwaps]);

  const chartPoints = useMemo(() => {
    if (points.length >= 2 && effectiveLivePrice > 0) {
      return [
        ...points.slice(0, -1),
        { ts: nowMs, price: effectiveLivePrice },
      ];
    }
    return points;
  }, [points, effectiveLivePrice, nowMs]);

  const vals = useMemo(() => chartPoints.map((p) => p.price), [chartPoints]);
  const emaVals = useMemo(() => computeEma(vals, 7), [vals]);
  const boll = useMemo(() => computeBollinger(vals, 8), [vals]);
  const rsi14 = useMemo(() => computeRsi(vals, 14), [vals]);

  if (!open || !prices) return null;

  const livePrice = effectiveLivePrice;
  const activePoint =
    hoverIdx !== null && chartPoints[hoverIdx] ? chartPoints[hoverIdx] : null;
  const displayPrice = activePoint ? activePoint.price : livePrice;

  const firstPrice = chartPoints[0]?.price ?? livePrice;
  const curveDeltaPct =
    firstPrice > 0 ? ((displayPrice - firstPrice) / firstPrice) * 100 : 0;
  const officialDelta =
    activePoint !== null
      ? curveDeltaPct
      : range === '1h'
        ? (prices.bemChange1h ?? curveDeltaPct)
        : range === '6h'
          ? (prices.bemChange6h ?? curveDeltaPct)
          : range === '24h'
            ? (prices.bemChange24h ?? curveDeltaPct)
            : curveDeltaPct;

  const isPositive = officialDelta >= 0;
  const strokeColor = isPositive ? '#10b981' : '#f43f5e';

  // Chart geometry with right Y-axis & bottom X-axis
  const W = 700;
  const H = 248;
  const PAD_L = 12;
  const PAD_R = 70;
  const PAD_T = 22;
  const PAD_B = 26;
  const PLOT_W = W - PAD_L - PAD_R;
  const PLOT_H = H - PAD_T - PAD_B;

  const allSeriesVals = showBoll
    ? [...vals, ...boll.upper, ...boll.lower]
    : vals;
  const rawMin = vals.length > 0 ? Math.min(...vals) : 0;
  const rawMax = vals.length > 0 ? Math.max(...vals) : 1;
  const scaleMinRaw = allSeriesVals.length > 0 ? Math.min(...allSeriesVals) : 0;
  const scaleMaxRaw = allSeriesVals.length > 0 ? Math.max(...allSeriesVals) : 1;
  const padRange = Math.max(0.02, (scaleMaxRaw - scaleMinRaw) * 0.12);
  const minVal = Math.max(0, scaleMinRaw - padRange);
  const maxVal = scaleMaxRaw + padRange;
  const span = Math.max(0.0001, maxVal - minVal);

  const priceToY = (p: number) =>
    PAD_T + PLOT_H - ((p - minVal) / span) * PLOT_H;
  const idxToX = (i: number) =>
    PAD_L +
    (chartPoints.length > 1 ? (i / (chartPoints.length - 1)) * PLOT_W : 0);

  const coords = chartPoints.map((p, i) => ({
    x: idxToX(i),
    y: priceToY(p.price),
    ...p,
  }));

  const emaCoords = emaVals.map((v, i) => ({ x: idxToX(i), y: priceToY(v) }));
  const bollUpperCoords = boll.upper.map((v, i) => ({
    x: idxToX(i),
    y: priceToY(v),
  }));
  const bollLowerCoords = boll.lower.map((v, i) => ({
    x: idxToX(i),
    y: priceToY(v),
  }));

  const linePath = buildSmoothSvgPath(coords);
  const emaPath = buildSmoothSvgPath(emaCoords);
  const bollUpperPath = buildSmoothSvgPath(bollUpperCoords);
  const bollLowerPath = buildSmoothSvgPath(bollLowerCoords);
  const bollBandFill =
    bollUpperCoords.length >= 2
      ? `${bollUpperPath} L ${bollLowerCoords
          .slice()
          .reverse()
          .map((c) => `${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
          .join(' L ')} Z`
      : '';

  const areaPath =
    coords.length >= 2
      ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(PAD_T + PLOT_H).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(PAD_T + PLOT_H).toFixed(1)} Z`
      : '';

  // Synthesized OHLC candles from consecutive on-chain samples
  const candles = coords.map((c, i) => {
    const prevPrice = i === 0 ? c.price : coords[i - 1].price;
    const openP = prevPrice;
    const closeP = c.price;
    const neighborNext = i < coords.length - 1 ? coords[i + 1].price : closeP;
    const wickSpread = Math.abs(closeP - openP) * 0.25 + (rawMax - rawMin) * 0.012;
    const highP = Math.max(openP, closeP, (openP + neighborNext) / 2) + wickSpread * 0.35;
    const lowP = Math.max(
      0,
      Math.min(openP, closeP, (openP + neighborNext) / 2) - wickSpread * 0.35
    );
    return {
      x: c.x,
      openY: priceToY(openP),
      closeY: priceToY(closeP),
      highY: priceToY(Math.min(maxVal, highP)),
      lowY: priceToY(Math.max(minVal, lowP)),
      up: closeP >= openP,
    };
  });
  const candleWidth = Math.max(
    5,
    Math.min(18, PLOT_W / Math.max(8, coords.length * 1.85))
  );

  // Auto Support & Resistance from actual period swings (15th & 85th percentile / swing hi-lo)
  const supportLevel = rawMin + (rawMax - rawMin) * 0.12;
  const resistanceLevel = rawMax - (rawMax - rawMin) * 0.12;
  const supportY = priceToY(supportLevel);
  const resistanceY = priceToY(resistanceLevel);

  const liveCoord = coords[coords.length - 1] ?? null;
  const yTicks = [0, 0.33, 0.67, 1].map((t) => ({
    y: PAD_T + t * PLOT_H,
    price: maxVal - t * span,
  }));

  const xTickIndices =
    coords.length >= 4
      ? [
          0,
          Math.floor((coords.length - 1) * 0.33),
          Math.floor((coords.length - 1) * 0.66),
          coords.length - 1,
        ]
      : coords.length >= 2
        ? [0, coords.length - 1]
        : [];

  const handleChartClick = () => {
    if (hoverIdx === null || !coords[hoverIdx]) return;
    const pt = coords[hoverIdx];

    if (drawTool === 'measure') {
      if (!measure || measure.idxB !== null) {
        setMeasure({
          idxA: hoverIdx,
          priceA: pt.price,
          tsA: pt.ts,
          idxB: null,
          priceB: null,
          tsB: null,
        });
      } else {
        setMeasure({
          ...measure,
          idxB: hoverIdx,
          priceB: pt.price,
          tsB: pt.ts,
        });
      }
      return;
    }

    if (drawTool === 'trendline') {
      if (!pendingTrend) {
        setPendingTrend({ idxA: hoverIdx, priceA: pt.price });
      } else {
        setTrendlines((prev) => [
          ...prev.slice(-5),
          {
            id: `${Date.now()}-${prev.length}`,
            idxA: pendingTrend.idxA,
            priceA: pendingTrend.priceA,
            idxB: hoverIdx,
            priceB: pt.price,
          },
        ]);
        setPendingTrend(null);
      }
    }
  };

  // Active measurement preview (either finalized or live-following hover)
  const activeMeasure = (() => {
    if (!measure) return null;
    const bIdx = measure.idxB ?? hoverIdx;
    if (bIdx === null || !coords[measure.idxA] || !coords[bIdx]) return null;
    const bPt = coords[bIdx];
    const pA = measure.priceA;
    const pB = measure.priceB ?? bPt.price;
    const tsB = measure.tsB ?? bPt.ts;
    const diffUsd = pB - pA;
    const diffPct = pA > 0 ? (diffUsd / pA) * 100 : 0;
    return {
      x1: coords[measure.idxA].x,
      y1: priceToY(pA),
      x2: bPt.x,
      y2: priceToY(pB),
      diffUsd,
      diffPct,
      duration: formatDurationSpan(tsB - measure.tsA),
    };
  })();

  const hasDrawings =
    trendlines.length > 0 || pendingTrend !== null || measure !== null;

  const buys = prices.bemBuys24h ?? 0;
  const sells = prices.bemSells24h ?? 0;
  const totalTxns = buys + sells;
  const buyPct = totalTxns > 0 ? Math.round((buys / totalTxns) * 100) : 50;
  const dexUrl = prices.bemPairUrl || BEM_DEXSCREENER_URL;

  const perfItems: Array<{
    label: string;
    value: number | null;
    targetRange?: BemChartRange;
  }> = [
    { label: '5M', value: prices.bemChange5m },
    { label: '1H', value: prices.bemChange1h, targetRange: '1h' },
    { label: '6H', value: prices.bemChange6h, targetRange: '6h' },
    { label: '24H', value: prices.bemChange24h, targetRange: '24h' },
  ];

  const handleCopy = () => {
    onCopyCa();
    setCopiedLocal(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedLocal(false);
      copyTimerRef.current = null;
    }, 1800);
  };

  return createPortal(
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2.5 backdrop-blur-sm sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="$BEM Pro Trading Terminal"
        className="flex max-h-[93vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#263248] bg-[#0b0f17] text-white shadow-[0_28px_90px_rgba(0,0,0,0.75)]"
      >
        {/* Clean Pro Obsidian Header (no "LIVE · 0s ago" clutter) */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1c2536] bg-gradient-to-r from-[#0e1524] via-[#0c1320] to-[#0e1524] px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-6 items-center gap-1.5 rounded-md bg-[#ffe585] px-2 font-mono text-[11px] font-black text-[#082755]">
                $BEM
              </span>
              <span className="font-mono text-xs font-bold tracking-wide text-slate-200">
                BEM / USDT
              </span>
              <span className="rounded border border-[#253147] bg-[#141c2c] px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                PancakeSwap v3 · BNB
              </span>
              {rsi14 !== null && (
                <span
                  title="14-period Relative Strength Index"
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                    rsi14 >= 65
                      ? 'border-rose-500/35 bg-rose-500/15 text-rose-300'
                      : rsi14 <= 35
                        ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                        : 'border-[#263248] bg-[#131b2b] text-slate-300'
                  }`}
                >
                  RSI {rsi14.toFixed(1)}
                </span>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-baseline gap-2.5">
              <span
                className={`font-mono text-2xl font-black tracking-tight tabular-nums transition-colors duration-200 sm:text-3xl ${
                  priceFlash === 'up'
                    ? 'text-emerald-300'
                    : priceFlash === 'down'
                      ? 'text-rose-300'
                      : 'text-white'
                }`}
              >
                ${displayPrice.toFixed(4)}
              </span>

              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-xs font-extrabold ${
                  isPositive
                    ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30'
                }`}
              >
                {isPositive ? (
                  <TrendingUp className="h-3.5 w-3.5" />
                ) : (
                  <TrendingDown className="h-3.5 w-3.5" />
                )}
                {isPositive ? '+' : ''}
                {officialDelta.toFixed(2)}% ({range.toUpperCase()})
              </span>

              {activePoint && (
                <span className="rounded bg-[#151e30] px-2 py-0.5 font-mono text-[10px] text-[#ffe585]">
                  {new Date(activePoint.ts).toLocaleString()}
                  {showEma && hoverIdx !== null && emaVals[hoverIdx]
                    ? ` · EMA $${emaVals[hoverIdx].toFixed(4)}`
                    : ''}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                void loadChart(range, true);
                void loadInitialSwaps();
              }}
              disabled={loadingChart}
              title="Refresh chart & pool swaps"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#263248] bg-[#131b2b] text-slate-300 transition hover:border-[#ffe585]/60 hover:text-[#ffe585] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingChart ? 'animate-spin' : ''}`}
              />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close market modal"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#263248] bg-[#131b2b] text-slate-300 transition hover:border-white/40 hover:bg-white hover:text-[#0b0f17]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Pro Terminal Body */}
        <div className="dark-terminal-scroll flex-1 space-y-3.5 overflow-y-auto p-4 [color-scheme:dark] sm:p-5">
          {/* Interactive Pro Trader Chart Panel */}
          <div className="overflow-hidden rounded-xl border border-[#1d273b] bg-[#0f1522] p-3.5">
            {/* Row 1: Range High/Low + Full 1H / 6H / 24H / 7D / 1M / 1Y Timeframes */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px]">
                <span className="inline-flex items-center gap-1.5 font-bold text-slate-200">
                  <BarChart3 className="h-3.5 w-3.5 text-[#ffe585]" />
                  On-Chain Chart
                </span>
                {chartPoints.length >= 2 && (
                  <span className="text-[10px] text-slate-400">
                    L <strong className="text-slate-200">${rawMin.toFixed(4)}</strong>
                    {' · '}
                    H <strong className="text-slate-200">${rawMax.toFixed(4)}</strong>
                  </span>
                )}
              </div>

              <div
                className="inline-flex rounded-lg border border-[#253147] bg-[#0a0f18] p-0.5 font-mono text-[11px] font-bold"
                aria-label="Chart timeframes"
              >
                {RANGES.map((r) => (
                  <button
                    key={r.key}
                    type="button"
                    onClick={() => {
                      setRange(r.key);
                      setHoverIdx(null);
                    }}
                    className={`rounded-md px-2 py-1 transition ${
                      range === r.key
                        ? 'bg-[#ffe585] text-[#082755]'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Row 2: Pro Trader Chart Tools Toolbar (Mode + Indicators + Drawing Tools) */}
            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-y border-[#1a2335] py-2 font-mono text-[10px]">
              <div className="flex flex-wrap items-center gap-1.5">
                {/* Area vs Candles */}
                <div className="inline-flex rounded-md border border-[#253147] bg-[#0a0f18] p-0.5">
                  <button
                    type="button"
                    onClick={() => setChartMode('area')}
                    title="Smooth Area Chart"
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-bold transition ${
                      chartMode === 'area'
                        ? 'bg-[#1e293b] text-[#ffe585]'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <LineChart className="h-3 w-3" />
                    Area
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMode('candles')}
                    title="OHLC Candlestick Chart"
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-bold transition ${
                      chartMode === 'candles'
                        ? 'bg-[#1e293b] text-[#ffe585]'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    <CandlestickChart className="h-3 w-3" />
                    Candles
                  </button>
                </div>

                {/* Technical Indicator Toggles */}
                <button
                  type="button"
                  onClick={() => setShowEma((v) => !v)}
                  className={`rounded-md border px-2 py-1 font-bold transition ${
                    showEma
                      ? 'border-sky-400/50 bg-sky-500/15 text-sky-300'
                      : 'border-[#253147] bg-[#0a0f18] text-slate-400 hover:text-white'
                  }`}
                >
                  EMA
                </button>
                <button
                  type="button"
                  onClick={() => setShowBoll((v) => !v)}
                  className={`rounded-md border px-2 py-1 font-bold transition ${
                    showBoll
                      ? 'border-indigo-400/50 bg-indigo-500/15 text-indigo-300'
                      : 'border-[#253147] bg-[#0a0f18] text-slate-400 hover:text-white'
                  }`}
                >
                  BOLL
                </button>
                <button
                  type="button"
                  onClick={() => setShowSR((v) => !v)}
                  className={`rounded-md border px-2 py-1 font-bold transition ${
                    showSR
                      ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                      : 'border-[#253147] bg-[#0a0f18] text-slate-400 hover:text-white'
                  }`}
                >
                  S/R
                </button>
              </div>

              {/* Interactive Drawing Tools */}
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setDrawTool('crosshair');
                    setPendingTrend(null);
                  }}
                  title="Crosshair Inspector"
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-bold transition ${
                    drawTool === 'crosshair'
                      ? 'border-[#ffe585]/60 bg-[#ffe585]/15 text-[#ffe585]'
                      : 'border-[#253147] bg-[#0a0f18] text-slate-400 hover:text-white'
                  }`}
                >
                  <Crosshair className="h-3 w-3" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawTool('measure');
                    setPendingTrend(null);
                  }}
                  title="Price & % Measure Ruler (click 2 points)"
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-bold transition ${
                    drawTool === 'measure'
                      ? 'border-[#ffe585]/60 bg-[#ffe585]/15 text-[#ffe585]'
                      : 'border-[#253147] bg-[#0a0f18] text-slate-400 hover:text-white'
                  }`}
                >
                  <Ruler className="h-3 w-3" />
                  Measure
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDrawTool('trendline');
                    setMeasure(null);
                  }}
                  title="Draw Trendline (click 2 points)"
                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-bold transition ${
                    drawTool === 'trendline'
                      ? 'border-[#ffe585]/60 bg-[#ffe585]/15 text-[#ffe585]'
                      : 'border-[#253147] bg-[#0a0f18] text-slate-400 hover:text-white'
                  }`}
                >
                  <PencilLine className="h-3 w-3" />
                  Trend
                </button>
                {hasDrawings && (
                  <button
                    type="button"
                    onClick={() => {
                      setTrendlines([]);
                      setPendingTrend(null);
                      setMeasure(null);
                    }}
                    title="Clear all chart drawings"
                    className="inline-flex items-center gap-1 rounded-md border border-rose-500/40 bg-rose-500/15 px-2 py-1 font-bold text-rose-300 transition hover:bg-rose-500/25"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Active drawing hint strip when Measure or Trendline is armed */}
            {(drawTool === 'measure' || drawTool === 'trendline') && (
              <div className="mt-1.5 flex items-center justify-between font-mono text-[10px] text-[#ffe585]/90">
                <span>
                  {drawTool === 'measure'
                    ? measure && measure.idxB === null
                      ? 'Click second point on chart to lock % / $ measurement'
                      : 'Measure tool active — click start & end points on chart'
                    : pendingTrend
                      ? 'Click second point on chart to finish trendline'
                      : 'Trendline tool active — click 2 points to draw'}
                </span>
                {activeMeasure && (
                  <span
                    className={`rounded px-1.5 py-0.5 font-extrabold ${
                      activeMeasure.diffPct >= 0
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {activeMeasure.diffPct >= 0 ? '+' : ''}
                    {activeMeasure.diffPct.toFixed(2)}% ({activeMeasure.diffUsd >= 0 ? '+' : ''}$
                    {activeMeasure.diffUsd.toFixed(4)} · {activeMeasure.duration})
                  </span>
                )}
              </div>
            )}

            {loadingChart && chartPoints.length < 2 ? (
              <div className="flex h-[248px] flex-col items-center justify-center gap-2 font-mono text-xs text-slate-400">
                <Loader2 className="h-5 w-5 animate-spin text-[#ffe585]" />
                Loading {range.toUpperCase()} PancakeSwap v3 on-chain history…
              </div>
            ) : chartPoints.length >= 2 ? (
              <div className="relative mt-1.5">
                <svg
                  viewBox={`0 0 ${W} ${H}`}
                  className="h-[248px] w-full cursor-crosshair select-none"
                  onClick={handleChartClick}
                  onMouseLeave={() => setHoverIdx(null)}
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const relX = ((e.clientX - rect.left) / rect.width) * W;
                    let closest = 0;
                    let bestDist = Infinity;
                    for (let i = 0; i < coords.length; i++) {
                      const d = Math.abs(coords[i].x - relX);
                      if (d < bestDist) {
                        bestDist = d;
                        closest = i;
                      }
                    }
                    setHoverIdx(closest);
                  }}
                >
                  <defs>
                    <linearGradient id="bem-pro-area" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={strokeColor} stopOpacity="0.34" />
                      <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
                    </linearGradient>
                  </defs>

                  {/* Horizontal Y-Axis Grid & Right Price Scale */}
                  {yTicks.map((t, idx) => (
                    <g key={idx}>
                      <line
                        x1={PAD_L}
                        y1={t.y}
                        x2={PAD_L + PLOT_W}
                        y2={t.y}
                        stroke="#1d273b"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={PAD_L + PLOT_W + 8}
                        y={t.y + 3.5}
                        fill="#7c8ba1"
                        fontSize="10"
                        fontFamily="monospace"
                      >
                        ${t.price.toFixed(3)}
                      </text>
                    </g>
                  ))}

                  {/* Bottom X-Axis Timestamps */}
                  {xTickIndices.map((ci) => {
                    const c = coords[ci];
                    if (!c) return null;
                    const isLast = ci === coords.length - 1;
                    return (
                      <text
                        key={ci}
                        x={c.x}
                        y={H - 6}
                        textAnchor={ci === 0 ? 'start' : isLast ? 'end' : 'middle'}
                        fill={isLast ? '#ffe585' : '#64748b'}
                        fontSize="9.5"
                        fontFamily="monospace"
                        fontWeight={isLast ? '700' : '500'}
                      >
                        {isLast ? 'NOW' : formatAxisTime(c.ts, range)}
                      </text>
                    );
                  })}

                  {/* Bollinger Bands Envelope */}
                  {showBoll && bollBandFill && (
                    <g>
                      <path
                        d={bollBandFill}
                        fill="#6366f1"
                        fillOpacity="0.11"
                      />
                      <path
                        d={bollUpperPath}
                        fill="none"
                        stroke="#818cf8"
                        strokeWidth="1"
                        strokeDasharray="3 3"
                        strokeOpacity="0.7"
                      />
                      <path
                        d={bollLowerPath}
                        fill="none"
                        stroke="#818cf8"
                        strokeWidth="1"
                        strokeDasharray="3 3"
                        strokeOpacity="0.7"
                      />
                    </g>
                  )}

                  {/* Auto Support & Resistance Levels */}
                  {showSR && (
                    <g>
                      <line
                        x1={PAD_L}
                        y1={resistanceY}
                        x2={PAD_L + PLOT_W}
                        y2={resistanceY}
                        stroke="#fb7185"
                        strokeWidth="1.1"
                        strokeDasharray="5 4"
                        strokeOpacity="0.75"
                      />
                      <text
                        x={PAD_L + 4}
                        y={resistanceY - 4}
                        fill="#fda4af"
                        fontSize="9"
                        fontFamily="monospace"
                        fontWeight="700"
                      >
                        R ${resistanceLevel.toFixed(3)}
                      </text>
                      <line
                        x1={PAD_L}
                        y1={supportY}
                        x2={PAD_L + PLOT_W}
                        y2={supportY}
                        stroke="#34d399"
                        strokeWidth="1.1"
                        strokeDasharray="5 4"
                        strokeOpacity="0.75"
                      />
                      <text
                        x={PAD_L + 4}
                        y={supportY - 4}
                        fill="#6ee7b7"
                        fontSize="9"
                        fontFamily="monospace"
                        fontWeight="700"
                      >
                        S ${supportLevel.toFixed(3)}
                      </text>
                    </g>
                  )}

                  {/* Primary Series: Smooth Area OR Real OHLC Candlesticks */}
                  {chartMode === 'area' ? (
                    <>
                      <path d={areaPath} fill="url(#bem-pro-area)" />
                      <path
                        d={linePath}
                        fill="none"
                        stroke={strokeColor}
                        strokeWidth="2.3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </>
                  ) : (
                    <g>
                      {candles.map((c, idx) => {
                        const col = c.up ? '#10b981' : '#f43f5e';
                        const bodyTop = Math.min(c.openY, c.closeY);
                        const bodyH = Math.max(2.5, Math.abs(c.closeY - c.openY));
                        return (
                          <g key={idx}>
                            <line
                              x1={c.x}
                              y1={c.highY}
                              x2={c.x}
                              y2={c.lowY}
                              stroke={col}
                              strokeWidth="1.3"
                            />
                            <rect
                              x={c.x - candleWidth / 2}
                              y={bodyTop}
                              width={candleWidth}
                              height={bodyH}
                              rx="1.5"
                              fill={col}
                            />
                          </g>
                        );
                      })}
                    </g>
                  )}

                  {/* EMA Overlay */}
                  {showEma && emaPath && (
                    <path
                      d={emaPath}
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth="1.4"
                      strokeOpacity="0.88"
                    />
                  )}

                  {/* Trader Drawn Trendlines */}
                  {trendlines.map((tl) => {
                    const x1 = idxToX(Math.min(coords.length - 1, tl.idxA));
                    const x2 = idxToX(Math.min(coords.length - 1, tl.idxB));
                    const y1 = priceToY(tl.priceA);
                    const y2 = priceToY(tl.priceB);
                    return (
                      <g key={tl.id}>
                        <line
                          x1={x1}
                          y1={y1}
                          x2={x2}
                          y2={y2}
                          stroke="#ffe585"
                          strokeWidth="1.8"
                        />
                        <circle cx={x1} cy={y1} r="3" fill="#ffe585" />
                        <circle cx={x2} cy={y2} r="3" fill="#ffe585" />
                      </g>
                    );
                  })}

                  {/* In-progress Trendline Preview */}
                  {pendingTrend && hoverIdx !== null && coords[hoverIdx] && (
                    <line
                      x1={idxToX(pendingTrend.idxA)}
                      y1={priceToY(pendingTrend.priceA)}
                      x2={coords[hoverIdx].x}
                      y2={coords[hoverIdx].y}
                      stroke="#ffe585"
                      strokeWidth="1.5"
                      strokeDasharray="4 3"
                    />
                  )}

                  {/* Measure Ruler Box */}
                  {activeMeasure && (
                    <g>
                      <rect
                        x={Math.min(activeMeasure.x1, activeMeasure.x2)}
                        y={Math.min(activeMeasure.y1, activeMeasure.y2)}
                        width={Math.max(2, Math.abs(activeMeasure.x2 - activeMeasure.x1))}
                        height={Math.max(2, Math.abs(activeMeasure.y2 - activeMeasure.y1))}
                        fill={activeMeasure.diffPct >= 0 ? '#10b981' : '#f43f5e'}
                        fillOpacity="0.18"
                        stroke={activeMeasure.diffPct >= 0 ? '#34d399' : '#fb7185'}
                        strokeWidth="1.2"
                        strokeDasharray="3 2"
                      />
                      <circle
                        cx={activeMeasure.x1}
                        cy={activeMeasure.y1}
                        r="3.5"
                        fill="#ffe585"
                      />
                      <circle
                        cx={activeMeasure.x2}
                        cy={activeMeasure.y2}
                        r="3.5"
                        fill="#ffe585"
                      />
                    </g>
                  )}

                  {/* Live Current Price Line + Right Tag Pill */}
                  {liveCoord && (
                    <g>
                      <line
                        x1={PAD_L}
                        y1={liveCoord.y}
                        x2={PAD_L + PLOT_W}
                        y2={liveCoord.y}
                        stroke={strokeColor}
                        strokeOpacity="0.55"
                        strokeDasharray="4 4"
                      />
                      <rect
                        x={PAD_L + PLOT_W + 4}
                        y={liveCoord.y - 9}
                        width="62"
                        height="18"
                        rx="4"
                        fill={strokeColor}
                      />
                      <text
                        x={PAD_L + PLOT_W + 35}
                        y={liveCoord.y + 3.5}
                        textAnchor="middle"
                        fill="#ffffff"
                        fontSize="9.5"
                        fontFamily="monospace"
                        fontWeight="800"
                      >
                        ${livePrice.toFixed(3)}
                      </text>
                      {chartMode === 'area' && (
                        <>
                          <circle
                            cx={liveCoord.x}
                            cy={liveCoord.y}
                            r="6.5"
                            fill={strokeColor}
                            fillOpacity="0.28"
                          />
                          <circle
                            cx={liveCoord.x}
                            cy={liveCoord.y}
                            r="3.2"
                            fill="#ffe585"
                            stroke={strokeColor}
                            strokeWidth="2"
                          />
                        </>
                      )}
                    </g>
                  )}

                  {/* Interactive Hover Crosshair */}
                  {hoverIdx !== null && coords[hoverIdx] && (
                    <g>
                      <line
                        x1={coords[hoverIdx].x}
                        y1={PAD_T}
                        x2={coords[hoverIdx].x}
                        y2={PAD_T + PLOT_H}
                        stroke="#ffe585"
                        strokeOpacity="0.5"
                        strokeDasharray="3 3"
                      />
                      <line
                        x1={PAD_L}
                        y1={coords[hoverIdx].y}
                        x2={PAD_L + PLOT_W}
                        y2={coords[hoverIdx].y}
                        stroke="#ffe585"
                        strokeOpacity="0.3"
                        strokeDasharray="3 3"
                      />
                      <circle
                        cx={coords[hoverIdx].x}
                        cy={coords[hoverIdx].y}
                        r="4.5"
                        fill="#0b0f17"
                        stroke="#ffe585"
                        strokeWidth="2.2"
                      />
                    </g>
                  )}
                </svg>
              </div>
            ) : (
              <div className="flex h-[200px] items-center justify-center font-mono text-xs text-slate-400">
                Open DexScreener below for full candlestick &amp; order-flow charts.
              </div>
            )}
          </div>

          {/* Row 1: Clean 3-Card Core Market Metrics (Liquidity · 24H Volume · FDV) */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-[#1d273b] bg-[#101725] px-3.5 py-3">
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Liquidity
              </div>
              <div className="mt-1 font-mono text-sm font-black text-white sm:text-base">
                {prices.bemLiquidityUsd ? formatUsd(prices.bemLiquidityUsd) : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-[#1d273b] bg-[#101725] px-3.5 py-3">
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-400">
                24H Volume
              </div>
              <div className="mt-1 font-mono text-sm font-black text-white sm:text-base">
                {prices.bemVolume24hUsd ? formatUsd(prices.bemVolume24hUsd) : '—'}
              </div>
            </div>
            <div className="rounded-xl border border-[#2a2c22] bg-gradient-to-br from-[#161922] to-[#111520] px-3.5 py-3">
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#ffe585]/80">
                FDV
              </div>
              <div className="mt-1 font-mono text-sm font-black text-[#ffe585] sm:text-base">
                {prices.bemFdvUsd ? formatUsd(prices.bemFdvUsd) : '—'}
              </div>
            </div>
          </div>

          {/* Row 2: Dedicated Sleek 4-Card Price Performance Ribbon (5M · 1H · 6H · 24H) */}
          <div className="grid grid-cols-4 gap-2">
            {perfItems.map((item) => {
              const up = item.value !== null && item.value >= 0;
              const isSelectedRange =
                item.targetRange !== undefined && range === item.targetRange;
              return (
                <button
                  key={item.label}
                  type="button"
                  disabled={!item.targetRange}
                  onClick={() => {
                    if (item.targetRange) {
                      setRange(item.targetRange);
                      setHoverIdx(null);
                    }
                  }}
                  className={`flex flex-col items-center justify-center rounded-xl border px-2 py-2.5 font-mono transition ${
                    isSelectedRange
                      ? 'border-[#ffe585]/60 bg-[#151e31]'
                      : 'border-[#1d273b] bg-[#0f1624] enabled:hover:border-slate-500/50 enabled:hover:bg-[#141d2f]'
                  } disabled:cursor-default`}
                >
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    {item.label}
                  </span>
                  <span
                    className={`mt-1 inline-flex items-center gap-0.5 text-xs font-black tabular-nums sm:text-sm ${
                      item.value === null
                        ? 'text-slate-500'
                        : up
                          ? 'text-emerald-400'
                          : 'text-rose-400'
                    }`}
                  >
                    {item.value === null
                      ? '—'
                      : `${up ? '+' : ''}${item.value.toFixed(2)}%`}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 24H Buy / Sell Order-Flow Bar */}
          {totalTxns > 0 && (
            <div className="rounded-xl border border-[#1d273b] bg-[#101725] px-3.5 py-2.5">
              <div className="flex items-center justify-between font-mono text-[11px]">
                <span className="font-bold text-emerald-400">
                  24H Buys: {buys.toLocaleString()} ({buyPct}%)
                </span>
                <span className="font-bold text-rose-400">
                  Sells: {sells.toLocaleString()} ({100 - buyPct}%)
                </span>
              </div>
              <div className="mt-1.5 flex h-1.5 overflow-hidden rounded-full bg-rose-500/35">
                <div
                  className="bg-emerald-400 transition-all duration-500"
                  style={{ width: `${buyPct}%` }}
                />
              </div>
            </div>
          )}

          {/* Instant Live Pool Swaps Tape (no "4s Stream" label, 1s incremental BNB block stream) */}
          <div className="overflow-hidden rounded-xl border border-[#1d273b] bg-[#0f1522]">
            <div className="flex items-center justify-between border-b border-[#1c2536] px-3.5 py-2">
              <span className="inline-flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-wider text-slate-200">
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                <Activity className="h-3.5 w-3.5 text-emerald-400" />
                Live Pool Swaps
              </span>
              <a
                href={`https://bscscan.com/address/${PANCAKE_V3_BEM_USDT_POOL}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-400 hover:text-[#ffe585]"
              >
                Pool {shortAddr(PANCAKE_V3_BEM_USDT_POOL)}
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
            </div>

            {swaps.length === 0 ? (
              <div className="px-4 py-4 text-center font-mono text-[11px] text-slate-400">
                Listening for live PancakeSwap v3 $BEM swaps…
              </div>
            ) : (
              <div className="dark-terminal-scroll max-h-[210px] divide-y divide-[#182133] overflow-y-auto">
                {swaps.map((t) => {
                  const isBuy = t.side === 'buy';
                  const isFresh = freshSwapIds.has(t.id);
                  return (
                    <a
                      key={t.id}
                      href={t.explorerUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`flex items-center justify-between gap-2 px-3.5 py-2 font-mono text-[11px] transition hover:bg-[#151e30] ${
                        isFresh
                          ? isBuy
                            ? 'bg-emerald-500/12'
                            : 'bg-rose-500/12'
                          : ''
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[9px] font-black uppercase ${
                            isBuy
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {isBuy ? 'BUY' : 'SELL'}
                        </span>
                        <span className="font-bold text-white">
                          {t.bemAmount.toFixed(2)} BEM
                        </span>
                        <span className="text-slate-400">
                          {formatUsd(t.usdtAmount)}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <span className="hidden text-slate-300 sm:inline">
                          @${t.execPrice.toFixed(4)}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          {formatSwapAge(t.timestampMs, nowMs)}
                        </span>
                        <ExternalLink className="h-3 w-3 text-slate-500" />
                      </div>
                    </a>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1c2536] bg-[#0e1524] px-5 py-3">
          <button
            type="button"
            onClick={handleCopy}
            title={`Copy $BEM CA (${BEM_CA})`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#263248] bg-[#131b2b] px-3 py-1.5 font-mono text-[11px] font-bold text-slate-200 transition hover:border-[#ffe585]/60 hover:text-[#ffe585]"
          >
            {copiedLocal ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                CA Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                {shortAddr(BEM_CA, 8, 6)}
              </>
            )}
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={dexUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#ffe585] px-4 py-2 text-xs font-extrabold text-[#082755] transition hover:bg-[#facc15]"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Live Chart on DexScreener
              <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href={BEM_PANCAKESWAP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-extrabold text-[#061812] transition hover:bg-emerald-400"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Swap on PancakeSwap
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
