import {
  ArrowLeft,
  ArrowUpDown,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  Eye,
  FileCode2,
  Globe,
  HardDrive,
  Layers,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type ChainKey, TAPE_CHAINS } from '../config/tapeout';
import {
  type DewebDirectorySnapshot,
  type DewebSiteCategory,
  type DewebSiteEntry,
  fetchDewebDirectory,
} from '../services/dewebDirectory';
import { formatDeployAge } from '../services/radar';
import {
  type ContainerFileContent,
  readContainerFile,
} from '../services/scanner';
import { daysRemaining, formatBytes, shortAddr } from '../utils/format';

interface DewebDirectoryViewProps {
  onInspectTape: (tapeUri: string) => void;
}

type SortKey = 'newest' | 'files' | 'runway' | 'size';

const SORT_OPTIONS: Array<{ key: SortKey; label: string }> = [
  { key: 'newest', label: 'Live & Newest' },
  { key: 'files', label: 'Most Files' },
  { key: 'runway', label: 'Longest Runway' },
  { key: 'size', label: 'Largest Bundle' },
];

const CATEGORY_STYLE: Record<
  DewebSiteCategory,
  { badge: string; accent: string }
> = {
  Game: {
    badge: 'bg-fuchsia-500/20 text-fuchsia-200 ring-1 ring-fuchsia-400/35',
    accent: '#c084fc',
  },
  'DeFi / Tool': {
    badge: 'bg-amber-400/20 text-[#ffe585] ring-1 ring-amber-300/40',
    accent: '#f0b90b',
  },
  Terminal: {
    badge: 'bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-400/35',
    accent: '#34d399',
  },
  Portfolio: {
    badge: 'bg-sky-500/20 text-sky-200 ring-1 ring-sky-400/35',
    accent: '#38bdf8',
  },
  'Web App': {
    badge: 'bg-blue-500/20 text-blue-200 ring-1 ring-blue-400/35',
    accent: '#60a5fa',
  },
};

function chainBannerGlow(chain: ChainKey): string {
  if (chain === 'bnb') {
    return 'radial-gradient(circle at 86% 24%, rgba(240,185,11,0.28), transparent 58%), linear-gradient(135deg, #0b1220 0%, #10192b 58%, #090e19 100%)';
  }
  if (chain === 'base') {
    return 'radial-gradient(circle at 86% 24%, rgba(0,82,255,0.34), transparent 58%), linear-gradient(135deg, #071226 0%, #0d1d3c 58%, #070e1c 100%)';
  }
  return 'radial-gradient(circle at 86% 24%, rgba(148,163,184,0.22), transparent 58%), linear-gradient(135deg, #0b0d12 0%, #151922 58%, #0a0c10 100%)';
}

function getMonogram(title: string): string {
  const words = title.replace(/[^a-zA-Z0-9\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return title.slice(0, 2).toUpperCase() || 'TP';
}

export function DewebDirectoryView({ onInspectTape }: DewebDirectoryViewProps) {
  const [snapshot, setSnapshot] = useState<DewebDirectorySnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [chainFilter, setChainFilter] = useState<'all' | ChainKey>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DewebSiteCategory>('all');
  const [liveOnly, setLiveOnly] = useState(false);
  const [sortBy, setSortBy] = useState<SortKey>('newest');
  const [search, setSearch] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Built-in instant on-chain browser modal
  const [previewSite, setPreviewSite] = useState<DewebSiteEntry | null>(null);
  const [previewFile, setPreviewFile] = useState<ContainerFileContent | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewTab, setPreviewTab] = useState<'render' | 'source'>('render');
  const previewSeqRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const loadDirectory = useCallback(async (force = false, silent = false) => {
    if (!silent) {
      setLoading((prev) => (force ? prev : true));
      setError(null);
    }
    try {
      const snap = await fetchDewebDirectory(force);
      if (mountedRef.current) setSnapshot(snap);
    } catch (err) {
      if (mountedRef.current && !silent) {
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to scan live DeWEB sites across RPCs.'
        );
      }
    } finally {
      if (mountedRef.current && !silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDirectory(false, false);
    const timer = window.setInterval(() => {
      if (!document.hidden) void loadDirectory(true, true);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [loadDirectory]);

  useEffect(() => {
    if (!previewSite) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewSite(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewSite]);

  const handleCopyUri = (site: DewebSiteEntry) => {
    void navigator.clipboard?.writeText(`tape://${site.tapeUri}`);
    setCopiedId(site.id);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedId(null);
      copyTimerRef.current = null;
    }, 1500);
  };

  const openQuickPreview = async (site: DewebSiteEntry) => {
    const seq = ++previewSeqRef.current;
    setPreviewSite(site);
    setPreviewFile(null);
    setPreviewError(null);
    setPreviewLoading(true);
    setPreviewTab('render');
    try {
      const loaded = await readContainerFile(
        site.chain,
        site.containerAddress,
        site.entryPath
      );
      if (seq !== previewSeqRef.current) return;
      setPreviewFile(loaded);
    } catch (err) {
      if (seq !== previewSeqRef.current) return;
      setPreviewError(
        err instanceof Error
          ? err.message
          : 'Could not fetch on-chain site bytes from SiteRegistry.'
      );
    } finally {
      if (seq === previewSeqRef.current) {
        setPreviewLoading(false);
      }
    }
  };

  const categoriesPresent = useMemo(() => {
    if (!snapshot) return [] as DewebSiteCategory[];
    return Array.from(new Set(snapshot.sites.map((s) => s.category)));
  }, [snapshot]);

  const filtered = useMemo(() => {
    if (!snapshot) return [];
    const q = search.trim().toLowerCase();
    const list = snapshot.sites.filter((s) => {
      if (chainFilter !== 'all' && s.chain !== chainFilter) return false;
      if (categoryFilter !== 'all' && s.category !== categoryFilter) return false;
      if (liveOnly && !s.isLive) return false;
      if (q) {
        const hay = `${s.siteTitle} ${s.siteDescription} ${s.tapeUri} ${s.cpuName} ${s.category} ${s.containerAddress}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'files') {
        if (b.fileCount !== a.fileCount) return b.fileCount - a.fileCount;
        return b.entrySize - a.entrySize;
      }
      if (sortBy === 'runway') {
        return (b.paidUntil || 0) - (a.paidUntil || 0);
      }
      if (sortBy === 'size') {
        return b.entrySize - a.entrySize;
      }
      if (a.isLive !== b.isLive) return a.isLive ? -1 : 1;
      if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
      if (b.fileCount !== a.fileCount) return b.fileCount - a.fileCount;
      return b.cpuIndex - a.cpuIndex;
    });
  }, [snapshot, chainFilter, categoryFilter, liveOnly, sortBy, search]);

  const hasFilter =
    chainFilter !== 'all' ||
    categoryFilter !== 'all' ||
    liveOnly ||
    search.trim().length > 0;

  const clearFilters = () => {
    setChainFilter('all');
    setCategoryFilter('all');
    setLiveOnly(false);
    setSearch('');
  };

  const liveCount = snapshot?.sites.filter((s) => s.isLive).length ?? 0;
  const totalFiles =
    snapshot?.sites.reduce((acc, s) => acc + s.fileCount, 0) ?? 0;
  const activeChainCount = snapshot
    ? new Set(snapshot.sites.map((s) => s.chain)).size
    : 0;

  return (
    <div className="space-y-4">
      {/* Portal-Mounted Full-Screen On-Chain Browser Viewer */}
      {previewSite &&
        createPortal(
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setPreviewSite(null);
            }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-2.5 backdrop-blur-sm sm:p-5"
          >
            <div className="flex h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#263248] bg-[#0b0f17] shadow-[0_28px_90px_rgba(0,0,0,0.75)]">
              {/* Dark Obsidian On-Chain Browser Topbar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[#1c2536] bg-[#0e1524] px-4 py-3 text-white">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="hidden items-center gap-1.5 sm:flex">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-500/80" />
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
                  </div>
                  <div className="flex min-w-0 items-center gap-2 rounded-lg border border-[#253147] bg-[#090d16] px-3 py-1.5 font-mono text-xs">
                    <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    <span className="truncate font-bold text-white">
                      tape://{previewSite.tapeUri}
                    </span>
                    <span className="hidden text-[10px] text-slate-400 md:inline">
                      /{previewSite.entryPath}
                    </span>
                  </div>
                  {previewFile && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold ${
                        previewFile.verified
                          ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                          : 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30'
                      }`}
                    >
                      <ShieldCheck className="h-3 w-3" />
                      {previewFile.verified ? 'SHA-256 Verified' : 'Hash Mismatch'}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <div className="inline-flex rounded-lg border border-[#253147] bg-[#090d16] p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setPreviewTab('render')}
                      className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-bold transition ${
                        previewTab === 'render'
                          ? 'bg-[#ffe585] text-[#082755]'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Live
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewTab('source')}
                      className={`inline-flex items-center gap-1 rounded px-2.5 py-1 font-bold transition ${
                        previewTab === 'source'
                          ? 'bg-[#ffe585] text-[#082755]'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      <Code2 className="h-3.5 w-3.5" />
                      Source
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const uri = previewSite.tapeUri;
                      setPreviewSite(null);
                      onInspectTape(uri);
                    }}
                    className="rounded-lg border border-[#ffe585]/60 bg-[#ffe585]/15 px-2.5 py-1.5 font-mono text-xs font-bold text-[#ffe585] transition hover:bg-[#ffe585] hover:text-[#082755]"
                  >
                    Full Audit
                  </button>

                  <button
                    type="button"
                    onClick={() => setPreviewSite(null)}
                    aria-label="Close site viewer"
                    className="rounded-lg border border-[#263248] bg-[#131b2b] p-1.5 text-slate-300 transition hover:bg-white hover:text-[#0b0f17]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-auto bg-white">
                {previewLoading && (
                  <div className="flex h-full flex-col items-center justify-center gap-2 bg-[#0b0f17] font-mono text-xs text-slate-300">
                    <Loader2 className="h-6 w-6 animate-spin text-[#ffe585]" />
                    Reading verified on-chain bytes from{' '}
                    {TAPE_CHAINS[previewSite.chain].name} SiteRegistry…
                  </div>
                )}
                {previewError && (
                  <div className="m-6 rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900">
                    {previewError}
                  </div>
                )}
                {previewFile &&
                  !previewLoading &&
                  (previewTab === 'render' ? (
                    <iframe
                      title={previewSite.tapeUri}
                      srcDoc={previewFile.text}
                      sandbox="allow-scripts"
                      referrerPolicy="no-referrer"
                      className="h-full w-full border-0 bg-white"
                    />
                  ) : (
                    <pre className="dark-terminal-scroll h-full overflow-auto bg-[#0b0f17] p-4 font-mono text-xs leading-relaxed text-slate-200 whitespace-pre-wrap break-all">
                      {previewFile.text}
                    </pre>
                  ))}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Section-Local Back Bar when filters are active */}
      {hasFilter && (
        <div className="flex items-center gap-2 rounded-xl border border-[#dfded8] bg-[#faf9f5] px-3 py-2">
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex items-center gap-1.5 rounded-md border-[1.5px] border-[#171717] bg-white px-3 py-1.5 text-xs font-bold text-[#161a1e] transition hover:bg-[#171717] hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back
          </button>
          <span className="text-xs text-[#9ca3af]">/</span>
          <span className="font-mono text-xs font-semibold text-[#161a1e]">
            Showing {filtered.length} on-chain site{filtered.length === 1 ? '' : 's'}
          </span>
        </div>
      )}

      {/* Pro Showcase Hero + 4-KPI Strip */}
      <div className="glass-panel overflow-hidden rounded-xl">
        <div className="bg-gradient-to-r from-[#081529] via-[#0b1f3d] to-[#081529] px-5 py-5 text-white">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-md bg-[#ffe585] px-2.5 py-0.5 font-mono text-[10px] font-black uppercase tracking-wider text-[#082755]">
                  <Globe className="h-3 w-3" />
                  ON-CHAIN WEB · DEWEB SHOWCASE
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  Zero-Server · SHA-256 Verified
                </span>
              </div>
              <h1 className="mt-2.5 text-xl font-extrabold tracking-tight text-white sm:text-2xl">
                Live <span className="font-mono text-[#ffe585]">tape://</span>{' '}
                On-Chain App Directory
              </h1>
              <p className="mt-1 max-w-2xl text-xs text-slate-300">
                Explore decentralized apps, games &amp; terminals stored permanently inside
                TapeOut SiteRegistry contracts across BNB, X Layer &amp; Base. Launch any site
                instantly in an isolated sandbox.
              </p>
            </div>

            <button
              type="button"
              onClick={() => void loadDirectory(true, false)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-bold text-white backdrop-blur-xs transition hover:border-[#ffe585] hover:bg-[#ffe585] hover:text-[#082755] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Rescan Chains
            </button>
          </div>

          {/* 4-Card Live Directory KPIs */}
          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-lg border border-white/10 bg-white/[0.06] px-3 py-2.5">
              <div className="flex items-center justify-between font-mono text-[10px] uppercase text-slate-300">
                <span>Live Domains</span>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              </div>
              <div className="mt-1 font-mono text-lg font-black text-emerald-300">
                {snapshot ? liveCount : '—'}
              </div>
            </div>
            <div className="rounded-lg border border-white/10 bg-white/[0.06] px-3 py-2.5">
              <div className="flex items-center justify-between font-mono text-[10px] uppercase text-slate-300">
                <span>Hosted Apps</span>
                <Globe className="h-3.5 w-3.5 text-[#ffe585]" />
              </div>
              <div className="mt-1 font-mono text-lg font-black text-white">
                {snapshot ? snapshot.sites.length : '—'}
              </div>
            </div>
            <div className="rounded-lg border border-white/10 bg-white/[0.06] px-3 py-2.5">
              <div className="flex items-center justify-between font-mono text-[10px] uppercase text-slate-300">
                <span>On-Chain Files</span>
                <FileCode2 className="h-3.5 w-3.5 text-sky-400" />
              </div>
              <div className="mt-1 font-mono text-lg font-black text-white">
                {snapshot ? totalFiles : '—'}
              </div>
            </div>
            <div className="rounded-lg border border-white/10 bg-white/[0.06] px-3 py-2.5">
              <div className="flex items-center justify-between font-mono text-[10px] uppercase text-slate-300">
                <span>Active Chains</span>
                <Layers className="h-3.5 w-3.5 text-amber-300" />
              </div>
              <div className="mt-1 font-mono text-lg font-black text-[#ffe585]">
                {snapshot ? `${activeChainCount} / 3` : '—'}
              </div>
            </div>
          </div>
        </div>

        {/* Crisp Filter & Sort Command Bar */}
        <div className="space-y-2.5 border-t border-[#e5e4de] bg-white p-4">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#6b7280]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search app name, tape:// URI, category, or CPU…"
                className="w-full rounded-lg border border-[#d4d3cd] bg-[#faf9f5] py-2 pr-3 pl-9 text-xs text-[#161a1e] focus:border-[#171717] focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(['all', 'bnb', 'xlayer', 'base'] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setChainFilter(key)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                    chainFilter === key
                      ? 'border-[1.5px] border-[#171717] bg-[#171717] text-white'
                      : 'border border-[#d9d8d2] bg-[#faf9f5] text-[#59636d] hover:border-[#171717] hover:text-[#161a1e]'
                  }`}
                >
                  {key === 'all' ? 'All Chains' : TAPE_CHAINS[key].shortName}
                </button>
              ))}

              <button
                type="button"
                onClick={() => setLiveOnly((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                  liveOnly
                    ? 'border-[#171717] bg-[#ffe585] text-[#161a1e]'
                    : 'border-[#d9d8d2] bg-white text-[#59636d] hover:border-[#171717]'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Live Only
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`rounded-full px-2.5 py-1 font-mono text-[10px] font-bold transition ${
                  categoryFilter === 'all'
                    ? 'bg-[#082755] text-white'
                    : 'border border-[#e5e4de] bg-[#faf9f5] text-[#59636d] hover:border-[#171717]'
                }`}
              >
                All Categories
              </button>
              {categoriesPresent.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`rounded-full px-2.5 py-1 font-mono text-[10px] font-bold transition ${
                    categoryFilter === cat
                      ? 'bg-[#082755] text-white'
                      : 'border border-[#e5e4de] bg-[#faf9f5] text-[#59636d] hover:border-[#171717]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1.5">
              <ArrowUpDown className="h-3 w-3 text-[#6b7280]" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                aria-label="Sort DeWEB directory"
                className="rounded-md border border-[#d9d8d2] bg-[#faf9f5] px-2 py-1 font-mono text-[11px] font-semibold text-[#161a1e] focus:border-[#171717] focus:outline-none"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs font-medium text-rose-800">
          {error}
        </div>
      )}

      {loading && !snapshot ? (
        <div className="glass-panel flex flex-col items-center justify-center rounded-xl py-16 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-[#161a1e]" />
          <p className="mt-3 text-sm font-bold text-[#161a1e]">
            Discovering Live <code>tape://</code> On-Chain Websites…
          </p>
          <p className="mt-1 font-mono text-xs text-[#6b7280]">
            Scanning SiteRegistry &amp; DomainBinding across BNB, X Layer &amp; Base.
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="glass-panel rounded-xl px-6 py-14 text-center">
          <Sparkles className="mx-auto h-6 w-6 text-[#8b919a]" />
          <p className="mt-2 text-sm font-bold text-[#161a1e]">
            No hosted <code>tape://</code> sites match this filter
          </p>
          <p className="mt-1 text-xs text-[#6b7280]">
            Clear your search or switch to All Chains.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((site) => {
            const cfg = TAPE_CHAINS[site.chain];
            const dot = site.chain === 'xlayer' ? '#e2e8f0' : cfg.accent;
            const daysLeft = daysRemaining(site.paidUntil);
            const updatedAge =
              site.updatedAt > 0 ? formatDeployAge(site.updatedAt) : null;
            const catStyle = CATEGORY_STYLE[site.category];
            const isCopied = copiedId === site.id;

            return (
              <article
                key={site.id}
                className="group glass-panel flex flex-col overflow-hidden rounded-2xl transition duration-200 hover:-translate-y-0.5 hover:border-[#171717] hover:shadow-lg"
              >
                {/* Miniature Dark Obsidian On-Chain Browser Showcase Header */}
                <div
                  className="relative overflow-hidden border-b border-[#1c2536] px-4 pt-3 pb-3.5 text-white"
                  style={{ background: chainBannerGlow(site.chain) }}
                >
                  {/* Browser Chrome Address Bar */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <div className="flex shrink-0 items-center gap-1">
                        <span className="h-2 w-2 rounded-full bg-rose-400/75" />
                        <span className="h-2 w-2 rounded-full bg-amber-300/75" />
                        <span className="h-2 w-2 rounded-full bg-emerald-400/75" />
                      </div>
                      <button
                        type="button"
                        onClick={() => void openQuickPreview(site)}
                        className="flex min-w-0 items-center gap-1.5 rounded-md border border-white/12 bg-black/40 px-2 py-0.5 font-mono text-[11px] font-bold text-slate-100 transition hover:border-[#ffe585]/60 hover:text-[#ffe585]"
                        title={`Launch tape://${site.tapeUri}`}
                      >
                        <Lock className="h-2.5 w-2.5 shrink-0 text-emerald-400" />
                        <span className="truncate">tape://{site.tapeUri}</span>
                      </button>
                    </div>

                    {site.isLive ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/20 px-2 py-0.5 font-mono text-[9px] font-extrabold uppercase tracking-wider text-emerald-300 ring-1 ring-emerald-400/35">
                        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                        Live
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full bg-white/10 px-2 py-0.5 font-mono text-[9px] font-bold uppercase text-slate-300">
                        Opened
                      </span>
                    )}
                  </div>

                  {/* App Identity Banner Row */}
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/10 font-mono text-sm font-black text-white shadow-inner"
                        style={{
                          boxShadow: `inset 0 0 0 1px ${catStyle.accent}44`,
                        }}
                      >
                        {getMonogram(site.siteTitle)}
                      </div>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-extrabold tracking-tight text-white">
                          {site.siteTitle}
                        </h3>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-slate-300">
                          <span className="inline-flex items-center gap-1 font-bold text-white">
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: dot }}
                            />
                            {cfg.shortName}
                          </span>
                          <span className="text-slate-500">·</span>
                          <span>CPU #{site.cpuIndex}</span>
                          {site.sha256Short && (
                            <>
                              <span className="text-slate-500">·</span>
                              <span className="text-emerald-300/90">
                                sha256:{site.sha256Short.slice(2, 8)}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <span
                      className={`shrink-0 rounded-md px-2 py-0.5 font-mono text-[9px] font-extrabold uppercase tracking-wide ${catStyle.badge}`}
                    >
                      {site.category}
                    </span>
                  </div>
                </div>

                {/* Clean Editorial Card Body */}
                <div className="flex flex-1 flex-col justify-between bg-white p-4">
                  <p className="line-clamp-2 text-xs leading-relaxed text-[#4b5563]">
                    {site.siteDescription}
                  </p>

                  {/* 3-Column On-Chain Specs Strip */}
                  <div className="mt-3.5 grid grid-cols-3 gap-2 rounded-xl border border-[#ecebe5] bg-[#faf9f5] p-2.5 font-mono text-[10px]">
                    <div>
                      <div className="text-[9px] uppercase text-[#6b7280]">
                        Bundle
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 font-bold text-[#161a1e]">
                        <HardDrive className="h-3 w-3 text-[#082755]" />
                        {site.fileCount}f · {site.entrySize > 0 ? formatBytes(site.entrySize) : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] uppercase text-[#6b7280]">
                        Updated
                      </div>
                      <div className="mt-0.5 flex items-center gap-1 font-bold text-[#161a1e]">
                        <Clock className="h-3 w-3 text-emerald-700" />
                        {updatedAge ?? 'On-chain'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] uppercase text-[#6b7280]">
                        Runway
                      </div>
                      <div className="mt-0.5 truncate font-bold text-[#161a1e]">
                        {daysLeft !== null && daysLeft > 0
                          ? `${daysLeft}d left`
                          : shortAddr(site.containerAddress, 4, 4)}
                      </div>
                    </div>
                  </div>

                  {/* Crisp Action Row */}
                  <div className="mt-3.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void openQuickPreview(site)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border-[1.5px] border-[#171717] bg-[#161819] py-2 text-xs font-extrabold text-white transition hover:bg-[#082755]"
                    >
                      <Play className="h-3 w-3 fill-current text-[#ffe585]" />
                      Launch Site
                    </button>
                    <button
                      type="button"
                      onClick={() => onInspectTape(site.tapeUri)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#d4d3cd] bg-[#faf9f5] py-2 text-xs font-bold text-[#161a1e] transition hover:border-[#171717] hover:bg-[#ffe585]/65"
                    >
                      <ShieldCheck className="h-3.5 w-3.5 text-[#082755]" />
                      Audit &amp; Files
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyUri(site)}
                      title={`Copy tape://${site.tapeUri}`}
                      aria-label={`Copy tape://${site.tapeUri}`}
                      className="flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-lg border border-[#d4d3cd] bg-white text-[#59636d] transition hover:border-[#171717] hover:text-[#161a1e]"
                    >
                      {isCopied ? (
                        <Check className="h-3.5 w-3.5 text-emerald-700" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
