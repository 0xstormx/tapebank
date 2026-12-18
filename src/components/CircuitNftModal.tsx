import {
  Box,
  Cpu,
  ExternalLink,
  Globe,
  Layers,
  Loader2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Address } from 'viem';
import { type ChainKey, TAPE_CHAINS } from '../config/tapeout';
import {
  fetchOwnedCircuitNfts,
  type OwnedCircuitNft,
  type OwnedCircuitNftScan,
} from '../services/nftViewer';
import { formatBytes, shortAddr } from '../utils/format';

export interface SelectedCircuitGroup {
  chain: ChainKey;
  cpuIndex: number;
  processorContract: Address;
  name: string;
  balance: number;
  ownerAddress: Address;
}

interface CircuitNftModalProps {
  selected: SelectedCircuitGroup | null;
  onClose: () => void;
  onInspectTape: (tapeUri: string) => void;
}

/**
 * Generates a unique, real on-chain Silicon Die SVG artwork directly from each NFT's
 * TAP-02 netlist gates, wire connections, and byte fingerprint.
 */
function SiliconDieArtwork({ nft }: { nft: OwnedCircuitNft }) {
  const seed = Number.parseInt(nft.fingerprintHex.slice(0, 8), 16) || nft.tokenId * 2654435761;
  const accent =
    nft.chain === 'bnb'
      ? '#f0b90b'
      : nft.chain === 'base'
        ? '#38bdf8'
        : '#a78bfa';

  // Build deterministic circuit trace lines from actual on-chain wireSamples
  const traces = nft.wireSamples.slice(0, 14).map((w, idx) => {
    const x1 = 44 + ((w.a * 37 + idx * 19) % 212);
    const y1 = 30 + ((w.b * 23 + idx * 17) % 100);
    const x2 = 44 + (((w.a + w.b + idx * 13) * 29) % 212);
    const y2 = 30 + (((w.a * 11 + idx * 31) % 100));
    const midX = (x1 + x2) / 2;
    return {
      key: idx,
      d: `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`,
      x2,
      y2,
      color: w.kind === 'latch' ? '#38bdf8' : accent,
    };
  });

  // Fallback geometric matrix when netlist is empty or custom
  const pads = [0, 1, 2, 3, 4, 5, 6, 7];

  return (
    <svg
      viewBox="0 0 300 160"
      className="h-40 w-full rounded-xl border border-[#1e293b]/80 bg-[#050c1d]"
      role="img"
      aria-label={`${nft.cpuName} #${nft.tokenId} on-chain silicon die`}
    >
      <defs>
        <linearGradient id={`die-bg-${nft.tokenId}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#050d20" />
          <stop offset="52%" stopColor="#091f47" />
          <stop offset="100%" stopColor="#040915" />
        </linearGradient>
        <radialGradient id={`die-glow-${nft.tokenId}`} cx="78%" cy="22%" r="60%">
          <stop offset="0%" stopColor={accent} stopOpacity="0.28" />
          <stop offset="100%" stopColor={accent} stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect width="300" height="160" fill={`url(#die-bg-${nft.tokenId})`} />
      <rect width="300" height="160" fill={`url(#die-glow-${nft.tokenId})`} />

      {/* Subtle wafer grid */}
      {[30, 60, 90, 120, 150, 180, 210, 240, 270].map((gx) => (
        <line
          key={`vx-${gx}`}
          x1={gx}
          y1="0"
          x2={gx}
          y2="160"
          stroke="rgba(148,163,184,0.08)"
          strokeWidth="1"
        />
      ))}
      {[32, 64, 96, 128].map((gy) => (
        <line
          key={`hy-${gy}`}
          x1="0"
          y1={gy}
          x2="300"
          y2={gy}
          stroke="rgba(148,163,184,0.08)"
          strokeWidth="1"
        />
      ))}

      {/* Metallic Gold Contact Pins (Top & Bottom) */}
      {pads.map((p) => (
        <g key={`pad-${p}`}>
          <rect
            x={46 + p * 28}
            y="8"
            width="10"
            height="6"
            rx="1.5"
            fill="#ffe585"
            opacity="0.78"
          />
          <rect
            x={46 + p * 28}
            y="146"
            width="10"
            height="6"
            rx="1.5"
            fill="#ffe585"
            opacity="0.78"
          />
        </g>
      ))}

      {/* Inner Silicon Die Frame */}
      <rect
        x="24"
        y="20"
        width="252"
        height="120"
        rx="10"
        fill="rgba(7, 18, 42, 0.72)"
        stroke="rgba(96, 165, 250, 0.35)"
        strokeWidth="1.2"
      />

      {/* Real Netlist Routing Traces */}
      {traces.map((t) => (
        <g key={t.key} opacity="0.62">
          <path d={t.d} fill="none" stroke={t.color} strokeWidth="1.3" />
          <circle cx={t.x2} cy={t.y2} r="2.2" fill={t.color} />
        </g>
      ))}

      {/* Center Laser-Etched Silicon Core Crest */}
      <rect
        x="102"
        y="46"
        width="96"
        height="68"
        rx="8"
        fill="rgba(6, 15, 34, 0.9)"
        stroke={accent}
        strokeWidth="1.4"
      />
      <text
        x="150"
        y="68"
        textAnchor="middle"
        fill="#cbd5e1"
        fontSize="8.5"
        fontFamily="monospace"
        fontWeight="700"
        letterSpacing="1.2"
      >
        TAP-02 DIE
      </text>
      <text
        x="150"
        y="91"
        textAnchor="middle"
        fill="#ffffff"
        fontSize="20"
        fontFamily="monospace"
        fontWeight="900"
      >
        #{nft.tokenId}
      </text>
      <text
        x="150"
        y="105"
        textAnchor="middle"
        fill={accent}
        fontSize="8"
        fontFamily="monospace"
        fontWeight="700"
      >
        {nft.totalGates > 0 ? `${nft.totalGates} GATES` : `0x${(seed >>> 0).toString(16).slice(0, 6).toUpperCase()}`}
      </text>

      {/* Corner Serial / Hash Stamp */}
      <text
        x="34"
        y="34"
        fill="rgba(226,232,240,0.75)"
        fontSize="8"
        fontFamily="monospace"
        fontWeight="700"
      >
        CPU #{nft.cpuIndex}
      </text>
      <text
        x="266"
        y="34"
        textAnchor="end"
        fill="rgba(255,229,133,0.85)"
        fontSize="8"
        fontFamily="monospace"
        fontWeight="700"
      >
        #{nft.fingerprintHex}
      </text>
    </svg>
  );
}

export function CircuitNftModal({
  selected,
  onClose,
  onInspectTape,
}: CircuitNftModalProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [scan, setScan] = useState<OwnedCircuitNftScan | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const isOpen = selected !== null;
  const selChain = selected?.chain ?? null;
  const selCpuIndex = selected?.cpuIndex ?? -1;
  const selContract = selected?.processorContract ?? null;
  const selName = selected?.name ?? '';
  const selOwner = selected?.ownerAddress ?? null;
  const selBalance = selected?.balance ?? 0;

  // Escape key handler kept completely separate from data fetching
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  // Fetch owned NFTs ONLY when the selected NFT group primitives actually change (never on parent re-renders)
  useEffect(() => {
    if (!selChain || !selContract || !selOwner || selCpuIndex < 0) return;
    let active = true;
    setLoading(true);
    setError(null);
    setScan(null);

    void fetchOwnedCircuitNfts(
      selChain,
      selCpuIndex,
      selContract,
      selName,
      selOwner,
      selBalance
    )
      .then((res) => {
        if (active) setScan(res);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error
              ? err.message
              : 'Failed to load Circuit NFTs from RPC.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selChain, selCpuIndex, selContract, selName, selOwner, selBalance]);

  if (!selected) return null;

  const cfg = TAPE_CHAINS[selected.chain];
  const nftExplorerBase =
    selected.chain === 'xlayer'
      ? `${cfg.explorerUrl}/token/${selected.processorContract}`
      : `${cfg.explorerUrl}/nft/${selected.processorContract}`;

  return createPortal(
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#080d18]/70 p-3 sm:p-4 backdrop-blur-sm"
    >
      <div className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#d4d3cd] bg-[#fffef8] shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e4de] bg-white px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#082755] text-[#ffe585]">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-extrabold tracking-tight text-[#161a1e]">
                  {selected.name}
                </h3>
                <span className="rounded border border-[#dfded8] bg-[#faf9f5] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#082755]">
                  CPU #{selected.cpuIndex}
                </span>
                <span className="rounded bg-[#ffe585] px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-[#161a1e]">
                  ×{selected.balance} Owned
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[10px] text-[#6b7280]">
                <span>{cfg.name}</span>
                <span>·</span>
                <span>{shortAddr(selected.processorContract)}</span>
                <a
                  href={`${cfg.explorerUrl}/address/${selected.processorContract}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 text-[#082755] hover:underline"
                >
                  Contract <ExternalLink className="h-2.5 w-2.5" />
                </a>
              </div>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="Close NFT Viewer"
            className="rounded-lg border border-[#dfded8] bg-[#faf9f5] p-1.5 text-[#59636d] transition hover:border-[#171717] hover:text-[#161a1e]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5">
          {loading && (
            <div className="flex flex-col items-center justify-center rounded-xl border border-[#dfded8] bg-white py-16 text-center">
              <Loader2 className="h-7 w-7 animate-spin text-[#082755]" />
              <p className="mt-3 text-sm font-bold text-[#161a1e]">
                Reading owned Circuit NFTs &amp; on-chain netlists…
              </p>
              <p className="mt-1 font-mono text-xs text-[#6b7280]">
                Scanning {selected.name} via {cfg.shortName} Multicall3 RPC
              </p>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs font-medium text-rose-800">
              {error}
            </div>
          )}

          {!loading && scan && scan.items.length === 0 && (
            <div className="rounded-xl border border-[#dfded8] bg-white py-12 text-center text-xs text-[#59636d]">
              No matching token IDs found in the first 12,000 minted circuits on this CPU.
            </div>
          )}

          {!loading && scan && scan.items.length > 0 && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#59636d]">
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                  <Layers className="h-3.5 w-3.5 text-[#082755]" />
                  Showing <strong className="text-[#161a1e]">{scan.items.length}</strong> of{' '}
                  <strong className="text-[#161a1e]">{scan.totalOwned}</strong> owned NFTs
                  {' · '}
                  {scan.totalMintedOnCpu.toLocaleString('en-US')} total minted on CPU #{selected.cpuIndex}
                </span>
                {scan.truncated && (
                  <span className="rounded bg-[#ffe585]/65 px-2 py-0.5 font-mono text-[10px] font-bold text-[#161a1e]">
                    First 24 shown
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {scan.items.map((nft) => {
                  const tokenUrl =
                    selected.chain === 'xlayer'
                      ? `${nftExplorerBase}?tokenId=${nft.tokenId}`
                      : `${nftExplorerBase}/${nft.tokenId}`;
                  return (
                    <div
                      key={nft.tokenId}
                      className="flex flex-col rounded-xl border border-[#dfded8] bg-white p-3.5 shadow-2xs transition hover:border-[#171717]"
                    >
                      <SiliconDieArtwork nft={nft} />

                      <div className="mt-3 flex items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-extrabold text-[#161a1e]">
                            {nft.cpuName} #{nft.tokenId}
                          </div>
                          <div className="font-mono text-[11px] text-[#082755]">
                            tape://{nft.tapeUri}
                          </div>
                        </div>
                        {nft.domainLive ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-800">
                            <Globe className="h-3 w-3" />
                            Live ({nft.fileCount})
                          </span>
                        ) : nft.containerOpened ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-[#ffe585] px-2 py-0.5 font-mono text-[10px] font-bold text-[#161a1e]">
                            <Box className="h-3 w-3" />
                            Opened ({nft.fileCount})
                          </span>
                        ) : (
                          <span className="rounded-md border border-[#dfded8] bg-[#faf9f5] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#59636d]">
                            ERC-6551 Ready
                          </span>
                        )}
                      </div>

                      {/* Real On-Chain Netlist Metrics */}
                      <div className="mt-3 grid grid-cols-3 gap-1.5 text-center font-mono text-[10px]">
                        <div className="rounded-lg border border-[#ecebe5] bg-[#faf9f5] py-1.5">
                          <div className="text-[#6b7280]">NAND</div>
                          <div className="font-bold text-[#161a1e]">
                            {nft.nandCount.toLocaleString('en-US')}
                          </div>
                        </div>
                        <div className="rounded-lg border border-[#ecebe5] bg-[#faf9f5] py-1.5">
                          <div className="text-[#6b7280]">LATCH</div>
                          <div className="font-bold text-[#161a1e]">
                            {nft.latchCount.toLocaleString('en-US')}
                          </div>
                        </div>
                        <div className="rounded-lg border border-[#ecebe5] bg-[#faf9f5] py-1.5">
                          <div className="text-[#6b7280]">NETLIST</div>
                          <div className="font-bold text-[#161a1e]">
                            {formatBytes(nft.byteSize)}
                          </div>
                        </div>
                      </div>

                      {/* Actions */}
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onInspectTape(nft.tapeUri);
                          }}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border-[1.5px] border-[#171717] bg-[#171717] py-1.5 text-xs font-bold text-white transition hover:bg-[#30302f]"
                        >
                          <Box className="h-3.5 w-3.5" />
                          Inspect Site
                        </button>
                        <a
                          href={tokenUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#d4d3cd] bg-[#faf9f5] py-1.5 text-xs font-semibold text-[#161a1e] transition hover:border-[#171717] hover:bg-[#ffe585]/55"
                        >
                          Explorer
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
