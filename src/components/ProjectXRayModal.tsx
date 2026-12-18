import {
  Bookmark,
  Check,
  Code2,
  Copy,
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
  GitFork,
  Globe,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Star,
  Terminal,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  type EcosystemProject,
  fetchProjectXRay,
  formatProjectPushAge,
  type ProjectXRayData,
} from '../services/trending';

interface ProjectXRayModalProps {
  project: EcosystemProject | null;
  isSaved: boolean;
  onToggleSave: (id: string) => void;
  onClose: () => void;
  onInspectTape?: (query: string) => void;
}

export function ProjectXRayModal({
  project,
  isSaved,
  onToggleSave,
  onClose,
  onInspectTape,
}: ProjectXRayModalProps) {
  const [xray, setXray] = useState<ProjectXRayData | null>(null);
  const [loading, setLoading] = useState(false);
  const [copiedClone, setCopiedClone] = useState(false);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const projectId = project?.id ?? null;
  const projectRef = useRef(project);
  projectRef.current = project;

  const loadXRay = useCallback(async (force = false) => {
    const target = projectRef.current;
    if (!target) return;
    setLoading(true);
    try {
      const data = await fetchProjectXRay(target, force);
      if (projectRef.current?.id === target.id) {
        setXray(data);
      }
    } finally {
      if (projectRef.current?.id === target.id) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!projectId) {
      setXray(null);
      setLoading(false);
      return;
    }
    void loadXRay(false);
  }, [projectId, loadXRay]);

  useEffect(() => {
    if (!projectId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [projectId]);

  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  if (!project) return null;

  const live = xray?.liveStats;
  const stars = live ? live.stars : project.stars;
  const forks = live ? live.forks : project.forks;
  const homepage = live?.homepage ?? project.homepage;
  const language = live?.language ?? project.language;
  const license = live?.license ?? project.license;
  const pushedMs = live?.pushedMs || project.pushedMs;
  const isLive = Boolean(live) || project.liveSynced;
  const topics = live?.topics?.length ? live.topics : project.topics;
  const description = live?.description || project.description;
  const isTapeHome = Boolean(homepage && /^tape:\/\//i.test(homepage));
  const cloneCmd = `git clone https://github.com/${project.repo}.git`;

  const handleCopyClone = () => {
    void navigator.clipboard?.writeText(cloneCmd);
    setCopiedClone(true);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedClone(false);
      copyTimerRef.current = null;
    }, 1800);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 backdrop-blur-xs sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${project.name} Live Project X-Ray`}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border-[1.5px] border-[#171717] bg-[#fffef8] shadow-2xl"
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#e5e4de] bg-[#faf9f5] px-5 py-4">
          <div className="flex min-w-0 items-start gap-3">
            <img
              src={project.avatarUrl}
              alt={project.owner}
              className="h-11 w-11 shrink-0 rounded-xl border border-[#d9d8d2] bg-white object-cover"
              loading="lazy"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="truncate text-base font-extrabold text-[#161a1e] sm:text-lg">
                  {project.name}
                </h2>
                {project.mainnetClaim && (
                  <span className="inline-flex items-center gap-1 rounded bg-[#171717] px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase text-white">
                    <ShieldCheck className="h-2.5 w-2.5 text-[#ffe585]" />
                    Mainnet
                  </span>
                )}
                {project.bemClaim && (
                  <span className="rounded bg-[#ffe585] px-1.5 py-0.5 font-mono text-[9px] font-extrabold text-[#161a1e]">
                    $BEM
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[11px] text-[#59636d]">
                <span className="truncate">{project.repo}</span>
                <span>·</span>
                <span className="text-emerald-700 font-semibold">
                  Pushed {formatProjectPushAge(pushedMs, isLive)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              onClick={() => onToggleSave(project.id)}
              title={isSaved ? 'Remove from Saved' : 'Save project'}
              className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-bold transition ${
                isSaved
                  ? 'border-[#171717] bg-[#ffe585] text-[#161a1e]'
                  : 'border-[#d9d8d2] bg-white text-[#4b5563] hover:border-[#171717] hover:text-[#161a1e]'
              }`}
            >
              <Bookmark className={`h-3.5 w-3.5 ${isSaved ? 'fill-current' : ''}`} />
              <span className="hidden sm:inline">{isSaved ? 'Saved' : 'Save'}</span>
            </button>

            <button
              onClick={() => void loadXRay(true)}
              disabled={loading}
              title="Refresh live GitHub commits"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#d9d8d2] bg-white text-[#161a1e] transition hover:border-[#171717] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              onClick={onClose}
              aria-label="Close modal"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#d9d8d2] bg-white text-[#161a1e] transition hover:border-[#171717] hover:bg-[#171717] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <p className="text-xs leading-relaxed text-[#374151]">{description}</p>

          {/* 4 Live Telemetry Cards */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <div className="rounded-lg border border-[#e5e4de] bg-white px-3 py-2">
              <div className="flex items-center gap-1 font-mono text-[10px] font-semibold uppercase text-[#6b7280]">
                <GitCommitHorizontal className="h-3 w-3" />
                30D Commits
              </div>
              <div className="mt-1 font-mono text-base font-extrabold text-[#161a1e]">
                {project.commits30d.toLocaleString()}
              </div>
            </div>

            <div className="rounded-lg border border-[#e5e4de] bg-white px-3 py-2">
              <div className="flex items-center gap-1 font-mono text-[10px] font-semibold uppercase text-[#6b7280]">
                <Star className="h-3 w-3 text-amber-500" />
                Live Stars
              </div>
              <div className="mt-1 font-mono text-base font-extrabold text-[#161a1e]">
                {stars.toLocaleString()}
              </div>
            </div>

            <div className="rounded-lg border border-[#e5e4de] bg-white px-3 py-2">
              <div className="flex items-center gap-1 font-mono text-[10px] font-semibold uppercase text-[#6b7280]">
                <GitFork className="h-3 w-3" />
                Forks
              </div>
              <div className="mt-1 font-mono text-base font-extrabold text-[#161a1e]">
                {forks.toLocaleString()}
              </div>
            </div>

            <div className="rounded-lg border border-[#e5e4de] bg-white px-3 py-2">
              <div className="flex items-center gap-1 font-mono text-[10px] font-semibold uppercase text-[#6b7280]">
                <Users className="h-3 w-3" />
                Builders
              </div>
              <div className="mt-1 font-mono text-base font-extrabold text-[#161a1e]">
                {project.devs30d}
              </div>
            </div>
          </div>

          {/* Stack, Metadata & Quick Clone */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded border border-[#e5e4de] bg-[#faf9f5] px-2 py-0.5 text-[11px] font-semibold text-[#161a1e]">
              {project.categoryLabel}
            </span>
            {language && (
              <span className="inline-flex items-center gap-1 rounded border border-[#e5e4de] bg-white px-2 py-0.5 font-mono text-[11px] text-[#374151]">
                <Code2 className="h-3 w-3 text-[#6b7280]" />
                {language}
              </span>
            )}
            {license && (
              <span className="rounded border border-[#e5e4de] bg-white px-2 py-0.5 font-mono text-[11px] text-[#374151]">
                {license}
              </span>
            )}
            <span className="inline-flex items-center gap-1 rounded border border-[#e5e4de] bg-white px-2 py-0.5 font-mono text-[11px] text-[#59636d]">
              <GitBranch className="h-3 w-3" />
              {live?.defaultBranch || project.defaultBranch}
            </span>
            {project.deps.map((dep) => (
              <span
                key={dep}
                className="rounded bg-[#f5f4ed] px-2 py-0.5 font-mono text-[10px] font-bold text-[#161a1e]"
              >
                {dep}
              </span>
            ))}
            {topics
              .filter((t) => !project.deps.some((d) => d.toLowerCase() === t.toLowerCase()))
              .slice(0, 4)
              .map((topic) => (
                <span
                  key={topic}
                  className="rounded border border-[#ecebe5] bg-white px-2 py-0.5 font-mono text-[10px] text-[#6b7280]"
                >
                  #{topic}
                </span>
              ))}
          </div>

          {/* Quick Clone Bar */}
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#e5e4de] bg-[#161819] px-3 py-2 text-white">
            <div className="flex min-w-0 items-center gap-2 font-mono text-[11px]">
              <Terminal className="h-3.5 w-3.5 shrink-0 text-[#ffe585]" />
              <span className="truncate text-[#e5e7eb]">{cloneCmd}</span>
            </div>
            <button
              onClick={handleCopyClone}
              className="inline-flex shrink-0 items-center gap-1 rounded bg-white/10 px-2 py-1 font-mono text-[10px] font-bold text-white transition hover:bg-[#ffe585] hover:text-[#161a1e]"
            >
              {copiedClone ? (
                <>
                  <Check className="h-3 w-3" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  Copy
                </>
              )}
            </button>
          </div>

          {/* Live GitHub Commit Stream */}
          <div className="overflow-hidden rounded-xl border border-[#e5e4de] bg-white">
            <div className="flex items-center justify-between border-b border-[#ecebe5] bg-[#faf9f5] px-3.5 py-2">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wider text-[#161a1e]">
                <GitCommitHorizontal className="h-3.5 w-3.5" />
                Live Recent Commits
              </span>
              {loading && (
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#6b7280]">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Fetching live…
                </span>
              )}
            </div>

            {loading && !xray ? (
              <div className="flex items-center justify-center gap-2 py-8 font-mono text-xs text-[#6b7280]">
                <Loader2 className="h-4 w-4 animate-spin text-[#161a1e]" />
                Reading latest commits from GitHub…
              </div>
            ) : xray && xray.commits.length > 0 ? (
              <div className="divide-y divide-[#f1f0ea]">
                {xray.commits.map((c) => (
                  <a
                    key={c.sha}
                    href={c.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-start justify-between gap-3 px-3.5 py-2.5 transition hover:bg-[#faf9f4]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-semibold text-[#161a1e]">
                        {c.message}
                      </p>
                      <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] text-[#6b7280]">
                        <span>{c.authorName}</span>
                        <span>·</span>
                        <span>{formatProjectPushAge(c.dateMs, true)}</span>
                      </div>
                    </div>
                    <span className="shrink-0 rounded border border-[#e5e4de] bg-[#faf9f5] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#374151]">
                      {c.shortSha}
                    </span>
                  </a>
                ))}
              </div>
            ) : (
              <div className="px-4 py-6 text-center font-mono text-xs text-[#6b7280]">
                {xray?.rateLimited
                  ? 'GitHub anonymous rate limit reached — open GitHub directly to browse commits.'
                  : 'No recent public commits returned for default branch.'}
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e5e4de] bg-[#faf9f5] px-5 py-3">
          <span className="font-mono text-[10px] text-[#6b7280]">
            Created {project.createdAt || 'Verified'} · {project.commitsAll.toLocaleString()} total commits
          </span>

          <div className="flex flex-wrap items-center gap-2">
            {homepage && isTapeHome && onInspectTape && (
              <button
                onClick={() => {
                  onClose();
                  onInspectTape(homepage.replace(/^tape:\/\//i, ''));
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border-[1.5px] border-[#171717] bg-[#ffe585] px-3.5 py-1.5 text-xs font-bold text-[#161a1e] transition hover:bg-[#171717] hover:text-white"
              >
                <Globe className="h-3.5 w-3.5" />
                Inspect tape://
              </button>
            )}

            {homepage && !isTapeHome && (
              <a
                href={homepage}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border-[1.5px] border-[#171717] bg-white px-3.5 py-1.5 text-xs font-bold text-[#161a1e] transition hover:bg-[#ffe585]"
              >
                <Globe className="h-3.5 w-3.5" />
                Open Live App
                <ExternalLink className="h-3 w-3" />
              </a>
            )}

            <a
              href={project.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border-[1.5px] border-[#171717] bg-[#171717] px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-[#30302f]"
            >
              Open on GitHub
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
