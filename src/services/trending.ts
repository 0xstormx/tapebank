export type TrendingWindow = '24h' | '7d' | '30d';
export type TrendingSortKey = 'trending' | 'recent' | 'commits' | 'stars' | 'devs';

export interface EcosystemProject {
  id: string;
  name: string;
  repo: string;
  owner: string;
  avatarUrl: string;
  url: string;
  homepage: string | null;
  description: string;
  category: string;
  categoryLabel: string;
  language: string | null;
  license: string | null;
  stars: number;
  forks: number;
  openIssues: number;
  topics: string[];
  defaultBranch: string;
  commitsAll: number;
  commits30d: number;
  devs30d: number;
  deps: string[];
  mainnetClaim: boolean;
  bemClaim: boolean;
  createdAt: string;
  pushedAt: string;
  pushedMs: number;
  liveSynced: boolean;
}

interface RankedEcosystemProject extends EcosystemProject {
  rank: number;
  trendScore: number;
  heatPercent: number;
  ageLabel: string;
  isHot24h: boolean;
}

interface EcosystemBuilderRank {
  rank: number;
  owner: string;
  avatarUrl: string;
  profileUrl: string;
  projectCount: number;
  totalCommits30d: number;
  totalStars: number;
  mainnetCount: number;
  bemCount: number;
  latestPushMs: number;
  latestAgeLabel: string;
  isHot24h: boolean;
  topProjects: string[];
  deps: string[];
}

interface ProjectCommitItem {
  sha: string;
  shortSha: string;
  message: string;
  authorName: string;
  authorLogin: string | null;
  authorAvatar: string | null;
  dateIso: string;
  dateMs: number;
  url: string;
}

export interface ProjectXRayData {
  repo: string;
  fetchedAt: number;
  liveStats: {
    stars: number;
    forks: number;
    openIssues: number;
    pushedAt: string;
    pushedMs: number;
    homepage: string | null;
    language: string | null;
    license: string | null;
    topics: string[];
    defaultBranch: string;
    description: string;
  } | null;
  commits: ProjectCommitItem[];
  rateLimited: boolean;
}

interface EcosystemCategorySummary {
  id: string;
  label: string;
  count: number;
}

interface EcosystemComponentSummary {
  id: string;
  count: number;
}

interface EcosystemTotals {
  projects: number;
  owners: number;
  activeDevs30d: number;
  activeRepos30d: number;
  commits30d: number;
  commitsAll: number;
  mainnetClaims: number;
  bemClaims: number;
}

export interface EcosystemSnapshot {
  generatedAt: string;
  fetchedAt: number;
  liveCheckedAt: number | null;
  liveEnrichedCount: number;
  liveRateLimited: boolean;
  rateLimitResetAt: number | null;
  totals: EcosystemTotals;
  categories: EcosystemCategorySummary[];
  components: EcosystemComponentSummary[];
  projects: EcosystemProject[];
}

interface RawRadarProject {
  name?: string;
  repo?: string;
  url?: string;
  desc?: string;
  desc_en?: string;
  cat?: string;
  lang?: string | null;
  license?: string | null;
  stars?: number;
  created?: string;
  pushed?: string;
  commits?: number;
  commits30?: number;
  devs30?: number;
  deps?: string[];
  mainnet_claim?: boolean;
  bem_claim?: boolean;
}

interface RawRadarResponse {
  generated_at?: string;
  totals?: {
    projects?: number;
    owners?: number;
    active_devs_30d?: number;
    active_repos_30d?: number;
    commits_30d?: number;
    commits_all?: number;
    mainnet_claims?: number;
    bem_claims?: number;
  };
  categories?: Array<{ id?: string; en?: string; count?: number }>;
  components?: Array<{ id?: string; count?: number }>;
  projects?: RawRadarProject[];
}

interface GithubLiveEntry {
  pushedAt: string;
  pushedMs: number;
  stars: number;
  forks: number;
  openIssues: number;
  homepage: string | null;
  language: string | null;
  license: string | null;
  topics: string[];
  defaultBranch: string;
  avatarUrl: string | null;
  etag?: string;
  checkedAt: number;
}

interface GithubRateState {
  remaining: number;
  resetAt: number; // ms
}

const RADAR_URL = 'https://tapeout.foundation/data/radar.json';
const RADAR_CACHE_KEY = 'tapebank_eco_radar_v2';
const GH_CACHE_KEY = 'tapebank_eco_gh_live_v2';
const GH_RATE_KEY = 'tapebank_eco_gh_rate_v1';
const SAVED_PROJECTS_KEY = 'tapebank_saved_projects_v1';

const RADAR_TTL_MS = 10 * 60 * 1000; // 10 min
const GH_TTL_MS = 15 * 60 * 1000; // 15 min per repo
const XRAY_TTL_MS = 5 * 60 * 1000; // 5 min for commit drawer
const LIVE_CANDIDATE_LIMIT = 22;
const BACKGROUND_QUOTA_RESERVE = 10; // keep 10 calls reserved for interactive X-Ray modal

const CATEGORY_LABELS: Record<string, string> = {
  economy: 'BEM Economy',
  tooling: 'Circuit Tooling',
  data: 'Data & Analytics',
  deweb: 'DeWEB & Storage',
  app: 'Apps & Games',
  agent: 'AI & Agents',
  learn: 'Guides & Docs',
  protocol: 'Protocol & SDK',
};

let memorySnapshot: EcosystemSnapshot | null = null;
const xrayMemoryCache = new Map<string, ProjectXRayData>();

function sanitizeHomepage(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 240) return null;
  if (/^tape:\/\//i.test(trimmed)) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString();
      }
    } catch {
      return null;
    }
  }
  return null;
}

function parseDateMs(raw?: string): number {
  if (!raw) return 0;
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T12:00:00Z` : raw;
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : 0;
}

function defaultAvatarUrl(owner: string): string {
  return owner ? `https://github.com/${encodeURIComponent(owner)}.png?size=64` : '';
}

function loadRateState(): GithubRateState | null {
  try {
    const raw = window.localStorage.getItem(GH_RATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GithubRateState;
    if (!parsed || typeof parsed.resetAt !== 'number') return null;
    if (Date.now() > parsed.resetAt) return null; // Quota window reset!
    return parsed;
  } catch {
    return null;
  }
}

function saveRateStateFromHeaders(res: Response): GithubRateState | null {
  const remRaw = res.headers.get('x-ratelimit-remaining');
  const resetRaw = res.headers.get('x-ratelimit-reset');
  if (remRaw === null && resetRaw === null) return null;
  const remaining = remRaw !== null ? Number.parseInt(remRaw, 10) : 60;
  const resetAt =
    resetRaw !== null
      ? Number.parseInt(resetRaw, 10) * 1000
      : Date.now() + 60 * 60 * 1000;
  if (!Number.isFinite(remaining) || !Number.isFinite(resetAt)) return null;
  const state: GithubRateState = { remaining, resetAt };
  try {
    window.localStorage.setItem(GH_RATE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
  return state;
}

function loadGhCache(): Record<string, GithubLiveEntry> {
  try {
    const raw = window.localStorage.getItem(GH_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, GithubLiveEntry>;
    const now = Date.now();
    const fresh: Record<string, GithubLiveEntry> = {};
    for (const [k, v] of Object.entries(parsed)) {
      // Keep entries up to 4h for ETag reuse; freshness check uses checkedAt vs GH_TTL_MS
      if (v && typeof v.checkedAt === 'number' && now - v.checkedAt < 4 * 60 * 60 * 1000) {
        fresh[k] = v;
      }
    }
    return fresh;
  } catch {
    return {};
  }
}

function saveGhCache(cache: Record<string, GithubLiveEntry>): void {
  try {
    window.localStorage.setItem(GH_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // ignore storage errors
  }
}

export function loadSavedProjectIds(): string[] {
  try {
    const raw = window.localStorage.getItem(SAVED_PROJECTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string')
      : [];
  } catch {
    return [];
  }
}

export function saveProjectIds(ids: string[]): void {
  try {
    window.localStorage.setItem(SAVED_PROJECTS_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage errors
  }
}

function applyGhCache(
  projects: EcosystemProject[],
  ghCache: Record<string, GithubLiveEntry>
): {
  projects: EcosystemProject[];
  enrichedCount: number;
  latestCheckedAt: number | null;
} {
  let enrichedCount = 0;
  let latestCheckedAt: number | null = null;

  const merged = projects.map((p) => {
    const live = ghCache[p.id];
    if (!live) return p;
    enrichedCount += 1;
    if (latestCheckedAt === null || live.checkedAt > latestCheckedAt) {
      latestCheckedAt = live.checkedAt;
    }
    return {
      ...p,
      pushedAt: live.pushedAt || p.pushedAt,
      pushedMs: live.pushedMs > 0 ? live.pushedMs : p.pushedMs,
      stars: live.stars,
      forks: live.forks,
      openIssues: live.openIssues,
      homepage: live.homepage ?? p.homepage,
      language: live.language ?? p.language,
      license: live.license ?? p.license,
      topics: live.topics.length > 0 ? live.topics : p.topics,
      defaultBranch: live.defaultBranch || p.defaultBranch,
      avatarUrl: live.avatarUrl || p.avatarUrl,
      liveSynced: true,
    };
  });

  return { projects: merged, enrichedCount, latestCheckedAt };
}

function buildSnapshotFromRaw(
  raw: RawRadarResponse,
  fetchedAt: number
): EcosystemSnapshot {
  const catMap = new Map<string, string>();
  const categories: EcosystemCategorySummary[] = (raw.categories ?? [])
    .filter((c) => Boolean(c.id))
    .map((c) => {
      const id = String(c.id);
      const label = CATEGORY_LABELS[id] ?? c.en ?? id;
      catMap.set(id, label);
      return {
        id,
        label,
        count: Number(c.count ?? 0),
      };
    });

  const components: EcosystemComponentSummary[] = (raw.components ?? [])
    .filter((c) => Boolean(c.id))
    .map((c) => ({ id: String(c.id), count: Number(c.count ?? 0) }));

  const seen = new Set<string>();
  const baseProjects: EcosystemProject[] = [];

  for (const p of raw.projects ?? []) {
    if (!p.repo || !p.name) continue;
    const repo = String(p.repo).trim();
    const id = repo.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);

    const [owner = ''] = repo.split('/');
    const catId = String(p.cat ?? 'tooling');
    const pushedAt = String(p.pushed ?? p.created ?? '');
    const url =
      p.url && /^https:\/\/github\.com\//i.test(p.url)
        ? p.url
        : `https://github.com/${repo}`;

    baseProjects.push({
      id,
      name: String(p.name).trim(),
      repo,
      owner,
      avatarUrl: defaultAvatarUrl(owner),
      url,
      homepage: null,
      description: String(p.desc_en || p.desc || 'TapeOut ecosystem project').trim(),
      category: catId,
      categoryLabel: catMap.get(catId) ?? CATEGORY_LABELS[catId] ?? catId,
      language: p.lang ? String(p.lang) : null,
      license: p.license ? String(p.license) : null,
      stars: Number(p.stars ?? 0),
      forks: 0,
      openIssues: 0,
      topics: [],
      defaultBranch: 'main',
      commitsAll: Number(p.commits ?? 0),
      commits30d: Number(p.commits30 ?? 0),
      devs30d: Number(p.devs30 ?? 0),
      deps: Array.isArray(p.deps) ? p.deps.map(String) : [],
      mainnetClaim: Boolean(p.mainnet_claim),
      bemClaim: Boolean(p.bem_claim),
      createdAt: String(p.created ?? ''),
      pushedAt,
      pushedMs: parseDateMs(pushedAt),
      liveSynced: false,
    });
  }

  const ghCache = loadGhCache();
  const applied = applyGhCache(baseProjects, ghCache);
  const rate = loadRateState();

  return {
    generatedAt: String(raw.generated_at ?? ''),
    fetchedAt,
    liveCheckedAt: applied.latestCheckedAt,
    liveEnrichedCount: applied.enrichedCount,
    liveRateLimited: Boolean(rate && rate.remaining <= BACKGROUND_QUOTA_RESERVE),
    rateLimitResetAt: rate?.resetAt ?? null,
    totals: {
      projects: Number(raw.totals?.projects ?? applied.projects.length),
      owners: Number(raw.totals?.owners ?? 0),
      activeDevs30d: Number(raw.totals?.active_devs_30d ?? 0),
      activeRepos30d: Number(raw.totals?.active_repos_30d ?? 0),
      commits30d: Number(raw.totals?.commits_30d ?? 0),
      commitsAll: Number(raw.totals?.commits_all ?? 0),
      mainnetClaims: Number(raw.totals?.mainnet_claims ?? 0),
      bemClaims: Number(raw.totals?.bem_claims ?? 0),
    },
    categories,
    components,
    projects: applied.projects,
  };
}

export async function fetchEcosystemSnapshot(
  force = false
): Promise<EcosystemSnapshot> {
  const now = Date.now();
  if (!force && memorySnapshot && now - memorySnapshot.fetchedAt < RADAR_TTL_MS) {
    return memorySnapshot;
  }

  if (!force) {
    try {
      const cachedRaw = window.localStorage.getItem(RADAR_CACHE_KEY);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw) as {
          fetchedAt: number;
          raw: RawRadarResponse;
        };
        if (parsed?.raw && now - parsed.fetchedAt < RADAR_TTL_MS) {
          const snap = buildSnapshotFromRaw(parsed.raw, parsed.fetchedAt);
          memorySnapshot = snap;
          return snap;
        }
      }
    } catch {
      // ignore corrupt cache
    }
  }

  const res = await fetch(RADAR_URL, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`TapeOut Foundation index returned HTTP ${res.status}`);
  }
  const raw = (await res.json()) as RawRadarResponse;
  const fetchedAt = Date.now();
  try {
    window.localStorage.setItem(
      RADAR_CACHE_KEY,
      JSON.stringify({ fetchedAt, raw })
    );
  } catch {
    // ignore storage errors
  }

  const snap = buildSnapshotFromRaw(raw, fetchedAt);
  memorySnapshot = snap;
  return snap;
}

/**
 * Real-time GitHub enrichment with ETag conditional requests and X-RateLimit-Remaining
 * safety guard so background syncing NEVER triggers HTTP 403 console errors.
 */
export async function hydrateLiveGithubActivity(
  snapshot: EcosystemSnapshot,
  onUpdate: (next: EcosystemSnapshot) => void,
  options: { force?: boolean; isStale?: () => boolean } = {}
): Promise<void> {
  const { force = false, isStale } = options;
  const rate = loadRateState();
  if (rate && rate.remaining <= BACKGROUND_QUOTA_RESERVE) {
    if (!isStale?.()) {
      const nextSnap: EcosystemSnapshot = {
        ...snapshot,
        liveRateLimited: true,
        rateLimitResetAt: rate.resetAt,
      };
      memorySnapshot = nextSnap;
      onUpdate(nextSnap);
    }
    return;
  }

  const ghCache = loadGhCache();
  const now = Date.now();

  const byRecent = [...snapshot.projects]
    .sort((a, b) => b.pushedMs - a.pushedMs || b.commits30d - a.commits30d)
    .slice(0, 16);
  const byMomentum = [...snapshot.projects]
    .sort((a, b) => b.stars * 45 + b.commits30d - (a.stars * 45 + a.commits30d))
    .slice(0, 8);

  const uniqueCandidates: EcosystemProject[] = [];
  const seen = new Set<string>();
  for (const p of [...byRecent, ...byMomentum]) {
    if (seen.has(p.id)) continue;
    seen.add(p.id);
    uniqueCandidates.push(p);
    if (uniqueCandidates.length >= LIVE_CANDIDATE_LIMIT) break;
  }

  const toFetch = uniqueCandidates.filter((p) => {
    const cached = ghCache[p.id];
    if (!cached) return true;
    if (force) return now - cached.checkedAt > 30 * 1000;
    return now - cached.checkedAt >= GH_TTL_MS;
  });

  if (toFetch.length === 0) return;

  let stopQuota = false;
  let resetAt: number | null = rate?.resetAt ?? null;
  const BATCH_SIZE = 4;

  for (let i = 0; i < toFetch.length; i += BATCH_SIZE) {
    if (stopQuota || isStale?.()) break;
    const batch = toFetch.slice(i, i + BATCH_SIZE);

    const results = await Promise.all(
      batch.map(async (proj) => {
        if (stopQuota) return null;
        try {
          const prev = ghCache[proj.id];
          const headers: Record<string, string> = {
            Accept: 'application/vnd.github+json',
          };
          if (prev?.etag) {
            headers['If-None-Match'] = prev.etag;
          }

          const res = await fetch(`https://api.github.com/repos/${proj.repo}`, {
            headers,
          });
          const nextRate = saveRateStateFromHeaders(res);
          if (nextRate) {
            resetAt = nextRate.resetAt;
            if (nextRate.remaining <= BACKGROUND_QUOTA_RESERVE) {
              stopQuota = true;
            }
          }

          if (res.status === 304 && prev) {
            return {
              id: proj.id,
              entry: { ...prev, checkedAt: Date.now() },
            };
          }
          if (res.status === 403 || res.status === 429) {
            stopQuota = true;
            return null;
          }
          if (!res.ok) return null;

          const data = (await res.json()) as {
            pushed_at?: string;
            stargazers_count?: number;
            forks_count?: number;
            open_issues_count?: number;
            homepage?: string | null;
            language?: string | null;
            license?: { spdx_id?: string | null } | null;
            topics?: string[];
            default_branch?: string;
            owner?: { avatar_url?: string };
          };

          const pushedAt = data.pushed_at || proj.pushedAt;
          const spdx =
            data.license?.spdx_id && data.license.spdx_id !== 'NOASSERTION'
              ? data.license.spdx_id
              : proj.license;

          const entry: GithubLiveEntry = {
            pushedAt,
            pushedMs: parseDateMs(pushedAt),
            stars: Number(data.stargazers_count ?? proj.stars),
            forks: Number(data.forks_count ?? 0),
            openIssues: Number(data.open_issues_count ?? 0),
            homepage: sanitizeHomepage(data.homepage),
            language: data.language ? String(data.language) : proj.language,
            license: spdx,
            topics: Array.isArray(data.topics) ? data.topics.slice(0, 8) : [],
            defaultBranch: data.default_branch || 'main',
            avatarUrl: data.owner?.avatar_url
              ? `${data.owner.avatar_url}&s=64`
              : proj.avatarUrl,
            etag: res.headers.get('etag') ?? undefined,
            checkedAt: Date.now(),
          };
          return { id: proj.id, entry };
        } catch {
          return null;
        }
      })
    );

    if (isStale?.()) break;

    let changed = false;
    for (const item of results) {
      if (item) {
        ghCache[item.id] = item.entry;
        changed = true;
      }
    }

    if (changed) {
      saveGhCache(ghCache);
      const applied = applyGhCache(snapshot.projects, ghCache);
      const nextSnap: EcosystemSnapshot = {
        ...snapshot,
        projects: applied.projects,
        liveEnrichedCount: applied.enrichedCount,
        liveCheckedAt: applied.latestCheckedAt,
        liveRateLimited: stopQuota,
        rateLimitResetAt: resetAt,
      };
      memorySnapshot = nextSnap;
      onUpdate(nextSnap);
    }
  }
}

/**
 * On-demand Live Project X-Ray: fetches live repo metadata + recent commit feed.
 */
export async function fetchProjectXRay(
  project: EcosystemProject,
  force = false
): Promise<ProjectXRayData> {
  const key = project.id;
  const cached = xrayMemoryCache.get(key);
  if (!force && cached && Date.now() - cached.fetchedAt < XRAY_TTL_MS) {
    return cached;
  }

  const rate = loadRateState();
  if (rate && rate.remaining <= 1) {
    return {
      repo: project.repo,
      fetchedAt: Date.now(),
      liveStats: null,
      commits: [],
      rateLimited: true,
    };
  }

  let rateLimited = false;
  let liveStats: ProjectXRayData['liveStats'] = null;
  let commits: ProjectCommitItem[] = [];

  try {
    const [repoRes, commitsRes] = await Promise.all([
      fetch(`https://api.github.com/repos/${project.repo}`, {
        headers: { Accept: 'application/vnd.github+json' },
      }),
      fetch(`https://api.github.com/repos/${project.repo}/commits?per_page=8`, {
        headers: { Accept: 'application/vnd.github+json' },
      }),
    ]);

    saveRateStateFromHeaders(repoRes);
    saveRateStateFromHeaders(commitsRes);

    if (repoRes.status === 403 || repoRes.status === 429 || commitsRes.status === 403 || commitsRes.status === 429) {
      rateLimited = true;
    }

    if (repoRes.ok) {
      const rj = (await repoRes.json()) as {
        stargazers_count?: number;
        forks_count?: number;
        open_issues_count?: number;
        pushed_at?: string;
        homepage?: string | null;
        language?: string | null;
        license?: { spdx_id?: string | null } | null;
        topics?: string[];
        default_branch?: string;
        description?: string | null;
        owner?: { avatar_url?: string };
      };
      const pushedAt = rj.pushed_at || project.pushedAt;
      const spdx =
        rj.license?.spdx_id && rj.license.spdx_id !== 'NOASSERTION'
          ? rj.license.spdx_id
          : project.license;

      liveStats = {
        stars: Number(rj.stargazers_count ?? project.stars),
        forks: Number(rj.forks_count ?? project.forks),
        openIssues: Number(rj.open_issues_count ?? project.openIssues),
        pushedAt,
        pushedMs: parseDateMs(pushedAt),
        homepage: sanitizeHomepage(rj.homepage) ?? project.homepage,
        language: rj.language ? String(rj.language) : project.language,
        license: spdx,
        topics: Array.isArray(rj.topics) ? rj.topics.slice(0, 8) : project.topics,
        defaultBranch: rj.default_branch || project.defaultBranch,
        description: String(rj.description || project.description),
      };

      // Persist updated live entry into GH cache too so main list stays synced!
      const ghCache = loadGhCache();
      ghCache[project.id] = {
        pushedAt: liveStats.pushedAt,
        pushedMs: liveStats.pushedMs,
        stars: liveStats.stars,
        forks: liveStats.forks,
        openIssues: liveStats.openIssues,
        homepage: liveStats.homepage,
        language: liveStats.language,
        license: liveStats.license,
        topics: liveStats.topics,
        defaultBranch: liveStats.defaultBranch,
        avatarUrl: rj.owner?.avatar_url
          ? `${rj.owner.avatar_url}&s=64`
          : project.avatarUrl,
        etag: repoRes.headers.get('etag') ?? undefined,
        checkedAt: Date.now(),
      };
      saveGhCache(ghCache);
    }

    if (commitsRes.ok) {
      const cj = (await commitsRes.json()) as Array<{
        sha?: string;
        html_url?: string;
        commit?: {
          message?: string;
          author?: { name?: string; date?: string };
          committer?: { date?: string };
        };
        author?: { login?: string; avatar_url?: string } | null;
      }>;

      commits = (Array.isArray(cj) ? cj : [])
        .filter((c) => Boolean(c.sha && c.commit))
        .map((c) => {
          const sha = String(c.sha);
          const dateIso =
            c.commit?.committer?.date || c.commit?.author?.date || '';
          const firstLine = String(c.commit?.message || 'Commit update')
            .split('\n')[0]
            .trim();
          return {
            sha,
            shortSha: sha.slice(0, 7),
            message: firstLine,
            authorName: String(
              c.commit?.author?.name || c.author?.login || project.owner
            ),
            authorLogin: c.author?.login ?? null,
            authorAvatar: c.author?.avatar_url
              ? `${c.author.avatar_url}&s=48`
              : null,
            dateIso,
            dateMs: parseDateMs(dateIso),
            url:
              c.html_url ||
              `https://github.com/${project.repo}/commit/${sha}`,
          };
        });
    }
  } catch {
    // Graceful empty fallback
  }

  const out: ProjectXRayData = {
    repo: project.repo,
    fetchedAt: Date.now(),
    liveStats,
    commits,
    rateLimited,
  };
  xrayMemoryCache.set(key, out);
  return out;
}

export function formatProjectPushAge(
  pushedMs: number,
  liveSynced: boolean,
  nowMs = Date.now()
): string {
  if (!pushedMs) return 'Active';
  const diffSec = Math.max(0, Math.floor((nowMs - pushedMs) / 1000));
  if (liveSynced) {
    if (diffSec < 60) return 'Just now';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    const days = Math.floor(diffSec / 86400);
    if (days < 30) return `${days}d ago`;
    return `${Math.floor(days / 30)}mo ago`;
  }
  const days = Math.floor(diffSec / 86400);
  if (days <= 0) return 'Today';
  if (days === 1) return '1d ago';
  if (days < 30) return `${days}d ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

interface TrendingFilterOptions {
  category: string;
  search: string;
  componentTag: string | null;
  mainnetOnly: boolean;
  ownerFilter: string | null;
  savedOnly: boolean;
  savedIds: Set<string>;
  sortBy: TrendingSortKey;
  nowMs?: number;
}

interface WindowRankingResult {
  items: RankedEcosystemProject[];
  countsByWindow: Record<TrendingWindow, number>;
  usedIndexFallbackFor24h: boolean;
}

function getWindowFiltered(
  projects: EcosystemProject[],
  windowKey: TrendingWindow,
  nowMs: number,
  indexAnchorMs: number
): { list: EcosystemProject[]; usedFallback: boolean } {
  const hourMs = 3600 * 1000;
  const dayMs = 24 * hourMs;

  if (windowKey === '24h') {
    const strict24h = projects.filter(
      (p) => p.pushedMs > 0 && nowMs - p.pushedMs <= 24 * hourMs
    );
    if (strict24h.length >= 3) {
      return { list: strict24h, usedFallback: false };
    }
    const anchor = Math.max(indexAnchorMs, ...projects.map((p) => p.pushedMs));
    const nearAnchor = projects.filter(
      (p) => p.pushedMs > 0 && anchor - p.pushedMs <= 48 * hourMs
    );
    return { list: nearAnchor, usedFallback: true };
  }

  if (windowKey === '7d') {
    const within7d = projects.filter(
      (p) => p.pushedMs > 0 && nowMs - p.pushedMs <= 7 * dayMs
    );
    if (within7d.length >= 5) {
      return { list: within7d, usedFallback: false };
    }
    const anchor = Math.max(indexAnchorMs, ...projects.map((p) => p.pushedMs));
    return {
      list: projects.filter(
        (p) => p.pushedMs > 0 && anchor - p.pushedMs <= 7 * dayMs
      ),
      usedFallback: true,
    };
  }

  const within30d = projects.filter(
    (p) =>
      (p.pushedMs > 0 && nowMs - p.pushedMs <= 30 * dayMs) || p.commits30d > 0
  );
  return { list: within30d, usedFallback: false };
}

function computeTrendScore(
  p: EcosystemProject,
  windowKey: TrendingWindow,
  nowMs: number
): number {
  const ageHours = Math.max(0.25, (nowMs - p.pushedMs) / (3600 * 1000));
  const mainnetBonus = p.mainnetClaim ? 35 : 0;
  const bemBonus = p.bemClaim ? 25 : 0;
  const stackBonus = Math.min(36, p.deps.length * 6);
  const licenseBonus = p.license ? 10 : 0;
  const liveAppBonus = p.homepage ? 18 : 0;

  if (windowKey === '24h') {
    const recencyBoost = Math.max(0, 125 - ageHours * 3.5);
    const liveBoost = p.liveSynced ? 40 : 0;
    return Math.round(
      recencyBoost +
        liveBoost +
        Math.min(220, p.commits30d * 0.9) +
        p.devs30d * 25 +
        p.stars * 30 +
        mainnetBonus +
        bemBonus +
        stackBonus +
        liveAppBonus
    );
  }

  if (windowKey === '7d') {
    const ageDays = ageHours / 24;
    const recencyBoost = Math.max(0, 95 - ageDays * 10);
    return Math.round(
      recencyBoost +
        Math.min(300, p.commits30d * 1.15) +
        p.devs30d * 30 +
        p.stars * 38 +
        mainnetBonus +
        bemBonus +
        stackBonus +
        licenseBonus +
        liveAppBonus
    );
  }

  return Math.round(
    Math.min(500, p.commits30d * 1.1) +
      p.devs30d * 42 +
      p.stars * 55 +
      p.forks * 15 +
      mainnetBonus +
      bemBonus +
      stackBonus +
      licenseBonus +
      liveAppBonus
  );
}

export function rankTrendingEcosystem(
  snapshot: EcosystemSnapshot,
  windowKey: TrendingWindow,
  filters: TrendingFilterOptions
): WindowRankingResult {
  const nowMs = filters.nowMs ?? Date.now();
  const anchorMs = parseDateMs(snapshot.generatedAt) || nowMs;

  const r24 = getWindowFiltered(snapshot.projects, '24h', nowMs, anchorMs);
  const r7 = getWindowFiltered(snapshot.projects, '7d', nowMs, anchorMs);
  const r30 = getWindowFiltered(snapshot.projects, '30d', nowMs, anchorMs);

  // If savedOnly is active, search across ALL 458 projects so bookmarked favorites are always visible
  const sourceList = filters.savedOnly
    ? snapshot.projects.filter((p) => filters.savedIds.has(p.id))
    : windowKey === '24h'
      ? r24.list
      : windowKey === '7d'
        ? r7.list
        : r30.list;

  const q = filters.search.trim().toLowerCase();
  const filtered = sourceList.filter((p) => {
    if (filters.category !== 'all' && p.category !== filters.category) {
      return false;
    }
    if (filters.mainnetOnly && !p.mainnetClaim) {
      return false;
    }
    if (
      filters.ownerFilter &&
      p.owner.toLowerCase() !== filters.ownerFilter.toLowerCase()
    ) {
      return false;
    }
    if (
      filters.componentTag &&
      !p.deps.some((d) => d.toLowerCase() === filters.componentTag!.toLowerCase())
    ) {
      return false;
    }
    if (q) {
      const hay = `${p.name} ${p.repo} ${p.owner} ${p.description} ${p.categoryLabel} ${p.deps.join(' ')} ${p.topics.join(' ')} ${p.language ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const withScore = filtered.map((p) => {
    const trendScore = computeTrendScore(p, windowKey, nowMs);
    const isHot24h = p.pushedMs > 0 && nowMs - p.pushedMs <= 24 * 3600 * 1000;
    return {
      ...p,
      rank: 0,
      trendScore,
      heatPercent: 0,
      ageLabel: formatProjectPushAge(p.pushedMs, p.liveSynced, nowMs),
      isHot24h,
    };
  });

  withScore.sort((a, b) => {
    if (filters.sortBy === 'recent') {
      return b.pushedMs - a.pushedMs || b.trendScore - a.trendScore;
    }
    if (filters.sortBy === 'commits') {
      return b.commits30d - a.commits30d || b.trendScore - a.trendScore;
    }
    if (filters.sortBy === 'stars') {
      return b.stars - a.stars || b.commits30d - a.commits30d;
    }
    if (filters.sortBy === 'devs') {
      return b.devs30d - a.devs30d || b.commits30d - a.commits30d;
    }
    return (
      b.trendScore - a.trendScore ||
      b.pushedMs - a.pushedMs ||
      b.commits30d - a.commits30d
    );
  });

  const maxScore = Math.max(1, ...withScore.map((x) => x.trendScore));
  const rankedItems = withScore.map((item, idx) => ({
    ...item,
    rank: idx + 1,
    heatPercent: Math.max(18, Math.min(100, Math.round((item.trendScore / maxScore) * 100))),
  }));

  return {
    items: rankedItems,
    countsByWindow: {
      '24h': r24.list.length,
      '7d': r7.list.length,
      '30d': r30.list.length,
    },
    usedIndexFallbackFor24h: r24.usedFallback,
  };
}

export function computeTopBuilders(
  snapshot: EcosystemSnapshot,
  windowKey: TrendingWindow,
  nowMs = Date.now()
): EcosystemBuilderRank[] {
  const anchorMs = parseDateMs(snapshot.generatedAt) || nowMs;
  const { list } = getWindowFiltered(snapshot.projects, windowKey, nowMs, anchorMs);

  const byOwner = new Map<
    string,
    {
      owner: string;
      avatarUrl: string;
      projects: EcosystemProject[];
      commits30d: number;
      stars: number;
      mainnetCount: number;
      bemCount: number;
      latestPushMs: number;
      latestLive: boolean;
      deps: Set<string>;
    }
  >();

  for (const p of list) {
    if (!p.owner) continue;
    const key = p.owner.toLowerCase();
    const cur = byOwner.get(key) ?? {
      owner: p.owner,
      avatarUrl: p.avatarUrl,
      projects: [],
      commits30d: 0,
      stars: 0,
      mainnetCount: 0,
      bemCount: 0,
      latestPushMs: 0,
      latestLive: false,
      deps: new Set<string>(),
    };
    cur.projects.push(p);
    cur.commits30d += p.commits30d;
    cur.stars += p.stars;
    if (p.mainnetClaim) cur.mainnetCount += 1;
    if (p.bemClaim) cur.bemCount += 1;
    if (p.pushedMs > cur.latestPushMs) {
      cur.latestPushMs = p.pushedMs;
      cur.latestLive = p.liveSynced;
    }
    for (const d of p.deps) cur.deps.add(d);
    byOwner.set(key, cur);
  }

  return [...byOwner.values()]
    .sort((a, b) => {
      const scoreA =
        a.commits30d + a.stars * 45 + a.projects.length * 40 + a.mainnetCount * 30;
      const scoreB =
        b.commits30d + b.stars * 45 + b.projects.length * 40 + b.mainnetCount * 30;
      return scoreB - scoreA || b.latestPushMs - a.latestPushMs;
    })
    .slice(0, 30)
    .map((b, idx) => ({
      rank: idx + 1,
      owner: b.owner,
      avatarUrl: b.avatarUrl,
      profileUrl: `https://github.com/${encodeURIComponent(b.owner)}`,
      projectCount: b.projects.length,
      totalCommits30d: b.commits30d,
      totalStars: b.stars,
      mainnetCount: b.mainnetCount,
      bemCount: b.bemCount,
      latestPushMs: b.latestPushMs,
      latestAgeLabel: formatProjectPushAge(b.latestPushMs, b.latestLive, nowMs),
      isHot24h: b.latestPushMs > 0 && nowMs - b.latestPushMs <= 24 * 3600 * 1000,
      topProjects: b.projects
        .sort((x, y) => y.commits30d - x.commits30d)
        .slice(0, 3)
        .map((x) => x.name),
      deps: [...b.deps].slice(0, 5),
    }));
}
