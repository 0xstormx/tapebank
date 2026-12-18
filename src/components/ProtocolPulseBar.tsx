import { Activity, Cpu, ExternalLink, Globe2 } from 'lucide-react';
import type { ChainPulse } from '../services/scanner';
import { TAPE_CHAINS } from '../config/tapeout';
import { explorerAddressUrl, shortAddr } from '../utils/format';

interface ProtocolPulseBarProps {
  pulses: ChainPulse[];
  loading: boolean;
  onSelectQuery: (query: string) => void;
}

export function ProtocolPulseBar({
  pulses,
  loading,
  onSelectQuery,
}: ProtocolPulseBarProps) {
  if (loading && pulses.length === 0) {
    return (
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="h-28 animate-pulse rounded-xl border border-[#dfded8] bg-[#f5f4ed]"
          />
        ))}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
      {pulses.map((p) => {
        const cfg = TAPE_CHAINS[p.chain];
        const dotColor = p.chain === 'xlayer' ? '#161a1e' : cfg.accent;
        return (
          <div
            key={p.chain}
            className="glass-panel glass-panel-hover rounded-xl px-3.5 py-2.5"
          >
            <div className="flex items-center justify-between border-b border-[#e5e4de] pb-1.5">
              <div className="flex items-center gap-2">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{
                    backgroundColor: p.online ? dotColor : '#e11d48',
                  }}
                />
                <span className="text-sm font-bold tracking-tight text-[#161a1e]">
                  {p.name}
                </span>
              </div>
              <span
                className={`flex items-center gap-1 font-mono text-[11px] font-semibold ${
                  p.online ? 'text-emerald-700' : 'text-rose-600'
                }`}
              >
                <Activity className="h-3 w-3" />
                {p.online ? 'Live' : 'Offline'}
              </span>
            </div>

            <div className="mt-2 grid grid-cols-[0.78fr_0.92fr_1.3fr] gap-2 text-xs">
              <div className="rounded-lg border border-[#ecebe5] bg-[#faf9f5] px-2 py-1.5">
                <div className="flex items-center gap-1 font-mono text-[10px] text-[#6b7280]">
                  <Cpu className="h-3 w-3 text-[#161a1e]" />
                  CPUs
                </div>
                <div className="mt-0.5 font-mono text-sm font-bold text-[#161a1e]">
                  {p.cpuCount !== null ? p.cpuCount : '—'}
                </div>
              </div>

              <div className="rounded-lg border border-[#ecebe5] bg-[#faf9f5] px-2 py-1.5">
                <div className="flex items-center gap-1 font-mono text-[10px] text-[#6b7280]">
                  <Globe2 className="h-3 w-3 text-sky-700" />
                  .tape/mo
                </div>
                <div className="mt-0.5 truncate font-mono text-xs font-bold text-[#161a1e]">
                  {p.monthlyDomainFeeNative ?? '—'}
                </div>
              </div>

              <div className="rounded-lg border border-[#ecebe5] bg-[#faf9f5] px-2 py-1.5">
                <div className="font-mono text-[10px] text-[#6b7280]">Block</div>
                <div className="mt-0.5 font-mono text-[11px] font-bold tabular-nums text-[#161a1e]">
                  {p.blockNumber !== null ? p.blockNumber.toLocaleString() : '—'}
                </div>
              </div>
            </div>

            {p.genesisCpu && (
              <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#59636d]">
                <button
                  onClick={() => onSelectQuery(p.genesisCpu!)}
                  className="font-mono transition hover:text-[#161a1e] hover:underline"
                >
                  CPU #0: {shortAddr(p.genesisCpu)}
                </button>
                <a
                  href={explorerAddressUrl(p.chain, p.genesisCpu)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-[#59636d] transition hover:text-[#161a1e]"
                >
                  Explorer <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
