import {
  BarChart3,
  Check,
  Copy,
  Eye,
  RefreshCw,
  Search,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { TAPE_CHAINS } from '../config/tapeout';
import type { MarketPrices } from '../services/prices';
import type { WalletSession } from '../services/wallet';
import { shortAddr } from '../utils/format';
import { BemMarketModal } from './BemMarketModal';
import { TapeBankWordmark } from './TapeBankLogo';

const BEM_CA = TAPE_CHAINS.bnb.contracts.bemToken!;

interface HeaderProps {
  prices: MarketPrices | null;
  walletSession: WalletSession | null;
  queryInput: string;
  onQueryChange: (val: string) => void;
  onSubmitSearch: () => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  onOpenWalletModal: () => void;
  onRefresh: () => void;
  refreshing: boolean;
  onGoHome: () => void;
}

export function Header({
  prices,
  walletSession,
  queryInput,
  onQueryChange,
  onSubmitSearch,
  searchInputRef,
  onOpenWalletModal,
  onRefresh,
  refreshing,
  onGoHome,
}: HeaderProps) {
  const change = prices?.bemChange24h ?? null;
  const isUp = change !== null && change >= 0;
  const [priceFlash, setPriceFlash] = useState<'up' | 'down' | null>(null);
  const [caCopied, setCaCopied] = useState(false);
  const [marketOpen, setMarketOpen] = useState(false);
  const prevBemRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const cur = prices?.bemUsd ?? 0;
    if (cur <= 0) return;
    if (prevBemRef.current !== null && cur !== prevBemRef.current) {
      setPriceFlash(cur > prevBemRef.current ? 'up' : 'down');
      const t = window.setTimeout(() => setPriceFlash(null), 1100);
      prevBemRef.current = cur;
      return () => window.clearTimeout(t);
    }
    prevBemRef.current = cur;
  }, [prices?.bemUsd]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleCopyBemCa = () => {
    const copyFallback = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = BEM_CA;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        // ignore fallback failure
      }
    };

    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(BEM_CA).catch(copyFallback);
    } else {
      copyFallback();
    }

    setCaCopied(true);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCaCopied(false);
      copyTimerRef.current = null;
    }, 2000);
  };

  const bemDisplay =
    prices && prices.bemUsd > 0 ? `$${prices.bemUsd.toFixed(4)}` : 'Live';

  return (
    <header className="sticky top-0 z-30 border-b border-[#e5e4de] bg-[#fffef8]/92 backdrop-blur-md">
      <div className="mx-auto flex h-[62px] max-w-[1440px] items-center justify-between gap-3 border-x border-[#ecebe5] px-4 sm:px-6">
        {/* TapeBank PRO Silicon Cassette Brand Mark */}
        <button
          onClick={onGoHome}
          className="group flex shrink-0 items-center rounded-lg px-1.5 py-1 text-left transition hover:bg-[#ffe585]/45 focus:outline-none"
        >
          <TapeBankWordmark />
        </button>

        {/* Global Command Search Bar */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitSearch();
          }}
          className="relative mx-2 hidden max-w-xl flex-1 md:block"
        >
          <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#6b7280]" />
          <input
            ref={searchInputRef}
            value={queryInput}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Search 0x wallet, whale, or 4246.0.tape / xlayer:1.0.tape…"
            className="w-full rounded-lg border border-[#d4d3cd] bg-white py-2 pr-12 pl-10 font-mono text-xs text-[#161a1e] placeholder-[#8b919a] shadow-2xs transition focus:border-[#171717] focus:outline-none"
          />
          <kbd className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 rounded border border-[#dfded8] bg-[#f5f4ed] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#59636d]">
            /
          </kbd>
        </form>

        {/* Right Telemetry (Live $BEM Market Pill + Copy CA) + Wallet */}
        <div className="flex shrink-0 items-center gap-2">
          {prices && (
            <div className="hidden h-9 items-center overflow-hidden rounded-md bg-[#161819] text-xs text-white sm:flex">
              <button
                type="button"
                onClick={() => setMarketOpen(true)}
                title={`Click for live $BEM chart, Liquidity, Volume & DexScreener · ${prices.source}`}
                className="group flex h-full cursor-pointer items-center gap-2 px-3 transition hover:bg-[#23272a]"
              >
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                <span className="font-mono text-[11px] font-medium text-neutral-300">
                  $BEM
                </span>
                <span
                  className={`font-mono font-bold tabular-nums transition-colors duration-300 ${
                    priceFlash === 'up'
                      ? 'text-emerald-300'
                      : priceFlash === 'down'
                        ? 'text-rose-300'
                        : 'text-white'
                  }`}
                >
                  {bemDisplay}
                </span>
                {change !== null && (
                  <span
                    className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                      isUp
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    {isUp ? '+' : ''}
                    {change.toFixed(2)}%
                  </span>
                )}
                <BarChart3 className="h-3 w-3 text-neutral-400 transition group-hover:text-[#ffe585]" />
              </button>
              <button
                type="button"
                onClick={handleCopyBemCa}
                aria-label="Copy $BEM contract address"
                title={`Copy $BEM CA (${BEM_CA})`}
                className="flex h-full cursor-pointer items-center justify-center border-l border-white/10 px-2.5 text-neutral-300 transition hover:bg-[#23272a] hover:text-[#ffe585]"
              >
                {caCopied ? (
                  <Check className="h-3.5 w-3.5 text-[#ffe585]" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
              </button>
            </div>
          )}

          <div
            title="Zero-backend direct 3-chain RPC"
            className="hidden h-9 items-center gap-1.5 rounded-md border border-[#e1e1dc] bg-[#f5f4ed] px-2.5 font-mono text-[11px] font-medium text-[#4b5563] 2xl:flex"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
            <span>Direct RPC</span>
          </div>

          <button
            onClick={onRefresh}
            disabled={refreshing}
            title="Refresh live data"
            className="flex h-9 w-9 items-center justify-center rounded-md border border-[#d9d8d2] bg-white text-[#161a1e] transition hover:border-[#171717] hover:bg-[#ffe585]/45 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={onOpenWalletModal}
            className={`inline-flex h-9 items-center gap-2 rounded-md border px-3.5 text-xs font-bold transition ${
              walletSession
                ? walletSession.readOnly
                  ? 'border-[#171717] bg-[#f5f4ed] text-[#161a1e] hover:bg-[#ffe585]/60'
                  : 'border-[#171717] bg-[#ffe585] text-[#161a1e] hover:bg-[#facc15]'
                : 'border-[#171717] bg-[#171717] text-white hover:bg-[#30302f]'
            }`}
          >
            {walletSession?.readOnly ? (
              <Eye className="h-3.5 w-3.5 text-[#161a1e]" />
            ) : (
              <Wallet className="h-3.5 w-3.5" />
            )}
            <span className="font-mono">
              {walletSession ? shortAddr(walletSession.address) : 'Connect Wallet'}
            </span>
          </button>
        </div>
      </div>

      {/* Compact Live $BEM Bar on Narrow Mobile (<640px) — Tap price for Chart, Copy icon for CA */}
      {prices && (
        <div className="flex w-full items-center justify-between border-t border-[#ecebe5] bg-[#161819] text-[11px] text-white sm:hidden">
          <button
            type="button"
            onClick={() => setMarketOpen(true)}
            className="flex flex-1 cursor-pointer items-center justify-between px-4 py-1.5"
          >
            <div className="flex items-center gap-2">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
              <span className="font-mono text-neutral-300">$BEM LIVE</span>
              <span
                className={`font-mono font-bold tabular-nums transition-colors duration-300 ${
                  priceFlash === 'up'
                    ? 'text-emerald-300'
                    : priceFlash === 'down'
                      ? 'text-rose-300'
                      : 'text-white'
                }`}
              >
                {bemDisplay}
              </span>
              <BarChart3 className="h-3 w-3 text-[#ffe585]" />
            </div>
            {change !== null && (
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                  isUp
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-rose-500/20 text-rose-300'
                }`}
              >
                {isUp ? '+' : ''}
                {change.toFixed(2)}%
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={handleCopyBemCa}
            aria-label="Copy $BEM CA"
            className="flex items-center gap-1 border-l border-white/10 px-3 py-1.5 font-mono text-[10px] text-neutral-300 hover:text-[#ffe585]"
          >
            {caCopied ? (
              <Check className="h-3 w-3 text-[#ffe585]" />
            ) : (
              <Copy className="h-3 w-3" />
            )}
            <span>CA</span>
          </button>
        </div>
      )}

      <BemMarketModal
        open={marketOpen}
        prices={prices}
        onClose={() => setMarketOpen(false)}
        onCopyCa={handleCopyBemCa}
      />

      {/* 2-Second Auto-Dismiss "BEM token CA copied" Popup */}
      {caCopied && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed top-20 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-lg border-[1.5px] border-[#171717] bg-[#161819] px-4 py-2 text-xs font-bold text-white shadow-xl"
        >
          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#ffe585] text-[#161a1e]">
            <Check className="h-3 w-3 stroke-[3]" />
          </span>
          <span>BEM token CA copied</span>
        </div>
      )}
    </header>
  );
}
