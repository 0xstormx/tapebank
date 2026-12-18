import {
  ArrowUpRight,
  CheckCircle2,
  Copy,
  Eye,
  LogOut,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type Address, getAddress, isAddress } from 'viem';
import { CHAIN_LIST, type ChainKey, TAPE_CHAINS } from '../config/tapeout';
import {
  type DiscoveredWallet,
  getWalletConnectProjectId,
  requestWalletRescan,
  switchOrAddTapeChain,
  type WalletSession,
} from '../services/wallet';
import { shortAddr } from '../utils/format';
import { TapeBankLogoMark } from './TapeBankLogo';
import binanceLogo from '../assets/wallets/binance.svg';
import bitgetLogo from '../assets/wallets/bitget.svg';
import metamaskLogo from '../assets/wallets/metamask.svg';
import okxLogo from '../assets/wallets/okx.svg';
import rabbyLogo from '../assets/wallets/rabby.svg';
import trustLogo from '../assets/wallets/trust.svg';

interface WalletModalProps {
  open: boolean;
  onClose: () => void;
  wallets: DiscoveredWallet[];
  session: WalletSession | null;
  connectingId: string | null;
  error: string | null;
  onConnectProvider: (wallet: DiscoveredWallet) => void;
  onConnectWalletConnect: (projectId: string) => void;
  onConnectReadOnly: (address: Address) => void;
  onDisconnect: () => void;
  onInspectOwnWallet: (address: Address) => void;
  onChainSwitched: (chainId: number) => void;
}

interface WalletCatalogItem {
  key: string;
  name: string;
  logo: string;
  tileBg: string;
  tileBorder: string;
  matchTerms: string[];
  installUrl: string;
  mobileDeepLink?: (dappUrl: string) => string;
}

const WALLET_CATALOG: WalletCatalogItem[] = [
  {
    key: 'okx',
    name: 'OKX Wallet',
    logo: okxLogo,
    tileBg: '#f5f4ed',
    tileBorder: '#dfded8',
    matchTerms: ['okx'],
    installUrl: 'https://web3.okx.com/download',
    mobileDeepLink: (url) =>
      `https://web3.okx.com/download?deeplink=${encodeURIComponent(`okx://wallet/dapp/url?dappUrl=${encodeURIComponent(url)}`)}`,
  },
  {
    key: 'metamask',
    name: 'MetaMask',
    logo: metamaskLogo,
    tileBg: '#fff7ef',
    tileBorder: '#f4dfd0',
    matchTerms: ['metamask'],
    installUrl: 'https://metamask.com/download',
    mobileDeepLink: (url) =>
      `https://link.metamask.io/dapp/${url.replace(/^https?:\/\//, '')}`,
  },
  {
    key: 'trust',
    name: 'Trust Wallet',
    logo: trustLogo,
    tileBg: '#f2f6ff',
    tileBorder: '#dbe6ff',
    matchTerms: ['trust'],
    installUrl: 'https://trustwallet.com/download',
    mobileDeepLink: (url) =>
      `https://link.trustwallet.com/open_url?coin_id=20000714&url=${encodeURIComponent(url)}`,
  },
  {
    key: 'rabby',
    name: 'Rabby Wallet',
    logo: rabbyLogo,
    tileBg: '#f4f5ff',
    tileBorder: '#dfe2ff',
    matchTerms: ['rabby'],
    installUrl: 'https://rabby.io/',
  },
  {
    key: 'bitget',
    name: 'Bitget Wallet',
    logo: bitgetLogo,
    tileBg: '#071720',
    tileBorder: '#123243',
    matchTerms: ['bitget', 'bitkeep'],
    installUrl: 'https://web3.bitget.com/wallet-download',
  },
  {
    key: 'binance',
    name: 'Binance Web3',
    logo: binanceLogo,
    tileBg: '#161819',
    tileBorder: '#2a2d30',
    matchTerms: ['binance'],
    installUrl: 'https://www.binance.com/en/web3wallet',
  },
];

function isMobileBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent);
}

export function WalletModal({
  open,
  onClose,
  wallets,
  session,
  connectingId,
  error,
  onConnectProvider,
  onConnectWalletConnect,
  onConnectReadOnly,
  onDisconnect,
  onInspectOwnWallet,
  onChainSwitched,
}: WalletModalProps) {
  const [watchAddr, setWatchAddr] = useState('');
  const [watchErr, setWatchErr] = useState<string | null>(null);
  const [switchingChain, setSwitchingChain] = useState<ChainKey | null>(null);
  const [switchMsg, setSwitchMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const wcProjectId = getWalletConnectProjectId();
  const isMobile = isMobileBrowser();
  const isLocalHost =
    typeof window !== 'undefined' &&
    ['localhost', '127.0.0.1'].includes(window.location.hostname);
  const currentDappUrl =
    typeof window !== 'undefined' &&
    window.location.origin.startsWith('http') &&
    !isLocalHost
      ? window.location.href
      : 'https://0xstormx.github.io/tapebank/';

  useEffect(() => {
    if (!open) return;
    requestWalletRescan();
    setWatchErr(null);
    setSwitchMsg(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  const submitReadOnly = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = watchAddr.trim();
    if (!isAddress(cleaned)) {
      setWatchErr('Enter a valid 0x EVM address.');
      return;
    }
    setWatchErr(null);
    onConnectReadOnly(getAddress(cleaned));
    setWatchAddr('');
  };

  const handleSwitchChain = async (chainKey: ChainKey) => {
    if (!session?.provider) return;
    setSwitchingChain(chainKey);
    setSwitchMsg(null);
    try {
      const verifiedChainId = await switchOrAddTapeChain(
        session.provider,
        chainKey
      );
      onChainSwitched(verifiedChainId);
      setSwitchMsg(`Switched to ${TAPE_CHAINS[chainKey].name}`);
    } catch (err) {
      setSwitchMsg(
        err instanceof Error ? err.message : 'Network switch rejected.'
      );
    } finally {
      setSwitchingChain(null);
    }
  };

  // Match detected EIP-6963 wallets against popular catalog + capture any extra detected wallets
  const matchedIds = new Set<string>();
  const catalogEntries = WALLET_CATALOG.map((item) => {
    const detected = wallets.find((w) => {
      const hay = `${w.name} ${w.rdns ?? ''} ${w.id}`.toLowerCase();
      return item.matchTerms.some((t) => hay.includes(t));
    });
    if (detected) matchedIds.add(detected.id);
    return { item, detected };
  });
  const extraDetectedWallets = wallets.filter((w) => !matchedIds.has(w.id));

  return createPortal(
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#161a1e]/55 p-4 backdrop-blur-xs"
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#d4d3cd] bg-[#fffef8] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#e5e4de] bg-white px-5 py-4">
          <div className="flex items-center gap-2.5">
            <TapeBankLogoMark size={26} />
            <div>
              <h3 className="text-sm font-extrabold tracking-tight text-[#161a1e]">
                {session ? 'Connected Wallet' : 'Connect Wallet'}
              </h3>
              <p className="font-mono text-[10px] text-[#6b7280]">
                BNB · X Layer · Base Mainnet
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg border border-[#dfded8] bg-[#faf9f5] p-1.5 text-[#59636d] transition hover:border-[#171717] hover:text-[#161a1e]"
            title="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          {session ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#171717] bg-white p-4">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-bold text-[#161a1e]">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    {session.walletName}
                  </span>
                  <span className="rounded bg-[#ffe585] px-2 py-0.5 font-mono text-[10px] font-bold text-[#161a1e]">
                    {session.readOnly ? 'Read-Only' : 'Live Signer'}
                  </span>
                </div>
                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <span className="font-mono text-sm font-bold text-[#161a1e]">
                    {shortAddr(session.address, 10, 8)}
                  </span>
                  <button
                    onClick={() => {
                      void navigator.clipboard?.writeText(session.address);
                      setCopied(true);
                      if (copyTimerRef.current !== null) {
                        window.clearTimeout(copyTimerRef.current);
                      }
                      copyTimerRef.current = window.setTimeout(() => {
                        setCopied(false);
                        copyTimerRef.current = null;
                      }, 1200);
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-[#d4d3cd] bg-[#faf9f5] px-2.5 py-1 text-[11px] font-semibold text-[#161a1e] transition hover:border-[#171717]"
                  >
                    <Copy className="h-3 w-3" />
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              {!session.readOnly && session.provider && (
                <div>
                  <div className="mb-2 font-mono text-[10px] font-bold uppercase tracking-wider text-[#59636d]">
                    Switch Active Network
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {CHAIN_LIST.map((ch) => {
                      const active = session.chainId === ch.id;
                      const dotColor = ch.key === 'xlayer' ? '#161a1e' : ch.accent;
                      return (
                        <button
                          key={ch.key}
                          disabled={switchingChain === ch.key}
                          onClick={() => void handleSwitchChain(ch.key)}
                          className={`rounded-lg border px-2.5 py-2 text-xs font-bold transition ${
                            active
                              ? 'border-[1.5px] border-[#171717] bg-[#ffe585] text-[#161a1e]'
                              : 'border-[#dfded8] bg-white text-[#59636d] hover:border-[#171717] hover:text-[#161a1e]'
                          }`}
                        >
                          <div className="flex items-center justify-center gap-1.5">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{ backgroundColor: dotColor }}
                            />
                            {switchingChain === ch.key ? (
                              <RefreshCw className="h-3 w-3 animate-spin" />
                            ) : (
                              ch.shortName
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  {switchMsg && (
                    <p className="mt-2 font-mono text-[11px] text-[#082755]">
                      {switchMsg}
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  onClick={() => {
                    onInspectOwnWallet(session.address);
                    onClose();
                  }}
                  className="rounded-lg border-[1.5px] border-[#171717] bg-[#171717] py-2.5 text-xs font-bold text-white transition hover:bg-[#30302f]"
                >
                  Open My Portfolio
                </button>
                <button
                  onClick={() => {
                    onDisconnect();
                    onClose();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-rose-300 bg-rose-50 py-2.5 text-xs font-bold text-rose-700 transition hover:bg-rose-100"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Disconnect
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {error && (
                <div className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs font-medium text-rose-800">
                  {error}
                </div>
              )}

              {/* Optional 1-Click WalletConnect QR (only rendered when app env Project ID is configured) */}
              {wcProjectId && (
                <button
                  disabled={connectingId !== null}
                  onClick={() => onConnectWalletConnect(wcProjectId)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border-[1.5px] border-[#171717] bg-white p-3.5 text-left transition hover:bg-[#ffe585]/45 disabled:opacity-50"
                >
                  <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#082755] text-white">
                      <QrCode className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-xs font-extrabold text-[#161a1e]">
                        WalletConnect QR
                      </div>
                      <div className="text-[11px] text-[#59636d]">
                        Scan with 400+ mobile wallets
                      </div>
                    </div>
                  </div>
                  <span className="rounded-md bg-[#171717] px-2.5 py-1 font-mono text-[10px] font-bold text-white">
                    {connectingId === 'walletconnect' ? 'Opening…' : 'Scan QR'}
                  </span>
                </button>
              )}

              {/* Any extra EIP-6963 browser wallets not in default catalog */}
              {extraDetectedWallets.length > 0 && (
                <div>
                  <div className="mb-2 flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-wider text-[#59636d]">
                    <span>Detected in Browser</span>
                    <span className="text-emerald-700">Ready</span>
                  </div>
                  <div className="space-y-2">
                    {extraDetectedWallets.map((w) => (
                      <button
                        key={w.id}
                        disabled={connectingId !== null}
                        onClick={() => onConnectProvider(w)}
                        className="flex w-full items-center justify-between rounded-xl border border-[#dfded8] bg-white px-3.5 py-2.5 text-left transition hover:border-[#171717] hover:bg-[#ffe585]/45"
                      >
                        <div className="flex items-center gap-2.5">
                          {w.icon ? (
                            <img
                              src={w.icon}
                              alt={w.name}
                              className="h-6 w-6 rounded-md"
                            />
                          ) : (
                            <div className="flex h-6 w-6 items-center justify-center rounded-md bg-[#171717] text-white">
                              <Wallet className="h-3.5 w-3.5" />
                            </div>
                          )}
                          <span className="text-xs font-bold text-[#161a1e]">
                            {w.name}
                          </span>
                        </div>
                        <span className="rounded bg-[#ffe585] px-2 py-0.5 font-mono text-[10px] font-bold text-[#161a1e]">
                          {connectingId === w.id ? 'Connecting…' : 'Connect'}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* 2-Column Popular Web3 Wallets Grid (1-Click Connect if installed, Deep-Link/Install otherwise) */}
              <div>
                <div className="mb-2 flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-wider text-[#59636d]">
                  <span>Web3 Wallets</span>
                  <span>
                    {wallets.length > 0
                      ? `${wallets.length} Installed`
                      : isMobile
                        ? 'Open in Wallet App'
                        : 'Select Wallet'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {catalogEntries.map(({ item, detected }) => {
                    if (detected) {
                      const busy = connectingId === detected.id;
                      return (
                        <button
                          key={item.key}
                          disabled={connectingId !== null}
                          onClick={() => onConnectProvider(detected)}
                          className="flex items-center justify-between gap-2 rounded-xl border-[1.5px] border-[#171717] bg-white p-2.5 text-left transition hover:bg-[#ffe585]/55 disabled:opacity-50"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            {detected.icon ? (
                              <img
                                src={detected.icon}
                                alt={item.name}
                                className="h-8 w-8 shrink-0 rounded-lg object-contain"
                              />
                            ) : (
                              <span
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border p-1.5"
                                style={{
                                  backgroundColor: item.tileBg,
                                  borderColor: item.tileBorder,
                                }}
                              >
                                <img
                                  src={item.logo}
                                  alt={item.name}
                                  className="h-full w-full object-contain"
                                />
                              </span>
                            )}
                            <div className="min-w-0">
                              <div className="truncate text-xs font-bold text-[#161a1e]">
                                {item.name}
                              </div>
                              <div className="flex items-center gap-1 font-mono text-[9px] font-bold text-emerald-700">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />
                                {busy ? 'Connecting…' : 'Installed'}
                              </div>
                            </div>
                          </div>
                        </button>
                      );
                    }

                    const useMobileDeepLink = Boolean(
                      isMobile && item.mobileDeepLink
                    );
                    const targetUrl =
                      useMobileDeepLink && item.mobileDeepLink
                        ? item.mobileDeepLink(currentDappUrl)
                        : item.installUrl;

                    return (
                      <a
                        key={item.key}
                        href={targetUrl}
                        target={useMobileDeepLink ? '_self' : '_blank'}
                        rel={useMobileDeepLink ? undefined : 'noopener noreferrer'}
                        className="group flex items-center justify-between gap-2 rounded-xl border border-[#dfded8] bg-white p-2.5 text-left transition hover:border-[#171717] hover:bg-[#ffe585]/45"
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border p-1.5"
                            style={{
                              backgroundColor: item.tileBg,
                              borderColor: item.tileBorder,
                            }}
                          >
                            <img
                              src={item.logo}
                              alt={item.name}
                              className="h-full w-full object-contain"
                            />
                          </span>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-bold text-[#161a1e]">
                              {item.name}
                            </div>
                            <div className="font-mono text-[9px] text-[#6b7280] group-hover:text-[#161a1e]">
                              {isMobile && item.mobileDeepLink ? 'Open App' : 'Install'}
                            </div>
                          </div>
                        </div>
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#9ca3af] group-hover:text-[#161a1e]" />
                      </a>
                    );
                  })}
                </div>
              </div>

              {/* Watch-Only Portfolio Login */}
              <div className="rounded-xl border border-[#dfded8] bg-[#faf9f5] p-3.5">
                <div className="mb-2 flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#59636d]">
                  <Eye className="h-3.5 w-3.5 text-[#161a1e]" />
                  Watch-Only Address (No Signature)
                </div>
                <form onSubmit={submitReadOnly} className="flex gap-2">
                  <input
                    value={watchAddr}
                    onChange={(e) => {
                      setWatchAddr(e.target.value);
                      setWatchErr(null);
                    }}
                    placeholder="Paste any 0x wallet address…"
                    className="flex-1 rounded-lg border border-[#d4d3cd] bg-white px-3 py-2 font-mono text-xs text-[#161a1e] placeholder-[#8b919a] focus:border-[#171717] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-lg border-[1.5px] border-[#171717] bg-[#171717] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#30302f]"
                  >
                    Open
                  </button>
                </form>
                {watchErr && (
                  <p className="mt-1.5 text-[11px] font-medium text-rose-600">
                    {watchErr}
                  </p>
                )}
              </div>

              <div className="flex items-center justify-center gap-1.5 text-[10px] text-[#6b7280]">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                <span>
                  Non-custodial · Direct browser wallets &amp; read-only watch mode.
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
