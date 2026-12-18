import {
  type ContainerFileContent,
  type ContainerSummary,
  readContainerFile,
} from './scanner';

interface SecurityCheckItem {
  id: string;
  label: string;
  passed: boolean;
  points: number;
  maxPoints: number;
  detail: string;
}

export interface DeWebSecurityReport {
  score: number;
  grade: 'A+' | 'A' | 'B' | 'C' | 'D';
  checks: SecurityCheckItem[];
  externalHosts: string[];
  entryFile: ContainerFileContent | null;
}

const EXTERNAL_URL_REGEX =
  /(?:src|href|action)\s*=\s*["'](https?:\/\/[^"']+)["']/gi;

export async function auditDeWebContainer(
  container: ContainerSummary
): Promise<DeWebSecurityReport> {
  const checks: SecurityCheckItem[] = [];
  let score = 0;

  // 1. Container initialized
  const openedPts = container.isOpened ? 15 : 0;
  score += openedPts;
  checks.push({
    id: 'opened',
    label: 'ERC-6551 Container Initialized',
    passed: container.isOpened,
    points: openedPts,
    maxPoints: 15,
    detail: container.isOpened
      ? 'Container is initialized on SiteRegistry.'
      : 'Container has not been opened via ContainerOpener yet.',
  });

  // 2. Domain active
  const livePts = container.isLive ? 15 : 0;
  score += livePts;
  checks.push({
    id: 'domain-live',
    label: 'DomainBinding Active Status',
    passed: container.isLive,
    points: livePts,
    maxPoints: 15,
    detail: container.isLive
      ? 'Active paid DomainBinding verified on-chain.'
      : 'No active DomainBinding payment found.',
  });

  // 3. Runway > 30 days
  const daysLeft = container.paidUntil
    ? Math.ceil((container.paidUntil * 1000 - Date.now()) / (1000 * 60 * 60 * 24))
    : 0;
  const runwayOk = daysLeft >= 30;
  const runwayPts = runwayOk ? 10 : daysLeft > 0 ? 5 : 0;
  score += runwayPts;
  checks.push({
    id: 'runway',
    label: 'Renewal Runway (≥30 Days)',
    passed: runwayOk,
    points: runwayPts,
    maxPoints: 10,
    detail:
      daysLeft > 0
        ? `${daysLeft} days remaining before expiration.`
        : 'No active domain expiry runway.',
  });

  // 4. SPA fallback configured
  const hasFallback = Boolean(container.fallbackPath);
  const fallbackPts = hasFallback ? 10 : 0;
  score += fallbackPts;
  checks.push({
    id: 'fallback',
    label: 'SPA Fallback Route Set',
    passed: hasFallback,
    points: fallbackPts,
    maxPoints: 10,
    detail: hasFallback
      ? `Fallback path pinned to "${container.fallbackPath}".`
      : 'No fallbackPath configured on SiteRegistry.',
  });

  // 5 & 6. On-chain SHA-256 verification + External Web2 script purity scan
  const entryPath =
    container.files.find(
      (f) =>
        f.path === container.fallbackPath ||
        f.path === 'index.html' ||
        f.path === '/index.html'
    )?.path ??
    container.files[0]?.path ??
    null;

  let entryFile: ContainerFileContent | null = null;
  const externalHostSet = new Set<string>();

  if (entryPath) {
    try {
      entryFile = await readContainerFile(
        container.chain,
        container.address,
        entryPath
      );
    } catch {
      entryFile = null;
    }
  }

  const hashVerified = Boolean(entryFile?.verified);
  const hashPts = hashVerified ? 25 : 0;
  score += hashPts;
  checks.push({
    id: 'sha256',
    label: 'Byte-Level SHA-256 Proof',
    passed: hashVerified,
    points: hashPts,
    maxPoints: 25,
    detail: hashVerified
      ? `Local WebCrypto SHA-256 matches on-chain SiteRegistry hash for ${entryPath}.`
      : entryPath
        ? 'Could not verify on-chain file bytes.'
        : 'No files uploaded to container yet.',
  });

  let purityPassed = false;
  let purityPts = 0;
  let purityDetail = 'No entry file available to scan.';

  if (entryFile) {
    const isHtml =
      entryFile.contentType.toLowerCase().includes('html') ||
      entryFile.path.toLowerCase().endsWith('.html');

    if (isHtml) {
      let match: RegExpExecArray | null;
      const scriptHosts = new Set<string>();
      const regex = new RegExp(EXTERNAL_URL_REGEX.source, 'gi');
      while ((match = regex.exec(entryFile.text)) !== null) {
        try {
          const u = new URL(match[1]);
          externalHostSet.add(u.hostname);
          // Inspect the entire enclosing HTML tag so multi-attribute <script ... src="http..."> is never missed
          const tagStart = entryFile.text.lastIndexOf('<', match.index);
          const tagEnd = entryFile.text.indexOf('>', match.index);
          const tag =
            tagStart !== -1 && tagEnd !== -1
              ? entryFile.text.slice(tagStart, tagEnd + 1)
              : '';
          if (/^<\s*(script|iframe|object|embed)\b/i.test(tag)) {
            scriptHosts.add(u.hostname);
          }
        } catch {
          // ignore malformed URL
        }
      }

      if (scriptHosts.size === 0 && externalHostSet.size === 0) {
        purityPassed = true;
        purityPts = 25;
        purityDetail = '100% pure on-chain HTML — zero external Web2 scripts or links.';
      } else if (scriptHosts.size === 0) {
        purityPassed = true;
        purityPts = 20;
        purityDetail = `Zero external executable scripts (${externalHostSet.size} outbound link host(s)).`;
      } else {
        purityPassed = false;
        purityPts = 5;
        purityDetail = `Warning: loads external scripts/iframes from ${Array.from(scriptHosts).join(', ')}.`;
      }
    } else {
      purityPassed = true;
      purityPts = 25;
      purityDetail = `Static non-HTML asset (${entryFile.contentType}) — no executable script surface.`;
    }
  }

  score += purityPts;
  checks.push({
    id: 'purity',
    label: 'Zero-Web2 Script Purity',
    passed: purityPassed,
    points: purityPts,
    maxPoints: 25,
    detail: purityDetail,
  });

  const grade: DeWebSecurityReport['grade'] =
    score >= 92
      ? 'A+'
      : score >= 80
        ? 'A'
        : score >= 65
          ? 'B'
          : score >= 45
            ? 'C'
            : 'D';

  return {
    score,
    grade,
    checks,
    externalHosts: Array.from(externalHostSet),
    entryFile,
  };
}
