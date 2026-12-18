import {
  Activity,
  ArrowLeft,
  ArrowUpDown,
  Bookmark,
  Code2,
  ExternalLink,
  Eye,
  Flame,
  GitCommitHorizontal,
  Globe,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  TrendingUp,
  Trophy,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  computeTopBuilders,
  type EcosystemProject,
  type EcosystemSnapshot,
  fetchEcosystemSnapshot,
  formatProjectPushAge,
  hydrateLiveGithubActivity,
  loadSavedProjectIds,
  rankTrendingEcosystem,
  saveProjectIds,
  type TrendingSortKey,
  type TrendingWindow,
} from '../services/trending';
import { ProjectXRayModal } from './ProjectXRayModal';

interface TrendingEcosystemViewProps {
  onInspectTape?: (query: string) => void;
}

type SubViewTab = 'projects' | 'builders' | 'saved';

const WINDOW_TABS: Array<{
  key: TrendingWindow;
  label: string;
  subtitle: string;
}> = [
  { key: '24h', label: '24H', subtitle: 'Past 24 Hours' },
  { key: '7d', label: '7D', subtitle: 'Past 7 Days' },
  { key: '30d', label: '30D', subtitle: 'Past 30 Days' },
];

const SORT_OPTIONS: Array<{ key: TrendingSortKey; label: string }> = [
  { key: 'trending', label: 'Hot Score' },
  { key: 'recent', label: 'Latest Push' },
  { key: 'commits', label: 'Commits' },
  { key: 'stars', label: 'Stars' },
  { key: 'devs', label: 'Builders' },
];

const STACK_QUICK_FILTERS = ['DeWEB', 'TapeKit', 'BEM', 'TAP-02', 'MCP', 'TapeSend', 'FabX'];
const INITIAL_VISIBLE = 25;

export function TrendingEcosystemView({
  onInspectTape,
}: TrendingEcosystemViewProps) {
  const [windowKey, setWindowKey] = useState<TrendingWindow>('24h');
  const [subView, setSubView] = useState<SubViewTab>('projects');
  const [sortBy, setSortBy] = useState<TrendingSortKey>('trending');
  const [category, setCategory] = useState<string>('all');
  const [componentTag, setComponentTag] = useState<string | null>(null);
  const [ownerFilter, setOwnerFilter] = useState<string | null>(null);
  const [mainnetOnly, setMainnetOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE);
  const [clockNow, setClockNow] = useState(() => Date.now());

  const [savedIdsList, setSavedIdsList] = useState<string[]>(() =>
    loadSavedProjectIds()
  );
  const [selectedProject, setSelectedProject] =
    useState<EcosystemProject | null>(null);

  const [snapshot, setSnapshot] = useState<EcosystemSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncingLive, setSyncingLive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadData = useCallback(async (force = false, silent = false) => {
    const seq = ++loadSeqRef.current;
    if (!silent) {
      setLoading((prev) => (force ? prev : true));
      setError(null);
    }
    try {
      const snap = await fetchEcosystemSnapshot(force);
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      setSnapshot(snap);
      if (!silent) setLoading(false);

      setSyncingLive(true);
      await hydrateLiveGithubActivity(
        snap,
        (updated) => {
          if (mountedRef.current && seq === loadSeqRef.current) {
            setSnapshot(updated);
            setClockNow(Date.now());
          }
        },
        {
          force,
          isStale: () => !mountedRef.current || seq !== loadSeqRef.current,
        }
      );
    } catch (err) {
      if (!mountedRef.current || seq !== loadSeqRef.current) return;
      if (!silent) {
        setError(
          err instanceof Error
            ? err.message
            : 'Failed to load TapeOut ecosystem index.'
        );
      }
    } finally {
      if (mountedRef.current && seq === loadSeqRef.current) {
        setLoading(false);
        setSyncingLive(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadData(false, false);
  }, [loadData]);

  // Live 15s relative clock tick + 3m silent ETag background refresh
  useEffect(() => {
    const tickTimer = window.setInterval(() => {
      if (!document.hidden) setClockNow(Date.now());
    }, 15_000);
    const syncTimer = window.setInterval(() => {
      if (!document.hidden) void loadData(false, true);
    }, 3 * 60 * 1000);
    return () => {
      window.clearInterval(tickTimer);
      window.clearInterval(syncTimer);
    };
  }, [loadData]);

  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE);
  }, [windowKey, subView, sortBy, category, componentTag, ownerFilter, mainnetOnly, search]);

  const savedSet = useMemo(() => new Set(savedIdsList), [savedIdsList]);

  const toggleSaveProject = useCallback((id: string) => {
    setSavedIdsList((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((x) => x !== id) : [id, ...prev];
      saveProjectIds(next);
      return next;
    });
  }, []);

  const ranked = useMemo(() => {
    if (!snapshot) return null;
    return rankTrendingEcosystem(snapshot, windowKey, {
      category,
      search,
      componentTag,
      mainnetOnly,
      ownerFilter,
      savedOnly: subView === 'saved',
      savedIds: savedSet,
      sortBy,
      nowMs: clockNow,
    });
  }, [
    snapshot,
    windowKey,
    category,
    search,
    componentTag,
    mainnetOnly,
    ownerFilter,
    subView,
    savedSet,
    sortBy,
    clockNow,
  ]);

  const topBuilders = useMemo(() => {
    if (!snapshot || subView !== 'builders') return [];
    const list = computeTopBuilders(snapshot, windowKey, clockNow);
    const q = search.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (b) =>
        b.owner.toLowerCase().includes(q) ||
        b.topProjects.some((p) => p.toLowerCase().includes(q)) ||
        b.deps.some((d) => d.toLowerCase().includes(q))
    );
  }, [snapshot, subView, windowKey, clockNow, search]);

  const hasActiveFilter =
    category !== 'all' ||
    Boolean(componentTag) ||
    Boolean(ownerFilter) ||
    mainnetOnly ||
    search.trim().length > 0;

  const clearFilters = () => {
    setCategory('all');
    setComponentTag(null);
    setOwnerFilter(null);
    setMainnetOnly(false);
    setSearch('');
  };

  const activeWindowMeta =
    WINDOW_TABS.find((t) => t.key === windowKey) ?? WINDOW_TABS[0];

  const showSpotlight =
    subView === 'projects' &&
    sortBy === 'trending' &&
    !hasActiveFilter &&
    Boolean(ranked && ranked.items.length >= 3);

  const spotlightTop3 = showSpotlight && ranked ? ranked.items.slice(0, 3) : [];
  const visibleItems = ranked ? ranked.items.slice(0, visibleCount) : [];

  const handleInspectBuilderProjects = (owner: string) => {
    setOwnerFilter(owner);
    setSubView('projects');
  };

  return (
    <div className="space-y-4">
      <ProjectXRayModal
        project={selectedProject}
        isSaved={selectedProject ? savedSet.has(selectedProject.id) : false}
        onToggleSave={toggleSaveProject}
        onClose={() => setSelectedProject(null)}
        onInspectTape={onInspectTape}
      />

      {/* Section-Local Back Bar when filters/builder drill-down are active */}
      {hasActiveFilter && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#dfded8] bg-[#faf9f5] px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={clearFilters}
              className="inline-flex items-center gap-1.5 rounded-md border-[1.5px] border-[#171717] bg-white px-3 py-1.5 text-xs font-bold text-[#161a1e] transition hover:bg-[#171717] hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>
            <span className="text-xs text-[#9ca3af]">/</span>
            <span className="font-mono text-xs font-semibold text-[#161a1e]">
              {ownerFilter
                ? `Builder: @${ownerFilter} (${ranked?.items.length ?? 0})`
                : `Filtered (${ranked?.items.length ?? 0})`}
            </span>
          </div>
        </div>
      )}

      {/* Editorial Hero Header + Clean 24H / 7D / 30D Switcher */}
      <div className="glass-panel rounded-xl p-4 sm:p-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md border border-[#171717]/15 bg-[#ffe585] px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase tracking-wider text-[#161a1e]">
                <Flame className="h-3 w-3" />
                TRENDING · ECOSYSTEM
              </span>
              {syncingLive ? (
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#59636d]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Syncing real-time GitHub…
                </span>
              ) : snapshot?.liveCheckedAt ? (
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-emerald-700">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                  Live · Synced {formatProjectPushAge(snapshot.liveCheckedAt, true, clockNow)}
                </span>
              ) : null}
            </div>

            <h1 className="mt-2 text-xl font-extrabold tracking-tight text-[#161a1e] sm:text-2xl">
              Trending TapeOut Projects
            </h1>
            <p className="mt-1 max-w-2xl text-xs text-[#59636d]">
              Real-time leaderboard of open-source TapeOut, DeWEB, TapeKit &amp; $BEM
              projects — click any project for live GitHub commits &amp; X-Ray telemetry.
            </p>
          </div>

          {/* Clean 24H / 7D / 30D Timeframe Switcher (zero clutter numbers) + Refresh */}
          <div className="flex shrink-0 items-center gap-2">
            <div
              role="tablist"
              aria-label="Trending timeframe"
              className="inline-flex items-center rounded-lg border-[1.5px] border-[#171717] bg-[#f5f4ed] p-0.5"
            >
              {WINDOW_TABS.map((tab) => {
                const active = windowKey === tab.key;
                return (
                  <button
                    key={tab.key}
                    role="tab"
                    aria-selected={active}
                    onClick={() => setWindowKey(tab.key)}
                    className={`rounded-md px-3.5 py-1.5 font-mono text-xs font-extrabold tracking-wide transition ${
                      active
                        ? 'bg-[#171717] text-white shadow-2xs'
                        : 'text-[#4b5563] hover:bg-[#ffe585]/60 hover:text-[#161a1e]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <button
              onClick={() => void loadData(true, false)}
              disabled={loading || syncingLive}
              title="Refresh live GitHub & Foundation data"
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#d9d8d2] bg-white text-[#161a1e] transition hover:border-[#171717] hover:bg-[#ffe585]/55 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading || syncingLive ? 'animate-spin' : ''}`}
              />
            </button>
          </div>
        </div>

        {/* 4 Compact Ecosystem Telemetry Stats */}
        {snapshot && ranked && (
          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-lg border border-[#e5e4de] bg-[#faf9f5] px-3 py-2.5">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#6b7280]">
                <span>Trending · {activeWindowMeta.label}</span>
                <TrendingUp className="h-3.5 w-3.5 text-[#161a1e]" />
              </div>
              <div className="mt-1 font-mono text-lg font-extrabold text-[#161a1e]">
                {ranked.countsByWindow[windowKey].toLocaleString()}
              </div>
              <div className="text-[10px] text-[#6b7280]">
                {activeWindowMeta.subtitle}
              </div>
            </div>

            <div className="rounded-lg border border-[#e5e4de] bg-[#faf9f5] px-3 py-2.5">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#6b7280]">
                <span>Verified Repos</span>
                <Layers className="h-3.5 w-3.5 text-[#161a1e]" />
              </div>
              <div className="mt-1 font-mono text-lg font-extrabold text-[#161a1e]">
                {snapshot.totals.projects.toLocaleString()}
              </div>
              <div className="text-[10px] text-[#6b7280]">
                {snapshot.totals.owners.toLocaleString()} builders indexed
              </div>
            </div>

            <div className="rounded-lg border border-[#e5e4de] bg-[#faf9f5] px-3 py-2.5">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#6b7280]">
                <span>30D Commits</span>
                <GitCommitHorizontal className="h-3.5 w-3.5 text-[#161a1e]" />
              </div>
              <div className="mt-1 font-mono text-lg font-extrabold text-[#161a1e]">
                {snapshot.totals.commits30d.toLocaleString()}
              </div>
              <div className="text-[10px] text-[#6b7280]">
                {snapshot.totals.activeDevs30d.toLocaleString()} active devs
              </div>
            </div>

            <div className="rounded-lg border border-[#e5e4de] bg-[#faf9f5] px-3 py-2.5">
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#6b7280]">
                <span>Mainnet / $BEM</span>
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" />
              </div>
              <div className="mt-1 font-mono text-lg font-extrabold text-[#161a1e]">
                {snapshot.totals.mainnetClaims.toLocaleString()}
              </div>
              <div className="text-[10px] text-[#6b7280]">
                {snapshot.totals.bemClaims.toLocaleString()} integrated $BEM
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Top 3 Hot Movers Spotlight Podium */}
      {showSpotlight && spotlightTop3.length === 3 && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {spotlightTop3.map((proj) => {
            const isFirst = proj.rank === 1;
            const isSaved = savedSet.has(proj.id);
            const isTapeHome = Boolean(
              proj.homepage && /^tape:\/\//i.test(proj.homepage)
            );
            return (
              <div
                key={`spot-${proj.id}`}
                onClick={() => setSelectedProject(proj)}
                className={`group flex cursor-pointer flex-col justify-between rounded-xl border p-4 transition ${
                  isFirst
                    ? 'border-[1.5px] border-[#171717] bg-gradient-to-b from-[#fffdf0] to-white shadow-xs hover:shadow-md'
                    : 'border-[#dfded8] bg-white hover:border-[#171717] hover:shadow-xs'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <img
                        src={proj.avatarUrl}
                        alt={proj.owner}
                        className="h-9 w-9 shrink-0 rounded-lg border border-[#e5e4de] bg-[#faf9f5] object-cover"
                        loading="lazy"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-extrabold ${
                              isFirst
                                ? 'bg-[#ffe585] text-[#161a1e]'
                                : proj.rank === 2
                                  ? 'bg-[#ecebe5] text-[#161a1e]'
                                  : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            #{proj.rank}
                          </span>
                          <span className="truncate text-sm font-extrabold text-[#161a1e] group-hover:underline">
                            {proj.name}
                          </span>
                        </div>
                        <div className="truncate font-mono text-[10px] text-[#6b7280]">
                          {proj.repo}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSaveProject(proj.id);
                      }}
                      title={isSaved ? 'Saved' : 'Save project'}
                      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition ${
                        isSaved
                          ? 'border-[#171717] bg-[#ffe585] text-[#161a1e]'
                          : 'border-[#e5e4de] bg-[#faf9f5] text-[#6b7280] hover:border-[#171717] hover:text-[#161a1e]'
                      }`}
                    >
                      <Bookmark
                        className={`h-3.5 w-3.5 ${isSaved ? 'fill-current' : ''}`}
                      />
                    </button>
                  </div>

                  <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-[#4b5563]">
                    {proj.description}
                  </p>

                  {/* Velocity Heat Meter */}
                  <div className="mt-3">
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                        {proj.isHot24h && (
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        )}
                        {proj.ageLabel}
                      </span>
                      <span className="font-bold text-[#161a1e]">
                        Heat {proj.heatPercent}
                      </span>
                    </div>
                    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-[#ecebe5]">
                      <div
                        className={`h-full rounded-full ${
                          isFirst ? 'bg-[#f0b90b]' : 'bg-[#171717]'
                        }`}
                        style={{ width: `${proj.heatPercent}%` }}
                      />
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-[#f1f0ea] pt-2.5">
                  <div className="flex items-center gap-2.5 font-mono text-[11px] text-[#59636d]">
                    <span className="inline-flex items-center gap-1 font-bold text-[#161a1e]">
                      <GitCommitHorizontal className="h-3 w-3 text-[#6b7280]" />
                      {proj.commits30d}
                    </span>
                    <span className="inline-flex items-center gap-0.5">
                      <Star className="h-3 w-3 text-amber-500" />
                      {proj.stars}
                    </span>
                  </div>

                  <div
                    className="flex items-center gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      onClick={() => setSelectedProject(proj)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#d9d8d2] bg-[#faf9f5] px-2 py-1 text-[10px] font-bold text-[#161a1e] transition hover:border-[#171717] hover:bg-[#ffe585]"
                    >
                      <Eye className="h-3 w-3" />
                      X-Ray
                    </button>
                    {proj.homepage && !isTapeHome && (
                      <a
                        href={proj.homepage}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-md border border-[#171717] bg-[#171717] px-2 py-1 text-[10px] font-bold text-white transition hover:bg-[#30302f]"
                      >
                        <Globe className="h-3 w-3" />
                        Live
                      </a>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Sub-View Switcher (Projects / Top Builders / Saved) + Search + Sort + Filters */}
      {snapshot && (
        <div className="glass-panel space-y-3 rounded-xl p-3.5">
          {/* Top Row: View Mode Tabs + Sort + Mainnet Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 rounded-lg border border-[#e5e4de] bg-[#f5f4ed] p-0.5">
              <button
                onClick={() => setSubView('projects')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition ${
                  subView === 'projects'
                    ? 'bg-white text-[#161a1e] shadow-2xs ring-1 ring-[#171717]/15'
                    : 'text-[#59636d] hover:text-[#161a1e]'
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                Projects
              </button>
              <button
                onClick={() => setSubView('builders')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition ${
                  subView === 'builders'
                    ? 'bg-white text-[#161a1e] shadow-2xs ring-1 ring-[#171717]/15'
                    : 'text-[#59636d] hover:text-[#161a1e]'
                }`}
              >
                <Trophy className="h-3.5 w-3.5" />
                Top Builders
              </button>
              <button
                onClick={() => setSubView('saved')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold transition ${
                  subView === 'saved'
                    ? 'bg-white text-[#161a1e] shadow-2xs ring-1 ring-[#171717]/15'
                    : 'text-[#59636d] hover:text-[#161a1e]'
                }`}
              >
                <Bookmark className="h-3.5 w-3.5" />
                Saved
                {savedIdsList.length > 0 && (
                  <span className="rounded bg-[#ffe585] px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-[#161a1e]">
                    {savedIdsList.length}
                  </span>
                )}
              </button>
            </div>

            {subView !== 'builders' && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#d9d8d2] bg-white px-2.5 py-1.5">
                  <ArrowUpDown className="h-3 w-3 text-[#6b7280]" />
                  <select
                    aria-label="Sort projects"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as TrendingSortKey)}
                    className="bg-transparent font-mono text-[11px] font-bold text-[#161a1e] focus:outline-none"
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option key={opt.key} value={opt.key}>
                        Sort: {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  onClick={() => setMainnetOnly((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                    mainnetOnly
                      ? 'border-[#171717] bg-[#171717] text-white'
                      : 'border-[#d9d8d2] bg-white text-[#4b5563] hover:border-[#171717] hover:text-[#161a1e]'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Mainnet Only
                </button>
              </div>
            )}
          </div>

          {/* Search Bar + Protocol Stack Quick Chips */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#6b7280]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  subView === 'builders'
                    ? 'Search builder @handle, project, stack...'
                    : 'Search project, repo, builder, DeWEB, TapeKit, MCP...'
                }
                className="w-full rounded-lg border border-[#d9d8d2] bg-white py-2 pr-3 pl-9 text-xs text-[#161a1e] placeholder:text-[#9ca3af] focus:border-[#171717] focus:outline-none"
              />
            </div>

            {subView !== 'builders' && (
              <div className="flex flex-wrap items-center gap-1">
                {STACK_QUICK_FILTERS.map((tag) => {
                  const active = componentTag?.toLowerCase() === tag.toLowerCase();
                  return (
                    <button
                      key={tag}
                      onClick={() => setComponentTag(active ? null : tag)}
                      className={`rounded-md px-2 py-1.5 font-mono text-[10px] font-bold transition ${
                        active
                          ? 'border border-[#171717] bg-[#ffe585] text-[#161a1e]'
                          : 'border border-[#e5e4de] bg-white text-[#59636d] hover:border-[#171717] hover:text-[#161a1e]'
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Category Rail (Projects & Saved views) */}
          {subView !== 'builders' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => setCategory('all')}
                className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                  category === 'all'
                    ? 'border border-[#171717] bg-[#171717] text-white'
                    : 'border border-[#e5e4de] bg-[#faf9f5] text-[#59636d] hover:border-[#171717] hover:text-[#161a1e]'
                }`}
              >
                All
              </button>
              {snapshot.categories.map((cat) => {
                const active = category === cat.id;
                return (
                  <button
                    key={cat.id}
                    onClick={() => setCategory(cat.id)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                      active
                        ? 'border border-[#171717] bg-[#ffe585] text-[#161a1e]'
                        : 'border border-[#e5e4de] bg-[#faf9f5] text-[#59636d] hover:border-[#171717] hover:text-[#161a1e]'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Error State */}
      {error && (
        <div className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs font-medium text-rose-800">
          {error}
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && !snapshot && (
        <div className="glass-panel flex flex-col items-center justify-center rounded-xl py-16 text-center">
          <Loader2 className="h-6 w-6 animate-spin text-[#161a1e]" />
          <p className="mt-3 text-sm font-bold text-[#161a1e]">
            Loading Trending TapeOut Ecosystem…
          </p>
          <p className="mt-1 font-mono text-xs text-[#6b7280]">
            Fetching verified projects &amp; real-time GitHub push telemetry.
          </p>
        </div>
      )}

      {/* TOP BUILDERS VIEW */}
      {snapshot && subView === 'builders' && (
        <div className="glass-panel overflow-hidden rounded-xl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5e4de] bg-[#faf9f5] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Trophy className="h-3.5 w-3.5 text-[#161a1e]" />
              <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#161a1e]">
                Top Builders · {activeWindowMeta.subtitle}
              </span>
              <span className="rounded bg-[#ecebe5] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#59636d]">
                {topBuilders.length} builders
              </span>
            </div>
            <span className="font-mono text-[10px] text-[#6b7280]">
              Ranked by 30d commits · shipped repos · stars · Mainnet
            </span>
          </div>

          {topBuilders.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-[#6b7280]">
              No active builders match your search in {activeWindowMeta.label}.
            </div>
          ) : (
            <div className="divide-y divide-[#ecebe5]">
              {topBuilders.map((b) => (
                <div
                  key={b.owner}
                  className="flex flex-col gap-3 px-4 py-3.5 transition hover:bg-[#faf9f4] sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className={`flex h-7 w-9 shrink-0 items-center justify-center rounded-md border font-mono text-xs font-extrabold ${
                        b.rank === 1
                          ? 'border-[#171717] bg-[#ffe585] text-[#161a1e]'
                          : 'border-[#e5e4de] bg-[#faf9f5] text-[#6b7280]'
                      }`}
                    >
                      #{b.rank}
                    </div>

                    <img
                      src={b.avatarUrl}
                      alt={b.owner}
                      className="h-9 w-9 shrink-0 rounded-full border border-[#d9d8d2] bg-white object-cover"
                      loading="lazy"
                    />

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <a
                          href={b.profileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-sm font-extrabold text-[#161a1e] hover:underline"
                        >
                          @{b.owner}
                        </a>
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                            b.isHot24h
                              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                              : 'bg-[#f5f4ed] text-[#59636d]'
                          }`}
                        >
                          {b.latestAgeLabel}
                        </span>
                        {b.mainnetCount > 0 && (
                          <span className="rounded bg-[#171717] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-white">
                            {b.mainnetCount} Mainnet
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-[#59636d]">
                        Shipping:{' '}
                        <span className="font-semibold text-[#161a1e]">
                          {b.topProjects.join(', ')}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pl-12 sm:pl-0">
                    <div className="flex items-center gap-3 font-mono text-xs">
                      <span title="Repos active in window" className="font-bold text-[#161a1e]">
                        {b.projectCount} {b.projectCount === 1 ? 'repo' : 'repos'}
                      </span>
                      <span
                        title="Commits (30d)"
                        className="inline-flex items-center gap-1 text-[#59636d]"
                      >
                        <GitCommitHorizontal className="h-3.5 w-3.5" />
                        {b.totalCommits30d.toLocaleString()}
                      </span>
                      <span
                        title="Total GitHub stars"
                        className="inline-flex items-center gap-1 text-[#59636d]"
                      >
                        <Star className="h-3.5 w-3.5 text-amber-500" />
                        {b.totalStars}
                      </span>
                    </div>

                    <button
                      onClick={() => handleInspectBuilderProjects(b.owner)}
                      className="rounded-md border border-[#171717] bg-white px-2.5 py-1 text-[11px] font-bold text-[#161a1e] transition hover:bg-[#171717] hover:text-white"
                    >
                      View Projects
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* PROJECTS & SAVED RANKED LEADERBOARD */}
      {snapshot && ranked && subView !== 'builders' && (
        <div className="glass-panel overflow-hidden rounded-xl">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5e4de] bg-[#faf9f5] px-4 py-2.5">
            <div className="flex items-center gap-2">
              <Activity className="h-3.5 w-3.5 text-[#161a1e]" />
              <span className="font-mono text-xs font-bold uppercase tracking-wider text-[#161a1e]">
                {subView === 'saved'
                  ? 'Saved Ecosystem Projects'
                  : `${activeWindowMeta.subtitle} Leaderboard`}
              </span>
              <span className="rounded bg-[#ecebe5] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#59636d]">
                {ranked.items.length} projects
              </span>
            </div>

            <span className="font-mono text-[10px] text-[#6b7280]">
              {windowKey === '24h' && ranked.usedIndexFallbackFor24h && subView !== 'saved'
                ? `Latest active 48h · Foundation sync ${snapshot.generatedAt.slice(0, 10)}`
                : 'Click any row for Live GitHub Commits & X-Ray'}
            </span>
          </div>

          {visibleItems.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <Sparkles className="mx-auto h-6 w-6 text-[#8b919a]" />
              <p className="mt-2 text-sm font-bold text-[#161a1e]">
                {subView === 'saved'
                  ? 'No saved projects yet'
                  : `No projects match this filter in ${activeWindowMeta.label}`}
              </p>
              <p className="mt-1 text-xs text-[#6b7280]">
                {subView === 'saved'
                  ? 'Click the bookmark icon on any TapeOut project to save it here.'
                  : 'Try switching to 7D or 30D, or clear the active filters.'}
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {subView === 'saved' ? (
                  <button
                    onClick={() => setSubView('projects')}
                    className="rounded-md border-[1.5px] border-[#171717] bg-[#171717] px-3.5 py-1.5 text-xs font-bold text-white"
                  >
                    Browse Trending
                  </button>
                ) : (
                  <>
                    {windowKey !== '30d' && (
                      <button
                        onClick={() => setWindowKey(windowKey === '24h' ? '7d' : '30d')}
                        className="rounded-md border-[1.5px] border-[#171717] bg-[#171717] px-3.5 py-1.5 text-xs font-bold text-white"
                      >
                        Switch to {windowKey === '24h' ? '7D' : '30D'}
                      </button>
                    )}
                    {hasActiveFilter && (
                      <button
                        onClick={clearFilters}
                        className="rounded-md border border-[#d9d8d2] bg-white px-3.5 py-1.5 text-xs font-bold text-[#161a1e]"
                      >
                        Clear Filters
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          ) : (
            <div className="divide-y divide-[#ecebe5]">
              {visibleItems.map((proj) => {
                const isTapeHome = Boolean(
                  proj.homepage && /^tape:\/\//i.test(proj.homepage)
                );
                const isSaved = savedSet.has(proj.id);
                const rankBadgeClass =
                  proj.rank === 1
                    ? 'border-[#171717] bg-[#ffe585] text-[#161a1e]'
                    : proj.rank === 2
                      ? 'border-[#171717]/40 bg-[#f0efe8] text-[#161a1e]'
                      : proj.rank === 3
                        ? 'border-amber-700/30 bg-amber-50 text-amber-900'
                        : 'border-[#e5e4de] bg-[#faf9f5] text-[#6b7280]';

                return (
                  <div
                    key={proj.id}
                    onClick={() => setSelectedProject(proj)}
                    className="flex cursor-pointer flex-col gap-3 px-4 py-3.5 transition hover:bg-[#faf9f4] sm:flex-row sm:items-center sm:justify-between"
                  >
                    {/* Left: Rank + Avatar + Project Identity + Stack */}
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      <div
                        className={`mt-0.5 flex h-7 w-9 shrink-0 items-center justify-center rounded-md border font-mono text-xs font-extrabold ${rankBadgeClass}`}
                      >
                        #{proj.rank}
                      </div>

                      <img
                        src={proj.avatarUrl}
                        alt={proj.owner}
                        className="mt-0.5 hidden h-8 w-8 shrink-0 rounded-lg border border-[#e5e4de] bg-white object-cover sm:block"
                        loading="lazy"
                      />

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-extrabold text-[#161a1e]">
                            {proj.name}
                          </span>

                          <span className="truncate font-mono text-[11px] text-[#6b7280]">
                            {proj.repo}
                          </span>

                          {proj.isHot24h ? (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-700 ring-1 ring-emerald-200">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                              {proj.ageLabel}
                            </span>
                          ) : (
                            <span className="rounded bg-[#f5f4ed] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#59636d]">
                              {proj.ageLabel}
                            </span>
                          )}

                          <span className="rounded border border-[#e5e4de] bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#4b5563]">
                            {proj.categoryLabel}
                          </span>

                          {proj.mainnetClaim && (
                            <span className="rounded bg-[#171717] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-white">
                              Mainnet
                            </span>
                          )}

                          {proj.bemClaim && (
                            <span className="rounded bg-[#ffe585] px-1.5 py-0.5 font-mono text-[9px] font-extrabold text-[#161a1e]">
                              $BEM
                            </span>
                          )}
                        </div>

                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#4b5563]">
                          {proj.description}
                        </p>

                        {/* Stack Chips + Language */}
                        <div
                          className="mt-2 flex flex-wrap items-center gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {proj.language && (
                            <span className="inline-flex items-center gap-1 rounded bg-[#f5f4ed] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#374151]">
                              <Code2 className="h-2.5 w-2.5 text-[#6b7280]" />
                              {proj.language}
                            </span>
                          )}
                          {proj.deps.slice(0, 6).map((dep) => {
                            const selectedDep =
                              componentTag?.toLowerCase() === dep.toLowerCase();
                            return (
                              <button
                                key={dep}
                                onClick={() =>
                                  setComponentTag(selectedDep ? null : dep)
                                }
                                title={`Filter by ${dep}`}
                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold transition ${
                                  selectedDep
                                    ? 'bg-[#171717] text-white'
                                    : 'border border-[#e5e4de] bg-white text-[#59636d] hover:border-[#171717] hover:text-[#161a1e]'
                                }`}
                              >
                                {dep}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Right: Metrics + Heat + Actions */}
                    <div
                      className="flex shrink-0 flex-wrap items-center justify-between gap-3 pl-12 sm:flex-col sm:items-end sm:justify-center sm:pl-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-3 font-mono text-xs">
                        <span
                          title="Commits in last 30 days"
                          className="inline-flex items-center gap-1 font-bold text-[#161a1e]"
                        >
                          <GitCommitHorizontal className="h-3.5 w-3.5 text-[#6b7280]" />
                          {proj.commits30d.toLocaleString()}
                        </span>
                        <span
                          title="Active developers (30d)"
                          className="inline-flex items-center gap-1 text-[#59636d]"
                        >
                          <Users className="h-3.5 w-3.5 text-[#8b919a]" />
                          {proj.devs30d}
                        </span>
                        <span
                          title="GitHub stars"
                          className="inline-flex items-center gap-1 text-[#59636d]"
                        >
                          <Star className="h-3.5 w-3.5 text-amber-500" />
                          {proj.stars}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => toggleSaveProject(proj.id)}
                          title={isSaved ? 'Remove bookmark' : 'Bookmark project'}
                          className={`inline-flex h-7 w-7 items-center justify-center rounded-md border transition ${
                            isSaved
                              ? 'border-[#171717] bg-[#ffe585] text-[#161a1e]'
                              : 'border-[#d9d8d2] bg-white text-[#6b7280] hover:border-[#171717] hover:text-[#161a1e]'
                          }`}
                        >
                          <Bookmark
                            className={`h-3.5 w-3.5 ${isSaved ? 'fill-current' : ''}`}
                          />
                        </button>

                        <button
                          onClick={() => setSelectedProject(proj)}
                          className="inline-flex items-center gap-1 rounded-md border border-[#d9d8d2] bg-white px-2.5 py-1 text-[11px] font-bold text-[#161a1e] transition hover:border-[#171717] hover:bg-[#ffe585]"
                        >
                          <Eye className="h-3 w-3" />
                          X-Ray
                        </button>

                        {proj.homepage && isTapeHome && onInspectTape && (
                          <button
                            onClick={() =>
                              onInspectTape(proj.homepage!.replace(/^tape:\/\//i, ''))
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-[#171717] bg-[#ffe585] px-2.5 py-1 text-[11px] font-bold text-[#161a1e] transition hover:bg-[#171717] hover:text-white"
                          >
                            <Globe className="h-3 w-3" />
                            tape://
                          </button>
                        )}

                        {proj.homepage && !isTapeHome && (
                          <a
                            href={proj.homepage}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-md border border-[#171717] bg-white px-2.5 py-1 text-[11px] font-bold text-[#161a1e] transition hover:bg-[#ffe585]"
                          >
                            <Globe className="h-3 w-3" />
                            Live
                          </a>
                        )}

                        <a
                          href={proj.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 rounded-md border border-[#d9d8d2] bg-[#faf9f5] px-2.5 py-1 text-[11px] font-bold text-[#161a1e] transition hover:border-[#171717] hover:bg-[#171717] hover:text-white"
                        >
                          GitHub
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pagination Footer */}
          {ranked.items.length > visibleCount && (
            <div className="flex items-center justify-center gap-2 border-t border-[#ecebe5] bg-[#faf9f5] px-4 py-3">
              <button
                onClick={() => setVisibleCount((c) => c + 25)}
                className="rounded-md border-[1.5px] border-[#171717] bg-white px-4 py-1.5 text-xs font-bold text-[#161a1e] transition hover:bg-[#171717] hover:text-white"
              >
                Show More ({Math.min(25, ranked.items.length - visibleCount)} of{' '}
                {ranked.items.length - visibleCount} remaining)
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
