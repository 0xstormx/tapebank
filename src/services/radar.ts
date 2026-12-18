import {
  type Address,
  createPublicClient,
  fallback,
  formatEther,
  formatUnits,
  http,
  parseAbi,
  parseAbiItem,
} from 'viem';
import {
  BEM_DECIMALS,
  BEM_MAX_SUPPLY,
  type ChainKey,
  ERC20_ABI,
  ERC721_ABI,
  PROCESSOR_FACTORY_ABI,
  TAPE_CHAINS,
} from '../config/tapeout';
import type { MarketPrices } from './prices';
import { rpcClients } from './scanner';

export interface DeployedCpuRecord {
  chain: ChainKey;
  cpuIndex: number;
  address: Address;
  name: string;
  symbol: string;
  deployedAt?: number; // Unix seconds
}

interface MultichainActivityRecord {
  id: string;
  chain: ChainKey;
  kind: 'bem_transfer' | 'bem_mint' | 'circuit_mint' | 'rig_buy' | 'rig_mint';
  headline: string;
  subline: string;
  fromLabel: string;
  fromAddress?: Address;
  toAddress: Address;
  inspectTarget?: string;
  explorerUrl?: string;
  refLabel: string;
  ageLabel?: string;
  cpuAddress?: Address;
  rigTokenId?: number;
  deployedAt?: number; // Unix seconds for historical items
  eventTimestamp?: number; // Unix seconds for strict chronological sorting across chains
  blockNumber?: number;
  logIndex?: number;
  sortWeight: number;
}

interface BemSupplyStats {
  bnbSupply: number;
  xlayerSupply: number;
  maxSupply: number;
  minedPct: number;
}

export interface LiveRadarData {
  newestCpus: DeployedCpuRecord[];
  activities: MultichainActivityRecord[];
  circuitNfts: MultichainActivityRecord[];
  rigMoves: MultichainActivityRecord[];
  whaleMoves: MultichainActivityRecord[];
  bemSupply: BemSupplyStats;
  headBlocks: Record<ChainKey, number>;
  fetchedAt: number;
}

export const WHALE_MIN_BEM = 25;

const CHAIN_BLOCK_SECONDS: Record<ChainKey, number> = {
  bnb: 0.45,
  xlayer: 0.5,
  base: 2.0,
};

export function formatRelativeAge(seconds: number): string {
  if (seconds < 5) return 'just now';
  if (seconds < 60) return `${Math.round(seconds)}s ago`;
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return `${Math.floor(days / 30)}mo ago`;
}

const TRANSFER_EVENT = parseAbiItem(
  'event Transfer(address indexed from, address indexed to, uint256 value)'
);

const ERC721_TRANSFER_EVENT = parseAbiItem(
  'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)'
);

const ERC1155_TRANSFER_SINGLE = parseAbiItem(
  'event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value)'
);

const RIG_NFT_ABI = parseAbi([
  'function nextId() view returns (uint256)',
  'function ownerOf(uint256 tokenId) view returns (address)',
]);

const MULTICALL3_ADDRESS: Address =
  '0xcA11bde05977b3631167028862bE2a173976CA11';

const ZERO_ADDR = '0x0000000000000000000000000000000000000000';
const CPU_DEPLOY_TS_STORAGE_KEY = 'tapebank_cpu_deploy_ts_v2';
const RIG_MINT_TS_STORAGE_KEY = 'tapebank_rig_mint_ts_v1';

// Official BNB Chain NodeReal public RPC: supports full 50,000-block unpruned getLogs + archive state + CORS
export const BNB_DEEP_RPC_URL =
  'https://bsc-mainnet.nodereal.io/v1/64a9df0874fb4a93b9d0a3849de012d3';

const bnbDeepClient = createPublicClient({
  transport: fallback([
    http(BNB_DEEP_RPC_URL, { timeout: 9000 }),
    http('https://bsc-rpc.publicnode.com', { timeout: 9000 }),
  ]),
});

const bnbArchiveClient = createPublicClient({
  transport: fallback([
    http(BNB_DEEP_RPC_URL, { timeout: 9000 }),
    http('https://bsc-mainnet.public.blastapi.io', { timeout: 9000 }),
  ]),
});

const cpuDeployTsCache = new Map<string, number>();
const rigMintTsCache = new Map<number, number>();

function loadRigMintCache(): void {
  if (rigMintTsCache.size > 0 || typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(RIG_MINT_TS_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, number>;
    for (const [k, v] of Object.entries(parsed)) {
      const id = Number(k);
      if (Number.isInteger(id) && typeof v === 'number' && v > 1_600_000_000) {
        rigMintTsCache.set(id, v);
      }
    }
  } catch {
    // ignore storage errors
  }
}

function saveRigMintCache(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const obj: Record<string, number> = {};
    for (const [k, v] of rigMintTsCache.entries()) {
      obj[String(k)] = v;
    }
    localStorage.setItem(RIG_MINT_TS_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // ignore storage errors
  }
}

function loadCpuDeployCache(): void {
  if (cpuDeployTsCache.size > 0 || typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(CPU_DEPLOY_TS_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, number>;
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 1_600_000_000) {
        cpuDeployTsCache.set(k, v);
      }
    }
  } catch {
    // ignore storage errors
  }
}

function saveCpuDeployCache(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const obj: Record<string, number> = {};
    for (const [k, v] of cpuDeployTsCache.entries()) {
      obj[k] = v;
    }
    localStorage.setItem(CPU_DEPLOY_TS_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    // ignore storage errors
  }
}

export function getCpuCacheKey(chain: ChainKey, address: string): string {
  return `${chain}:${address.toLowerCase()}`;
}

export function formatDeployAge(deployedAtSec?: number): string | null {
  if (!deployedAtSec || deployedAtSec <= 0) return null;
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000) - deployedAtSec);
  if (diffSec < 60) return 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

/**
 * Strict chronological sort (newest first) for Circuit NFTs, Rigs, Latest txs, and CPUs.
 */
export function sortActivitiesChronological<
  T extends {
    eventTimestamp?: number;
    deployedAt?: number;
    blockNumber?: number;
    logIndex?: number;
    sortWeight?: number;
  },
>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    const tsA = a.eventTimestamp ?? a.deployedAt ?? 0;
    const tsB = b.eventTimestamp ?? b.deployedAt ?? 0;
    if (tsA !== tsB) return tsB - tsA;
    const blkDiff = (b.blockNumber ?? 0) - (a.blockNumber ?? 0);
    if (blkDiff !== 0) return blkDiff;
    const logDiff = (b.logIndex ?? 0) - (a.logIndex ?? 0);
    if (logDiff !== 0) return logDiff;
    return (b.sortWeight ?? 0) - (a.sortWeight ?? 0);
  });
}

export function sortCpusChronological(cpus: DeployedCpuRecord[]): DeployedCpuRecord[] {
  return [...cpus].sort((a, b) => {
    const tsA = a.deployedAt ?? 0;
    const tsB = b.deployedAt ?? 0;
    if (tsA !== tsB) return tsB - tsA;
    return b.cpuIndex - a.cpuIndex;
  });
}

async function resolveSingleCpuDeployTime(
  cpu: DeployedCpuRecord,
  knownHead: number
): Promise<number | null> {
  loadCpuDeployCache();
  const key = getCpuCacheKey(cpu.chain, cpu.address);
  const cached = cpuDeployTsCache.get(key);
  if (cached) return cached;

  const client = cpu.chain === 'bnb' ? bnbArchiveClient : rpcClients[cpu.chain];
  const secPerBlock = CHAIN_BLOCK_SECONDS[cpu.chain];

  try {
    const head =
      knownHead > 0 ? BigInt(knownHead) : await client.getBlockNumber();

    const hasCode = async (blk: bigint): Promise<boolean> => {
      const code = await client
        .getCode({ address: cpu.address, blockNumber: blk })
        .catch(() => null);
      return Boolean(code && code !== '0x');
    };

    const windowsSec = [
      900, // 15m
      7_200, // 2h
      43_200, // 12h
      259_200, // 3d
      1_209_600, // 14d
      5_184_000, // 60d
      20_736_000, // 240d
    ];
    const probes = windowsSec.map((w) => {
      const span = BigInt(Math.floor(w / secPerBlock));
      return head > span ? head - span : 0n;
    });
    const probeResults = await Promise.all(probes.map((p) => hasCode(p)));

    let lo = 0n;
    let hi = head;
    let bracketFound = false;
    for (let i = 0; i < probes.length; i++) {
      if (!probeResults[i]) {
        lo = probes[i];
        hi = i === 0 ? head : probes[i - 1];
        bracketFound = true;
        break;
      }
    }
    if (!bracketFound) {
      hi = probes[probes.length - 1];
      lo = 0n;
    }

    for (let step = 0; step < 6 && hi - lo > 4n; step++) {
      const mid = (lo + hi) >> 1n;
      if (await hasCode(mid)) {
        hi = mid;
      } else {
        lo = mid + 1n;
      }
    }

    const blk = await client.getBlock({ blockNumber: hi });
    const ts = Number(blk.timestamp);
    if (Number.isFinite(ts) && ts > 1_600_000_000) {
      cpuDeployTsCache.set(key, ts);
      saveCpuDeployCache();
      return ts;
    }
    return null;
  } catch {
    return null;
  }
}

export async function hydrateCpuDeployTimes(
  cpus: DeployedCpuRecord[],
  headBlocks: Record<ChainKey, number>,
  onBatch: (updates: Record<string, number>) => void
): Promise<void> {
  loadCpuDeployCache();
  const missing = cpus.filter(
    (c) => !c.deployedAt && !cpuDeployTsCache.has(getCpuCacheKey(c.chain, c.address))
  );

  const immediate: Record<string, number> = {};
  for (const c of cpus) {
    const key = getCpuCacheKey(c.chain, c.address);
    const cached = cpuDeployTsCache.get(key);
    if (cached && !c.deployedAt) {
      immediate[key] = cached;
    }
  }
  if (Object.keys(immediate).length > 0) {
    onBatch(immediate);
  }

  if (missing.length === 0) return;

  for (let i = 0; i < missing.length; i += 3) {
    const wave = missing.slice(i, i + 3);
    const results = await Promise.all(
      wave.map(async (cpu) => {
        const ts = await resolveSingleCpuDeployTime(cpu, headBlocks[cpu.chain] ?? 0);
        return ts ? ([getCpuCacheKey(cpu.chain, cpu.address), ts] as const) : null;
      })
    );
    const batch: Record<string, number> = {};
    for (const r of results) {
      if (r) batch[r[0]] = r[1];
    }
    if (Object.keys(batch).length > 0) {
      onBatch(batch);
    }
  }
}

export async function hydrateRigMintTimes(
  rigRecords: MultichainActivityRecord[],
  knownBnbHead: number,
  onBatch: (updates: Record<number, number>) => void
): Promise<void> {
  const rigAddr = TAPE_CHAINS.bnb.contracts.rigNft;
  if (!rigAddr) return;

  loadRigMintCache();

  const immediate: Record<number, number> = {};
  const missingIds: number[] = [];
  for (const r of rigRecords) {
    if (!r.rigTokenId || r.deployedAt || r.blockNumber) continue;
    const cached = rigMintTsCache.get(r.rigTokenId);
    if (cached) {
      immediate[r.rigTokenId] = cached;
    } else if (!missingIds.includes(r.rigTokenId)) {
      missingIds.push(r.rigTokenId);
    }
  }
  if (Object.keys(immediate).length > 0) {
    onBatch(immediate);
  }
  if (missingIds.length === 0) return;

  try {
    const head =
      knownBnbHead > 0
        ? BigInt(knownBnbHead)
        : await bnbArchiveClient.getBlockNumber();
    const nowSec = Math.floor(Date.now() / 1000);
    const secPerBlk = CHAIN_BLOCK_SECONDS.bnb;

    const memo = new Map<string, number>();
    const readNextIdAt = async (blk: bigint): Promise<number | null> => {
      const k = blk.toString();
      if (memo.has(k)) return memo.get(k)!;
      const val = await bnbArchiveClient
        .readContract({
          address: rigAddr,
          abi: RIG_NFT_ABI,
          functionName: 'nextId',
          blockNumber: blk,
        })
        .then(Number)
        .catch(() => null);
      if (val !== null) memo.set(k, val);
      return val;
    };

    const anchorOffsetsSec = [
      0, 3_600, 14_400, 43_200, 86_400, 172_800, 345_600, 604_800, 1_209_600,
      2_592_000,
    ];
    const anchorBlks = anchorOffsetsSec.map((s) => {
      const span = BigInt(Math.floor(s / secPerBlk));
      return head > span ? head - span : 0n;
    });
    const anchorVals = await Promise.all(anchorBlks.map((b) => readNextIdAt(b)));

    const anchors: Array<{ blk: bigint; nextId: number }> = [];
    for (let i = 0; i < anchorBlks.length; i++) {
      if (anchorVals[i] !== null) {
        anchors.push({ blk: anchorBlks[i], nextId: anchorVals[i]! });
      }
    }
    if (anchors.length < 2) return;

    for (let i = 0; i < missingIds.length; i += 4) {
      const wave = missingIds.slice(i, i + 4);
      const resolved = await Promise.all(
        wave.map(async (tokenId): Promise<[number, number] | null> => {
          let hi = anchors[0].blk;
          let lo = anchors[anchors.length - 1].blk;
          for (let a = 0; a < anchors.length; a++) {
            if (anchors[a].nextId <= tokenId) {
              lo = anchors[a].blk;
              hi = a > 0 ? anchors[a - 1].blk : head;
              break;
            }
            hi = anchors[a].blk;
          }

          for (let step = 0; step < 5 && hi - lo > 120n; step++) {
            const mid = (lo + hi) >> 1n;
            const nid = await readNextIdAt(mid);
            if (nid === null) break;
            if (nid > tokenId) hi = mid;
            else lo = mid + 1n;
          }

          const approxSecAgo = Math.max(0, Math.round(Number(head - hi) * secPerBlk));
          const ts = nowSec - approxSecAgo;
          rigMintTsCache.set(tokenId, ts);
          return [tokenId, ts];
        })
      );

      const batch: Record<number, number> = {};
      for (const item of resolved) {
        if (item) batch[item[0]] = item[1];
      }
      if (Object.keys(batch).length > 0) {
        saveRigMintCache();
        onBatch(batch);
      }
    }
  } catch {
    // ignore transient archive RPC failures
  }
}

async function fetchLatestCpusForChain(
  chain: ChainKey,
  limit: number
): Promise<DeployedCpuRecord[]> {
  const cfg = TAPE_CHAINS[chain];
  const client = rpcClients[chain];

  try {
    const countRaw = await client.readContract({
      address: cfg.contracts.processorFactory,
      abi: PROCESSOR_FACTORY_ABI,
      functionName: 'cpuCount',
    });
    const count = Number(countRaw);
    if (count === 0) return [];

    const start = Math.max(0, count - limit);
    const indices: number[] = [];
    for (let i = count - 1; i >= start; i--) {
      indices.push(i);
    }

    const rows = await Promise.all(
      indices.map(async (idx): Promise<DeployedCpuRecord | null> => {
        try {
          const addr = await client.readContract({
            address: cfg.contracts.processorFactory,
            abi: PROCESSOR_FACTORY_ABI,
            functionName: 'cpuAt',
            args: [BigInt(idx)],
          });
          const [name, symbol] = await Promise.all([
            client
              .readContract({
                address: addr,
                abi: ERC721_ABI,
                functionName: 'name',
              })
              .catch(() => `CPU #${idx}`),
            client
              .readContract({
                address: addr,
                abi: ERC721_ABI,
                functionName: 'symbol',
              })
              .catch(() => 'CPU'),
          ]);
          loadCpuDeployCache();
          const cachedTs = cpuDeployTsCache.get(getCpuCacheKey(chain, addr));
          return {
            chain,
            cpuIndex: idx,
            address: addr,
            name,
            symbol,
            deployedAt: cachedTs,
          };
        } catch {
          return null;
        }
      })
    );

    return rows.filter((r): r is DeployedCpuRecord => r !== null);
  } catch {
    return [];
  }
}

interface BemTransferScanResult {
  latest: MultichainActivityRecord[];
  whales: MultichainActivityRecord[];
  latestBlock: number;
}

function mapBemTransferLog(
  chain: ChainKey,
  log: {
    args: { from?: Address; to?: Address; value?: bigint };
    transactionHash?: `0x${string}` | null;
    blockNumber?: bigint | null;
    logIndex?: number | null;
  },
  idx: number,
  latestBlock: bigint,
  prices: MarketPrices,
  nowSec = Math.floor(Date.now() / 1000)
): MultichainActivityRecord {
  const cfg = TAPE_CHAINS[chain];
  const val = log.args.value ?? 0n;
  const from = (log.args.from ?? ZERO_ADDR) as Address;
  const to = (log.args.to ?? ZERO_ADDR) as Address;
  const amountBem = Number(formatUnits(val, BEM_DECIMALS));
  const amountUsd = amountBem * prices.bemUsd;
  const isMint = from.toLowerCase() === ZERO_ADDR;
  const txHash = log.transactionHash ?? '';
  const blk = log.blockNumber ?? latestBlock;
  const blocksAgo = latestBlock > blk ? Number(latestBlock - blk) : 0;
  const ageSec = blocksAgo * CHAIN_BLOCK_SECONDS[chain];
  return {
    id: `${chain}-bem-${txHash || idx}-${log.logIndex ?? idx}`,
    chain,
    kind: isMint ? 'bem_mint' : 'bem_transfer',
    headline: `${amountBem.toLocaleString('en-US', { maximumFractionDigits: 2 })} BEM`,
    subline:
      amountUsd > 0
        ? `$${amountUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
        : 'On-Chain Transfer',
    fromLabel: isMint ? 'PoD Miner' : '',
    fromAddress: isMint ? undefined : from,
    toAddress: to,
    explorerUrl: txHash ? `${cfg.explorerUrl}/tx/${txHash}` : undefined,
    refLabel: `#${blk.toString().slice(-5)}`,
    ageLabel: formatRelativeAge(ageSec),
    eventTimestamp: Math.round(nowSec - ageSec),
    blockNumber: Number(blk),
    logIndex: Number(log.logIndex ?? idx),
    sortWeight: amountBem,
  };
}

async function mapRigTransferLogs(
  logs: Array<{
    args: { from?: Address; to?: Address; tokenId?: bigint };
    transactionHash?: `0x${string}` | null;
    blockNumber?: bigint | null;
    logIndex?: number | null;
  }>,
  latestBlock: bigint,
  rigAddr: Address,
  prices: MarketPrices,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<MultichainActivityRecord[]> {
  const cfg = TAPE_CHAINS.bnb;

  // Deduplicate tx hashes and inspect BNB value once per tx (split evenly if multi-rig sweep)
  const uniqueHashes = Array.from(
    new Set(
      logs
        .filter((l) => (l.args.from ?? ZERO_ADDR).toLowerCase() !== ZERO_ADDR && l.transactionHash)
        .map((l) => l.transactionHash!)
    )
  );

  const txValMap = new Map<string, number>();
  await Promise.all(
    uniqueHashes.map(async (hash) => {
      // Use publicnode for high-concurrency tx lookups so NodeReal never hits burst 429s
      const tx = await rpcClients.bnb
        .getTransaction({ hash })
        .catch(() => null);
      if (tx && tx.value > 0n) {
        txValMap.set(hash, Number(formatEther(tx.value)));
      }
    })
  );

  const countPerTx = new Map<string, number>();
  for (const l of logs) {
    if (l.transactionHash && txValMap.has(l.transactionHash)) {
      countPerTx.set(l.transactionHash, (countPerTx.get(l.transactionHash) ?? 0) + 1);
    }
  }

  return logs.map((log, idx): MultichainActivityRecord => {
    const from = (log.args.from ?? ZERO_ADDR) as Address;
    const to = (log.args.to ?? ZERO_ADDR) as Address;
    const tokenId = Number(log.args.tokenId ?? 0n);
    const txHash = log.transactionHash ?? '';
    const blk = log.blockNumber ?? latestBlock;
    const blocksAgo = latestBlock > blk ? Number(latestBlock - blk) : 0;
    const ageSec = blocksAgo * CHAIN_BLOCK_SECONDS.bnb;
    const isMint = from.toLowerCase() === ZERO_ADDR;

    const totalTxBnb = txHash ? (txValMap.get(txHash) ?? 0) : 0;
    const unitBnb =
      totalTxBnb > 0 ? totalTxBnb / Math.max(1, countPerTx.get(txHash) ?? 1) : 0;
    const valueUsd = unitBnb * prices.bnbUsd;
    const isBuy = unitBnb > 0;

    return {
      id: `bnb-rig-${txHash || idx}-${tokenId}`,
      chain: 'bnb',
      kind: isBuy ? 'rig_buy' : 'rig_mint',
      headline: `Rig #${tokenId.toLocaleString('en-US')}`,
      subline: isBuy
        ? `${unitBnb.toFixed(4)} BNB${valueUsd > 0 ? ` · $${valueUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ''}`
        : isMint
          ? 'Mining Rig Minted'
          : 'Mining Rig Transfer',
      fromLabel: isMint ? 'TapeOut Rig' : '',
      fromAddress: isMint ? undefined : from,
      toAddress: to,
      explorerUrl: txHash
        ? `${cfg.explorerUrl}/tx/${txHash}`
        : `${cfg.explorerUrl}/nft/${rigAddr}/${tokenId}`,
      refLabel: `#${blk.toString().slice(-5)}`,
      ageLabel: formatRelativeAge(ageSec),
      eventTimestamp: Math.round(nowSec - ageSec),
      rigTokenId: tokenId,
      blockNumber: Number(blk),
      logIndex: Number(log.logIndex ?? idx),
      sortWeight: tokenId,
    };
  });
}

async function fetchBemTransfersForChain(
  chain: ChainKey,
  blockSpan: bigint,
  maxChunkSpan: bigint,
  prices: MarketPrices,
  maxLatest: number,
  maxWhales: number
): Promise<BemTransferScanResult> {
  const cfg = TAPE_CHAINS[chain];
  const bemAddr = cfg.contracts.bemToken;
  if (!bemAddr) return { latest: [], whales: [], latestBlock: 0 };

  // Use publicnode for fast recent logs (zero 429s), and 1 gentle NodeReal call for deeper BNB whale history
  const client = rpcClients[chain];

  try {
    const latestBlock = await client.getBlockNumber();
    const startBlock = latestBlock > blockSpan ? latestBlock - blockSpan : 0n;

    const ranges: Array<{ from: bigint; to: bigint }> = [];
    for (let to = latestBlock; to > startBlock; ) {
      const from = to - maxChunkSpan > startBlock ? to - maxChunkSpan : startBlock;
      ranges.push({ from, to });
      if (from === 0n || from <= startBlock) break;
      to = from - 1n;
    }

    const logBatches = await Promise.all(
      ranges.map((r) =>
        client
          .getLogs({
            address: bemAddr,
            event: TRANSFER_EVENT,
            fromBlock: r.from,
            toBlock: r.to,
          })
          .catch(() => [])
      )
    );

    let deepBnbLogs: typeof logBatches[number] = [];
    if (chain === 'bnb') {
      const deepFrom = latestBlock > 49_999n ? latestBlock - 49_999n : 0n;
      const deepTo = startBlock > 0n ? startBlock - 1n : latestBlock;
      if (deepTo > deepFrom) {
        deepBnbLogs = await bnbDeepClient
          .getLogs({
            address: bemAddr,
            event: TRANSFER_EVENT,
            fromBlock: deepFrom,
            toBlock: deepTo,
          })
          .catch(() => []);
      }
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const parsed: MultichainActivityRecord[] = [...logBatches.flat(), ...deepBnbLogs]
      .map((log, i) => mapBemTransferLog(chain, log, i, latestBlock, prices, nowSec))
      .filter((t) => t.sortWeight >= 0.01);

    const latest = [...parsed]
      .sort((a, b) => {
        const blkDiff = (b.blockNumber ?? 0) - (a.blockNumber ?? 0);
        if (blkDiff !== 0) return blkDiff;
        return (b.logIndex ?? 0) - (a.logIndex ?? 0);
      })
      .slice(0, maxLatest);

    const whales = sortActivitiesChronological(
      parsed.filter((t) => t.sortWeight >= WHALE_MIN_BEM)
    ).slice(0, maxWhales);

    return { latest, whales, latestBlock: Number(latestBlock) };
  } catch {
    return { latest: [], whales: [], latestBlock: 0 };
  }
}

async function fetchActiveCircuitMints(
  chain: ChainKey,
  cpuIndices: number[]
): Promise<MultichainActivityRecord[]> {
  const cfg = TAPE_CHAINS[chain];
  const client = rpcClients[chain];

  const results = await Promise.all(
    cpuIndices.map(async (idx): Promise<MultichainActivityRecord | null> => {
      try {
        const cpuAddr = await client.readContract({
          address: cfg.contracts.processorFactory,
          abi: PROCESSOR_FACTORY_ABI,
          functionName: 'cpuAt',
          args: [BigInt(idx)],
        });
        const [name, owner] = await Promise.all([
          client
            .readContract({
              address: cpuAddr,
              abi: ERC721_ABI,
              functionName: 'name',
            })
            .catch(() => `CPU #${idx}`),
          client
            .readContract({
              address: cpuAddr,
              abi: ERC721_ABI,
              functionName: 'ownerOf',
              args: [1n],
            })
            .catch(() => null),
        ]);
        if (!owner) return null;

        loadCpuDeployCache();
        const cachedTs = cpuDeployTsCache.get(getCpuCacheKey(chain, cpuAddr));
        const tapeUri = `${chain === 'bnb' ? '' : `${chain}:`}1.${idx}.tape`;
        return {
          id: `${chain}-circuit-${idx}-1`,
          chain,
          kind: 'circuit_mint',
          headline: `${name} #1`,
          subline: `CPU #${idx} · Circuit NFT`,
          fromLabel: 'TapeOut Factory',
          toAddress: owner,
          inspectTarget: tapeUri,
          explorerUrl: `${cfg.explorerUrl}/address/${cpuAddr}`,
          refLabel: `CPU #${idx}`,
          cpuAddress: cpuAddr,
          deployedAt: cachedTs,
          eventTimestamp: cachedTs,
          ageLabel: formatDeployAge(cachedTs) ?? undefined,
          sortWeight: idx,
        };
      } catch {
        return null;
      }
    })
  );

  return results.filter((r): r is MultichainActivityRecord => r !== null);
}

/**
 * Fetches live 24-hour Mining Rig buys, transfers, and mints on BNB Smart Chain via NodeReal
 * (4 parallel 49,999-block chunks = ~25 hours of unpruned real Rig history!), sorted strictly newest-first.
 */
async function fetchRigEventsForBnb(
  prices: MarketPrices,
  maxRows = 24
): Promise<MultichainActivityRecord[]> {
  const cfg = TAPE_CHAINS.bnb;
  const rigAddr = cfg.contracts.rigNft;
  if (!rigAddr) return [];

  try {
    const [latestBlock, nextIdRaw] = await Promise.all([
      rpcClients.bnb.getBlockNumber(),
      rpcClients.bnb
        .readContract({
          address: rigAddr,
          abi: RIG_NFT_ABI,
          functionName: 'nextId',
        })
        .catch(() => 0n),
    ]);

    // 1 fast recent publicnode call (~1.25h) + 2 gentle sequential NodeReal 49,999-block calls (~12.5h) = zero 429s!
    const recentFrom = latestBlock > 9_999n ? latestBlock - 9_999n : 0n;
    const recentPubLogs = await rpcClients.bnb
      .getLogs({
        address: rigAddr,
        event: ERC721_TRANSFER_EVENT,
        fromBlock: recentFrom,
        toBlock: latestBlock,
      })
      .catch(() => []);

    const deepChunk = 49_999n;
    const deepTo1 = recentFrom > 0n ? recentFrom - 1n : latestBlock;
    const deepFrom1 = deepTo1 > deepChunk ? deepTo1 - deepChunk + 1n : 0n;
    const deepLogs1 =
      deepTo1 > deepFrom1
        ? await bnbDeepClient
            .getLogs({
              address: rigAddr,
              event: ERC721_TRANSFER_EVENT,
              fromBlock: deepFrom1,
              toBlock: deepTo1,
            })
            .catch(() => [])
        : [];

    let deepLogs2: typeof deepLogs1 = [];
    if (recentPubLogs.length + deepLogs1.length < maxRows && deepFrom1 > 0n) {
      const deepTo2 = deepFrom1 - 1n;
      const deepFrom2 = deepTo2 > deepChunk ? deepTo2 - deepChunk + 1n : 0n;
      deepLogs2 = await bnbDeepClient
        .getLogs({
          address: rigAddr,
          event: ERC721_TRANSFER_EVENT,
          fromBlock: deepFrom2,
          toBlock: deepTo2,
        })
        .catch(() => []);
    }

    const dedupMap = new Map<string, (typeof recentPubLogs)[number]>();
    for (const l of [...recentPubLogs, ...deepLogs1, ...deepLogs2]) {
      dedupMap.set(`${l.transactionHash}-${l.logIndex}`, l);
    }

    const recentLogs = Array.from(dedupMap.values())
      .sort((a, b) => {
        const blkDiff = Number((b.blockNumber ?? 0n) - (a.blockNumber ?? 0n));
        if (blkDiff !== 0) return blkDiff;
        return Number((b.logIndex ?? 0) - (a.logIndex ?? 0));
      })
      .slice(0, maxRows);

    const liveRigRecords = await mapRigTransferLogs(
      recentLogs,
      latestBlock,
      rigAddr,
      prices
    );

    // Fill any remaining slots up to maxRows with newest minted Rigs
    const remaining = Math.max(0, maxRows - liveRigRecords.length);
    const seenIds = new Set(liveRigRecords.map((r) => r.sortWeight));
    const latestTokenId = Math.max(0, Number(nextIdRaw) - 1);
    const recentMintRecords: MultichainActivityRecord[] = [];

    if (remaining > 0 && latestTokenId > 0) {
      const idsToFetch: number[] = [];
      for (
        let id = latestTokenId;
        id >= 1 && idsToFetch.length < remaining + 6;
        id--
      ) {
        if (!seenIds.has(id)) idsToFetch.push(id);
      }

      const owners = await rpcClients.bnb
        .multicall({
          multicallAddress: MULTICALL3_ADDRESS,
          contracts: idsToFetch.map((id) => ({
            address: rigAddr,
            abi: RIG_NFT_ABI,
            functionName: 'ownerOf' as const,
            args: [BigInt(id)] as const,
          })),
          allowFailure: true,
        })
        .catch(() => []);

      loadRigMintCache();
      for (let i = 0; i < idsToFetch.length && recentMintRecords.length < remaining; i++) {
        const res = owners[i];
        if (!res || res.status !== 'success' || !res.result) continue;
        const tokenId = idsToFetch[i];
        const owner = res.result as Address;
        const cachedTs = rigMintTsCache.get(tokenId);
        recentMintRecords.push({
          id: `bnb-rig-mint-${tokenId}`,
          chain: 'bnb',
          kind: 'rig_mint',
          headline: `Rig #${tokenId.toLocaleString('en-US')}`,
          subline: 'TapeOut Mining Rig NFT',
          fromLabel: 'TapeOut Rig',
          toAddress: owner,
          explorerUrl: `${cfg.explorerUrl}/nft/${rigAddr}/${tokenId}`,
          refLabel: `Rig #${tokenId}`,
          rigTokenId: tokenId,
          deployedAt: cachedTs,
          eventTimestamp: cachedTs,
          ageLabel: formatDeployAge(cachedTs) ?? undefined,
          sortWeight: tokenId,
        });
      }
    }

    return sortActivitiesChronological([
      ...liveRigRecords,
      ...recentMintRecords,
    ]).slice(0, maxRows);
  } catch {
    return [];
  }
}

export async function fetchLiveRadar(prices: MarketPrices): Promise<LiveRadarData> {
  const [
    bnbCpus,
    xlCpus,
    baseCpus,
    bnbBemScan,
    xlBemScan,
    rigMoves,
    bnbSupplyRaw,
    xlSupplyRaw,
  ] = await Promise.all([
    fetchLatestCpusForChain('bnb', 8),
    fetchLatestCpusForChain('xlayer', 8),
    fetchLatestCpusForChain('base', 5),
    // Fast 9,999-block publicnode live scan (~1.25h) + 1 gentle NodeReal whale scan (~6.25h)
    fetchBemTransfersForChain('bnb', 9_999n, 9_999n, prices, 24, 24),
    fetchBemTransfersForChain('xlayer', 990n, 99n, prices, 10, 10),
    fetchRigEventsForBnb(prices, 24),
    rpcClients.bnb
      .readContract({
        address: TAPE_CHAINS.bnb.contracts.bemToken!,
        abi: ERC20_ABI,
        functionName: 'totalSupply',
      })
      .catch(() => 0n),
    rpcClients.xlayer
      .readContract({
        address: TAPE_CHAINS.xlayer.contracts.bemToken!,
        abi: ERC20_ABI,
        functionName: 'totalSupply',
      })
      .catch(() => 0n),
  ]);

  const bnbIndices = bnbCpus.map((c) => c.cpuIndex);
  const xlIndices = xlCpus.map((c) => c.cpuIndex);
  const baseIndices = Array.from(
    new Set([...baseCpus.map((c) => c.cpuIndex), 7, 6, 5, 4, 3, 2, 1, 0])
  );

  const [bnbCircuits, xlCircuits, baseCircuits, baseHeadRaw] = await Promise.all([
    fetchActiveCircuitMints('bnb', bnbIndices),
    fetchActiveCircuitMints('xlayer', xlIndices),
    fetchActiveCircuitMints('base', baseIndices),
    rpcClients.base.getBlockNumber().catch(() => 0n),
  ]);

  // Recent Base Transistors transfers (last ~5.5h)
  let baseLatestTransfers: MultichainActivityRecord[] = [];
  if (baseHeadRaw > 0n && TAPE_CHAINS.base.contracts.transistors) {
    const fromBlk = baseHeadRaw > 9_999n ? baseHeadRaw - 9_999n : 0n;
    const baseLogs = await rpcClients.base
      .getLogs({
        address: TAPE_CHAINS.base.contracts.transistors,
        event: ERC1155_TRANSFER_SINGLE,
        fromBlock: fromBlk,
        toBlock: baseHeadRaw,
      })
      .catch(() => []);
    const nowSec = Math.floor(Date.now() / 1000);
    baseLatestTransfers = baseLogs
      .map((log, i) => {
        const from = (log.args.from ?? ZERO_ADDR) as Address;
        const to = (log.args.to ?? ZERO_ADDR) as Address;
        const tokenId = Number(log.args.id ?? 0n);
        const qty = Number(log.args.value ?? 0n);
        const isMint = from.toLowerCase() === ZERO_ADDR;
        const txHash = log.transactionHash ?? '';
        const blk = log.blockNumber ?? baseHeadRaw;
        const blocksAgo = baseHeadRaw > blk ? Number(baseHeadRaw - blk) : 0;
        const ageSec = blocksAgo * CHAIN_BLOCK_SECONDS.base;
        const partName =
          tokenId === 0 ? 'NAND' : tokenId === 1 ? 'LATCH' : `PART #${tokenId}`;
        return {
          id: `base-tr-${txHash || i}-${log.logIndex ?? i}`,
          chain: 'base' as const,
          kind: isMint ? ('bem_mint' as const) : ('bem_transfer' as const),
          headline: `${qty.toLocaleString('en-US')} ${partName}`,
          subline: isMint ? 'Transistor Mint' : 'Transistor Transfer',
          fromLabel: isMint ? 'Transistors' : '',
          fromAddress: isMint ? undefined : from,
          toAddress: to,
          explorerUrl: txHash
            ? `${TAPE_CHAINS.base.explorerUrl}/tx/${txHash}`
            : undefined,
          refLabel: `#${blk.toString().slice(-5)}`,
          ageLabel: formatRelativeAge(ageSec),
          eventTimestamp: Math.round(nowSec - ageSec),
          blockNumber: Number(blk),
          logIndex: Number(log.logIndex ?? i),
          sortWeight: qty,
        };
      })
      .sort((a, b) => (b.blockNumber ?? 0) - (a.blockNumber ?? 0))
      .slice(0, 10);
  }

  // Latest feed: strictly chronological newest-first across all 3 chains (up to 40 so single-chain 20-view is always full)
  const activities = sortActivitiesChronological([
    ...bnbBemScan.latest,
    ...xlBemScan.latest,
    ...baseLatestTransfers,
  ]).slice(0, 40);

  // Circuit NFT tab: strictly chronological newest-first across all 3 chains!
  const circuitNfts = sortActivitiesChronological([
    ...bnbCircuits.slice(0, 8),
    ...xlCircuits.slice(0, 8),
    ...baseCircuits.slice(0, 8),
  ]).slice(0, 24);

  // Whale Moves: strictly chronological newest-first (25+ BEM) across BNB & X Layer
  const whaleMoves = sortActivitiesChronological([
    ...bnbBemScan.whales,
    ...xlBemScan.whales,
  ]).slice(0, 40);

  // Newest Deployed CPUs: chronological newest-first across all 3 chains (up to 20+)
  const newestCpus = sortCpusChronological([
    ...bnbCpus.slice(0, 8),
    ...xlCpus.slice(0, 8),
    ...baseCpus.slice(0, 5),
  ]);

  const bnbSupply = Number(formatUnits(bnbSupplyRaw, BEM_DECIMALS));
  const xlayerSupply = Number(formatUnits(xlSupplyRaw, BEM_DECIMALS));

  return {
    newestCpus,
    activities,
    circuitNfts,
    rigMoves,
    whaleMoves,
    bemSupply: {
      bnbSupply,
      xlayerSupply,
      maxSupply: BEM_MAX_SUPPLY,
      minedPct: Math.min(100, (bnbSupply / BEM_MAX_SUPPLY) * 100),
    },
    headBlocks: {
      bnb: bnbBemScan.latestBlock,
      xlayer: xlBemScan.latestBlock,
      base: Number(baseHeadRaw),
    },
    fetchedAt: Date.now(),
  };
}

/**
 * Synchronized BNB live tick: uses ONE single BNB headBlock for BOTH $BEM & Rig logs
 * so load-balanced RPC replicas can NEVER skip a single Rig buy or transfer block!
 */
async function fetchIncrementalBnbUnified(
  prevHead: number,
  prices: MarketPrices
): Promise<{
  headBlock: bigint;
  bemRecords: MultichainActivityRecord[];
  rigRecords: MultichainActivityRecord[];
  cpuCount: number | null;
}> {
  const cfg = TAPE_CHAINS.bnb;
  const bemAddr = cfg.contracts.bemToken!;
  const rigAddr = cfg.contracts.rigNft!;
  const client = rpcClients.bnb;

  const [rawLatest, cpuCountRaw] = await Promise.all([
    client.getBlockNumber(),
    client
      .readContract({
        address: cfg.contracts.processorFactory,
        abi: PROCESSOR_FACTORY_ABI,
        functionName: 'cpuCount',
      })
      .catch(() => null),
  ]);

  const prevBig = prevHead > 0 ? BigInt(prevHead) : 0n;
  const latestBlock = rawLatest >= prevBig ? rawLatest : prevBig;

  let bemRecords: MultichainActivityRecord[] = [];
  let rigRecords: MultichainActivityRecord[] = [];

  if (prevBig > 0n && latestBlock > prevBig) {
    const rawFrom = prevBig + 1n;
    const minFrom = latestBlock > 240n ? latestBlock - 240n : 0n;
    const fromBlock = rawFrom < minFrom ? minFrom : rawFrom;

    const [bemLogs, rigLogs] = await Promise.all([
      client
        .getLogs({
          address: bemAddr,
          event: TRANSFER_EVENT,
          fromBlock,
          toBlock: latestBlock,
        })
        .catch(() => []),
      client
        .getLogs({
          address: rigAddr,
          event: ERC721_TRANSFER_EVENT,
          fromBlock,
          toBlock: latestBlock,
        })
        .catch(() => []),
    ]);

    const nowSec = Math.floor(Date.now() / 1000);
    bemRecords = bemLogs
      .map((log, i) => mapBemTransferLog('bnb', log, i, latestBlock, prices, nowSec))
      .filter((t) => t.sortWeight >= 0.01);

    if (rigLogs.length > 0) {
      rigRecords = await mapRigTransferLogs(
        rigLogs,
        latestBlock,
        rigAddr,
        prices,
        nowSec
      );
    }
  }

  return {
    headBlock: latestBlock,
    bemRecords,
    rigRecords,
    cpuCount: cpuCountRaw !== null ? Number(cpuCountRaw) : null,
  };
}

async function fetchIncrementalXLayer(
  prevHead: number,
  prices: MarketPrices
): Promise<{
  headBlock: bigint;
  records: MultichainActivityRecord[];
  cpuCount: number | null;
}> {
  const cfg = TAPE_CHAINS.xlayer;
  const bemAddr = cfg.contracts.bemToken!;
  const client = rpcClients.xlayer;

  const [rawLatest, cpuCountRaw] = await Promise.all([
    client.getBlockNumber(),
    client
      .readContract({
        address: cfg.contracts.processorFactory,
        abi: PROCESSOR_FACTORY_ABI,
        functionName: 'cpuCount',
      })
      .catch(() => null),
  ]);

  const prevBig = prevHead > 0 ? BigInt(prevHead) : 0n;
  const latestBlock = rawLatest >= prevBig ? rawLatest : prevBig;

  let records: MultichainActivityRecord[] = [];
  if (prevBig > 0n && latestBlock > prevBig) {
    const rawFrom = prevBig + 1n;
    const minFrom = latestBlock > 99n ? latestBlock - 99n : 0n;
    const fromBlock = rawFrom < minFrom ? minFrom : rawFrom;

    const logs = await client
      .getLogs({
        address: bemAddr,
        event: TRANSFER_EVENT,
        fromBlock,
        toBlock: latestBlock,
      })
      .catch(() => []);

    const nowSec = Math.floor(Date.now() / 1000);
    records = logs
      .map((log, i) => mapBemTransferLog('xlayer', log, i, latestBlock, prices, nowSec))
      .filter((t) => t.sortWeight >= 0.01);
  }

  return {
    headBlock: latestBlock,
    records,
    cpuCount: cpuCountRaw !== null ? Number(cpuCountRaw) : null,
  };
}

async function fetchIncrementalBaseTick(prevHead: number): Promise<{
  headBlock: bigint;
  cpuCount: number | null;
  records: MultichainActivityRecord[];
}> {
  const cfg = TAPE_CHAINS.base;
  const client = rpcClients.base;

  const [rawLatest, cpuCountRaw] = await Promise.all([
    client.getBlockNumber(),
    client
      .readContract({
        address: cfg.contracts.processorFactory,
        abi: PROCESSOR_FACTORY_ABI,
        functionName: 'cpuCount',
      })
      .catch(() => null),
  ]);

  const prevBig = prevHead > 0 ? BigInt(prevHead) : 0n;
  const latestBlock = rawLatest >= prevBig ? rawLatest : prevBig;
  let records: MultichainActivityRecord[] = [];

  if (prevBig > 0n && latestBlock > prevBig && cfg.contracts.transistors) {
    const rawFrom = prevBig + 1n;
    const minFrom = latestBlock > 60n ? latestBlock - 60n : 0n;
    const fromBlock = rawFrom < minFrom ? minFrom : rawFrom;

    const logs = await client
      .getLogs({
        address: cfg.contracts.transistors,
        event: ERC1155_TRANSFER_SINGLE,
        fromBlock,
        toBlock: latestBlock,
      })
      .catch(() => []);

    const nowSec = Math.floor(Date.now() / 1000);
    records = logs.map((log, i) => {
      const from = (log.args.from ?? ZERO_ADDR) as Address;
      const to = (log.args.to ?? ZERO_ADDR) as Address;
      const tokenId = Number(log.args.id ?? 0n);
      const qty = Number(log.args.value ?? 0n);
      const isMint = from.toLowerCase() === ZERO_ADDR;
      const txHash = log.transactionHash ?? '';
      const blk = log.blockNumber ?? latestBlock;
      const blocksAgo = latestBlock > blk ? Number(latestBlock - blk) : 0;
      const ageSec = blocksAgo * CHAIN_BLOCK_SECONDS.base;
      const partName =
        tokenId === 0 ? 'NAND' : tokenId === 1 ? 'LATCH' : `PART #${tokenId}`;
      return {
        id: `base-tr-${txHash || i}-${log.logIndex ?? i}`,
        chain: 'base' as const,
        kind: isMint ? ('bem_mint' as const) : ('bem_transfer' as const),
        headline: `${qty.toLocaleString('en-US')} ${partName}`,
        subline: isMint ? 'Transistor Mint' : 'Transistor Transfer',
        fromLabel: isMint ? 'Transistors' : '',
        fromAddress: isMint ? undefined : from,
        toAddress: to,
        explorerUrl: txHash ? `${cfg.explorerUrl}/tx/${txHash}` : undefined,
        refLabel: `#${blk.toString().slice(-5)}`,
        ageLabel: formatRelativeAge(ageSec),
        eventTimestamp: Math.round(nowSec - ageSec),
        blockNumber: Number(blk),
        logIndex: Number(log.logIndex ?? i),
        sortWeight: qty,
      };
    });
  }

  return {
    headBlock: latestBlock,
    cpuCount: cpuCountRaw !== null ? Number(cpuCountRaw) : null,
    records,
  };
}

export async function fetchFastMultichainTick(
  prev: LiveRadarData,
  prices: MarketPrices,
  includeSecondaryChains = true
): Promise<{
  radar: LiveRadarData;
  headBlocks: Partial<Record<ChainKey, bigint>>;
  cpuCounts: Partial<Record<ChainKey, number>>;
}> {
  const [bnbSettled, xlSettled, baseSettled] = await Promise.allSettled([
    fetchIncrementalBnbUnified(prev.headBlocks.bnb, prices),
    includeSecondaryChains
      ? fetchIncrementalXLayer(prev.headBlocks.xlayer, prices)
      : Promise.resolve(null),
    includeSecondaryChains
      ? fetchIncrementalBaseTick(prev.headBlocks.base)
      : Promise.resolve(null),
  ]);

  const bnbRes = bnbSettled.status === 'fulfilled' ? bnbSettled.value : null;
  const xlRes = xlSettled.status === 'fulfilled' ? xlSettled.value : null;
  const baseRes = baseSettled.status === 'fulfilled' ? baseSettled.value : null;

  const liveCpuCounts: Partial<Record<ChainKey, number>> = {};
  if (bnbRes?.cpuCount !== null && bnbRes?.cpuCount !== undefined) {
    liveCpuCounts.bnb = bnbRes.cpuCount;
  }
  if (xlRes?.cpuCount !== null && xlRes?.cpuCount !== undefined) {
    liveCpuCounts.xlayer = xlRes.cpuCount;
  }
  if (baseRes?.cpuCount !== null && baseRes?.cpuCount !== undefined) {
    liveCpuCounts.base = baseRes.cpuCount;
  }

  // Detect newly deployed CPUs on ANY of the 3 chains and immediately refresh BOTH CPUs AND Circuit NFTs!
  const chainsToRefreshCpus: ChainKey[] = [];
  for (const chain of ['bnb', 'xlayer', 'base'] as const) {
    const liveCount = liveCpuCounts[chain];
    if (liveCount === undefined || liveCount <= 0) continue;
    const prevChainCpus = prev.newestCpus.filter((c) => c.chain === chain);
    const maxKnownIndex = prevChainCpus.reduce(
      (max, c) => (c.cpuIndex > max ? c.cpuIndex : max),
      -1
    );
    if (liveCount - 1 > maxKnownIndex || prevChainCpus.length === 0) {
      chainsToRefreshCpus.push(chain);
    }
  }

  let nextNewestCpus = prev.newestCpus;
  let incomingCircuitNfts: MultichainActivityRecord[] = [];
  if (chainsToRefreshCpus.length > 0) {
    const refreshedMap = new Map<ChainKey, DeployedCpuRecord[]>();
    const newCircuitLists: MultichainActivityRecord[][] = [];

    await Promise.all(
      chainsToRefreshCpus.map(async (ch) => {
        const fresh = await fetchLatestCpusForChain(ch, ch === 'base' ? 5 : 8);
        if (fresh.length > 0) {
          const prevAddrs = new Set(
            prev.newestCpus
              .filter((c) => c.chain === ch)
              .map((c) => c.address.toLowerCase())
          );
          const nowSec = Math.floor(Date.now() / 1000);
          const withFreshTs = fresh.map((cpu) => {
            if (cpu.deployedAt) return cpu;
            if (prevAddrs.size > 0 && !prevAddrs.has(cpu.address.toLowerCase())) {
              const key = getCpuCacheKey(cpu.chain, cpu.address);
              cpuDeployTsCache.set(key, nowSec);
              saveCpuDeployCache();
              return { ...cpu, deployedAt: nowSec };
            }
            return cpu;
          });
          refreshedMap.set(ch, withFreshTs);

          // Also fetch Circuit NFT #1 for the brand-new CPUs immediately!
          const freshCkts = await fetchActiveCircuitMints(
            ch,
            withFreshTs.map((c) => c.cpuIndex)
          );
          newCircuitLists.push(freshCkts);
        }
      })
    );

    if (refreshedMap.size > 0) {
      nextNewestCpus = sortCpusChronological([
        ...(refreshedMap.get('bnb') ?? prev.newestCpus.filter((c) => c.chain === 'bnb')),
        ...(refreshedMap.get('xlayer') ?? prev.newestCpus.filter((c) => c.chain === 'xlayer')),
        ...(refreshedMap.get('base') ?? prev.newestCpus.filter((c) => c.chain === 'base')),
      ]);
    }
    incomingCircuitNfts = newCircuitLists.flat();
  }

  const nextHeads: Record<ChainKey, number> = {
    bnb: bnbRes ? Number(bnbRes.headBlock) : prev.headBlocks.bnb,
    xlayer: xlRes ? Number(xlRes.headBlock) : prev.headBlocks.xlayer,
    base: baseRes ? Number(baseRes.headBlock) : prev.headBlocks.base,
  };

  const nowSec = Math.floor(Date.now() / 1000);
  const refreshAge = (r: MultichainActivityRecord): MultichainActivityRecord => {
    if (r.deployedAt) {
      return {
        ...r,
        eventTimestamp: r.eventTimestamp ?? r.deployedAt,
        ageLabel: formatDeployAge(r.deployedAt) ?? r.ageLabel,
      };
    }
    if (r.blockNumber) {
      const head = nextHeads[r.chain];
      if (head) {
        const ageSec = Math.max(0, head - r.blockNumber) * CHAIN_BLOCK_SECONDS[r.chain];
        return {
          ...r,
          eventTimestamp: Math.round(nowSec - ageSec),
          ageLabel: formatRelativeAge(ageSec),
        };
      }
    }
    if (r.eventTimestamp) {
      return {
        ...r,
        ageLabel: formatRelativeAge(Math.max(0, nowSec - r.eventTimestamp)),
      };
    }
    return r;
  };

  const dedupeAndSort = (
    incoming: MultichainActivityRecord[],
    existing: MultichainActivityRecord[],
    limit: number
  ) => {
    const seen = new Set<string>();
    const combined = [...incoming, ...existing.map(refreshAge)].filter((r) => {
      if (seen.has(r.id)) return false;
      seen.add(r.id);
      return true;
    });
    return sortActivitiesChronological(combined).slice(0, limit);
  };

  const incomingLatest = [
    ...(bnbRes?.bemRecords ?? []),
    ...(xlRes?.records ?? []),
    ...(baseRes?.records ?? []),
  ];
  const mergedActivities = dedupeAndSort(incomingLatest, prev.activities, 40);

  const mergedCircuits = dedupeAndSort(incomingCircuitNfts, prev.circuitNfts, 24);

  const mergedRigs = dedupeAndSort(bnbRes?.rigRecords ?? [], prev.rigMoves, 24);

  const incomingWhales = [
    ...(bnbRes?.bemRecords ?? []),
    ...(xlRes?.records ?? []),
  ].filter((r) => r.sortWeight >= WHALE_MIN_BEM);

  const mergedWhales = dedupeAndSort(incomingWhales, prev.whaleMoves, 40);

  const headBlocksOut: Partial<Record<ChainKey, bigint>> = {};
  if (bnbRes) headBlocksOut.bnb = bnbRes.headBlock;
  if (xlRes) headBlocksOut.xlayer = xlRes.headBlock;
  if (baseRes) headBlocksOut.base = baseRes.headBlock;

  return {
    headBlocks: headBlocksOut,
    cpuCounts: liveCpuCounts,
    radar: {
      ...prev,
      newestCpus: nextNewestCpus,
      activities: mergedActivities,
      circuitNfts: mergedCircuits,
      rigMoves: mergedRigs,
      whaleMoves: mergedWhales,
      headBlocks: nextHeads,
      fetchedAt: Date.now(),
    },
  };
}
