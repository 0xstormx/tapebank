import {
  ArrowRight,
  Calculator,
  Coins,
  ExternalLink,
  Flame,
  HardDrive,
  Loader2,
  RefreshCw,
  Search,
  ShoppingBag,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { type Address, isAddress } from 'viem';
import { TAPE_CHAINS } from '../config/tapeout';
import type { MarketPrices } from '../services/prices';
import { formatRelativeAge } from '../services/radar';
import {
  fetchRigMarketSnapshot,
  fetchWalletRigHoldings,
  type RigMarketSnapshot,
  type WalletRigSummary,
} from '../services/rigMarket';
import type { WalletSession } from '../services/wallet';
import { formatToken, formatUsd, shortAddr } from '../utils/format';

interface RigDeskViewProps {
  prices: MarketPrices | null;
  walletSession: WalletSession | null;
  onInspectAddress: (addr: string) => void;
}

export function RigDeskView({
  prices,
  walletSession,
  onInspectAddress,
}: RigDeskViewProps) {
  const [snapshot, setSnapshot] = useState<RigMarketSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Interactive ROI Calculator state
  const [rigCountInput, setRigCountInput] = useState('1');
  const [entryPriceBnb, setEntryPriceBnb] = useState('');
  const [activePoolPct, setActivePoolPct] = useState(85);

  // Wallet Rig Checker state
  const [walletInput, setWalletInput] = useState('');
  const [checkingWallet, setCheckingWallet] = useState(false);
  const [walletResult, setWalletResult] = useState<WalletRigSummary | null>(null);
  const [walletErr, setWalletErr] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  const pricesRef = useRef(prices);
  pricesRef.current = prices;
  const hasLoadedOnceRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadMarket = useCallback(async (force = false, silent = false) => {
    const p = pricesRef.current;
    if (!p) return;
    if (!silent) {
      setLoading((prev) => (force ? prev : true));
      setError(null);
    }
    try {
      const snap = await fetchRigMarketSnapshot(p, force);
      if (!mountedRef.current) return;
      setSnapshot(snap);
      setEntryPriceBnb((prev) => {
        if (prev) return prev;
        const ref = snap.avgSaleBnb ?? snap.floorSaleBnb ?? 0.12;
        return ref.toFixed(4);
      });
    } catch (err) {
      if (!mountedRef.current) return;
      if (!silent) {
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to load BNB Mining Rig market data.'
        );
      }
    } finally {
      if (mountedRef.current && !silent) setLoading(false);
    }
  }, []);

  // Load once as soon as prices arrive, then silently auto-sync every 20s (no 3s spinner blink!)
  useEffect(() => {
    if (!prices || hasLoadedOnceRef.current) return;
    hasLoadedOnceRef.current = true;
    void loadMarket(false, false);
  }, [prices, loadMarket]);

  useEffect(() => {
    const tick = window.setInterval(() => {
      if (!document.hidden) setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    const sync = window.setInterval(() => {
      if (!document.hidden && pricesRef.current) {
        void loadMarket(true, true);
      }
    }, 20_000);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(sync);
    };
  }, [loadMarket]);

  const handleCheckWalletRigs = async (targetRaw: string) => {
    const cleaned = targetRaw.trim();
    if (!isAddress(cleaned)) {
      setWalletErr('Enter a valid 0x BNB wallet address.');
      return;
    }
    setWalletErr(null);
    setCheckingWallet(true);
    try {
      const summary = await fetchWalletRigHoldings(cleaned as Address);
      setWalletResult(summary);
      if (summary.rigCount > 0) {
        setRigCountInput(String(summary.rigCount));
      }
    } catch (err) {
      setWalletErr(
        err instanceof Error ? err.message : 'Failed to query wallet Rig NFT balance.'
      );
    } finally {
      setCheckingWallet(false);
    }
  };

  const bnbUsd = prices?.bnbUsd ?? 600;
  const bemUsd = prices?.bemUsd ?? 0;
  const totalRigs = snapshot?.totalMintedRigs ?? 18_727;
  const effectiveActiveRigs = Math.max(1, Math.round((totalRigs * activePoolPct) / 100));
  const dailyBemPerRig =
    snapshot && snapshot.emittedBem24h > 0
      ? snapshot.emittedBem24h / effectiveActiveRigs
      : 0;

  const userRigs = Math.max(1, Number(rigCountInput) || 1);
  const unitEntryBnb = Math.max(0, Number(entryPriceBnb) || 0);
  const totalCostBnb = userRigs * unitEntryBnb;
  const totalCostUsd = totalCostBnb * bnbUsd;

  const dailyBem = dailyBemPerRig * userRigs;
  const dailyUsd = dailyBem * bemUsd;
  const monthlyBem = dailyBem * 30;
  const monthlyUsd = dailyUsd * 30;
  const paybackDays =
    dailyUsd > 0 && totalCostUsd > 0 ? Math.ceil(totalCostUsd / dailyUsd) : null;
  const estApr =
    totalCostUsd > 0 && dailyUsd > 0
      ? ((dailyUsd * 365) / totalCostUsd) * 100
      : null;

  return (
    <div className="space-y-4">
      {/* Hero Banner */}
      <div className="glass-panel rounded-xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[#171717]/15 bg-[#ffe585] px-2.5 py-0.5 font-mono text-[10px] font-extrabold uppercase tracking-wider text-[#161a1e]">
                <HardDrive className="h-3 w-3" />
                MINING RIG DESK · BNB MAINNET
              </span>
              <a
                href={`${TAPE_CHAINS.bnb.explorerUrl}/token/${TAPE_CHAINS.bnb.contracts.rigNft}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-mono text-[11px] text-[#59636d] hover:text-[#161a1e] hover:underline"
              >
                Rig Contract {shortAddr(TAPE_CHAINS.bnb.contracts.rigNft!)}
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
            <h1 className="mt-2 text-xl font-extrabold tracking-tight text-[#161a1e] sm:text-2xl">
              Mining Rig Market &amp; $BEM ROI Calculator
            </h1>
            <p className="mt-1 max-w-2xl text-xs text-[#59636d]">
              Real on-chain BNB Rig sale prices, live 24h $BEM PoD network
              emission, wallet Rig balance lookup &amp; break-even estimator.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void loadMarket(true, false)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border-[1.5px] border-[#171717] bg-white px-3.5 py-2 text-xs font-bold text-[#161a1e] transition hover:bg-[#171717] hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {/* 4 Real On-Chain Market Stats */}
        {loading && !snapshot ? (
          <div className="mt-4 flex items-center justify-center gap-2 rounded-xl border border-[#e5e4de] bg-[#faf9f5] py-10 font-mono text-xs text-[#6b7280]">
            <Loader2 className="h-5 w-5 animate-spin text-[#161a1e]" />
            Scanning BNB Rig sales &amp; 24h $BEM emission on-chain…
          </div>
        ) : (
          snapshot && (
            <div className="mt-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
              <div className="rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-3">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#6b7280]">
                  <span>Total Rigs Minted</span>
                  <HardDrive className="h-3.5 w-3.5 text-[#161a1e]" />
                </div>
                <div className="mt-1 font-mono text-lg font-extrabold text-[#161a1e]">
                  {snapshot.totalMintedRigs.toLocaleString('en-US')}
                </div>
                <div className="font-mono text-[10px] text-[#6b7280]">
                  +{snapshot.newRigs24h} minted in 24h
                </div>
              </div>

              <div className="rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-3">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#6b7280]">
                  <span>Recent Floor / Avg</span>
                  <ShoppingBag className="h-3.5 w-3.5 text-[#1F72EA]" />
                </div>
                <div className="mt-1 font-mono text-lg font-extrabold text-[#161a1e]">
                  {snapshot.floorSaleBnb !== null
                    ? `${snapshot.floorSaleBnb.toFixed(4)} BNB`
                    : 'No sales (24h)'}
                </div>
                <div className="font-mono text-[10px] text-[#6b7280]">
                  {snapshot.avgSaleBnb !== null
                    ? `Avg ${snapshot.avgSaleBnb.toFixed(4)} BNB (${formatUsd(snapshot.avgSaleBnb * bnbUsd)})`
                    : 'Waiting for next Rig buy'}
                </div>
              </div>

              <div className="rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-3">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#6b7280]">
                  <span>24H $BEM Emission</span>
                  <Flame className="h-3.5 w-3.5 text-[#d99b00]" />
                </div>
                <div className="mt-1 font-mono text-lg font-extrabold text-emerald-700">
                  {formatToken(snapshot.emittedBem24h, 1)} BEM
                </div>
                <div className="font-mono text-[10px] text-[#6b7280]">
                  {formatUsd(
                    bemUsd > 0
                      ? snapshot.emittedBem24h * bemUsd
                      : snapshot.emittedUsd24h
                  )}{' '}
                  mined in 24h
                </div>
              </div>

              <div className="rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-3">
                <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#6b7280]">
                  <span>Est. Yield / Rig</span>
                  <TrendingUp className="h-3.5 w-3.5 text-emerald-700" />
                </div>
                <div className="mt-1 font-mono text-lg font-extrabold text-[#161a1e]">
                  {dailyBemPerRig.toFixed(3)} BEM/d
                </div>
                <div className="font-mono text-[10px] text-[#6b7280]">
                  {formatUsd(dailyBemPerRig * bemUsd)} / day (@ {activePoolPct}% active)
                </div>
              </div>
            </div>
          )
        )}

        {error && (
          <div className="mt-3 rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs font-medium text-rose-800">
            {error}
          </div>
        )}
      </div>

      {/* Main 2-Column Desk: ROI Calculator + Wallet Checker & Live Sales */}
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-12">
        {/* Left: Interactive Rig ROI Calculator (5 cols) */}
        <div className="glass-panel space-y-4 rounded-xl p-5 xl:col-span-5">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#161a1e]">
              <Calculator className="h-4 w-4 text-[#161a1e]" />
              Live PoD Rig ROI Calculator
            </h2>
            <p className="mt-0.5 text-[11px] text-[#6b7280]">
              Based on actual 24h BNB $BEM emission ({formatToken(snapshot?.emittedBem24h ?? 0, 0)} BEM/d) &amp; live ${bemUsd.toFixed(4)} price.
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="font-mono text-[10px] font-bold uppercase text-[#59636d]">
                  Number of Mining Rigs
                </label>
                <div className="flex gap-1">
                  {[1, 5, 10, 25, 50].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setRigCountInput(String(n))}
                      className={`rounded px-2 py-0.5 font-mono text-[10px] font-bold transition ${
                        Number(rigCountInput) === n
                          ? 'bg-[#171717] text-white'
                          : 'border border-[#dfded8] bg-[#faf9f5] text-[#59636d] hover:border-[#171717]'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="number"
                min={1}
                max={10000}
                value={rigCountInput}
                onChange={(e) => setRigCountInput(e.target.value)}
                className="w-full rounded-lg border border-[#d4d3cd] bg-white px-3 py-2 font-mono text-sm font-bold text-[#161a1e] focus:border-[#171717] focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between">
                <label className="font-mono text-[10px] font-bold uppercase text-[#59636d]">
                  Rig Entry Price (BNB each)
                </label>
                {snapshot?.floorSaleBnb && (
                  <button
                    type="button"
                    onClick={() =>
                      setEntryPriceBnb(snapshot.floorSaleBnb!.toFixed(4))
                    }
                    className="font-mono text-[10px] font-bold text-sky-700 hover:underline"
                  >
                    Use Floor ({snapshot.floorSaleBnb.toFixed(4)})
                  </button>
                )}
              </div>
              <input
                type="number"
                step="0.005"
                min={0}
                value={entryPriceBnb}
                onChange={(e) => setEntryPriceBnb(e.target.value)}
                className="w-full rounded-lg border border-[#d4d3cd] bg-white px-3 py-2 font-mono text-sm font-bold text-[#161a1e] focus:border-[#171717] focus:outline-none"
              />
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between font-mono text-[10px]">
                <span className="font-bold uppercase text-[#59636d]">
                  Active Network Rigs Share
                </span>
                <span className="font-bold text-[#161a1e]">
                  {activePoolPct}% ({effectiveActiveRigs.toLocaleString()} rigs)
                </span>
              </div>
              <input
                type="range"
                min={50}
                max={100}
                step={5}
                value={activePoolPct}
                onChange={(e) => setActivePoolPct(Number(e.target.value))}
                className="w-full accent-[#171717]"
              />
            </div>
          </div>

          {/* Output Breakdown Plate */}
          <div className="rounded-xl border-[1.5px] border-[#171717] bg-[#161819] p-4 text-white">
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5 font-mono text-xs">
              <span className="text-neutral-300">Total Cost ({userRigs} Rigs)</span>
              <span className="font-extrabold text-[#ffe585]">
                {totalCostBnb.toFixed(3)} BNB · {formatUsd(totalCostUsd)}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3 font-mono">
              <div>
                <div className="text-[10px] uppercase text-neutral-400">
                  Daily Reward
                </div>
                <div className="mt-0.5 text-base font-extrabold text-emerald-300">
                  {dailyBem.toFixed(2)} BEM
                </div>
                <div className="text-[11px] text-neutral-300">
                  {formatUsd(dailyUsd)} / day
                </div>
              </div>

              <div>
                <div className="text-[10px] uppercase text-neutral-400">
                  Monthly (30d)
                </div>
                <div className="mt-0.5 text-base font-extrabold text-white">
                  {monthlyBem.toFixed(1)} BEM
                </div>
                <div className="text-[11px] text-neutral-300">
                  {formatUsd(monthlyUsd)} / mo
                </div>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-white/10 pt-2.5 font-mono text-xs">
              <span className="text-neutral-300">
                Est. Break-Even:{' '}
                <strong className="text-[#ffe585]">
                  {paybackDays !== null ? `${paybackDays} days` : '—'}
                </strong>
              </span>
              <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                {estApr !== null ? `${estApr.toFixed(0)}% APR` : '—'}
              </span>
            </div>
          </div>
        </div>

        {/* Right: Wallet Rig Lookup + Live On-Chain Rig Sales (7 cols) */}
        <div className="space-y-4 xl:col-span-7">
          {/* Wallet Mining Rig Checker */}
          <div className="glass-panel rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-extrabold text-[#161a1e]">
                <Wallet className="h-4 w-4 text-[#161a1e]" />
                Check Wallet Mining Rigs
              </h2>
              {walletSession && (
                <button
                  type="button"
                  onClick={() => {
                    setWalletInput(walletSession.address);
                    void handleCheckWalletRigs(walletSession.address);
                  }}
                  className="rounded-md border border-[#171717] bg-[#ffe585] px-2.5 py-1 font-mono text-[10px] font-bold text-[#161a1e]"
                >
                  Check Connected ({shortAddr(walletSession.address)})
                </button>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleCheckWalletRigs(walletInput);
              }}
              className="mt-3 flex gap-2"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#6b7280]" />
                <input
                  value={walletInput}
                  onChange={(e) => {
                    setWalletInput(e.target.value);
                    setWalletErr(null);
                  }}
                  placeholder="Paste any 0x BNB wallet to inspect Rig count & yield…"
                  className="w-full rounded-lg border border-[#d4d3cd] bg-white py-2 pr-3 pl-9 font-mono text-xs text-[#161a1e] focus:border-[#171717] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={checkingWallet}
                className="inline-flex items-center gap-1.5 rounded-lg border-[1.5px] border-[#171717] bg-[#171717] px-4 py-2 text-xs font-bold text-white hover:bg-[#30302f] disabled:opacity-50"
              >
                {checkingWallet ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  'Check'
                )}
              </button>
            </form>

            {walletErr && (
              <p className="mt-2 text-xs font-medium text-rose-600">{walletErr}</p>
            )}

            {walletResult && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#171717] bg-[#fffdf0] px-4 py-3">
                <div>
                  <div className="font-mono text-xs font-bold text-[#161a1e]">
                    {shortAddr(walletResult.address, 10, 6)} holds{' '}
                    <span className="rounded bg-[#ffe585] px-1.5 py-0.5 text-sm font-extrabold">
                      {walletResult.rigCount.toLocaleString()} Rig
                      {walletResult.rigCount === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 font-mono text-[11px] text-emerald-700">
                    <Coins className="h-3.5 w-3.5" />
                    Est. {(walletResult.rigCount * dailyBemPerRig).toFixed(2)} BEM/day (
                    {formatUsd(walletResult.rigCount * dailyBemPerRig * bemUsd)}/day)
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onInspectAddress(walletResult.address)}
                    className="rounded-lg border border-[#171717] bg-white px-3 py-1.5 text-xs font-bold text-[#161a1e] hover:bg-[#171717] hover:text-white"
                  >
                    Full Portfolio
                  </button>
                  <a
                    href={walletResult.explorerNftUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg border border-[#d4d3cd] bg-white px-3 py-1.5 text-xs font-semibold text-[#161a1e] hover:border-[#171717]"
                  >
                    BscScan <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            )}
          </div>

          {/* Live On-Chain Rig Sales Feed */}
          <div className="glass-panel overflow-hidden rounded-xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5e4de] bg-[#faf9f5] px-4 py-2.5">
              <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold uppercase tracking-wider text-[#161a1e]">
                <ShoppingBag className="h-3.5 w-3.5 text-[#1F72EA]" />
                Recent On-Chain Rig Buys (24H)
              </span>
              {snapshot && snapshot.saleCount > 0 && (
                <span className="font-mono text-[11px] font-semibold text-[#59636d]">
                  {snapshot.saleCount} sales · {snapshot.volumeBnb.toFixed(3)} BNB vol
                </span>
              )}
            </div>

            {!snapshot || snapshot.recentSales.length === 0 ? (
              <div className="px-6 py-12 text-center text-xs text-[#6b7280]">
                No marketplace Rig sales detected in the last 24 hours on BNB Smart Chain.
              </div>
            ) : (
              <div className="max-h-[340px] overflow-auto">
                <table className="w-full min-w-[460px] text-left font-mono text-xs">
                  <thead className="sticky top-0 z-10 border-b border-[#e5e4de] bg-[#faf9f5] text-[10px] uppercase text-[#6b7280]">
                    <tr>
                      <th className="px-4 py-2.5">Rig</th>
                      <th className="px-4 py-2.5">Buy Price</th>
                      <th className="px-4 py-2.5">Seller → Buyer</th>
                      <th className="px-4 py-2.5 text-right">Time / Tx</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#efeee8] bg-white">
                    {snapshot.recentSales.map((s) => (
                      <tr key={s.id} className="transition hover:bg-[#fff9db]/45">
                        <td className="px-4 py-2.5 font-bold text-[#161a1e]">
                          <span className="rounded bg-[#ffe585] px-1.5 py-0.5 text-[10px] font-extrabold text-[#082755]">
                            BUY
                          </span>{' '}
                          Rig #{s.tokenId.toLocaleString()}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-bold text-emerald-700">
                            {s.priceBnb.toFixed(4)} BNB
                          </div>
                          <div className="text-[10px] text-[#6b7280]">
                            {formatUsd(s.priceBnb * bnbUsd)}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-[11px]">
                          <div className="flex flex-wrap items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onInspectAddress(s.seller)}
                              className="text-[#59636d] hover:text-[#161a1e] hover:underline"
                            >
                              {shortAddr(s.seller)}
                            </button>
                            <ArrowRight className="h-3 w-3 text-[#9ca3af]" />
                            <button
                              type="button"
                              onClick={() => onInspectAddress(s.buyer)}
                              className="font-semibold text-sky-700 hover:underline"
                            >
                              {shortAddr(s.buyer)}
                            </button>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          <div className="font-sans text-[10px] font-semibold text-emerald-700">
                            {s.eventTimestamp
                              ? formatRelativeAge(Math.max(0, nowSec - s.eventTimestamp))
                              : s.ageLabel}
                          </div>
                          <a
                            href={s.explorerUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[10px] text-[#6b7280] hover:text-[#161a1e]"
                          >
                            #{String(s.blockNumber).slice(-5)}
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
