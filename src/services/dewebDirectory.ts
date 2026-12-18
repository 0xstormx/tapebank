import { type Address, hexToBytes } from 'viem';
import {
  type ChainKey,
  CONTAINER_OPENER_ABI,
  DOMAIN_BINDING_ABI,
  ERC721_ABI,
  PROCESSOR_FACTORY_ABI,
  SITE_REGISTRY_ABI,
  TAPE_CHAINS,
} from '../config/tapeout';
import { rpcClients } from './scanner';

export type DewebSiteCategory =
  | 'Game'
  | 'DeFi / Tool'
  | 'Terminal'
  | 'Portfolio'
  | 'Web App';

export interface DewebSiteEntry {
  id: string;
  chain: ChainKey;
  cpuIndex: number;
  cpuName: string;
  tokenId: number;
  tapeUri: string;
  containerAddress: Address;
  owner: Address | null;
  isLive: boolean;
  paidUntil: number;
  fileCount: number;
  fallbackPath: string;
  entryPath: string;
  entrySize: number;
  updatedAt: number; // Unix seconds from SiteRegistry.fileInfo
  sha256Short: string;
  category: DewebSiteCategory;
  siteTitle: string;
  siteDescription: string;
}

export interface DewebDirectorySnapshot {
  sites: DewebSiteEntry[];
  scannedContainers: number;
  fetchedAt: number;
}

const CACHE_TTL_MS = 3 * 60 * 1000;
const STORAGE_KEY = 'tapebank_deweb_dir_v2';
let memoryDirectory: DewebDirectorySnapshot | null = null;

function unescapeHtml(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&mdash;/gi, '—')
    .replace(/&ndash;/gi, '–')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeHtmlMeta(htmlHead: string): { title: string; desc: string } {
  const titleMatch =
    htmlHead.match(/<title[^>]*>([\s\S]*?)<\/title>/i) ??
    htmlHead.match(
      /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
    ) ??
    htmlHead.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);

  const rawTitle = titleMatch
    ? titleMatch[1].replace(/<[^>]+>/g, ' ').trim()
    : '';

  const descMatch =
    htmlHead.match(
      /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i
    ) ??
    htmlHead.match(
      /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i
    ) ??
    htmlHead.match(
      /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i
    ) ??
    htmlHead.match(/<p[^>]*>([\s\S]*?)<\/p>/i);

  const rawDesc = descMatch
    ? descMatch[1].replace(/<[^>]+>/g, ' ').trim()
    : '';

  return {
    title: unescapeHtml(rawTitle).slice(0, 72),
    desc: unescapeHtml(rawDesc).slice(0, 150),
  };
}

function inferCategory(title: string, desc: string, cpuName: string): DewebSiteCategory {
  const hay = `${title} ${desc} ${cpuName}`.toLowerCase();
  if (/game|play|arcade|tetris|snake|chess|puzzle|score|pixel|fighter|doom/.test(hay)) {
    return 'Game';
  }
  if (/terminal|cli|console|shell|monitor|radar|explorer|scanner|inspector|status/.test(hay)) {
    return 'Terminal';
  }
  if (/swap|dex|defi|token|bem|mine|miner|rig|bank|wallet|stake|vault|bridge|send/.test(hay)) {
    return 'DeFi / Tool';
  }
  if (/portfolio|blog|profile|about|resume|personal|home|studio/.test(hay)) {
    return 'Portfolio';
  }
  return 'Web App';
}

async function inspectCandidateSite(
  chain: ChainKey,
  cpuIndex: number,
  procAddr: Address,
  tokenId: number
): Promise<DewebSiteEntry | null> {
  const cfg = TAPE_CHAINS[chain];
  const client = rpcClients[chain];
  const tokBig = BigInt(tokenId);

  try {
    const opened = await client
      .readContract({
        address: cfg.contracts.containerOpener,
        abi: CONTAINER_OPENER_ABI,
        functionName: 'isOpened',
        args: [procAddr, tokBig],
      })
      .catch(() => false);
    if (!opened) return null;

    const containerAddress = await client.readContract({
      address: cfg.contracts.containerOpener,
      abi: CONTAINER_OPENER_ABI,
      functionName: 'accountOf',
      args: [procAddr, tokBig],
    });

    const [pathCountRaw, isLive, paidUntilRaw, fallbackPath, cpuName, owner] =
      await Promise.all([
        client
          .readContract({
            address: cfg.contracts.siteRegistry,
            abi: SITE_REGISTRY_ABI,
            functionName: 'pathCount',
            args: [containerAddress],
          })
          .catch(() => 0n),
        client
          .readContract({
            address: cfg.contracts.domainBinding,
            abi: DOMAIN_BINDING_ABI,
            functionName: 'isContainerLive',
            args: [containerAddress],
          })
          .catch(() => false),
        client
          .readContract({
            address: cfg.contracts.domainBinding,
            abi: DOMAIN_BINDING_ABI,
            functionName: 'containerPaidUntil',
            args: [containerAddress],
          })
          .catch(() => 0n),
        client
          .readContract({
            address: cfg.contracts.siteRegistry,
            abi: SITE_REGISTRY_ABI,
            functionName: 'fallbackPath',
            args: [containerAddress],
          })
          .catch(() => ''),
        client
          .readContract({
            address: procAddr,
            abi: ERC721_ABI,
            functionName: 'name',
          })
          .catch(() => `CPU #${cpuIndex}`),
        client
          .readContract({
            address: procAddr,
            abi: ERC721_ABI,
            functionName: 'ownerOf',
            args: [tokBig],
          })
          .catch(() => null),
      ]);

    const fileCount = Number(pathCountRaw);
    if (fileCount <= 0) return null;

    let entryPath = fallbackPath || '';
    if (!entryPath) {
      const paths = await client
        .readContract({
          address: cfg.contracts.siteRegistry,
          abi: SITE_REGISTRY_ABI,
          functionName: 'pathsRange',
          args: [containerAddress, 0n, BigInt(Math.min(fileCount, 6))],
        })
        .catch(() => [] as readonly string[]);
      entryPath =
        paths.find((p) => p === 'index.html' || p === '/index.html') ??
        paths.find((p) => p.toLowerCase().endsWith('.html')) ??
        paths[0] ??
        'index.html';
    }

    let entrySize = 0;
    let updatedAt = 0;
    let sha256Short = '';
    let siteTitle = '';
    let siteDescription = '';

    if (entryPath) {
      const info = await client
        .readContract({
          address: cfg.contracts.siteRegistry,
          abi: SITE_REGISTRY_ABI,
          functionName: 'fileInfo',
          args: [containerAddress, entryPath],
        })
        .catch(() => null);

      if (info) {
        entrySize = Number(info[0]);
        const ctype = String(info[1] || '').toLowerCase();
        const rawHash = String(info[2] || '');
        sha256Short = rawHash.startsWith('0x') ? rawHash.slice(0, 10) : '';
        updatedAt = Number(info[3] ?? 0);

        if (ctype.includes('html') || entryPath.toLowerCase().endsWith('.html')) {
          const readLen = BigInt(Math.min(entrySize, 3200));
          if (readLen > 0n) {
            const headHex = await client
              .readContract({
                address: cfg.contracts.siteRegistry,
                abi: SITE_REGISTRY_ABI,
                functionName: 'readRange',
                args: [containerAddress, entryPath, 0n, readLen],
              })
              .catch(() => null);
            if (headHex) {
              const headText = new TextDecoder('utf-8', { fatal: false }).decode(
                hexToBytes(headHex)
              );
              const meta = decodeHtmlMeta(headText);
              siteTitle = meta.title;
              siteDescription = meta.desc;
            }
          }
        }
      }
    }

    const tapeUri = `${chain === 'bnb' ? '' : `${chain}:`}${tokenId}.${cpuIndex}.tape`;
    const finalTitle = siteTitle || cpuName || `tape://${tapeUri}`;
    const finalDesc =
      siteDescription ||
      `Permanent zero-server DeWEB app hosted on ${cfg.name} SiteRegistry (${fileCount} verified file${fileCount === 1 ? '' : 's'}).`;

    return {
      id: `${chain}-${cpuIndex}-${tokenId}`,
      chain,
      cpuIndex,
      cpuName,
      tokenId,
      tapeUri,
      containerAddress,
      owner,
      isLive: Boolean(isLive),
      paidUntil: Number(paidUntilRaw),
      fileCount,
      fallbackPath,
      entryPath,
      entrySize,
      updatedAt,
      sha256Short,
      category: inferCategory(finalTitle, finalDesc, cpuName),
      siteTitle: finalTitle,
      siteDescription: finalDesc,
    };
  } catch {
    return null;
  }
}

async function scanChainDewebSites(
  chain: ChainKey
): Promise<{ sites: DewebSiteEntry[]; scanned: number }> {
  const cfg = TAPE_CHAINS[chain];
  const client = rpcClients[chain];

  try {
    const countRaw = await client.readContract({
      address: cfg.contracts.processorFactory,
      abi: PROCESSOR_FACTORY_ABI,
      functionName: 'cpuCount',
    });
    const count = Number(countRaw);
    if (count === 0) return { sites: [], scanned: 0 };

    const indexSet = new Set<number>();
    const recentSpan = chain === 'base' ? 12 : 20;
    for (let i = Math.max(0, count - recentSpan); i < count; i++) {
      indexSet.add(i);
    }
    indexSet.add(0);
    if (chain === 'base') {
      for (let i = 0; i < Math.min(8, count); i++) indexSet.add(i);
    }

    const indices = Array.from(indexSet).sort((a, b) => b - a);
    const procAddrs = await Promise.all(
      indices.map((idx) =>
        client
          .readContract({
            address: cfg.contracts.processorFactory,
            abi: PROCESSOR_FACTORY_ABI,
            functionName: 'cpuAt',
            args: [BigInt(idx)],
          })
          .then((addr) => ({ idx, addr }))
          .catch(() => null)
      )
    );

    const tasks: Array<Promise<DewebSiteEntry | null>> = [];
    for (const item of procAddrs) {
      if (!item) continue;
      if (chain === 'bnb' && item.idx === 0) {
        tasks.push(inspectCandidateSite(chain, 0, item.addr, 4246));
        tasks.push(inspectCandidateSite(chain, 0, item.addr, 1));
      } else {
        tasks.push(inspectCandidateSite(chain, item.idx, item.addr, 1));
      }
    }

    const resolved = await Promise.all(tasks);
    const sites = resolved.filter((s): s is DewebSiteEntry => s !== null);
    return { sites, scanned: tasks.length };
  } catch {
    return { sites: [], scanned: 0 };
  }
}

export async function fetchDewebDirectory(
  force = false
): Promise<DewebDirectorySnapshot> {
  if (
    !force &&
    memoryDirectory &&
    Date.now() - memoryDirectory.fetchedAt < CACHE_TTL_MS
  ) {
    return memoryDirectory;
  }

  if (!force) {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DewebDirectorySnapshot;
        if (parsed?.sites && Date.now() - parsed.fetchedAt < CACHE_TTL_MS) {
          memoryDirectory = parsed;
          return parsed;
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  const [bnb, xlayer, base] = await Promise.all([
    scanChainDewebSites('bnb'),
    scanChainDewebSites('xlayer'),
    scanChainDewebSites('base'),
  ]);

  const sites = [...bnb.sites, ...xlayer.sites, ...base.sites].sort((a, b) => {
    if (a.isLive !== b.isLive) return a.isLive ? -1 : 1;
    if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt;
    if (b.fileCount !== a.fileCount) return b.fileCount - a.fileCount;
    return b.cpuIndex - a.cpuIndex;
  });

  const snapshot: DewebDirectorySnapshot = {
    sites,
    scannedContainers: bnb.scanned + xlayer.scanned + base.scanned,
    fetchedAt: Date.now(),
  };

  memoryDirectory = snapshot;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // ignore storage errors
  }
  return snapshot;
}
