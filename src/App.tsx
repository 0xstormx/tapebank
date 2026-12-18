import {
  AlertCircle,
  ArrowLeft,
  Flame,
  Globe,
  HardDrive,
  Loader2,
  Radar,
  Rocket,
  Search,
  Sparkles,
  Star,
  Wallet,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { type Address, getAddress, isAddress } from 'viem';
import { ContainerCard } from './components/ContainerCard';
import { DeployerView } from './components/DeployerView';
import { DewebDirectoryView } from './components/DewebDirectoryView';
import { Header } from './components/Header';
import { LiveRadarView } from './components/LiveRadarView';
import { ProtocolPulseBar } from './components/ProtocolPulseBar';
import { RigDeskView } from './components/RigDeskView';
import { TrendingEcosystemView } from './components/TrendingEcosystemView';
import { WalletDashboard } from './components/WalletDashboard';
import { WalletModal } from './components/WalletModal';
import { WatchlistPanel } from './components/WatchlistPanel';
import { QUICK_PRESETS } from './config/tapeout';
import {
  fetchFastBemTick,
  fetchMarketPrices,
  type MarketPrices,
} from './services/prices';
import {
  type DeployedCpuRecord,
  fetchFastMultichainTick,
  fetchLiveRadar,
  formatDeployAge,
  getCpuCacheKey,
  hydrateCpuDeployTimes,
  hydrateRigMintTimes,
  type LiveRadarData,
  sortActivitiesChronological,
  sortCpusChronological,
} from './services/radar';
import {
  type ChainPulse,
  fetchProtocolPulse,
  inspectTapeAddress,
  parseSearchInput,
  scanWallet,
  type TapeInspectResult,
  type WalletScanResult,
} from './services/scanner';
import {
  connectWalletConnectV2,
  connectWalletProvider,
  type DiscoveredWallet,
  discoverWallets,
  parseChainId,
  type WalletSession,
} from './services/wallet';
import {
  loadWatchlist,
  saveWatchlist,
  type WatchlistEntry,
} from './services/watchlist';
import { shortAddr } from './utils/format';

type ScanOutput = WalletScanResult | TapeInspectResult | null;
type WorkspaceMode =
  | 'radar'
  | 'explorer'
  | 'rigs'
  | 'directory'
  | 'deployer'
  | 'trending'
  | 'watchlist';

interface NavStep {
  mode: WorkspaceMode;
  query: string;
}

export default function App() {
  const [mode, setMode] = useState<WorkspaceMode>('radar');
  const [historyStack, setHistoryStack] = useState<NavStep[]>([]);
  const [queryInput, setQueryInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [prices, setPrices] = useState<MarketPrices | null>(null);
  const [pulses, setPulses] = useState<ChainPulse[]>([]);
  const [pulseLoading, setPulseLoading] = useState(true);
  const [radarData, setRadarData] = useState<LiveRadarData | null>(null);
  const [radarLoading, setRadarLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [result, setResult] = useState<ScanOutput>(null);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const [discoveredWallets, setDiscoveredWallets] = useState<DiscoveredWallet[]>([]);
  const [walletSession, setWalletSession] = useState<WalletSession | null>(null);
  const [connectingWalletId, setConnectingWalletId] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [watchlist, setWatchlist] = useState<WatchlistEntry[]>(() =>
    loadWatchlist()
  );

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const scanSeqRef = useRef(0);
  const bootstrapSeqRef = useRef(0);
  const activeQueryRef = useRef('');
  const modeRef = useRef<WorkspaceMode>('radar');
  const radarDataRef = useRef<LiveRadarData | null>(null);
  const pricesRef = useRef<MarketPrices | null>(null);
  const fastTickInFlightRef = useRef(false);
  const fastTickCountRef = useRef(0);
  const hydratingCpuKeysRef = useRef<Set<string>>(new Set());
  const hydratingRigIdsRef = useRef<Set<number>>(new Set());
  const mountedRef = useRef(true);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  modeRef.current = mode;
  radarDataRef.current = radarData;
  pricesRef.current = prices;

  const pushHistory = useCallback((step: NavStep) => {
    setHistoryStack((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.mode === step.mode && last.query === step.query) {
        return prev;
      }
      return [...prev.slice(-24), step];
    });
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  const loadBootstrap = useCallback(async (forcePrices = false, silent = false) => {
    const seq = ++bootstrapSeqRef.current;
    if (!silent) {
      setPulseLoading(true);
      setRadarLoading(true);
    }
    try {
      const [p, pulseData] = await Promise.all([
        fetchMarketPrices(forcePrices),
        fetchProtocolPulse(),
      ]);
      if (seq !== bootstrapSeqRef.current) return;
      setPrices(p);
      setPulses((prevPulses) => {
        if (!silent || prevPulses.length === 0) return pulseData;
        return pulseData.map((nextP) => {
          const oldP = prevPulses.find((x) => x.chain === nextP.chain);
          if (!oldP) return nextP;
          if (!nextP.online && oldP.online) return oldP;
          return {
            ...nextP,
            blockNumber:
              oldP.blockNumber !== null &&
              (nextP.blockNumber === null || oldP.blockNumber > nextP.blockNumber)
                ? oldP.blockNumber
                : nextP.blockNumber,
            cpuCount:
              oldP.cpuCount !== null &&
              (nextP.cpuCount === null || oldP.cpuCount > nextP.cpuCount)
                ? oldP.cpuCount
                : nextP.cpuCount,
          };
        });
      });
      if (!silent) setPulseLoading(false);

      const radar = await fetchLiveRadar(p);
      if (seq !== bootstrapSeqRef.current) return;
      setRadarData((prev) => {
        if (!silent || !prev) return radar;
        const mergeList = <
          T extends {
            id: string;
            deployedAt?: number;
            eventTimestamp?: number;
            blockNumber?: number;
            logIndex?: number;
            sortWeight?: number;
          },
        >(
          incoming: T[],
          existing: T[],
          limit: number
        ): T[] => {
          if (incoming.length === 0) return existing;
          const prevById = new Map(existing.map((e) => [e.id, e]));
          const mergedMap = new Map<string, T>();
          for (const item of incoming) {
            const old = prevById.get(item.id);
            mergedMap.set(item.id, {
              ...item,
              deployedAt: item.deployedAt ?? old?.deployedAt,
              eventTimestamp: item.eventTimestamp ?? old?.eventTimestamp,
            });
          }
          for (const old of existing) {
            if (!mergedMap.has(old.id)) mergedMap.set(old.id, old);
          }
          return sortActivitiesChronological(Array.from(mergedMap.values())).slice(
            0,
            limit
          );
        };

        const prevCpuTs = new Map(
          prev.newestCpus.map((c) => [getCpuCacheKey(c.chain, c.address), c.deployedAt])
        );
        const mergedCpus =
          radar.newestCpus.length > 0
            ? sortCpusChronological(
                radar.newestCpus.map((c) => ({
                  ...c,
                  deployedAt: c.deployedAt ?? prevCpuTs.get(getCpuCacheKey(c.chain, c.address)),
                }))
              )
            : prev.newestCpus;

        const bnbSupply = Math.max(prev.bemSupply.bnbSupply, radar.bemSupply.bnbSupply);
        const xlayerSupply = Math.max(
          prev.bemSupply.xlayerSupply,
          radar.bemSupply.xlayerSupply
        );
        return {
          ...radar,
          newestCpus: mergedCpus,
          activities: mergeList(radar.activities, prev.activities, 40),
          circuitNfts: mergeList(radar.circuitNfts, prev.circuitNfts, 24),
          rigMoves: mergeList(radar.rigMoves, prev.rigMoves, 24),
          whaleMoves: mergeList(radar.whaleMoves, prev.whaleMoves, 40),
          bemSupply: {
            ...radar.bemSupply,
            bnbSupply,
            xlayerSupply,
            minedPct: Math.min(100, (bnbSupply / radar.bemSupply.maxSupply) * 100),
          },
          headBlocks: {
            bnb: Math.max(prev.headBlocks.bnb, radar.headBlocks.bnb),
            xlayer: Math.max(prev.headBlocks.xlayer, radar.headBlocks.xlayer),
            base: Math.max(prev.headBlocks.base, radar.headBlocks.base),
          },
        };
      });
    } finally {
      if (!silent && seq === bootstrapSeqRef.current) {
        setPulseLoading(false);
        setRadarLoading(false);
      }
    }
  }, []);

  const runSearch = useCallback(
    async (
      raw: string,
      priceOverride?: MarketPrices | null,
      recordHistory = true
    ) => {
      const prevStep: NavStep = {
        mode: modeRef.current,
        query: activeQueryRef.current,
      };
      const trimmed = raw.trim();
      if (
        recordHistory &&
        (prevStep.mode !== 'explorer' || prevStep.query !== trimmed)
      ) {
        pushHistory(prevStep);
      }

      const parsed = parseSearchInput(raw);
      if (parsed.kind === 'invalid') {
        setMode('explorer');
        setResult(null);
        setError(parsed.message);
        return;
      }

      const isDifferentQuery =
        activeQueryRef.current.toLowerCase() !== trimmed.toLowerCase();
      setMode('explorer');
      setQueryInput(raw);
      setActiveQuery(raw);
      activeQueryRef.current = trimmed;
      if (isDifferentQuery) {
        setResult(null);
      }
      setError(null);
      setScanning(true);
      window.scrollTo({ top: 0, behavior: 'instant' });

      const seq = ++scanSeqRef.current;

      // Update URL hash silently without triggering browser hash-jump or duplicate hashchange reload
      const nextHash = `#/${encodeURIComponent(trimmed)}`;
      if (window.location.hash !== nextHash) {
        history.replaceState(
          null,
          '',
          window.location.pathname + window.location.search + nextHash
        );
      }

      try {
        const livePrices =
          priceOverride ?? pricesRef.current ?? (await fetchMarketPrices());
        if (seq !== scanSeqRef.current) return;
        if (!pricesRef.current) setPrices(livePrices);

        if (parsed.kind === 'wallet') {
          const walletData = await scanWallet(parsed.address, livePrices);
          if (seq !== scanSeqRef.current) return;
          setResult(walletData);
        } else {
          const tapeData = await inspectTapeAddress(
            parsed.chain,
            parsed.cpuIndex,
            parsed.tokenId,
            parsed.label,
            livePrices
          );
          if (seq !== scanSeqRef.current) return;
          setResult(tapeData);
        }
      } catch (err) {
        if (seq !== scanSeqRef.current) return;
        setResult(null);
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to query TapeOut contracts across RPCs.'
        );
      } finally {
        if (seq === scanSeqRef.current) {
          setScanning(false);
        }
      }
    },
    [pushHistory]
  );

  useEffect(() => {
    void loadBootstrap(false);
  }, [loadBootstrap]);

  // Background non-blocking hydration of exact on-chain CPU & Circuit NFT mint/deploy timestamps (cached in localStorage)
  useEffect(() => {
    if (!radarData) return;
    const seen = new Set<string>();
    const toHydrate: DeployedCpuRecord[] = [];

    for (const cpu of radarData.newestCpus) {
      if (cpu.deployedAt) continue;
      const key = getCpuCacheKey(cpu.chain, cpu.address);
      if (seen.has(key) || hydratingCpuKeysRef.current.has(key)) continue;
      seen.add(key);
      toHydrate.push(cpu);
    }

    for (const act of [...radarData.activities, ...radarData.circuitNfts]) {
      if (act.deployedAt || !act.cpuAddress) continue;
      const key = getCpuCacheKey(act.chain, act.cpuAddress);
      if (seen.has(key) || hydratingCpuKeysRef.current.has(key)) continue;
      seen.add(key);
      toHydrate.push({
        chain: act.chain,
        cpuIndex: act.sortWeight,
        address: act.cpuAddress,
        name: act.headline,
        symbol: 'CPU',
      });
    }

    if (toHydrate.length === 0) return;

    for (const cpu of toHydrate) {
      hydratingCpuKeysRef.current.add(getCpuCacheKey(cpu.chain, cpu.address));
    }

    void hydrateCpuDeployTimes(toHydrate, radarData.headBlocks, (updates) => {
      if (!mountedRef.current) return;
      setRadarData((prev) => {
        if (!prev) return prev;
        let changed = false;
        const nextCpus = prev.newestCpus.map((c) => {
          const ts = updates[getCpuCacheKey(c.chain, c.address)];
          if (ts && c.deployedAt !== ts) {
            changed = true;
            return { ...c, deployedAt: ts };
          }
          return c;
        });
        const hydrateRecord = (a: (typeof prev.activities)[number]) => {
          if (!a.cpuAddress) return a;
          const ts = updates[getCpuCacheKey(a.chain, a.cpuAddress)];
          if (ts && a.deployedAt !== ts) {
            changed = true;
            return {
              ...a,
              deployedAt: ts,
              eventTimestamp: ts,
              ageLabel: formatDeployAge(ts) ?? a.ageLabel,
            };
          }
          return a;
        };
        const nextActivities = prev.activities.map(hydrateRecord);
        const nextCircuitNfts = sortActivitiesChronological(
          prev.circuitNfts.map(hydrateRecord)
        );
        return changed
          ? {
              ...prev,
              newestCpus: sortCpusChronological(nextCpus),
              activities: nextActivities,
              circuitNfts: nextCircuitNfts,
            }
          : prev;
      });
    });
  }, [radarData]);

  // Background non-blocking hydration of exact on-chain Mining Rig mint timestamps (cached in localStorage)
  useEffect(() => {
    if (!radarData || radarData.rigMoves.length === 0) return;
    const toHydrateRigs = radarData.rigMoves.filter((r) => {
      if (!r.rigTokenId || r.deployedAt || r.blockNumber) return false;
      return !hydratingRigIdsRef.current.has(r.rigTokenId);
    });
    if (toHydrateRigs.length === 0) return;

    for (const r of toHydrateRigs) {
      if (r.rigTokenId) hydratingRigIdsRef.current.add(r.rigTokenId);
    }

    void hydrateRigMintTimes(toHydrateRigs, radarData.headBlocks.bnb, (updates) => {
      if (!mountedRef.current) return;
      setRadarData((prev) => {
        if (!prev) return prev;
        let changed = false;
        const nextRigs = prev.rigMoves.map((r) => {
          if (!r.rigTokenId) return r;
          const ts = updates[r.rigTokenId];
          if (ts && r.deployedAt !== ts) {
            changed = true;
            return {
              ...r,
              deployedAt: ts,
              eventTimestamp: r.eventTimestamp ?? ts,
              ageLabel: formatDeployAge(ts) ?? r.ageLabel,
            };
          }
          return r;
        });
        return changed
          ? { ...prev, rigMoves: sortActivitiesChronological(nextRigs) }
          : prev;
      });
    });
  }, [radarData]);

  // Always-on silent 1.5-second on-chain $BEM price ticker across ALL sections (PancakeSwap v3 slot0 + 15s DexScreener stats)
  useEffect(() => {
    let tickCount = 0;
    let inFlight = false;
    const interval = window.setInterval(() => {
      if (document.hidden || inFlight) return;
      const currentPrices = pricesRef.current;
      if (!currentPrices) return;
      inFlight = true;
      tickCount += 1;
      const includeDexStats = tickCount % 10 === 0; // refresh 24h%/vol/liq every 15s
      void fetchFastBemTick(currentPrices, includeDexStats)
        .then((nextPrices) => {
          setPrices(nextPrices);
        })
        .catch(() => {
          // Ignore transient RPC glitches
        })
        .finally(() => {
          inFlight = false;
        });
    }, 1500);
    return () => window.clearInterval(interval);
  }, []);

  // Always-on silent 1.5-second incremental background live stream (zero UI shift / zero spinner blink)
  useEffect(() => {
    if (mode !== 'radar') return;
    const interval = window.setInterval(() => {
      if (document.hidden || fastTickInFlightRef.current) return;
      const currentRadar = radarDataRef.current;
      const currentPrices = pricesRef.current;
      if (!currentRadar || !currentPrices) return;

      fastTickInFlightRef.current = true;
      fastTickCountRef.current += 1;

      const isFullResync = fastTickCountRef.current % 30 === 0; // every ~45s non-destructive 3-chain resync
      const includeSecondaryChains = fastTickCountRef.current % 2 === 0; // poll X Layer & Base every 3s to prevent RPC 429s
      const job = isFullResync
        ? loadBootstrap(true, true)
        : fetchFastMultichainTick(currentRadar, currentPrices, includeSecondaryChains).then(
            ({ radar, headBlocks, cpuCounts }) => {
              setRadarData(radar);
              setPulses((prevPulses) =>
                prevPulses.map((p) => {
                  const nextBlk = headBlocks[p.chain];
                  const incomingCpu = cpuCounts[p.chain];
                  const nextCpu =
                    incomingCpu !== undefined
                      ? p.cpuCount !== null && p.cpuCount > incomingCpu
                        ? p.cpuCount
                        : incomingCpu
                      : p.cpuCount;
                  if (nextBlk === undefined && nextCpu === p.cpuCount) return p;
                  const monotonicBlk =
                    nextBlk !== undefined
                      ? p.blockNumber !== null && p.blockNumber > nextBlk
                        ? p.blockNumber
                        : nextBlk
                      : p.blockNumber;
                  return {
                    ...p,
                    blockNumber: monotonicBlk,
                    cpuCount: nextCpu,
                    online: true,
                  };
                })
              );
            }
          );

      void job
        .catch(() => {
          // Silently skip transient RPC glitches on background ticks
        })
        .finally(() => {
          fastTickInFlightRef.current = false;
        });
    }, 1500);
    return () => window.clearInterval(interval);
  }, [mode, loadBootstrap]);

  // Discover all EIP-6963 browser wallets (OKX, MetaMask, Rabby, Binance, etc.)
  useEffect(() => {
    return discoverWallets((list) => setDiscoveredWallets(list));
  }, []);

  // Listen to live wallet account/chain/disconnect changes when a real signer is connected
  useEffect(() => {
    const prov = walletSession?.provider as
      | (NonNullable<WalletSession['provider']> & {
          on?: (event: string, cb: (...args: unknown[]) => void) => void;
          removeListener?: (event: string, cb: (...args: unknown[]) => void) => void;
          off?: (event: string, cb: (...args: unknown[]) => void) => void;
        })
      | null
      | undefined;
    if (!prov || walletSession?.readOnly || !prov.on) return;

    const onAccountsChanged = (accounts: unknown) => {
      const list = Array.isArray(accounts)
        ? accounts.filter(
            (a): a is string => typeof a === 'string' && isAddress(a)
          )
        : [];
      if (!list[0]) {
        setWalletSession(null);
        showToast('Wallet disconnected');
      } else {
        const nextAddr = getAddress(list[0]);
        setWalletSession((prev) => (prev ? { ...prev, address: nextAddr } : prev));
        showToast(`Switched account to ${shortAddr(nextAddr)}`);
        if (modeRef.current === 'explorer') {
          void runSearch(nextAddr, null, false);
        }
      }
    };

    const onChainChanged = (rawId: unknown) => {
      const nextId = parseChainId(rawId);
      if (nextId !== null) {
        setWalletSession((prev) => (prev ? { ...prev, chainId: nextId } : prev));
      }
    };

    const onDisconnect = () => {
      setWalletSession(null);
      showToast('Wallet session disconnected');
    };

    prov.on('accountsChanged', onAccountsChanged);
    prov.on('chainChanged', onChainChanged);
    prov.on('disconnect', onDisconnect);
    return () => {
      const unsub = (ev: string, cb: (...args: unknown[]) => void) => {
        if (typeof prov.removeListener === 'function') {
          prov.removeListener(ev, cb);
        } else if (typeof prov.off === 'function') {
          prov.off(ev, cb);
        }
      };
      unsub('accountsChanged', onAccountsChanged);
      unsub('chainChanged', onChainChanged);
      unsub('disconnect', onDisconnect);
    };
  }, [walletSession?.provider, walletSession?.readOnly, showToast, runSearch]);

  // Global keyboard shortcut: "/" or Ctrl+K focuses search bar
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';
      if ((e.key === '/' && !inInput) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Support deep links & browser Back/Forward for #/4246.0.tape or #/0x...
  useEffect(() => {
    const syncFromHash = () => {
      const rawHash = window.location.hash.replace(/^#\/?/, '');
      let decoded = rawHash;
      try {
        decoded = decodeURIComponent(rawHash);
      } catch {
        // ignore malformed URI sequence
      }
      const trimmed = decoded.trim();
      if (!trimmed) return;
      const validModes: WorkspaceMode[] = [
        'radar',
        'explorer',
        'rigs',
        'directory',
        'deployer',
        'trending',
        'watchlist',
      ];
      if ((validModes as string[]).includes(trimmed)) {
        setMode(trimmed as WorkspaceMode);
        return;
      }
      if (trimmed !== activeQueryRef.current) {
        void runSearch(trimmed);
      }
    };
    syncFromHash();
    window.addEventListener('hashchange', syncFromHash);
    return () => window.removeEventListener('hashchange', syncFromHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleConnectProvider = async (wallet: DiscoveredWallet) => {
    if (connectingWalletId) return;
    setConnectingWalletId(wallet.id);
    setWalletError(null);
    try {
      await walletSession?.disconnectFn?.().catch(() => undefined);
      const session = await connectWalletProvider(wallet);
      setWalletSession(session);
      setWalletModalOpen(false);
      showToast(`Connected ${session.walletName} (${shortAddr(session.address)})`);
      void runSearch(session.address);
    } catch (err) {
      setWalletError(
        err instanceof Error ? err.message : 'Wallet connection rejected.'
      );
    } finally {
      setConnectingWalletId(null);
    }
  };

  const handleConnectWalletConnect = async (projectId: string) => {
    if (connectingWalletId) return;
    setConnectingWalletId('walletconnect');
    setWalletError(null);
    // Close our modal first so WalletConnect's QR popup is never blocked by our overlay
    setWalletModalOpen(false);
    try {
      await walletSession?.disconnectFn?.().catch(() => undefined);
      const session = await connectWalletConnectV2(projectId);
      setWalletSession(session);
      showToast(`Connected via WalletConnect (${shortAddr(session.address)})`);
      void runSearch(session.address);
    } catch (err) {
      setWalletError(
        err instanceof Error ? err.message : 'WalletConnect session cancelled.'
      );
      setWalletModalOpen(true);
    } finally {
      setConnectingWalletId(null);
    }
  };

  const handleConnectReadOnly = (address: Address) => {
    void walletSession?.disconnectFn?.();
    const checksummed = getAddress(address);
    setWalletSession({
      address: checksummed,
      chainId: null,
      walletName: 'Read-Only Wallet',
      readOnly: true,
      provider: null,
    });
    setWalletModalOpen(false);
    showToast(`Signed in read-only as ${shortAddr(checksummed)}`);
    void runSearch(checksummed);
  };

  const handleDisconnectWallet = () => {
    void walletSession?.disconnectFn?.();
    setWalletSession(null);
    showToast('Wallet disconnected');
  };

  const handleRefresh = async () => {
    await loadBootstrap(true, false);
    if (mode === 'explorer' && activeQuery) {
      const fresh = await fetchMarketPrices(true);
      setPrices(fresh);
      void runSearch(activeQuery, fresh, false);
    }
    showToast('Live chain state refreshed');
  };

  const addWatchlist = (q: string, label: string, note: string) => {
    const exists = watchlist.some(
      (w) => w.query.toLowerCase() === q.toLowerCase()
    );
    if (exists) {
      showToast('Already saved in Watchlist');
      return;
    }
    const next: WatchlistEntry[] = [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        query: q,
        label,
        note,
        addedAt: Date.now(),
      },
      ...watchlist,
    ];
    setWatchlist(next);
    saveWatchlist(next);
    showToast(`Added ${label} to Watchlist`);
  };

  const removeWatchlist = (id: string) => {
    const next = watchlist.filter((w) => w.id !== id);
    setWatchlist(next);
    saveWatchlist(next);
    showToast('Removed from Watchlist');
  };

  const toggleCurrentWatchlist = (target: string, defaultLabel: string) => {
    const found = watchlist.find(
      (w) => w.query.toLowerCase() === target.toLowerCase()
    );
    if (found) {
      removeWatchlist(found.id);
    } else {
      addWatchlist(target, defaultLabel, 'Saved from TapeBank');
    }
  };

  const switchMode = (next: WorkspaceMode) => {
    setHistoryStack([]);
    if (next === 'explorer' && walletSession) {
      if (
        modeRef.current !== 'explorer' ||
        activeQueryRef.current.toLowerCase() !== walletSession.address.toLowerCase()
      ) {
        void runSearch(walletSession.address, null, false);
        return;
      }
    }
    setMode(next);
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (next !== 'explorer' && window.location.hash) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  };

  const handleGoHome = () => {
    setHistoryStack([]);
    setMode('radar');
    setError(null);
    window.scrollTo({ top: 0, behavior: 'instant' });
    if (window.location.hash) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  };

  const clearCurrentInspectorTask = () => {
    scanSeqRef.current += 1;
    setScanning(false);
    setResult(null);
    setActiveQuery('');
    activeQueryRef.current = '';
    setQueryInput('');
    setError(null);
    if (window.location.hash) {
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const handleBack = () => {
    const prev = historyStack[historyStack.length - 1];
    setHistoryStack((s) => s.slice(0, -1));

    // Step back inside Inspector chain (e.g. 157.1.tape -> 0x571d...aF15)
    if (prev && prev.mode === 'explorer' && prev.query) {
      void runSearch(prev.query, null, false);
      return;
    }

    // Return to originating tab when user jumped to Inspector from another workspace section
    if (
      prev &&
      (prev.mode === 'radar' ||
        prev.mode === 'rigs' ||
        prev.mode === 'directory' ||
        prev.mode === 'trending' ||
        prev.mode === 'deployer')
    ) {
      clearCurrentInspectorTask();
      setMode(prev.mode);
      return;
    }

    // Otherwise stay right in My Portfolio and clear the previous scan task cleanly
    clearCurrentInspectorTask();
  };

  const navItems = [
    { key: 'radar' as const, label: 'Live Radar', mobileLabel: 'Radar', icon: Radar, badge: 'LIVE' },
    { key: 'explorer' as const, label: 'My Portfolio', mobileLabel: 'Portfolio', icon: Wallet },
    { key: 'rigs' as const, label: 'Mining Rig Desk', mobileLabel: 'Rigs', icon: HardDrive },
    { key: 'directory' as const, label: 'DeWEB Directory', mobileLabel: 'DeWEB', icon: Globe },
    { key: 'deployer' as const, label: 'Deploy tape://', mobileLabel: 'Deploy', icon: Rocket },
    { key: 'trending' as const, label: 'Trending Ecosystem', mobileLabel: 'Trending', icon: Flame },
    {
      key: 'watchlist' as const,
      label: 'Whale & Site Watchlist',
      mobileLabel: 'Watchlist',
      icon: Star,
      badge: String(watchlist.length),
    },
  ];

  return (
    <div className="flex min-h-screen flex-col pb-16 lg:pb-0">
      <Header
        prices={prices}
        walletSession={walletSession}
        queryInput={queryInput}
        onQueryChange={setQueryInput}
        onSubmitSearch={() => void runSearch(queryInput)}
        searchInputRef={searchInputRef}
        onOpenWalletModal={() => {
          setWalletError(null);
          setWalletModalOpen(true);
        }}
        onRefresh={() => void handleRefresh()}
        refreshing={pulseLoading || radarLoading || scanning}
        onGoHome={handleGoHome}
      />

      <WalletModal
        open={walletModalOpen}
        onClose={() => setWalletModalOpen(false)}
        wallets={discoveredWallets}
        session={walletSession}
        connectingId={connectingWalletId}
        error={walletError}
        onConnectProvider={(w) => void handleConnectProvider(w)}
        onConnectWalletConnect={(pid) => void handleConnectWalletConnect(pid)}
        onConnectReadOnly={handleConnectReadOnly}
        onDisconnect={handleDisconnectWallet}
        onInspectOwnWallet={(addr) => void runSearch(addr)}
        onChainSwitched={(chainId) =>
          setWalletSession((prev) => (prev ? { ...prev, chainId } : prev))
        }
      />

      {toast && (
        <div className="fixed right-4 bottom-20 z-50 rounded-lg border border-[#171717] bg-[#161819] px-4 py-2.5 font-mono text-xs font-semibold text-white shadow-xl lg:bottom-6">
          {toast}
        </div>
      )}

      <div className="mx-auto flex w-full max-w-[1440px] flex-1 gap-5 border-x border-[#ecebe5] bg-[#fffef8]/75 px-4 py-3 sm:px-6">
        {/* Numbered Editorial Navigation Rail (Desktop) */}
        <aside className="hidden w-64 shrink-0 flex-col gap-4 lg:flex">
          <nav className="glass-panel rounded-xl p-2 space-y-1">
            {navItems.map(({ key, label, icon: Icon, badge }) => {
              const active = mode === key;
              return (
                <button
                  key={key}
                  onClick={() => switchMode(key)}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition ${
                    active
                      ? 'border-[1.5px] border-[#171717] bg-white text-[#161a1e] shadow-2xs'
                      : 'border-[1.5px] border-transparent bg-[#f5f4ed]/70 text-[#59636d] hover:bg-[#ffe585]/55 hover:text-[#161a1e]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-[#161a1e]' : 'text-[#6b7280]'}`}
                    />
                    <span className="truncate">{label}</span>
                  </span>
                  {badge && (
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                        badge === 'LIVE'
                          ? 'bg-[#ffe585] text-[#161a1e]'
                          : 'border border-[#dfded8] bg-white text-[#4b5563]'
                      }`}
                    >
                      {badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Main Workspace Canvas */}
        <main className="min-w-0 flex-1 space-y-3">
          {/* Quick Inspect & 3-Chain Telemetry Pulse — Live Radar Home Only */}
          {mode === 'radar' && (
            <>
              <div className="glass-panel rounded-xl px-3.5 py-2">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runSearch(queryInput);
                  }}
                  className="flex gap-2 md:hidden"
                >
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6b7280]" />
                    <input
                      value={queryInput}
                      onChange={(e) => setQueryInput(e.target.value)}
                      placeholder="0x address or 4246.0.tape..."
                      className="w-full rounded-lg border border-[#d4d3cd] bg-white py-2 pr-3 pl-9 font-mono text-xs text-[#161a1e] focus:border-[#171717] focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-lg bg-[#171717] px-4 py-2 text-xs font-bold text-white"
                  >
                    Scan
                  </button>
                </form>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 md:mt-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#59636d]">
                      <Sparkles className="h-3.5 w-3.5 text-[#161a1e]" /> Quick Inspect:
                    </span>
                    {QUICK_PRESETS.map((preset) => (
                      <button
                        key={preset.query}
                        onClick={() => void runSearch(preset.query)}
                        title={preset.note}
                        className="inline-flex items-center gap-1.5 rounded-md border border-[#dfded8] bg-[#faf9f5] px-2.5 py-1 text-xs text-[#161a1e] transition hover:border-[#171717] hover:bg-[#ffe585]/55"
                      >
                        <span className="font-mono font-semibold text-[#161a1e]">
                          {preset.label}
                        </span>
                        <span className="rounded bg-[#ecebe5] px-1.5 py-0.5 font-mono text-[10px] text-[#59636d]">
                          {preset.tag}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <ProtocolPulseBar
                pulses={pulses}
                loading={pulseLoading}
                onSelectQuery={(q) => void runSearch(q)}
              />
            </>
          )}

          {/* Compact Mobile Search Bar on Portfolio / Inspector */}
          {mode === 'explorer' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runSearch(queryInput);
              }}
              className="flex gap-2 md:hidden"
            >
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6b7280]" />
                <input
                  value={queryInput}
                  onChange={(e) => setQueryInput(e.target.value)}
                  placeholder="0x address or 4246.0.tape..."
                  className="w-full rounded-lg border border-[#d4d3cd] bg-white py-2 pr-3 pl-9 font-mono text-xs text-[#161a1e] focus:border-[#171717] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="rounded-lg bg-[#171717] px-4 py-2 text-xs font-bold text-white"
              >
                Scan
              </button>
            </form>
          )}

          {/* Clean Section-Local Back Bar (only shown inside Portfolio/Inspector when a scan/result is active) */}
          {mode === 'explorer' && Boolean(result || activeQuery || error || scanning) && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#dfded8] bg-[#faf9f5] px-3 py-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={handleBack}
                  className="inline-flex items-center gap-1.5 rounded-md border-[1.5px] border-[#171717] bg-white px-3 py-1.5 text-xs font-bold text-[#161a1e] transition hover:bg-[#171717] hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back
                </button>
                {activeQuery && (
                  <>
                    <span className="text-xs text-[#9ca3af]">/</span>
                    <span className="font-mono text-xs font-semibold text-[#161a1e]">
                      {shortAddr(activeQuery)}
                    </span>
                  </>
                )}
              </div>
            </div>
          )}

          {/* Active Workspace View */}
          {mode === 'radar' && (
            <LiveRadarView
              data={radarData}
              loading={radarLoading}
              onRefresh={() => void handleRefresh()}
              onInspectAddress={(q) => void runSearch(q)}
            />
          )}

          {mode === 'rigs' && (
            <RigDeskView
              prices={prices}
              walletSession={walletSession}
              onInspectAddress={(addr) => void runSearch(addr)}
            />
          )}

          {mode === 'directory' && (
            <DewebDirectoryView
              onInspectTape={(uri) => void runSearch(uri)}
            />
          )}

          {mode === 'deployer' && (
            <DeployerView
              walletSession={walletSession}
              onOpenWalletModal={() => {
                setWalletError(null);
                setWalletModalOpen(true);
              }}
              onInspectTape={(q) => void runSearch(q)}
            />
          )}

          {mode === 'trending' && (
            <TrendingEcosystemView
              onInspectTape={(q) => void runSearch(q)}
            />
          )}

          {mode === 'watchlist' && (
            <WatchlistPanel
              entries={watchlist}
              activeQuery={activeQuery}
              onSelect={(q) => void runSearch(q)}
              onAdd={addWatchlist}
              onRemove={removeWatchlist}
            />
          )}

          {mode === 'explorer' && (
            <div>
              {error && (
                <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-800">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                  <div>{error}</div>
                </div>
              )}

              {scanning && result && (
                <div className="mb-4 flex items-center gap-2 rounded-xl border border-[#171717] bg-[#ffe585]/45 px-4 py-2.5 font-mono text-xs font-semibold text-[#161a1e]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#161a1e]" />
                  Scanning {activeQuery} across BNB Chain, X Layer &amp; Base…
                </div>
              )}

              {scanning && !result && (
                <div className="glass-panel flex flex-col items-center justify-center rounded-xl py-20 text-center">
                  <Loader2 className="h-7 w-7 animate-spin text-[#161a1e]" />
                  <p className="mt-3 text-sm font-bold text-[#161a1e]">
                    Scanning BNB Chain, X Layer &amp; Base…
                  </p>
                  <p className="mt-1 font-mono text-xs text-[#6b7280]">
                    Reading ProcessorFactory, Transistors ERC-1155, SiteRegistry &amp;
                    DomainBinding live.
                  </p>
                </div>
              )}

              {!scanning && !result && !error && (
                <div className="glass-panel rounded-xl p-8 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#dfded8] bg-[#f5f4ed]">
                    <Wallet className="h-6 w-6 text-[#161a1e]" />
                  </div>
                  <h2 className="mt-4 text-lg font-extrabold tracking-tight text-[#161a1e]">
                    Connect Your Wallet for 3-Chain Portfolio
                  </h2>
                  <p className="mx-auto mt-1.5 max-w-lg text-xs leading-relaxed text-[#59636d]">
                    Track your $BEM, NAND/LATCH, Circuit NFTs, tape:// containers &amp;
                    token approvals across BNB Chain, X Layer &amp; Base — or press{' '}
                    <kbd className="rounded border border-[#d4d3cd] bg-[#f5f4ed] px-1.5 py-0.5 font-mono text-[#161a1e]">
                      /
                    </kbd>{' '}
                    to inspect any <code>0x…</code> or <code>.tape</code> address.
                  </p>
                  <button
                    onClick={() => {
                      setWalletError(null);
                      setWalletModalOpen(true);
                    }}
                    className="mt-5 inline-flex items-center gap-2 rounded-md border-[1.5px] border-[#171717] bg-[#171717] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#30302f]"
                  >
                    <Wallet className="h-4 w-4" />
                    Connect Wallet
                  </button>
                </div>
              )}

              {result?.kind === 'wallet' && (
                <WalletDashboard
                  key={result.address}
                  data={result}
                  prices={prices}
                  walletSession={walletSession}
                  isWatchlisted={watchlist.some(
                    (w) => w.query.toLowerCase() === result.address.toLowerCase()
                  )}
                  onToggleWatchlist={() =>
                    toggleCurrentWatchlist(
                      result.address,
                      shortAddr(result.address)
                    )
                  }
                  onInspectAddress={(addr) => void runSearch(addr)}
                  onRescan={() => void runSearch(result.address, null, false)}
                />
              )}

              {result?.kind === 'tape' && (
                <div className="space-y-6">
                  <ContainerCard
                    key={`${result.container.chain}-${result.container.address}`}
                    container={result.container}
                    title={`tape://${result.queryLabel}`}
                    onInspectAddress={(addr) => void runSearch(addr)}
                  />
                  {result.ownerWallet && (
                    <div>
                      <h3 className="mb-3 font-mono text-xs font-bold uppercase tracking-wider text-[#59636d]">
                        Circuit Owner Multichain Portfolio
                      </h3>
                      <WalletDashboard
                        key={result.ownerWallet.address}
                        data={result.ownerWallet}
                        prices={prices}
                        walletSession={walletSession}
                        isWatchlisted={watchlist.some(
                          (w) =>
                            w.query.toLowerCase() ===
                            result.ownerWallet!.address.toLowerCase()
                        )}
                        onToggleWatchlist={() =>
                          toggleCurrentWatchlist(
                            result.ownerWallet!.address,
                            `${result.queryLabel} Owner`
                          )
                        }
                        onInspectAddress={(addr) => void runSearch(addr)}
                        onRescan={() => void runSearch(result.queryLabel, null, false)}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="fixed right-0 bottom-0 left-0 z-30 flex items-center gap-1 overflow-x-auto border-t border-[#e5e4de] bg-[#fffef8]/95 px-2 py-2 backdrop-blur-md lg:hidden">
        {navItems.map(({ key, mobileLabel, icon: Icon }) => {
          const active = mode === key;
          return (
            <button
              key={key}
              onClick={() => switchMode(key)}
              className={`flex min-w-[68px] flex-1 flex-col items-center gap-0.5 rounded-md px-2 py-1 text-[10px] font-bold whitespace-nowrap ${
                active
                  ? 'border border-[#171717] bg-[#ffe585] text-[#161a1e]'
                  : 'text-[#6b7280]'
              }`}
            >
              <Icon className="h-4 w-4" />
              {mobileLabel}
            </button>
          );
        })}
      </nav>

      <footer className="mt-8 border-t border-[#e5e4de] bg-white py-4 text-xs text-[#6b7280]">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[#59636d]">
            <span className="font-medium text-[#161a1e]">
              &copy; {new Date().getFullYear()} TapeBank. All rights reserved.
            </span>
            <span className="text-[#c5c4be]">·</span>
            <span>
              Built &amp; Developed by <strong className="font-bold text-[#161a1e]">Prince</strong>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="hidden font-mono text-[11px] text-[#6b7280] md:inline">
              BNB · X Layer · Base
            </span>
            <span className="hidden text-[#c5c4be] md:inline">·</span>
            <a
              href="https://x.com/0xstormx"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Prince on X"
              title="Prince on X"
              className="inline-flex h-7 items-center justify-center rounded-md border border-[#d9d8d2] bg-[#faf9f5] px-2.5 text-xs font-semibold text-[#161a1e] transition hover:border-[#171717] hover:bg-[#ffe585]/65"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-3.5 w-3.5 fill-current"
                aria-hidden="true"
              >
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
            </a>
            <a
              href="https://t.me/prince_okay"
              target="_blank"
              rel="noopener noreferrer"
              title="Prince on Telegram"
              className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[#d9d8d2] bg-[#faf9f5] px-2.5 text-xs font-semibold text-[#161a1e] transition hover:border-[#171717] hover:bg-[#ffe585]/65"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-3.5 w-3.5 fill-current"
                aria-hidden="true"
              >
                <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
              </svg>
              <span>Telegram</span>
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
