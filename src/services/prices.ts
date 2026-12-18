import {
  type Address,
  createPublicClient,
  fallback,
  formatUnits,
  http,
  parseAbi,
  parseAbiItem,
} from 'viem';
import { BNB_DEEP_RPC_URL } from './radar';
import { rpcClients } from './scanner';

export interface MarketPrices {
  bemUsd: number;
  bemChange5m: number | null;
  bemChange1h: number | null;
  bemChange6h: number | null;
  bemChange24h: number | null;
  bemLiquidityUsd: number | null;
  bemVolume24hUsd: number | null;
  bemFdvUsd: number | null;
  bemBuys24h: number | null;
  bemSells24h: number | null;
  bemPairUrl: string;
  bnbUsd: number;
  ethUsd: number;
  okbUsd: number;
  updatedAt: number;
  source: string;
}

export type BemChartRange = '1h' | '6h' | '24h' | '7d' | '1m' | '1y';

export interface BemPricePoint {
  ts: number; // Unix ms
  price: number;
}

export interface BemSwapTrade {
  id: string;
  side: 'buy' | 'sell';
  bemAmount: number;
  usdtAmount: number;
  execPrice: number;
  timestampMs: number;
  blockNumber: number;
  txHash: `0x${string}`;
  explorerUrl: string;
}

export interface BemInstantTickResult {
  headBlock: bigint;
  livePrice: number | null;
  newSwaps: BemSwapTrade[];
}

// Primary PancakeSwap v3 USDT/BEM pool on BNB Smart Chain (token0=USDT 18d, token1=BEM 8d)
export const PANCAKE_V3_BEM_USDT_POOL: Address =
  '0x3098D7A051045000d68eC0360753A40C8cABEa31';

// Exact verified BNB mainnet genesis block of PancakeSwap v3 BEM/USDT pool (Aug 25, 2026)
const BEM_POOL_GENESIS_BLOCK = 117_970_200n;
const BEM_POOL_GENESIS_MS = 1_787_647_600_000;

export const BEM_DEXSCREENER_URL =
  'https://dexscreener.com/bsc/0x3098d7a051045000d68ec0360753a40c8cabea31';

export const BEM_PANCAKESWAP_URL =
  'https://pancakeswap.finance/swap?chain=bsc&outputCurrency=0x5ce033b2bfca3af30b3e8c8457deaf776a8b695a';

const V3_SLOT0_ABI = parseAbi([
  'function slot0() view returns (uint160 sqrtPriceX96, int24 tick, uint16 observationIndex, uint16 observationCardinality, uint16 observationCardinalityNext, uint32 feeProtocol, bool unlocked)',
]);

const V3_SWAP_EVENT = parseAbiItem(
  'event Swap(address indexed sender, address indexed recipient, int256 amount0, int256 amount1, uint160 sqrtPriceX96, uint128 liquidity, int24 tick, uint128 protocolFeesToken0, uint128 protocolFeesToken1)'
);

const bnbArchiveClient = createPublicClient({
  transport: fallback([
    http(BNB_DEEP_RPC_URL, { timeout: 9000 }),
    http('https://bsc-mainnet.public.blastapi.io', { timeout: 9000 }),
  ]),
});

let cachedPrices: MarketPrices | null = null;
const CACHE_TTL_MS = 15_000;

const chartCache = new Map<
  BemChartRange,
  { fetchedAt: number; points: BemPricePoint[] }
>();
const CHART_TTL_MS = 120_000;

interface DexScreenerPair {
  url?: string;
  priceUsd?: string;
  priceChange?: { m5?: number; h1?: number; h6?: number; h24?: number };
  txns?: { h24?: { buys?: number; sells?: number } };
  liquidity?: { usd?: number };
  volume?: { h24?: number };
  fdv?: number;
}

interface DexScreenerResponse {
  pairs?: DexScreenerPair[] | null;
}

function sqrtPriceX96ToBemUsd(sqrtPriceX96: bigint): number | null {
  if (!sqrtPriceX96 || sqrtPriceX96 <= 0n) return null;
  // token0 = USDT (18 dec), token1 = BEM (8 dec)
  // USDT per BEM = 2^192 / (sqrtPriceX96^2 * 10^(18-8))
  const num = (1n << 192n) * 1_000_000n;
  const den = sqrtPriceX96 * sqrtPriceX96 * 10_000_000_000n;
  if (den <= 0n) return null;
  const price = Number(num / den) / 1_000_000;
  return Number.isFinite(price) && price > 0 && price < 10_000 ? price : null;
}

async function fetchLiveOnChainBemUsd(): Promise<number | null> {
  try {
    const slot0 = await rpcClients.bnb.readContract({
      address: PANCAKE_V3_BEM_USDT_POOL,
      abi: V3_SLOT0_ABI,
      functionName: 'slot0',
    });
    return sqrtPriceX96ToBemUsd(slot0[0]);
  } catch {
    return null;
  }
}

function parseSwapLog(
  log: {
    args: { amount0?: bigint; amount1?: bigint; sqrtPriceX96?: bigint };
    blockNumber?: bigint | null;
    logIndex?: number | null;
    transactionHash?: `0x${string}` | null;
  },
  idx: number,
  head: bigint,
  nowMs: number
): BemSwapTrade | null {
  const a0 = log.args.amount0 ?? 0n;
  const a1 = log.args.amount1 ?? 0n;
  const bemAmount = Math.abs(Number(formatUnits(a1, 8)));
  const usdtAmount = Math.abs(Number(formatUnits(a0, 18)));
  if (bemAmount < 0.005 || usdtAmount < 0.05) return null;

  const isBuy = a1 < 0n; // pool transfers BEM out -> trader bought BEM
  const execPrice =
    sqrtPriceX96ToBemUsd(log.args.sqrtPriceX96 ?? 0n) ??
    (bemAmount > 0 ? usdtAmount / bemAmount : 0);
  const blk = log.blockNumber ?? head;
  const ageMs = Math.max(0, Number(head > blk ? head - blk : 0n)) * 450;
  const txHash = (log.transactionHash ?? '0x') as `0x${string}`;

  return {
    id: `${txHash}-${log.logIndex ?? idx}`,
    side: isBuy ? 'buy' : 'sell',
    bemAmount,
    usdtAmount,
    execPrice,
    timestampMs: nowMs - ageMs,
    blockNumber: Number(blk),
    txHash,
    explorerUrl: `https://bscscan.com/tx/${txHash}`,
  };
}

/**
 * Fetches initial recent BUY & SELL swaps from the PancakeSwap v3 BEM/USDT pool
 * on BNB Smart Chain via fast publicnode RPC (zero rate-limit).
 */
export async function fetchBemRecentSwaps(
  limit = 12
): Promise<{ swaps: BemSwapTrade[]; headBlock: bigint }> {
  try {
    const head = await rpcClients.bnb.getBlockNumber();
    const fromBlock = head > 9_000n ? head - 9_000n : 0n; // ~67 min window
    const logs = await rpcClients.bnb.getLogs({
      address: PANCAKE_V3_BEM_USDT_POOL,
      event: V3_SWAP_EVENT,
      fromBlock,
      toBlock: head,
    });

    const nowMs = Date.now();
    const swaps = logs
      .map((log, idx) => parseSwapLog(log, idx, head, nowMs))
      .filter((t): t is BemSwapTrade => t !== null)
      .sort((a, b) => b.blockNumber - a.blockNumber)
      .slice(0, limit);

    return { swaps, headBlock: head };
  } catch {
    return { swaps: [], headBlock: 0n };
  }
}

/**
 * Ultra-fast incremental BNB head tick (1s cadence) for near-0s delay swaps & live pool price.
 */
export async function fetchBemInstantStreamTick(
  prevHead: bigint
): Promise<BemInstantTickResult> {
  const [head, livePrice] = await Promise.all([
    rpcClients.bnb.getBlockNumber(),
    fetchLiveOnChainBemUsd(),
  ]);

  const effectiveHead = head >= prevHead ? head : prevHead;
  let newSwaps: BemSwapTrade[] = [];

  if (prevHead > 0n && effectiveHead > prevHead) {
    const rawFrom = prevHead + 1n;
    const minFrom = effectiveHead > 180n ? effectiveHead - 180n : 0n;
    const fromBlock = rawFrom < minFrom ? minFrom : rawFrom;
    const logs = await rpcClients.bnb
      .getLogs({
        address: PANCAKE_V3_BEM_USDT_POOL,
        event: V3_SWAP_EVENT,
        fromBlock,
        toBlock: effectiveHead,
      })
      .catch(() => []);
    const nowMs = Date.now();
    newSwaps = logs
      .map((log, idx) => parseSwapLog(log, idx, effectiveHead, nowMs))
      .filter((t): t is BemSwapTrade => t !== null)
      .sort((a, b) => b.blockNumber - a.blockNumber);
  }

  return { headBlock: effectiveHead, livePrice, newSwaps };
}

/**
 * Builds a real on-chain $BEM/USDT price curve across 1H, 6H, 24H, 7D, 1M (30D), or 1Y (365D / Full Pool History).
 * - 1H uses exact trade-by-trade PancakeSwap v3 Swap events on publicnode (instant!)
 * - 6H / 24H / 7D / 1M / 1Y read historical slot0() pool states gently in waves of 3 (zero 429s)
 */
export async function fetchBemOnChainChart(
  range: BemChartRange,
  force = false
): Promise<BemPricePoint[]> {
  const cached = chartCache.get(range);
  const ttl = range === '1h' ? 20_000 : range === '1m' || range === '1y' ? 300_000 : CHART_TTL_MS;
  if (!force && cached && Date.now() - cached.fetchedAt < ttl) {
    return cached.points;
  }

  const nowMs = Date.now();

  if (range === '1h') {
    const [head, livePrice] = await Promise.all([
      rpcClients.bnb.getBlockNumber(),
      fetchLiveOnChainBemUsd(),
    ]);
    const fromBlock = head > 8_000n ? head - 8_000n : 0n; // ~60 min
    const logs = await rpcClients.bnb
      .getLogs({
        address: PANCAKE_V3_BEM_USDT_POOL,
        event: V3_SWAP_EVENT,
        fromBlock,
        toBlock: head,
      })
      .catch(() => []);

    const pts: BemPricePoint[] = [];
    for (const log of logs) {
      const p = sqrtPriceX96ToBemUsd(log.args.sqrtPriceX96 ?? 0n);
      if (!p) continue;
      const blk = log.blockNumber ?? head;
      const ageMs = Math.max(0, Number(head > blk ? head - blk : 0n)) * 450;
      pts.push({ ts: nowMs - ageMs, price: p });
    }
    pts.sort((a, b) => a.ts - b.ts);

    if (pts.length > 0 && nowMs - pts[0].ts < 52 * 60_000) {
      pts.unshift({ ts: nowMs - 60 * 60_000, price: pts[0].price });
    }
    if (livePrice) {
      pts.push({ ts: nowMs, price: livePrice });
    }
    if (pts.length >= 2) {
      chartCache.set('1h', { fetchedAt: Date.now(), points: pts });
      return pts;
    }
  }

  const head = await rpcClients.bnb.getBlockNumber();
  const secPerBlock = 0.45;
  const requestedSec =
    range === '1h'
      ? 3_600
      : range === '6h'
        ? 6 * 3_600
        : range === '24h'
          ? 86_400
          : range === '7d'
            ? 7 * 86_400
            : range === '1m'
              ? 30 * 86_400
              : 365 * 86_400;

  const requestedSpan = BigInt(Math.round(requestedSec / secPerBlock));
  const rawStartBlk = head > requestedSpan ? head - requestedSpan : 1n;
  // Clamp to verified pool genesis block so 1Y always renders clean full pool history without empty reverts
  const clampedStartBlk =
    rawStartBlk < BEM_POOL_GENESIS_BLOCK ? BEM_POOL_GENESIS_BLOCK : rawStartBlk;
  const effectiveBlocks = head > clampedStartBlk ? head - clampedStartBlk : 1n;

  const startMs =
    clampedStartBlk === BEM_POOL_GENESIS_BLOCK
      ? BEM_POOL_GENESIS_MS
      : nowMs - requestedSec * 1000;
  const effectiveDurationMs = Math.max(60_000, nowMs - startMs);

  const sampleCount =
    range === '1y' ? 24 : range === '1m' ? 22 : range === '7d' ? 20 : 18;

  const jobs = Array.from({ length: sampleCount }, (_, idx) => {
    const frac = sampleCount > 1 ? idx / (sampleCount - 1) : 1;
    const blkOffset = BigInt(Math.round(Number(effectiveBlocks) * frac));
    const blk = clampedStartBlk + blkOffset;
    const ts = Math.round(startMs + effectiveDurationMs * frac);
    return { blk, ts, isLatest: idx === sampleCount - 1 };
  });

  // Gentle waves of 3 calls with 90ms spacing to avoid free archive 429 bursts
  const points: BemPricePoint[] = [];
  for (let i = 0; i < jobs.length; i += 3) {
    const wave = jobs.slice(i, i + 3);
    const res = await Promise.all(
      wave.map(async (j) => {
        try {
          const client = j.isLatest ? rpcClients.bnb : bnbArchiveClient;
          const slot0 = await client.readContract({
            address: PANCAKE_V3_BEM_USDT_POOL,
            abi: V3_SLOT0_ABI,
            functionName: 'slot0',
            ...(j.isLatest ? {} : { blockNumber: j.blk }),
          });
          const price = sqrtPriceX96ToBemUsd(slot0[0]);
          return price ? { ts: j.ts, price } : null;
        } catch {
          return null;
        }
      })
    );
    for (const p of res) {
      if (p) points.push(p);
    }
    if (i + 3 < jobs.length) {
      await new Promise((r) => setTimeout(r, 90));
    }
  }

  points.sort((a, b) => a.ts - b.ts);
  if (points.length >= 2) {
    chartCache.set(range, { fetchedAt: Date.now(), points });
  }
  return points;
}

async function fetchBestDexPair(
  tokenAddress: string
): Promise<DexScreenerPair | null> {
  try {
    const res = await fetch(
      `https://api.dexscreener.com/latest/dex/tokens/${tokenAddress}`,
      {
        cache: 'no-store',
        signal: AbortSignal.timeout(7000),
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as DexScreenerResponse;
    if (!data.pairs || data.pairs.length === 0) return null;
    const sorted = [...data.pairs].sort(
      (a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0)
    );
    return sorted[0] ?? null;
  } catch {
    return null;
  }
}

export async function fetchFastBemTick(
  prev: MarketPrices,
  includeDexStats = false
): Promise<MarketPrices> {
  const [onChainBem, dexPair] = await Promise.all([
    fetchLiveOnChainBemUsd(),
    includeDexStats
      ? fetchBestDexPair('0x5ce033b2bfca3af30b3e8c8457deaf776a8b695a')
      : Promise.resolve(null),
  ]);

  const dexUsd = Number(dexPair?.priceUsd ?? 0) || 0;
  const nextBemUsd = onChainBem ?? (dexUsd > 0 ? dexUsd : prev.bemUsd);

  const next: MarketPrices = {
    ...prev,
    bemUsd: nextBemUsd,
    bemChange5m: dexPair?.priceChange?.m5 ?? prev.bemChange5m,
    bemChange1h: dexPair?.priceChange?.h1 ?? prev.bemChange1h,
    bemChange6h: dexPair?.priceChange?.h6 ?? prev.bemChange6h,
    bemChange24h: dexPair?.priceChange?.h24 ?? prev.bemChange24h,
    bemLiquidityUsd: dexPair?.liquidity?.usd ?? prev.bemLiquidityUsd,
    bemVolume24hUsd: dexPair?.volume?.h24 ?? prev.bemVolume24hUsd,
    bemFdvUsd: dexPair?.fdv ?? prev.bemFdvUsd,
    bemBuys24h: dexPair?.txns?.h24?.buys ?? prev.bemBuys24h,
    bemSells24h: dexPair?.txns?.h24?.sells ?? prev.bemSells24h,
    bemPairUrl: dexPair?.url || prev.bemPairUrl || BEM_DEXSCREENER_URL,
    updatedAt: Date.now(),
    source: onChainBem ? 'PancakeSwap v3 Live RPC' : prev.source,
  };

  cachedPrices = next;
  return next;
}

export async function fetchMarketPrices(force = false): Promise<MarketPrices> {
  if (!force && cachedPrices && Date.now() - cachedPrices.updatedAt < CACHE_TTL_MS) {
    return cachedPrices;
  }

  const [onChainBem, bemPair, bnbPair, ethPair, okbPair] = await Promise.all([
    fetchLiveOnChainBemUsd(),
    fetchBestDexPair('0x5ce033b2bfca3af30b3e8c8457deaf776a8b695a'),
    fetchBestDexPair('0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c'),
    fetchBestDexPair('0x4200000000000000000000000000000000000006'),
    fetchBestDexPair('0x75231f58b43240c9718dd58b4967c5114342a86c'),
  ]);

  const dexBemUsd = Number(bemPair?.priceUsd ?? 0) || 0;
  const bemUsd = onChainBem ?? dexBemUsd;

  const prices: MarketPrices = {
    bemUsd,
    bemChange5m: bemPair?.priceChange?.m5 ?? cachedPrices?.bemChange5m ?? null,
    bemChange1h: bemPair?.priceChange?.h1 ?? cachedPrices?.bemChange1h ?? null,
    bemChange6h: bemPair?.priceChange?.h6 ?? cachedPrices?.bemChange6h ?? null,
    bemChange24h: bemPair?.priceChange?.h24 ?? cachedPrices?.bemChange24h ?? null,
    bemLiquidityUsd: bemPair?.liquidity?.usd ?? cachedPrices?.bemLiquidityUsd ?? null,
    bemVolume24hUsd: bemPair?.volume?.h24 ?? cachedPrices?.bemVolume24hUsd ?? null,
    bemFdvUsd: bemPair?.fdv ?? cachedPrices?.bemFdvUsd ?? null,
    bemBuys24h: bemPair?.txns?.h24?.buys ?? cachedPrices?.bemBuys24h ?? null,
    bemSells24h: bemPair?.txns?.h24?.sells ?? cachedPrices?.bemSells24h ?? null,
    bemPairUrl: bemPair?.url || cachedPrices?.bemPairUrl || BEM_DEXSCREENER_URL,
    bnbUsd: Number(bnbPair?.priceUsd ?? 0) || cachedPrices?.bnbUsd || 600,
    ethUsd: Number(ethPair?.priceUsd ?? 0) || cachedPrices?.ethUsd || 3000,
    okbUsd: Number(okbPair?.priceUsd ?? 0) || cachedPrices?.okbUsd || 50,
    updatedAt: Date.now(),
    source: onChainBem
      ? 'PancakeSwap v3 Live RPC'
      : bemPair
        ? 'DexScreener Live'
        : 'RPC Only (Price Unavailable)',
  };

  cachedPrices = prices;
  return prices;
}
