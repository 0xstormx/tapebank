import {
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  FileCode2,
  Globe,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  User,
  X,
  XCircle,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { TAPE_CHAINS } from '../config/tapeout';
import {
  type ContainerFileContent,
  type ContainerSummary,
  readContainerFile,
} from '../services/scanner';
import {
  auditDeWebContainer,
  type DeWebSecurityReport,
} from '../services/securityAudit';
import {
  daysRemaining,
  explorerAddressUrl,
  formatBytes,
  formatTimestamp,
  formatToken,
  shortAddr,
} from '../utils/format';

interface ContainerCardProps {
  container: ContainerSummary;
  title?: string;
  onInspectAddress: (addr: string) => void;
}

export function ContainerCard({
  container,
  title,
  onInspectAddress,
}: ContainerCardProps) {
  const [copied, setCopied] = useState<string | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerLoading, setViewerLoading] = useState(false);
  const [viewerError, setViewerError] = useState<string | null>(null);
  const [viewerFile, setViewerFile] = useState<ContainerFileContent | null>(null);
  const [viewMode, setViewMode] = useState<'render' | 'source'>('render');
  const [audit, setAudit] = useState<DeWebSecurityReport | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [showAuditDetails, setShowAuditDetails] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  const viewerSeqRef = useRef(0);
  const containerRef = useRef(container);
  containerRef.current = container;

  const cfg = TAPE_CHAINS[container.chain];
  const remaining = daysRemaining(container.paidUntil);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let active = true;
    setAuditLoading(true);
    void auditDeWebContainer(containerRef.current)
      .then((rep) => {
        if (active) setAudit(rep);
      })
      .finally(() => {
        if (active) setAuditLoading(false);
      });
    return () => {
      active = false;
    };
  }, [
    container.chain,
    container.address,
    container.pathCount,
    container.paidUntil,
    container.fallbackPath,
  ]);

  useEffect(() => {
    if (!viewerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setViewerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [viewerOpen]);

  const copyText = (val: string, key: string) => {
    void navigator.clipboard?.writeText(val);
    setCopied(key);
    if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(null);
      copyTimerRef.current = null;
    }, 1400);
  };

  const entryPath =
    container.files.find(
      (f) =>
        f.path === container.fallbackPath ||
        f.path === 'index.html' ||
        f.path === '/index.html'
    )?.path ??
    container.files[0]?.path ??
    null;

  const openOnChainFile = async (filePath: string) => {
    const seq = ++viewerSeqRef.current;
    setViewerOpen(true);
    setViewerLoading(true);
    setViewerError(null);
    setViewerFile(null);

    try {
      const loaded = await readContainerFile(
        container.chain,
        container.address,
        filePath
      );
      if (seq !== viewerSeqRef.current) return;
      setViewerFile(loaded);
      const isHtml =
        loaded.contentType.toLowerCase().includes('html') ||
        loaded.path.toLowerCase().endsWith('.html');
      setViewMode(isHtml ? 'render' : 'source');
    } catch (err) {
      if (seq !== viewerSeqRef.current) return;
      setViewerError(
        err instanceof Error
          ? err.message
          : 'Could not load file directly from SiteRegistry.'
      );
    } finally {
      if (seq === viewerSeqRef.current) {
        setViewerLoading(false);
      }
    }
  };

  const formatViewerSource = (file: ContainerFileContent): string => {
    if (
      file.contentType.includes('json') ||
      file.path.toLowerCase().endsWith('.json')
    ) {
      try {
        return JSON.stringify(JSON.parse(file.text), null, 2);
      } catch {
        return file.text;
      }
    }
    return file.text;
  };

  const isHtmlFile =
    viewerFile !== null &&
    (viewerFile.contentType.toLowerCase().includes('html') ||
      viewerFile.path.toLowerCase().endsWith('.html'));

  const scoreColor =
    !audit
      ? '#64748b'
      : audit.score >= 80
        ? '#10b981'
        : audit.score >= 55
          ? '#f59e0b'
          : '#f43f5e';

  const ringCircumference = 2 * Math.PI * 22;
  const ringOffset =
    ringCircumference - ((audit?.score ?? 0) / 100) * ringCircumference;

  return (
    <div className="glass-panel rounded-2xl p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
              <Box className="h-3.5 w-3.5" />
              ERC-6551 DeWEB Container
            </span>
            <span className="rounded-md bg-[#ecebe5] px-2 py-0.5 text-xs font-medium text-[#4b5563]">
              {cfg.name}
            </span>
            {container.isLive ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                <CheckCircle2 className="h-3 w-3" /> Domain Live
              </span>
            ) : !container.owner && container.tokenId !== undefined ? (
              <span className="inline-flex items-center gap-1 rounded-md border border-[#d4d3cd] bg-[#ecebe5] px-2 py-0.5 text-xs font-semibold text-[#4b5563]">
                <ShieldAlert className="h-3 w-3" /> Unminted Token #{container.tokenId.toString()}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">
                <ShieldAlert className="h-3 w-3" />
                {container.isOpened ? 'Opened (Domain Unpaid)' : 'Not Opened Yet'}
              </span>
            )}
          </div>

          <h3 className="mt-2.5 text-xl font-bold tracking-tight text-[#161a1e]">
            {title ?? shortAddr(container.address, 10, 8)}
          </h3>

          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#59636d]">
            <span className="break-all font-mono text-[#4b5563]">
              {container.address}
            </span>
            <button
              onClick={() => copyText(container.address, 'container')}
              className="rounded p-1 hover:bg-[#ecebe5] hover:text-[#161a1e]"
              title="Copy container address"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            {copied === 'container' && (
              <span className="text-emerald-700">Copied</span>
            )}
            <a
              href={explorerAddressUrl(container.chain, container.address)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-sky-700 hover:underline"
            >
              Explorer <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>

        {/* Security Score Ring + Open Live Site CTA */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={() => setShowAuditDetails((v) => !v)}
            className="flex items-center gap-3 rounded-xl border border-[#e5e4de] bg-[#faf9f5] px-3 py-2 text-left transition hover:border-emerald-300"
            title="Click to inspect 6-point DeWEB security & Web2-purity audit"
          >
            <div className="relative flex h-12 w-12 items-center justify-center">
              <svg className="h-12 w-12 -rotate-90" viewBox="0 0 52 52">
                <circle
                  cx="26"
                  cy="26"
                  r="22"
                  fill="none"
                  stroke="#e5e4de"
                  strokeWidth="4"
                />
                <circle
                  cx="26"
                  cy="26"
                  r="22"
                  fill="none"
                  stroke={scoreColor}
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className="transition-all duration-700"
                />
              </svg>
              <span className="absolute font-mono text-xs font-extrabold text-[#161a1e]">
                {auditLoading ? '…' : audit?.grade ?? '—'}
              </span>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#59636d]">
                DeWEB Purity
              </div>
              <div className="font-mono text-sm font-bold text-[#161a1e]">
                {audit ? `${audit.score}/100` : 'Auditing…'}
              </div>
              <div className="flex items-center gap-1 text-[10px] text-emerald-700">
                {showAuditDetails ? (
                  <>
                    Hide audit <ChevronUp className="h-3 w-3" />
                  </>
                ) : (
                  <>
                    6-pt audit <ChevronDown className="h-3 w-3" />
                  </>
                )}
              </div>
            </div>
          </button>

          {entryPath && (
            <button
              onClick={() => void openOnChainFile(entryPath)}
              className="inline-flex items-center gap-2 rounded-xl bg-[#171717] hover:bg-[#30302f] px-4 py-3 text-xs font-bold text-white shadow-lg shadow-emerald-500/15 transition hover:opacity-95"
            >
              <Globe className="h-4 w-4" />
              Open Live Site
            </button>
          )}
        </div>
      </div>

      {/* Expandable 6-Point DeWEB Security Audit */}
      {showAuditDetails && audit && (
        <div className="mt-4 rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-700">
              <ShieldCheck className="h-4 w-4" />
              On-Chain DeWEB Security &amp; Purity Report
            </h4>
            <span className="font-mono text-[11px] text-[#59636d]">
              Score: {audit.score}/100 ({audit.grade})
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {audit.checks.map((chk) => (
              <div
                key={chk.id}
                className={`rounded-lg border p-2.5 text-xs ${
                  chk.passed
                    ? 'border-emerald-300 bg-emerald-500/5'
                    : 'border-amber-300 bg-amber-500/5'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="flex items-center gap-1.5 font-semibold text-[#161a1e]">
                    {chk.passed ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5 text-amber-700" />
                    )}
                    {chk.label}
                  </span>
                  <span className="font-mono text-[10px] text-[#59636d]">
                    {chk.points}/{chk.maxPoints}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-[#59636d]">{chk.detail}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-3">
          <div className="text-[11px] text-[#59636d]">Container Treasury</div>
          <div className="mt-1 font-mono text-sm font-bold text-[#161a1e]">
            {formatToken(container.nativeBalance)} {cfg.nativeSymbol}
          </div>
          {cfg.contracts.bemToken && (
            <div className="font-mono text-xs text-emerald-700">
              {formatToken(container.bemBalance)} $BEM
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-3">
          <div className="text-[11px] text-[#59636d]">On-Chain Files</div>
          <div className="mt-1 font-mono text-sm font-bold text-[#161a1e]">
            {container.pathCount} files
          </div>
          <div className="font-mono text-xs text-[#59636d]">
            {formatBytes(container.totalBytes)} verified
          </div>
        </div>

        <div className="rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-3">
          <div className="flex items-center gap-1 text-[11px] text-[#59636d]">
            <Clock className="h-3 w-3" /> Paid Until
          </div>
          <div className="mt-1 font-mono text-sm font-bold text-[#161a1e]">
            {formatTimestamp(container.paidUntil)}
          </div>
          <div className="text-xs text-[#59636d]">
            {remaining !== null
              ? remaining > 0
                ? `${remaining} days left`
                : 'Expired'
              : 'No binding'}
          </div>
        </div>

        <div className="rounded-xl border border-[#e5e4de] bg-[#faf9f5] p-3">
          <div className="flex items-center gap-1 text-[11px] text-[#59636d]">
            <User className="h-3 w-3" /> Circuit Owner
          </div>
          {container.owner ? (
            <button
              onClick={() => onInspectAddress(container.owner!)}
              className="mt-1 block font-mono text-sm font-bold text-emerald-700 hover:underline"
            >
              {shortAddr(container.owner)}
            </button>
          ) : (
            <div className="mt-1 font-mono text-sm text-[#6b7280]">—</div>
          )}
          <div className="truncate font-mono text-[11px] text-[#59636d]">
            SPA: {container.fallbackPath || 'none'}
          </div>
        </div>
      </div>

      {container.files.length > 0 && (
        <div className="mt-5">
          <div className="mb-2 flex items-center justify-between">
            <h4 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#4b5563]">
              <FileCode2 className="h-4 w-4 text-emerald-700" />
              SiteRegistry On-Chain Files (SHA-256 Verified)
            </h4>
            <span className="text-[11px] text-[#6b7280]">
              Showing {container.files.length} of {container.pathCount}
            </span>
          </div>

          <div className="overflow-x-auto rounded-xl border border-[#e5e4de]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#e5e4de] bg-[#faf9f5] text-[11px] uppercase text-[#59636d]">
                <tr>
                  <th className="px-3 py-2">Path</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Size</th>
                  <th className="px-3 py-2">Chunks</th>
                  <th className="px-3 py-2">SHA-256 Hash</th>
                  <th className="px-3 py-2 text-right">View</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efeee8] bg-[#f5f4ed] font-mono">
                {container.files.map((f) => (
                  <tr key={f.path} className="hover:bg-[#ecebe5]">
                    <td className="px-3 py-2 font-semibold text-emerald-700">
                      <button
                        onClick={() => void openOnChainFile(f.path)}
                        className="hover:underline"
                      >
                        {f.path}
                      </button>
                    </td>
                    <td className="px-3 py-2 text-[#59636d]">
                      {f.contentType || 'application/octet-stream'}
                    </td>
                    <td className="px-3 py-2 text-[#1f2937]">
                      {formatBytes(f.size)}
                    </td>
                    <td className="px-3 py-2 text-[#4b5563]">{f.chunkCount}</td>
                    <td className="px-3 py-2 text-[#59636d]">
                      <button
                        onClick={() => copyText(f.sha256Hash, f.path)}
                        className="inline-flex items-center gap-1 hover:text-[#161a1e]"
                        title={f.sha256Hash}
                      >
                        {shortAddr(f.sha256Hash, 10, 6)}
                        <Copy className="h-3 w-3" />
                      </button>
                      {copied === f.path && (
                        <span className="ml-1.5 text-emerald-700">✓</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button
                        onClick={() => void openOnChainFile(f.path)}
                        className="inline-flex items-center gap-1 rounded-md border border-[#d4d3cd] bg-[#ecebe5] px-2 py-1 font-sans text-[11px] font-semibold text-[#1f2937] hover:border-emerald-300 hover:text-emerald-700"
                      >
                        <Eye className="h-3 w-3" /> Read
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Direct On-Chain SiteRegistry Viewer Modal */}
      {viewerOpen && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setViewerOpen(false);
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#161a1e]/60 p-3 backdrop-blur-sm sm:p-6"
        >
          <div className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-[#d4d3cd] bg-[#fffef8] shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e5e4de] bg-[#faf9f5] px-4 py-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-bold text-[#161a1e]">
                    {title ?? shortAddr(container.address)} /{' '}
                    <span className="text-emerald-700">
                      {viewerFile?.path ?? entryPath}
                    </span>
                  </span>
                  {viewerFile && (
                    <span
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                        viewerFile.verified
                          ? 'border border-emerald-300 bg-emerald-50 text-emerald-700'
                          : 'border border-rose-300 bg-rose-50 text-rose-700'
                      }`}
                    >
                      <ShieldCheck className="h-3 w-3" />
                      {viewerFile.verified
                        ? 'SHA-256 Verified On-Chain'
                        : 'Hash Mismatch'}
                    </span>
                  )}
                </div>
                {viewerFile && (
                  <div className="mt-0.5 font-mono text-[10px] text-[#59636d]">
                    Read directly from {cfg.name} SiteRegistry ·{' '}
                    {formatBytes(viewerFile.size)} · {viewerFile.computedHash}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2">
                {isHtmlFile && (
                  <div className="flex rounded-lg border border-[#e5e4de] bg-[#f5f4ed] p-0.5 text-xs">
                    <button
                      onClick={() => setViewMode('render')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold ${
                        viewMode === 'render'
                          ? 'bg-emerald-100 text-emerald-900'
                          : 'text-[#59636d] hover:text-[#161a1e]'
                      }`}
                    >
                      <Eye className="h-3.5 w-3.5" /> Live Preview
                    </button>
                    <button
                      onClick={() => setViewMode('source')}
                      className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold ${
                        viewMode === 'source'
                          ? 'bg-emerald-100 text-emerald-900'
                          : 'text-[#59636d] hover:text-[#161a1e]'
                      }`}
                    >
                      <Code2 className="h-3.5 w-3.5" /> Source
                    </button>
                  </div>
                )}

                <button
                  onClick={() => setViewerOpen(false)}
                  className="rounded-lg border border-[#e5e4de] p-1.5 text-[#59636d] hover:border-[#d4d3cd] hover:text-[#161a1e]"
                  title="Close viewer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-[#fffef8]">
              {viewerLoading && (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-xs text-[#59636d]">
                  <Loader2 className="h-7 w-7 animate-spin text-emerald-700" />
                  <span>
                    Fetching bytes directly from {cfg.name} SiteRegistry &amp;
                    checking SHA-256…
                  </span>
                </div>
              )}

              {viewerError && (
                <div className="m-6 rounded-xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-900">
                  {viewerError}
                </div>
              )}

              {viewerFile && !viewerLoading && (
                <>
                  {isHtmlFile && viewMode === 'render' ? (
                    <iframe
                      title={`${container.address}-${viewerFile.path}`}
                      srcDoc={viewerFile.text}
                      sandbox="allow-scripts"
                      referrerPolicy="no-referrer"
                      className="h-full w-full border-0 bg-white"
                    />
                  ) : (
                    <pre className="whitespace-pre-wrap break-all p-4 font-mono text-xs leading-relaxed text-[#1f2937]">
                      {formatViewerSource(viewerFile)}
                    </pre>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
