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
import { BEM_DECIMALS, ERC20_ABI, TAPE_CHAINS } from '../config/tapeout';
import type { MarketPrices } from './prices';
import { BNB_DEEP_RPC_URL } from './radar';
import { rpcClients } from './scanner';

export interface RigSaleRecord {
  id: string;
  tokenId: number;
  priceBnb: number;
  priceUsd: number;
  seller: Address;
  buyer: Address;
  txHash: `0x${string}`;
  blockNumber: number;
  logIndex: number;
  eventTimestamp: number; // Unix seconds for real-time ticking ages
  ageLabel: string;
  explorerUrl: string;
}

export interface RigMarketSnapshot {
  totalMintedRigs: number;
  newRigs24h: number;
  emittedBem24h: number;
  emittedUsd24h: number;
  saleCount: number;
  floorSaleBnb: number | null;
  avgSaleBnb: number | null;
  highSaleBnb: number | null;
  volumeBnb: number;
  recentSales: RigSaleRecord[];
  fetchedAt: number;
}

export interface WalletRigSummary {
  address: Address;
  rigCount: number;
  explorerNftUrl: string;
}

const RIG_ABI = parseAbi([
  'function nextId() view returns (uint256)',
  'function balanceOf(address owner) view returns (uint256)',
]);

const ERC721_TRANSFER = parseAbiItem(
  'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)'
);

const ZERO_ADDR = '0x0000000000000000000000000000000000000000';

const bnbDeepClient = createPublicClient({
  transport: fallback([
    http(BNB_DEEP_RPC_URL, { timeout: 9000 }),
    http('https://bsc-mainnet.public.blastapi.io', { timeout: 9000 }),
  ]),
});

let cachedSnapshot: RigMarketSnapshot | null = null;
const CACHE_TTL_MS = 60_000;

function formatAgeSec(sec: number): string {
  if (sec < 60) return `${Math.max(1, Math.round(sec))}s ago`;
  const m = Math.floor(sec / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return `${h}h ago`;
}

export async function fetchRigMarketSnapshot(
  prices: MarketPrices,
  force = false
): Promise<RigMarketSnapshot> {
  if (!force && cachedSnapshot && Date.now() - cachedSnapshot.fetchedAt < CACHE_TTL_MS) {
    return cachedSnapshot;
  }

  const cfg = TAPE_CHAINS.bnb;
  const rigAddr = cfg.contracts.rigNft!;
  const bemAddr = cfg.contracts.bemToken!;
  const client = bnbDeepClient;

  const [latestBlock, nextIdNowRaw, bemNowRaw] = await Promise.all([
    client.getBlockNumber(),
    client.readContract({ address: rigAddr, abi: RIG_ABI, functionName: 'nextId' }).catch(() => 0n),
    client.readContract({ address: bemAddr, abi: ERC20_ABI, functionName: 'totalSupply' }).catch(() => 0n),
  ]);

  // 24h archive delta via NodeReal/BlastAPI (~192,000 BSC blocks at 0.45s/block)
  const blk24h = latestBlock > 192_000n ? latestBlock - 192_000n : 0n;
  const [nextId24hRaw, bem24hRaw] = await Promise.all([
    client
      .readContract({ address: rigAddr, abi: RIG_ABI, functionName: 'nextId', blockNumber: blk24h })
      .catch(() => nextIdNowRaw),
    client
      .readContract({ address: bemAddr, abi: ERC20_ABI, functionName: 'totalSupply', blockNumber: blk24h })
      .catch(() => bemNowRaw),
  ]);

  // Scan 24h window sequentially in 2-chunk pairs so NodeReal never hits burst 429s
  const chunk = 49_999n;
  const ranges: Array<{ from: bigint; to: bigint }> = [];
  for (let i = 0; i < 4; i++) {
    const to = latestBlock - BigInt(i) * chunk;
    if (to <= 0n) break;
    const from = to > chunk ? to - chunk + 1n : 0n;
    ranges.push({ from, to });
  }

  const logBatches = [];
  for (let i = 0; i < ranges.length; i += 2) {
    const wave = await Promise.all(
      ranges.slice(i, i + 2).map((r) =>
        client
          .getLogs({
            address: rigAddr,
            event: ERC721_TRANSFER,
            fromBlock: r.from,
            toBlock: r.to,
          })
          .catch(() => [])
      )
    );
    logBatches.push(...wave);
  }

  const nonMintLogs = logBatches
    .flat()
    .filter((l) => (l.args.from ?? ZERO_ADDR).toLowerCase() !== ZERO_ADDR && Boolean(l.transactionHash))
    .sort((a, b) => {
      const blkDiff = Number((b.blockNumber ?? 0n) - (a.blockNumber ?? 0n));
      if (blkDiff !== 0) return blkDiff;
      return Number((b.logIndex ?? 0) - (a.logIndex ?? 0));
    })
    .slice(0, 60);

  // Use publicnode for parallel tx lookups so NodeReal never hits burst 429s
  const txValueCache = new Map<string, number>();
  const uniqueHashes = Array.from(
    new Set(nonMintLogs.map((l) => l.transactionHash!).filter(Boolean))
  );

  await Promise.all(
    uniqueHashes.map(async (hash) => {
      const tx = await rpcClients.bnb.getTransaction({ hash }).catch(() => null);
      if (tx && tx.value > 0n) {
        txValueCache.set(hash, Number(formatEther(tx.value)));
      }
    })
  );

  // If a single tx sweeps N rigs in one batch, split tx value evenly per rig for accurate unit price
  const countPerTx = new Map<string, number>();
  for (const l of nonMintLogs) {
    const h = l.transactionHash!;
    if (txValueCache.has(h)) {
      countPerTx.set(h, (countPerTx.get(h) ?? 0) + 1);
    }
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const recentSales: RigSaleRecord[] = [];
  for (const log of nonMintLogs) {
    const hash = log.transactionHash!;
    const totalBnb = txValueCache.get(hash);
    if (!totalBnb || totalBnb <= 0) continue;
    const unitBnb = totalBnb / Math.max(1, countPerTx.get(hash) ?? 1);
    const tokenId = Number(log.args.tokenId ?? 0n);
    const blk = log.blockNumber ?? latestBlock;
    const ageSec = Number(latestBlock > blk ? latestBlock - blk : 0n) * 0.45;
    recentSales.push({
      id: `${hash}-${log.logIndex ?? 0}-${tokenId}`,
      tokenId,
      priceBnb: unitBnb,
      priceUsd: unitBnb * prices.bnbUsd,
      seller: (log.args.from ?? ZERO_ADDR) as Address,
      buyer: (log.args.to ?? ZERO_ADDR) as Address,
      txHash: hash,
      blockNumber: Number(blk),
      logIndex: Number(log.logIndex ?? 0),
      eventTimestamp: Math.round(nowSec - ageSec),
      ageLabel: formatAgeSec(ageSec),
      explorerUrl: `${cfg.explorerUrl}/tx/${hash}`,
    });
  }

  const unitPrices = recentSales.map((s) => s.priceBnb);
  const floorSaleBnb = unitPrices.length > 0 ? Math.min(...unitPrices) : null;
  const highSaleBnb = unitPrices.length > 0 ? Math.max(...unitPrices) : null;
  const volumeBnb = unitPrices.reduce((acc, v) => acc + v, 0);
  const avgSaleBnb = unitPrices.length > 0 ? volumeBnb / unitPrices.length : null;

  const emittedBem24h =
    bemNowRaw > bem24hRaw
      ? Number(formatUnits(bemNowRaw - bem24hRaw, BEM_DECIMALS))
      : 0;

  const snapshot: RigMarketSnapshot = {
    totalMintedRigs: Math.max(0, Number(nextIdNowRaw) - 1),
    newRigs24h: nextIdNowRaw > nextId24hRaw ? Number(nextIdNowRaw - nextId24hRaw) : 0,
    emittedBem24h,
    emittedUsd24h: emittedBem24h * prices.bemUsd,
    saleCount: recentSales.length,
    floorSaleBnb,
    avgSaleBnb,
    highSaleBnb,
    volumeBnb,
    recentSales,
    fetchedAt: Date.now(),
  };

  cachedSnapshot = snapshot;
  return snapshot;
}

export async function fetchWalletRigHoldings(
  address: Address
): Promise<WalletRigSummary> {
  const cfg = TAPE_CHAINS.bnb;
  const rigAddr = cfg.contracts.rigNft!;
  const bal = await rpcClients.bnb.readContract({
    address: rigAddr,
    abi: RIG_ABI,
    functionName: 'balanceOf',
    args: [address],
  });
  return {
    address,
    rigCount: Number(bal),
    explorerNftUrl: `${cfg.explorerUrl}/token/${rigAddr}?a=${address}`,
  };
}
