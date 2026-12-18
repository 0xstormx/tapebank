import {
  Activity,
  ArrowDownWideNarrow,
  ArrowRight,
  Check,
  ChevronDown,
  Clock,
  Cpu,
  ExternalLink,
  Flame,
  HardDrive,
  Loader2,
  Radar,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { type ChainKey, TAPE_CHAINS } from '../config/tapeout';
import {
  formatDeployAge,
  formatRelativeAge,
  type LiveRadarData,
  WHALE_MIN_BEM,
} from '../services/radar';
import { formatToken, shortAddr } from '../utils/format';

type RowLimit = 5 | 10 | 20;

function RowsLimitMenu({
  value,
  onChange,
  ariaLabel,
}: {
  value: RowLimit;
  onChange: (next: RowLimit) => void;
  ariaLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] font-bold transition ${
          open
            ? 'border-[#171717] bg-[#161819] text-[#ffe585]'
            : 'border-[#d4d3cd] bg-white text-[#161a1e] shadow-2xs hover:border-[#171717] hover:bg-[#ffe585]/45'
        }`}
      >
        <span>Show {value}</span>
        <ChevronDown
          className={`h-3 w-3 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          className="absolute right-0 z-30 mt-1.5 w-32 overflow-hidden rounded-xl border border-[#2a3140] bg-[#161819] p-1 font-mono text-[11px] text-white shadow-xl"
        >
          {([5, 10, 20] as const).map((n) => {
            const active = value === n;
            return (
              <button
                key={n}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => {
                  onChange(n);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left font-bold transition ${
                  active
                    ? 'bg-[#ffe585] text-[#082755]'
                    : 'text-slate-200 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span>Latest {n}</span>
                {active && <Check className="h-3 w-3 stroke-[2.5]" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface LiveRadarViewProps {
  data: LiveRadarData | null;
  loading: boolean;
  onRefresh: () => void;
  onInspectAddress: (query: string) => void;
}

export function LiveRadarView({
  data,
  loading,
  onRefresh,
  onInspectAddress,
}: LiveRadarViewProps) {
  const [chainFilter, setChainFilter] = useState<'all' | ChainKey>('all');
  const [feedMode, setFeedMode] = useState<'latest' | 'nfts' | 'rigs' | 'whales'>('latest');
  const [feedLimit, setFeedLimit] = useState<5 | 10 | 20>(5);
  const [cpuLimit, setCpuLimit] = useState<5 | 10 | 20>(5);
  const [newIds, setNewIds] = useState<Set<string>>(new Set());
  const seenIdsRef = useRef<Set<string>>(new Set());
  const [newCpuKeys, setNewCpuKeys] = useState<Set<string>>(new Set());
  const seenCpuKeysRef = useRef<Set<string>>(new Set());
  const clearHighlightTimerRef = useRef<number | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  // 1-second live relative timestamp heartbeat so every feed row ticks in real time
  useEffect(() => {
    const t = window.setInterval(() => {
      if (!document.hidden) setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    return () => {
      if (clearHighlightTimerRef.current !== null) {
        window.clearTimeout(clearHighlightTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!data) return;
    const allIds = [
      ...data.activities.map((a) => a.id),
      ...data.circuitNfts.map((n) => n.id),
      ...data.rigMoves.map((r) => r.id),
      ...data.whaleMoves.map((w) => w.id),
    ];
    const cpuKeys = data.newestCpus.map((c) => `${c.chain}-${c.cpuIndex}`);

    if (seenIdsRef.current.size === 0) {
      seenIdsRef.current = new Set(allIds);
      seenCpuKeysRef.current = new Set(cpuKeys);
      return;
    }

    const fresh = new Set<string>();
    for (const id of allIds) {
      if (!seenIdsRef.current.has(id)) {
        fresh.add(id);
        seenIdsRef.current.add(id);
      }
    }

    if (seenIdsRef.current.size > 400) {
      seenIdsRef.current = new Set([
        ...allIds,
        ...Array.from(seenIdsRef.current).slice(-200),
      ]);
    }

    const freshCpus = new Set<string>();
    for (const ck of cpuKeys) {
      if (!seenCpuKeysRef.current.has(ck)) {
        freshCpus.add(ck);
        seenCpuKeysRef.current.add(ck);
      }
    }

    if (fresh.size > 0 || freshCpus.size > 0) {
      if (fresh.size > 0) setNewIds(fresh);
      if (freshCpus.size > 0) setNewCpuKeys(freshCpus);
      if (clearHighlightTimerRef.current !== null) {
        window.clearTimeout(clearHighlightTimerRef.current);
      }
      clearHighlightTimerRef.current = window.setTimeout(() => {
        setNewIds(new Set());
        setNewCpuKeys(new Set());
        clearHighlightTimerRef.current = null;
      }, 8000);
    }
  }, [data]);

  if (loading && !data) {
    return (
      <div className="glass-panel flex flex-col items-center justify-center rounded-xl py-20 text-center">
        <Loader2 className="h-7 w-7 animate-spin text-[#161a1e]" />
        <p className="mt-3 text-sm font-bold text-[#161a1e]">
          Scanning live blocks on BNB, X Layer &amp; Base…
        </p>
        <p className="mt-1 font-mono text-xs text-[#6b7280]">
          Pulling newest deployed CPUs, $BEM supply metrics &amp; whale transfers directly from RPC.
        </p>
      </div>
    );
  }

  if (!data) return null;

  const filteredCpus =
    chainFilter === 'all'
      ? data.newestCpus
      : data.newestCpus.filter((c) => c.chain === chainFilter);
  const visibleCpus = filteredCpus.slice(0, cpuLimit);

  const sourceList =
    feedMode === 'latest'
      ? data.activities
      : feedMode === 'nfts'
        ? data.circuitNfts
        : feedMode === 'rigs'
          ? data.rigMoves
          : data.whaleMoves;
  const filteredActivities =
    chainFilter === 'all'
      ? sourceList
      : sourceList.filter((a) => a.chain === chainFilter);
  const visibleActivities = filteredActivities.slice(0, feedLimit);

  const liveAgeFor = (
    eventTs?: number,
    deployedAt?: number,
    fallback?: string
  ): string | null => {
    const ts = eventTs ?? deployedAt;
    if (ts && ts > 0) {
      const diff = Math.max(0, nowSec - ts);
      return deployedAt && !eventTs
        ? formatDeployAge(deployedAt)
        : formatRelativeAge(diff);
    }
    return fallback ?? null;
  };

  return (
    <div className="space-y-3">
      {/* Compact Editorial Hero Strip so Feed + Newest CPUs sit high and cleanly in view */}
      <div className="glass-panel rounded-xl px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="saleor-vision-pill">
                <span className="saleor-vision-pill-inner">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-600" />
                  <Radar className="h-3 w-3 text-[#161a1e]" />
                  LIVE · MAINNET
                </span>
              </span>
              <h2 className="text-lg font-extrabold tracking-[-0.03em] text-[#161a1e] sm:text-xl">
                All-Chain Live Tracker
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#59636d]">
              Real-time $BEM transfers, whale moves, Rig buys &amp; new CPUs across BNB, X Layer &amp; Base.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'bnb', 'xlayer', 'base'] as const).map((key) => (
              <button
                key={key}
                onClick={() => setChainFilter(key)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition ${
                  chainFilter === key
                    ? 'border-[1.5px] border-[#171717] bg-[#171717] text-white'
                    : 'border border-[#d9d8d2] bg-[#faf9f5] text-[#59636d] hover:border-[#171717] hover:bg-[#ffe585]/55 hover:text-[#161a1e]'
                }`}
              >
                {key === 'all' ? 'All Chains' : TAPE_CHAINS[key].shortName}
              </button>
            ))}

            <button
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex w-[88px] items-center justify-center gap-1.5 rounded-md border-[1.5px] border-[#171717] bg-white px-2.5 py-1.5 text-xs font-bold text-[#161a1e] transition hover:bg-[#171717] hover:text-white disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`}
              />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Compact $BEM Mining Progress */}
        <div className="mt-2.5 rounded-lg border border-[#e5e4de] bg-[#faf9f5] px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <Flame className="h-3.5 w-3.5 text-[#d99b00]" />
              <span className="font-bold text-[#161a1e]">
                $BEM Mining Progress
              </span>
              <span className="rounded border border-[#dfded8] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[#59636d]">
                21M cap · 8 decimals
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-[#4b5563]">
              <span>
                <span className="font-bold text-[#161a1e]">
                  {formatToken(data.bemSupply.bnbSupply, 2)}
                </span>{' '}
                BNB
              </span>
              <span className="text-[#9ca3af]">·</span>
              <span>
                <span className="font-bold text-[#161a1e]">
                  {formatToken(data.bemSupply.xlayerSupply, 2)}
                </span>{' '}
                X Layer
              </span>
              <span className="rounded bg-[#ffe585] px-1.5 py-0.5 text-[10px] font-bold text-[#161a1e]">
                {data.bemSupply.minedPct.toFixed(2)}% mined
              </span>
            </div>
          </div>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#e9e8e0]">
            <div
              className="h-full rounded-full bg-[#f0b90b] transition-all duration-700"
              style={{ width: `${Math.max(2, data.bemSupply.minedPct)}%` }}
            />
          </div>
        </div>
      </div>

      {/* Main Live Grid */}
      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-5">
        {/* Multichain Activity & Whale Feed */}
        <div className="glass-panel rounded-xl p-3.5 xl:col-span-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="flex items-center gap-1.5 text-sm font-bold tracking-tight text-[#161a1e]">
                <Activity className="h-4 w-4 text-emerald-700" />
                Live Multichain Feed
              </h3>
              <div className="inline-flex rounded-md border border-[#d9d8d2] bg-[#f5f4ed] p-0.5 text-[11px] font-semibold">
                <button
                  onClick={() => setFeedMode('latest')}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 transition ${
                    feedMode === 'latest'
                      ? 'bg-[#171717] text-white'
                      : 'text-[#59636d] hover:text-[#161a1e]'
                  }`}
                >
                  <Clock className="h-3 w-3" />
                  Latest
                </button>
                <button
                  onClick={() => setFeedMode('nfts')}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 transition ${
                    feedMode === 'nfts'
                      ? 'bg-[#082755] font-bold text-white'
                      : 'text-[#59636d] hover:text-[#161a1e]'
                  }`}
                >
                  <Cpu className="h-3 w-3" />
                  Circuit NFT
                </button>
                <button
                  onClick={() => setFeedMode('rigs')}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 transition ${
                    feedMode === 'rigs'
                      ? 'bg-[#1F72EA] font-bold text-white'
                      : 'text-[#59636d] hover:text-[#161a1e]'
                  }`}
                >
                  <HardDrive className="h-3 w-3" />
                  Rig
                </button>
                <button
                  onClick={() => setFeedMode('whales')}
                  className={`inline-flex items-center gap-1 rounded px-2 py-1 transition ${
                    feedMode === 'whales'
                      ? 'bg-[#ffe585] font-bold text-[#161a1e]'
                      : 'text-[#59636d] hover:text-[#161a1e]'
                  }`}
                >
                  <TrendingUp className="h-3 w-3" />
                  Whales ({WHALE_MIN_BEM}+ BEM)
                </button>
              </div>
            </div>
          </div>

          {filteredActivities.length > 0 && (
            <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[#ecebe5] bg-[#faf9f5] px-3 py-1 font-mono text-[11px] text-[#59636d]">
              <span className="inline-flex items-center gap-1.5">
                <ArrowDownWideNarrow className="h-3.5 w-3.5 text-[#161a1e]" />
                <span>
                  Latest{' '}
                  <strong className="text-[#161a1e]">
                    {visibleActivities.length}
                  </strong>{' '}
                  from{' '}
                  <strong className="text-sky-700">
                    {filteredActivities.length}
                  </strong>{' '}
                  transactions
                </span>
              </span>
              <RowsLimitMenu
                value={feedLimit}
                onChange={setFeedLimit}
                ariaLabel="Transactions per view"
              />
            </div>
          )}

          {filteredActivities.length === 0 ? (
            <div className="mt-3 rounded-lg border border-[#e5e4de] bg-[#faf9f5] p-6 text-center text-xs text-[#6b7280]">
              {feedMode === 'whales'
                ? chainFilter === 'base'
                  ? 'Base has no $BEM ERC-20 token yet — switch to Latest, Circuit NFT, or All Chains.'
                  : `No whale moves ≥ ${WHALE_MIN_BEM} BEM detected on this chain in the recent 6h window.`
                : feedMode === 'rigs'
                  ? chainFilter !== 'all' && chainFilter !== 'bnb'
                    ? 'TapeOut Mining Rigs (ERC-721) are live on BNB Smart Chain — switch to BNB or All Chains.'
                    : 'No Mining Rig buys or mints found right now.'
                  : feedMode === 'nfts'
                    ? 'No Circuit NFTs found for this chain filter.'
                    : 'No live transfers found for this chain filter right now.'}
            </div>
          ) : (
            <div className="mt-2.5 overflow-x-auto rounded-lg border border-[#e5e4de]">
              <table className="w-full min-w-[460px] table-fixed text-left text-xs">
                <colgroup>
                  <col className="w-[22%]" />
                  <col className="w-[27%]" />
                  <col className="w-[34%]" />
                  <col className="w-[17%]" />
                </colgroup>
                <thead className="border-b border-[#e5e4de] bg-[#faf9f5] font-mono text-[10px] uppercase tracking-wider text-[#6b7280]">
                  <tr>
                    <th className="px-2.5 py-2 font-semibold">Chain</th>
                    <th className="px-2.5 py-2 font-semibold">Asset / Event</th>
                    <th className="px-2.5 py-2 font-semibold">From → Wallet</th>
                    <th className="px-2.5 py-2 text-right font-semibold">
                      Age / Block
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#efeee8] bg-white font-mono">
                  {visibleActivities.map((item) => {
                    const cfg = TAPE_CHAINS[item.chain];
                    const dotColor =
                      item.chain === 'xlayer' ? '#161a1e' : cfg.accent;
                    const isNew = newIds.has(item.id);
                    const liveAge = liveAgeFor(
                      item.eventTimestamp,
                      item.deployedAt,
                      item.ageLabel
                    );
                    const ageTs = item.eventTimestamp ?? item.deployedAt;
                    const isOld = Boolean(ageTs && nowSec - ageTs >= 86_400);
                    return (
                      <tr
                        key={item.id}
                        className={`transition hover:bg-[#fff9db]/45 ${
                          isNew ? 'bg-emerald-50' : ''
                        }`}
                      >
                        <td className="px-2.5 py-1.5">
                          <div className="flex flex-wrap items-center gap-1">
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: dotColor }}
                            />
                            <span className="font-sans text-[11px] font-semibold text-[#161a1e]">
                              {cfg.shortName}
                            </span>
                            {isNew && (
                              <span className="rounded bg-emerald-100 px-1 py-0.5 font-sans text-[9px] font-extrabold text-emerald-800">
                                NEW
                              </span>
                            )}
                            {(item.kind === 'bem_transfer' ||
                              item.kind === 'bem_mint') &&
                              item.sortWeight >= 100 && (
                                <span className="rounded bg-[#ffe585] px-1 py-0.5 font-sans text-[9px] font-extrabold text-[#161a1e]">
                                  MEGA
                                </span>
                              )}
                            {(item.kind === 'bem_transfer' ||
                              item.kind === 'bem_mint') &&
                              item.sortWeight >= WHALE_MIN_BEM &&
                              item.sortWeight < 100 && (
                                <span className="rounded bg-amber-100 px-1 py-0.5 font-sans text-[9px] font-bold text-amber-900">
                                  WHALE
                                </span>
                              )}
                            {item.kind === 'bem_mint' && (
                              <span className="rounded bg-emerald-100 px-1 py-0.5 font-sans text-[9px] font-bold text-emerald-800">
                                MINT
                              </span>
                            )}
                            {item.kind === 'circuit_mint' && (
                              <span className="rounded bg-sky-100 px-1 py-0.5 font-sans text-[9px] font-bold text-sky-800">
                                CIRCUIT
                              </span>
                            )}
                            {item.kind === 'rig_buy' && (
                              <span className="rounded bg-[#ffe585] px-1 py-0.5 font-sans text-[9px] font-extrabold text-[#082755]">
                                BUY
                              </span>
                            )}
                            {item.kind === 'rig_mint' && (
                              <span className="rounded bg-blue-100 px-1 py-0.5 font-sans text-[9px] font-bold text-[#082755]">
                                RIG
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-2.5 py-1.5">
                          {item.inspectTarget ? (
                            <button
                              onClick={() =>
                                onInspectAddress(item.inspectTarget!)
                              }
                              className="text-left text-[11px] font-bold text-sky-700 hover:underline"
                            >
                              {item.headline}
                            </button>
                          ) : (
                            <div className="text-[11px] font-bold text-emerald-700">
                              {item.headline}
                            </div>
                          )}
                          <div className="truncate text-[10px] text-[#6b7280]">
                            {item.subline}
                          </div>
                        </td>
                        <td className="px-2.5 py-1.5">
                          <div className="flex flex-wrap items-center gap-1 text-[11px]">
                            {item.fromAddress ? (
                              <button
                                onClick={() =>
                                  onInspectAddress(item.fromAddress!)
                                }
                                className="text-[#4b5563] hover:text-[#161a1e] hover:underline"
                                title={`Inspect ${item.fromAddress}`}
                              >
                                {shortAddr(item.fromAddress)}
                              </button>
                            ) : (
                              <span className="font-sans text-[#6b7280]">
                                {item.fromLabel}
                              </span>
                            )}
                            <ArrowRight className="h-3 w-3 text-[#9ca3af]" />
                            <button
                              onClick={() => onInspectAddress(item.toAddress)}
                              className="font-semibold text-sky-700 hover:text-sky-900 hover:underline"
                              title={`Inspect ${item.toAddress}`}
                            >
                              {shortAddr(item.toAddress)}
                            </button>
                          </div>
                        </td>
                        <td className="px-2.5 py-1.5 text-right tabular-nums">
                          {liveAge ? (
                            <div
                              title={
                                ageTs
                                  ? new Date(ageTs * 1000).toLocaleString()
                                  : undefined
                              }
                              className={`font-sans text-[10px] font-semibold ${
                                isOld ? 'text-[#6b7280]' : 'text-emerald-700'
                              }`}
                            >
                              {liveAge}
                            </div>
                          ) : item.kind === 'circuit_mint' ||
                            item.kind === 'rig_mint' ? (
                            <div className="font-sans text-[10px] text-[#9ca3af]">
                              …
                            </div>
                          ) : null}
                          {item.explorerUrl ? (
                            <a
                              href={item.explorerUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-[10px] text-[#6b7280] hover:text-[#161a1e]"
                            >
                              {item.refLabel}
                              <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                          ) : (
                            <span className="text-[10px] text-[#6b7280]">
                              {item.refLabel}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Newest Deployed CPUs */}
        <div className="glass-panel rounded-xl p-3.5 xl:col-span-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 whitespace-nowrap text-sm font-bold tracking-tight text-[#161a1e]">
              <Sparkles className="h-4 w-4 shrink-0 text-[#161a1e]" />
              Newest Deployed CPUs
            </h3>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-700">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-600" />
              Live sync
            </span>
          </div>

          <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-[#ecebe5] bg-[#faf9f5] px-3 py-1 font-mono text-[11px] text-[#59636d]">
            <span className="inline-flex items-center gap-1.5">
              <ArrowDownWideNarrow className="h-3.5 w-3.5 text-[#161a1e]" />
              <span>
                Latest{' '}
                <strong className="text-[#161a1e]">{visibleCpus.length}</strong>{' '}
                from{' '}
                <strong className="text-sky-700">{filteredCpus.length}</strong>{' '}
                CPUs
              </span>
            </span>
            <RowsLimitMenu
              value={cpuLimit}
              onChange={setCpuLimit}
              ariaLabel="Deployed CPUs per view"
            />
          </div>

          <div className="mt-2 space-y-1.5">
            {visibleCpus.map((cpu) => {
              const cfg = TAPE_CHAINS[cpu.chain];
              const dotColor = cpu.chain === 'xlayer' ? '#161a1e' : cfg.accent;
              const sampleTape = `${cpu.chain === 'bnb' ? '' : `${cpu.chain}:`}1.${cpu.cpuIndex}.tape`;
              const cpuKey = `${cpu.chain}-${cpu.cpuIndex}`;
              const isFreshCpu = newCpuKeys.has(cpuKey);
              const deployAge = cpu.deployedAt
                ? formatDeployAge(cpu.deployedAt)
                : null;
              const isRecentCpu =
                Boolean(cpu.deployedAt) && nowSec - (cpu.deployedAt ?? 0) < 86_400;
              const deployTitle = cpu.deployedAt
                ? `Deployed ${new Date(cpu.deployedAt * 1000).toLocaleString()}`
                : 'Resolving on-chain deploy time…';
              return (
                <div
                  key={cpuKey}
                  className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2.5 transition hover:border-[#171717] hover:bg-white ${
                    isFreshCpu
                      ? 'border-emerald-400 bg-emerald-50/80'
                      : 'border-[#e5e4de] bg-[#faf9f5]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: dotColor }}
                      />
                      <span className="truncate text-xs font-bold text-[#161a1e]">
                        {cpu.name}
                      </span>
                      <span className="rounded border border-[#dfded8] bg-white px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#59636d]">
                        CPU #{cpu.cpuIndex}
                      </span>
                      {isFreshCpu && (
                        <span className="rounded bg-emerald-100 px-1 py-0.5 font-sans text-[9px] font-extrabold text-emerald-800">
                          NEW
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-[#6b7280]">
                      <span>{cfg.shortName}</span>
                      <span>·</span>
                      <button
                        onClick={() => onInspectAddress(cpu.address)}
                        className="hover:text-[#161a1e] hover:underline"
                      >
                        {shortAddr(cpu.address)}
                      </button>
                      <a
                        href={`${cfg.explorerUrl}/address/${cpu.address}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`View CPU #${cpu.cpuIndex} on ${cfg.shortName} Explorer`}
                        className="inline-flex items-center text-[#9ca3af] transition hover:text-[#161a1e]"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      <span>·</span>
                      <span
                        title={deployTitle}
                        className={`inline-flex items-center gap-0.5 font-sans text-[10px] font-semibold ${
                          deployAge
                            ? isRecentCpu
                              ? 'text-emerald-700'
                              : 'text-[#6b7280]'
                            : 'text-[#9ca3af]'
                        }`}
                      >
                        <Clock className="h-2.5 w-2.5" />
                        {deployAge ?? '…'}
                      </span>
                    </div>
                  </div>

                  <button
                    onClick={() => onInspectAddress(sampleTape)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#171717] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#161a1e] transition hover:bg-[#171717] hover:text-white"
                    title={`Inspect ${sampleTape}`}
                  >
                    <Cpu className="h-3 w-3" />
                    Inspect
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
