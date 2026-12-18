import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Coins,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Layers,
  Shield,
  Sparkles,
  Star,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createWalletClient, custom } from 'viem';
import {
  ERC1155_ABI,
  ERC20_ABI,
  ERC721_ABI,
  TAPE_CHAINS,
  VIEM_CHAINS,
} from '../config/tapeout';
import type { MarketPrices } from '../services/prices';
import {
  type ApprovalItem,
  rpcClients,
  type WalletScanResult,
} from '../services/scanner';
import { assertLiveWalletReady, type WalletSession } from '../services/wallet';
import {
  explorerAddressUrl,
  formatToken,
  formatUsd,
  shortAddr,
} from '../utils/format';
import {
  CircuitNftModal,
  type SelectedCircuitGroup,
} from './CircuitNftModal';
import { ContainerCard } from './ContainerCard';
import { EcosystemNftsTab } from './EcosystemNftsTab';
import { FlexCardModal } from './FlexCardModal';

interface WalletDashboardProps {
  data: WalletScanResult;
  prices: MarketPrices | null;
  walletSession: WalletSession | null;
  isWatchlisted: boolean;
  onToggleWatchlist: () => void;
  onInspectAddress: (addr: string) => void;
  onRescan: () => void;
}

type TabKey = 'portfolio' | 'containers' | 'ecosystem-nfts' | 'security';

export function WalletDashboard({
  data,
  prices,
  walletSession,
  isWatchlisted,
  onToggleWatchlist,
  onInspectAddress,
  onRescan,
}: WalletDashboardProps) {
  const [tab, setTab] = useState<TabKey>('portfolio');
  const [copied, setCopied] = useState(false);
  const [flexModalOpen, setFlexModalOpen] = useState(false);
  const [selectedNftGroup, setSelectedNftGroup] =
    useState<SelectedCircuitGroup | null>(null);
  const [revokingKey, setRevokingKey] = useState<string | null>(null);
  const [revokeStatus, setRevokeStatus] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const isOwnSigner =
    walletSession !== null &&
    !walletSession.readOnly &&
    walletSession.provider !== null &&
    walletSession.address.toLowerCase() === data.address.toLowerCase();

  const isConnectedProfile =
    walletSession !== null &&
    walletSession.address.toLowerCase() === data.address.toLowerCase();

  const containers = data.chains
    .map((c) => c.container)
    .filter((c): c is NonNullable<typeof c> => c !== null);

  const allApprovals = data.chains.flatMap((c) => c.approvals);
  const totalEcosystemTabCount = data.totalEcosystemNfts;

  const copyAddr = () => {
    void navigator.clipboard?.writeText(data.address);
    setCopied(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, 1400);
  };

  const handleRevoke = async (item: ApprovalItem) => {
    if (!walletSession || walletSession.readOnly || !walletSession.provider) {
      setRevokeStatus('Connect a live browser wallet signer first to revoke approvals.');
      return;
    }
    if (walletSession.address.toLowerCase() !== data.address.toLowerCase()) {
      setRevokeStatus('Connected wallet does not match this profile address.');
      return;
    }

    const key = `${item.chain}-${item.tokenAddress}-${item.spenderAddress}`;
    setRevokingKey(key);
    setRevokeStatus(null);

    try {
      // Strictly verify active wallet account + exact target chain BEFORE any writeContract call
      const verifiedAccount = await assertLiveWalletReady(
        walletSession.provider,
        walletSession.address,
        item.chain
      );
      const targetChain = VIEM_CHAINS[item.chain];
      const walletClient = createWalletClient({
        chain: targetChain,
        transport: custom(walletSession.provider),
      });

      let hash: `0x${string}`;
      if (item.standard === 'ERC-20') {
        hash = await walletClient.writeContract({
          account: verifiedAccount,
          address: item.tokenAddress,
          abi: ERC20_ABI,
          functionName: 'approve',
          args: [item.spenderAddress, 0n],
        });
      } else if (item.standard === 'ERC-1155') {
        hash = await walletClient.writeContract({
          account: verifiedAccount,
          address: item.tokenAddress,
          abi: ERC1155_ABI,
          functionName: 'setApprovalForAll',
          args: [item.spenderAddress, false],
        });
      } else {
        hash = await walletClient.writeContract({
          account: verifiedAccount,
          address: item.tokenAddress,
          abi: ERC721_ABI,
          functionName: 'setApprovalForAll',
          args: [item.spenderAddress, false],
        });
      }

      setRevokeStatus(
        `Revoke tx submitted for ${item.assetLabel} → ${item.spenderLabel}. Confirming on-chain…`
      );
      await rpcClients[item.chain].waitForTransactionReceipt({ hash });
      setRevokeStatus(
        `Confirmed: revoked ${item.assetLabel} approval for ${item.spenderLabel}.`
      );
      onRescan();
    } catch (err) {
      setRevokeStatus(
        err instanceof Error ? err.message : 'Revoke transaction rejected.'
      );
    } finally {
      setRevokingKey(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Wallet Hero Card */}
      <div className="glass-panel rounded-2xl p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-700">
                Multichain TapeOut Profile
              </span>
              {isConnectedProfile && (
                <span className="rounded-md border border-sky-300 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700">
                  {walletSession?.readOnly ? 'Read-Only Session' : 'Connected Wallet'}
                </span>
              )}
              {containers.length > 0 && (
                <span className="rounded-md border border-violet-300 bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-700">
                  DeWEB Container Detected
                </span>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-2">
              <h2 className="break-all font-mono text-base font-bold text-[#161a1e] sm:text-xl">
                {data.address}
              </h2>
              <button
                onClick={copyAddr}
                className="rounded-lg border border-[#e5e4de] bg-[#f5f4ed] p-1.5 text-[#4b5563] hover:border-[#d4d3cd] hover:text-[#161a1e]"
                title="Copy address"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
              {copied && <span className="text-xs text-emerald-700">Copied</span>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => setFlexModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border-[1.5px] border-[#171717] bg-[#171717] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#30302f]"
              title="Preview & download 2x Retina PNG Flex Card for X / Telegram"
            >
              <Download className="h-3.5 w-3.5" />
              Flex Card PNG
            </button>

            <button
              onClick={onToggleWatchlist}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                isWatchlisted
                  ? 'border-amber-400/50 bg-[#ffe585]/60 text-amber-950'
                  : 'border-[#d4d3cd] bg-[#f5f4ed] text-[#1f2937] hover:border-[#171717]'
              }`}
            >
              <Star
                className={`h-3.5 w-3.5 ${isWatchlisted ? 'fill-amber-400 text-amber-700' : ''}`}
              />
              {isWatchlisted ? 'In Watchlist' : 'Watch Whale'}
            </button>
          </div>
        </div>

        {/* KPI Row */}
        <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-3.5">
            <div className="text-[11px] text-[#59636d]">Net Worth (3 Chains)</div>
            <div className="mt-1 font-mono text-xl font-bold text-[#161a1e]">
              {formatUsd(data.totalUsd)}
            </div>
          </div>

          <div className="rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-3.5">
            <div className="flex items-center gap-1 text-[11px] text-[#59636d]">
              <Coins className="h-3.5 w-3.5 text-emerald-700" /> Total $BEM
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-emerald-700">
              {formatToken(data.totalBem, 2)}
            </div>
          </div>

          <div className="rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-3.5">
            <div className="flex items-center gap-1 text-[11px] text-[#59636d]">
              <Layers className="h-3.5 w-3.5 text-amber-700" /> NAND Gates
            </div>
            <div className="mt-1 font-mono text-xl font-bold text-amber-800">
              {data.totalNand.toLocaleString('en-US')}
            </div>
          </div>

          <div className="rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-3.5">
            <div className="flex items-center gap-1 text-[11px] text-[#59636d]">
              <Cpu className="h-3.5 w-3.5 text-sky-700" /> Circuit NFTs
            </div>
            <div className="mt-1 flex flex-wrap items-baseline gap-1.5">
              <span className="font-mono text-xl font-bold text-[#161a1e]">
                {data.totalCircuits.toLocaleString('en-US')}
              </span>
              {data.totalRigs > 0 && (
                <span className="rounded-md bg-amber-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-900">
                  {data.totalRigs} {data.totalRigs === 1 ? 'Rig' : 'Rigs'}
                </span>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-3.5">
            <div className="flex items-center gap-1 text-[11px] text-[#59636d]">
              <Shield className="h-3.5 w-3.5 text-amber-700" /> Active Approvals
            </div>
            <div
              className={`mt-1 font-mono text-xl font-bold ${
                data.activeApprovals > 0 ? 'text-amber-800' : 'text-emerald-700'
              }`}
            >
              {data.activeApprovals}
            </div>
          </div>
        </div>

        {/* 3-Chain Capital Allocation Visual Bar */}
        {data.totalUsd > 0 && (
          <div className="mt-4 rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-[#59636d]">
                Chain Allocation
              </span>
              <div className="flex flex-wrap items-center gap-3 font-mono">
                {data.chains.map((ch) => {
                  const chVal =
                    ch.nativeUsd +
                    ch.bemUsd +
                    ch.usdtUsd +
                    ch.ethTokenUsd +
                    ch.wrappedNativeUsd;
                  const pct = (chVal / data.totalUsd) * 100;
                  const cfg = TAPE_CHAINS[ch.chain];
                  return (
                    <span key={ch.chain} className="inline-flex items-center gap-1.5 text-[#4b5563]">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: cfg.key === 'xlayer' ? '#161a1e' : cfg.accent }}
                      />
                      {cfg.shortName} {pct.toFixed(1)}%
                    </span>
                  );
                })}
              </div>
            </div>
            <div className="flex h-2 overflow-hidden rounded-full bg-[#f5f4ed]">
              {data.chains.map((ch) => {
                const chVal =
                  ch.nativeUsd +
                  ch.bemUsd +
                  ch.usdtUsd +
                  ch.ethTokenUsd +
                  ch.wrappedNativeUsd;
                const pct = (chVal / data.totalUsd) * 100;
                if (pct <= 0) return null;
                return (
                  <div
                    key={ch.chain}
                    style={{
                      width: `${pct}%`,
                      backgroundColor:
                        ch.chain === 'xlayer' ? '#161a1e' : TAPE_CHAINS[ch.chain].accent,
                    }}
                    className="transition-all duration-500"
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#e5e4de] pb-3">
        {(
          [
            { key: 'portfolio', label: 'Portfolio & Circuits', icon: Layers },
            {
              key: 'containers',
              label: `DeWEB Containers (${containers.length})`,
              icon: Box,
            },
            {
              key: 'ecosystem-nfts',
              label: `Ecosystem NFTs (${totalEcosystemTabCount})`,
              icon: Sparkles,
            },
            {
              key: 'security',
              label: `Approvals & Security (${data.activeApprovals})`,
              icon: Shield,
            },
          ] as const
        ).map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
              tab === key
                ? 'border border-emerald-300 bg-emerald-50 text-emerald-900'
                : 'border border-[#e5e4de] bg-[#f5f4ed] text-[#59636d] hover:border-[#d4d3cd] hover:text-[#161a1e]'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* Tab 1: Portfolio */}
      {tab === 'portfolio' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {data.chains.map((ch) => {
            const cfg = TAPE_CHAINS[ch.chain];
            const chainTotal =
              ch.nativeUsd +
              ch.bemUsd +
              ch.usdtUsd +
              ch.ethTokenUsd +
              ch.wrappedNativeUsd;
            return (
              <div
                key={ch.chain}
                className="glass-panel glass-panel-hover flex flex-col rounded-2xl p-4"
              >
                <div className="flex items-center justify-between border-b border-[#e5e4de] pb-3">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: cfg.key === 'xlayer' ? '#161a1e' : cfg.accent }}
                    />
                    <span className="font-semibold text-[#161a1e]">{cfg.name}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-[#161a1e]">
                      {formatUsd(chainTotal)}
                    </span>
                    <a
                      href={explorerAddressUrl(ch.chain, data.address)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[#59636d] hover:text-[#161a1e]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>

                {!ch.online ? (
                  <div className="mt-4 rounded-xl border border-rose-300 bg-rose-50 p-3 text-xs text-rose-700">
                    RPC unreachable: {ch.error}
                  </div>
                ) : (
                  <div className="mt-3 space-y-2.5 text-xs">
                    {/* Native */}
                    <div className="flex items-center justify-between rounded-xl bg-[#faf9f5] px-3 py-2.5">
                      <div>
                        <div className="font-semibold text-[#1f2937]">
                          {cfg.nativeSymbol}
                        </div>
                        <div className="text-[10px] text-[#6b7280]">Native Gas</div>
                      </div>
                      <div className="text-right font-mono">
                        <div className="font-semibold text-[#161a1e]">
                          {formatToken(ch.nativeBalance)}
                        </div>
                        <div className="text-[10px] text-[#59636d]">
                          {formatUsd(ch.nativeUsd)}
                        </div>
                      </div>
                    </div>

                    {/* Wrapped Native (WBNB / WOKB — shown when held > 0) */}
                    {ch.wrappedNativeLabel &&
                      Number(ch.wrappedNativeBalance) >= 0.00001 && (
                        <div className="flex items-center justify-between rounded-xl bg-[#faf9f5] px-3 py-2.5">
                          <div>
                            <div className="font-semibold text-[#1f2937]">
                              {ch.wrappedNativeLabel}
                            </div>
                            <div className="text-[10px] text-[#6b7280]">
                              {ch.wrappedNativeName}
                            </div>
                          </div>
                          <div className="text-right font-mono">
                            <div className="font-semibold text-[#161a1e]">
                              {formatToken(ch.wrappedNativeBalance)}
                            </div>
                            <div className="text-[10px] text-[#59636d]">
                              {formatUsd(ch.wrappedNativeUsd)}
                            </div>
                          </div>
                        </div>
                      )}

                    {/* BEM */}
                    {cfg.contracts.bemToken && (
                      <div className="flex items-center justify-between rounded-xl bg-[#faf9f5] px-3 py-2.5">
                        <div>
                          <div className="font-semibold text-emerald-700">$BEM</div>
                          <div className="text-[10px] text-[#6b7280]">
                            PoD Protocol Token
                          </div>
                        </div>
                        <div className="text-right font-mono">
                          <div className="font-semibold text-[#161a1e]">
                            {formatToken(ch.bemBalance)}
                          </div>
                          <div className="text-[10px] text-[#59636d]">
                            {formatUsd(ch.bemUsd)}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* USDT (only shown when held > 0) */}
                    {ch.usdtUsd >= 0.01 && (
                      <div className="flex items-center justify-between rounded-xl bg-[#faf9f5] px-3 py-2.5">
                        <div>
                          <div className="font-semibold text-teal-700">USDT</div>
                          <div className="text-[10px] text-[#6b7280]">
                            {ch.chain === 'xlayer' ? 'Tether USD (USD₮0)' : 'Tether USD'}
                          </div>
                        </div>
                        <div className="text-right font-mono">
                          <div className="font-semibold text-[#161a1e]">
                            {formatToken(ch.usdtBalance, 2)}
                          </div>
                          <div className="text-[10px] text-[#59636d]">
                            {formatUsd(ch.usdtUsd)}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* ETH / WETH ERC-20 (only shown when held > 0) */}
                    {Number(ch.ethTokenBalance) >= 0.00001 && (
                      <div className="flex items-center justify-between rounded-xl bg-[#faf9f5] px-3 py-2.5">
                        <div>
                          <div className="font-semibold text-indigo-700">
                            {ch.ethTokenLabel}
                          </div>
                          <div className="text-[10px] text-[#6b7280]">
                            {ch.chain === 'bnb' ? 'Binance-Peg ETH' : 'Wrapped Ether'}
                          </div>
                        </div>
                        <div className="text-right font-mono">
                          <div className="font-semibold text-[#161a1e]">
                            {formatToken(ch.ethTokenBalance)}
                          </div>
                          <div className="text-[10px] text-[#59636d]">
                            {formatUsd(ch.ethTokenUsd)}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* NAND / LATCH */}
                    {(ch.nandBalance !== null || ch.latchBalance !== null) && (
                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-xl bg-[#faf9f5] px-3 py-2">
                          <div className="text-[10px] text-[#59636d]">NAND Gates</div>
                          <div className="mt-0.5 font-mono text-sm font-bold text-amber-800">
                            {Number(ch.nandBalance ?? '0').toLocaleString('en-US')}
                          </div>
                        </div>
                        <div className="rounded-xl bg-[#faf9f5] px-3 py-2">
                          <div className="text-[10px] text-[#59636d]">LATCH Gates</div>
                          <div className="mt-0.5 font-mono text-sm font-bold text-sky-700">
                            {Number(ch.latchBalance ?? '0').toLocaleString('en-US')}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Circuit NFTs */}
                    <div className="pt-2">
                      <div className="mb-1.5 flex items-center justify-between text-[11px] text-[#59636d]">
                        <span>Circuit / Processor NFTs</span>
                        <span
                          className={`font-mono text-[10px] font-semibold ${
                            ch.totalCpus > 0 && ch.scannedCpus >= ch.totalCpus
                              ? 'text-emerald-700'
                              : 'text-[#6b7280]'
                          }`}
                        >
                          {ch.totalCpus > 0 && ch.scannedCpus >= ch.totalCpus
                            ? `All ${ch.totalCpus.toLocaleString('en-US')} CPUs`
                            : `Scanned ${ch.scannedCpus}/${ch.totalCpus} CPUs`}
                        </span>
                      </div>

                      {ch.circuits.length === 0 ? (
                        <div className="rounded-xl border border-[#e5e4de] px-3 py-3 text-center text-[11px] text-[#6b7280]">
                          No Circuit NFTs held across all{' '}
                          {ch.scannedCpus.toLocaleString('en-US')} CPUs
                        </div>
                      ) : (
                        <div
                          className={`space-y-1.5 ${
                            ch.circuits.length > 5
                              ? 'max-h-[340px] overflow-y-auto pr-1'
                              : ''
                          }`}
                        >
                          {ch.circuits.map((c) => (
                            <button
                              key={`${c.chain}-${c.cpuIndex}`}
                              type="button"
                              onClick={() =>
                                setSelectedNftGroup({
                                  chain: c.chain,
                                  cpuIndex: c.cpuIndex,
                                  processorContract: c.processorContract,
                                  name: c.isRigNft
                                    ? `${c.name} · Mining Rig`
                                    : c.name,
                                  balance: c.balance,
                                  ownerAddress: data.address,
                                })
                              }
                              title="Click to view owned Circuit NFTs & on-chain silicon dies"
                              className={`group flex w-full cursor-pointer items-center justify-between rounded-xl border px-3 py-2 text-left transition hover:border-[#171717] hover:bg-[#ffe585]/45 ${
                                c.isRigNft
                                  ? 'border-amber-300 bg-amber-50/70'
                                  : 'border-emerald-300 bg-emerald-500/5'
                              }`}
                            >
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#161a1e]">
                                  <span>{c.name}</span>
                                  <span className="font-mono text-[10px] text-[#59636d]">
                                    (CPU #{c.cpuIndex})
                                  </span>
                                  {c.isRigNft && (
                                    <span className="rounded bg-amber-200/80 px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-wide text-amber-950">
                                      Mining Rig
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5 font-mono text-[10px] text-[#59636d]">
                                  <span>{shortAddr(c.processorContract)}</span>
                                  <span>·</span>
                                  <span className="font-sans font-semibold text-emerald-700 group-hover:text-[#161a1e]">
                                    View NFTs →
                                  </span>
                                </div>
                              </div>
                              <span
                                className={`shrink-0 rounded-lg px-2.5 py-1 font-mono text-xs font-bold group-hover:bg-[#171717] group-hover:text-white ${
                                  c.isRigNft
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-emerald-100 text-emerald-700'
                                }`}
                              >
                                ×{c.balance}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Tab 2: Containers */}
      {tab === 'containers' && (
        <div className="space-y-4">
          {containers.length === 0 ? (
            <div className="rounded-2xl border border-[#e5e4de] bg-[#fffef8] p-8 text-center">
              <Box className="mx-auto h-8 w-8 text-[#6b7280]" />
              <p className="mt-2 text-sm font-semibold text-[#1f2937]">
                This address is an EOA / standard wallet, not a DeWEB container.
              </p>
              <p className="mt-1 text-xs text-[#59636d]">
                To inspect an ERC-6551 DeWEB container &amp; its on-chain files, search
                a <code className="text-emerald-700">&lt;tokenId&gt;.&lt;cpuIndex&gt;.tape</code>{' '}
                address like <code className="text-emerald-700">4246.0.tape</code>.
              </p>
            </div>
          ) : (
            containers.map((c) => (
              <ContainerCard
                key={`${c.chain}-${c.address}`}
                container={c}
                onInspectAddress={onInspectAddress}
              />
            ))
          )}
        </div>
      )}

      {/* Tab 3: Ecosystem NFTs */}
      {tab === 'ecosystem-nfts' && (
        <EcosystemNftsTab data={data} prices={prices} />
      )}

      {/* Tab 4: Security & Approvals */}
      {tab === 'security' && (
        <div className="rounded-2xl border border-[#e5e4de] bg-[#fffef8] p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#161a1e]">
                TapeOut Core Approval Surface (BNB + X Layer + Base)
              </h3>
              <p className="text-xs text-[#59636d]">
                Live on-chain checks for $BEM, NAND/LATCH transistors, and Genesis CPU #0
                permissions. Connect this wallet to revoke active approvals in 1 click.
              </p>
            </div>
            {revokeStatus && (
              <div className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs text-sky-900">
                {revokeStatus}
              </div>
            )}
          </div>

          <div className="mt-4 overflow-x-auto rounded-xl border border-[#e5e4de]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e4de] bg-[#faf9f5] text-[11px] uppercase text-[#59636d]">
                <tr>
                  <th className="px-3 py-2.5">Chain</th>
                  <th className="px-3 py-2.5">Asset</th>
                  <th className="px-3 py-2.5">Standard</th>
                  <th className="px-3 py-2.5">Spender / Operator</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efeee8] bg-[#f5f4ed]">
                {allApprovals.map((a) => {
                  const key = `${a.chain}-${a.tokenAddress}-${a.spenderAddress}`;
                  return (
                    <tr key={key} className="hover:bg-[#ecebe5]">
                      <td className="px-3 py-2.5 font-semibold text-[#1f2937]">
                        {TAPE_CHAINS[a.chain].shortName}
                      </td>
                      <td className="px-3 py-2.5 font-mono font-semibold text-[#161a1e]">
                        {a.assetLabel}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[#59636d]">
                        {a.standard}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium text-[#1f2937]">
                          {a.spenderLabel}
                        </div>
                        <div className="font-mono text-[10px] text-[#6b7280]">
                          {shortAddr(a.spenderAddress)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        {a.isActive ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-800">
                            <AlertTriangle className="h-3 w-3" />
                            {a.allowanceFormatted ?? 'Approved All'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" /> Safe (None)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {a.isActive ? (
                          <button
                            disabled={!isOwnSigner || revokingKey === key}
                            onClick={() => void handleRevoke(a)}
                            className="rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1 text-[11px] font-semibold text-rose-900 transition hover:bg-rose-500/25 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {revokingKey === key ? 'Revoking…' : 'Revoke'}
                          </button>
                        ) : (
                          <span className="text-[11px] text-[#9ca3af]">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <FlexCardModal
        open={flexModalOpen}
        data={data}
        onClose={() => setFlexModalOpen(false)}
      />
      <CircuitNftModal
        selected={selectedNftGroup}
        onClose={() => setSelectedNftGroup(null)}
        onInspectTape={(tapeUri) => onInspectAddress(tapeUri)}
      />
    </div>
  );
}
