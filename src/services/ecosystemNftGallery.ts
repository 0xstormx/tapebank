import { type Address, parseAbi, parseAbiItem } from 'viem';
import type { ChainKey } from '../config/tapeout';
import type { MarketPrices } from './prices';
import { type EcosystemNftHolding, rpcClients } from './scanner';

const MULTICALL3_ADDRESS: Address =
  '0xcA11bde05977b3631167028862bE2a173976CA11';

export const TCT1_CONTRACT: Address =
  '0x0e91460D6823C711643e650A9a4C0cc21DE41614';

const ERC721_META_ABI = parseAbi([
  'function totalSupply() view returns (uint256)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)',
  'function tokenURI(uint256 tokenId) view returns (string)',
]);

const TRANSFER_721_EVENT = parseAbiItem(
  'event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)'
);

export interface ResolvedVisualNft {
  id: string;
  chain: ChainKey;
  contract: Address;
  collectionName: string;
  symbol: string;
  tokenId: number;
  title: string;
  verified: boolean;
  imageUrl: string | null;
  marketplaceUrl: string;
  collectionUrl: string;
}

export interface EcosystemMarketBundle {
  floorPrice: number | null;
  floorCurrency: string;
  floorUsd: number | null;
  bestOffer: number | null;
  bestOfferCurrency: string;
  bestOfferUsd: number | null;
  tct1LastSaleOkb: number | null;
  fetchedAt: number;
}

function okxChainSlug(chain: ChainKey): string {
  if (chain === 'bnb') return 'bsc';
  if (chain === 'xlayer') return 'xlayer';
  return 'base';
}

function okxAssetUrl(
  chain: ChainKey,
  contract: Address,
  tokenId: number
): string {
  return `https://web3.okx.com/nft/asset/${okxChainSlug(chain)}/${contract.toLowerCase()}/${tokenId}`;
}

export function getChainNativePriceUsd(
  chain: ChainKey,
  prices: MarketPrices | null
): number {
  if (!prices) return 0;
  if (chain === 'bnb') return prices.bnbUsd;
  if (chain === 'xlayer') return prices.okbUsd;
  return prices.ethUsd;
}

function sanitizeImageUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('https://')) return trimmed;
  if (trimmed.startsWith('ipfs://')) {
    return `https://ipfs.io/ipfs/${trimmed.slice(7).replace(/^ipfs\//, '')}`;
  }
  if (trimmed.startsWith('ar://')) {
    return `https://arweave.net/${trimmed.slice(5)}`;
  }
  if (
    /^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);(base64|utf8|charset=utf-8),/i.test(
      trimmed
    )
  ) {
    return trimmed;
  }
  return null;
}

const imageCache = new Map<string, string | null>();

async function fetchImageFromTokenUri(uri: string): Promise<string | null> {
  if (imageCache.has(uri)) return imageCache.get(uri) ?? null;

  try {
    let json: Record<string, unknown> | null = null;
    if (uri.startsWith('data:application/json;base64,')) {
      const b64 = uri.slice('data:application/json;base64,'.length);
      json = JSON.parse(atob(b64)) as Record<string, unknown>;
    } else if (uri.startsWith('data:application/json,')) {
      json = JSON.parse(
        decodeURIComponent(uri.slice('data:application/json,'.length))
      ) as Record<string, unknown>;
    } else {
      const fetchUrl = uri.startsWith('ipfs://')
        ? `https://ipfs.io/ipfs/${uri.slice(7).replace(/^ipfs\//, '')}`
        : uri;
      if (!fetchUrl.startsWith('https://')) return null;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 7500);
      try {
        const res = await fetch(fetchUrl, { signal: ctrl.signal });
        if (!res.ok) return null;
        json = (await res.json()) as Record<string, unknown>;
      } finally {
        clearTimeout(timer);
      }
    }

    const imageUrl =
      json && typeof json === 'object'
        ? sanitizeImageUrl(json.image ?? json.image_url)
        : null;
    imageCache.set(uri, imageUrl);
    return imageUrl;
  } catch {
    return null;
  }
}

const ownedPartnerCache = new Map<
  string,
  { cachedAt: number; items: ResolvedVisualNft[] }
>();
const PARTNER_CACHE_TTL_MS = 180_000;

async function findOwnedErc721Ids(
  chain: ChainKey,
  contract: Address,
  owner: Address,
  expectedBalance: number
): Promise<number[]> {
  const client = rpcClients[chain];
  const target = Math.min(expectedBalance, 24);
  if (target <= 0) return [];

  try {
    const enumCalls = Array.from({ length: target }, (_, i) => ({
      address: contract,
      abi: ERC721_META_ABI,
      functionName: 'tokenOfOwnerByIndex' as const,
      args: [owner, BigInt(i)] as const,
    }));
    const enumRes = await client.multicall({
      multicallAddress: MULTICALL3_ADDRESS,
      contracts: enumCalls,
      allowFailure: true,
    });
    const enumIds = enumRes
      .filter((r) => r.status === 'success')
      .map((r) => Number(r.result));
    if (enumIds.length > 0) {
      return enumIds.sort((a, b) => a - b);
    }
  } catch {
    // Fall through to Multicall3 ownerOf scan
  }

  const totalSupplyRaw = await client
    .readContract({
      address: contract,
      abi: ERC721_META_ABI,
      functionName: 'totalSupply',
    })
    .catch(() => 0n);
  const maxScan = Math.min(Math.max(Number(totalSupplyRaw), 0), 12_000);
  if (maxScan <= 0) return [];

  const ownerLower = owner.toLowerCase();
  const found: number[] = [];
  const batchSize = 500;

  for (
    let start = 1;
    start <= maxScan && found.length < target;
    start += batchSize * 4
  ) {
    const waves: Array<Promise<number[]>> = [];
    for (let w = 0; w < 4 && start + w * batchSize <= maxScan; w++) {
      const s = start + w * batchSize;
      const e = Math.min(maxScan, s + batchSize - 1);
      const contracts = [];
      for (let id = s; id <= e; id++) {
        contracts.push({
          address: contract,
          abi: ERC721_META_ABI,
          functionName: 'ownerOf' as const,
          args: [BigInt(id)] as const,
        });
      }
      waves.push(
        client
          .multicall({
            multicallAddress: MULTICALL3_ADDRESS,
            contracts,
            allowFailure: true,
          })
          .then((res) =>
            res
              .map((r, i) =>
                r.status === 'success' &&
                String(r.result).toLowerCase() === ownerLower
                  ? s + i
                  : null
              )
              .filter((v): v is number => v !== null)
          )
          .catch(() => [])
      );
    }
    const waveHits = (await Promise.all(waves)).flat();
    for (const id of waveHits) {
      if (found.length < target) found.push(id);
    }
  }

  return found.sort((a, b) => a - b);
}

export async function resolvePartnerVisualNfts(
  holding: EcosystemNftHolding,
  owner: Address
): Promise<ResolvedVisualNft[]> {
  if (holding.standard !== 'ERC-721' || holding.balance <= 0) return [];
  const cacheKey = `${holding.chain}:${holding.contract.toLowerCase()}:${owner.toLowerCase()}:${holding.balance}`;
  const cached = ownedPartnerCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < PARTNER_CACHE_TTL_MS) {
    return cached.items;
  }

  const client = rpcClients[holding.chain];
  const ids = await findOwnedErc721Ids(
    holding.chain,
    holding.contract,
    owner,
    holding.balance
  );
  if (ids.length === 0) return [];

  const uriRes = await client
    .multicall({
      multicallAddress: MULTICALL3_ADDRESS,
      contracts: ids.map((id) => ({
        address: holding.contract,
        abi: ERC721_META_ABI,
        functionName: 'tokenURI' as const,
        args: [BigInt(id)] as const,
      })),
      allowFailure: true,
    })
    .catch(() => ids.map(() => ({ status: 'failure' as const, result: '' })));

  const items = await Promise.all(
    ids.map(async (tokenId, idx): Promise<ResolvedVisualNft> => {
      const uriEntry = uriRes[idx];
      const uri =
        uriEntry &&
        uriEntry.status === 'success' &&
        typeof uriEntry.result === 'string'
          ? uriEntry.result
          : '';
      const imageUrl = uri ? await fetchImageFromTokenUri(uri) : null;
      return {
        id: `eco-${holding.chain}-${holding.contract}-${tokenId}`,
        chain: holding.chain,
        contract: holding.contract,
        collectionName: holding.name,
        symbol: holding.symbol,
        tokenId,
        title: `#${tokenId}`,
        verified: !holding.isCustom,
        imageUrl,
        marketplaceUrl: okxAssetUrl(holding.chain, holding.contract, tokenId),
        collectionUrl: holding.collectionUrl,
      };
    })
  );

  ownedPartnerCache.set(cacheKey, { cachedAt: Date.now(), items });
  return items;
}

async function probeRecentTct1SaleOkb(): Promise<number | null> {
  try {
    const client = rpcClients.xlayer;
    const head = await client.getBlockNumber();
    const batches = await Promise.all(
      Array.from({ length: 10 }, (_, i) => {
        const toBlock = head - BigInt(i) * 100n;
        const fromBlock = toBlock > 99n ? toBlock - 99n : 0n;
        return client
          .getLogs({
            address: TCT1_CONTRACT,
            event: TRANSFER_721_EVENT,
            fromBlock,
            toBlock,
          })
          .catch(() => []);
      })
    );
    const logs = batches.flat();
    for (let i = logs.length - 1; i >= Math.max(0, logs.length - 6); i--) {
      const txHash = logs[i]?.transactionHash;
      if (!txHash) continue;
      const tx = await client.getTransaction({ hash: txHash }).catch(() => null);
      if (tx && tx.value > 0n) {
        return Number(tx.value) / 1e18;
      }
    }
    return null;
  } catch {
    return null;
  }
}

let nftMarketEndpointMissing = false;

async function fetchOkxLiveFloorAndOffer(
  chain: string,
  slug: string
): Promise<{
  floorPrice: number | null;
  floorCurrency: string;
  floorUsd: number | null;
  bestOffer: number | null;
  bestOfferCurrency: string;
  bestOfferUsd: number | null;
} | null> {
  if (
    nftMarketEndpointMissing ||
    typeof window === 'undefined' ||
    !window.location.protocol.startsWith('http') ||
    window.location.hostname.endsWith('.github.io')
  ) {
    return null;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 7500);
  try {
    const url = new URL('/api/nft-market', window.location.origin);
    url.searchParams.set('chain', chain);
    url.searchParams.set('slug', slug);
    const res = await fetch(url.toString(), { signal: ctrl.signal });
    if (res.status === 404 || res.status === 405) {
      nftMarketEndpointMissing = true;
      return null;
    }
    if (!res.ok) return null;
    const json = (await res.json()) as {
      floorPrice?: unknown;
      floorCurrency?: unknown;
      floorUsd?: unknown;
      bestOffer?: unknown;
      bestOfferCurrency?: unknown;
      bestOfferUsd?: unknown;
    };
    const floorPrice =
      typeof json.floorPrice === 'number' && Number.isFinite(json.floorPrice)
        ? json.floorPrice
        : null;
    const bestOffer =
      typeof json.bestOffer === 'number' && Number.isFinite(json.bestOffer)
        ? json.bestOffer
        : null;
    if (floorPrice === null && bestOffer === null) return null;
    return {
      floorPrice,
      floorCurrency:
        typeof json.floorCurrency === 'string' && json.floorCurrency
          ? json.floorCurrency
          : 'OKB',
      floorUsd:
        typeof json.floorUsd === 'number' && Number.isFinite(json.floorUsd)
          ? json.floorUsd
          : null,
      bestOffer,
      bestOfferCurrency:
        typeof json.bestOfferCurrency === 'string' && json.bestOfferCurrency
          ? json.bestOfferCurrency
          : 'OKB',
      bestOfferUsd:
        typeof json.bestOfferUsd === 'number' && Number.isFinite(json.bestOfferUsd)
          ? json.bestOfferUsd
          : null,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

let cachedMarketBundle: EcosystemMarketBundle | null = null;

export async function fetchEcosystemMarketBundle(
  _prices: MarketPrices | null,
  force = false
): Promise<EcosystemMarketBundle> {
  if (
    !force &&
    cachedMarketBundle &&
    Date.now() - cachedMarketBundle.fetchedAt < 14_000
  ) {
    return cachedMarketBundle;
  }

  const [okxLive, tct1LastSaleOkb] = await Promise.all([
    fetchOkxLiveFloorAndOffer('xlayer', 'tapecode-test1'),
    probeRecentTct1SaleOkb(),
  ]);

  const bundle: EcosystemMarketBundle = {
    floorPrice: okxLive?.floorPrice ?? cachedMarketBundle?.floorPrice ?? null,
    floorCurrency:
      okxLive?.floorCurrency ?? cachedMarketBundle?.floorCurrency ?? 'OKB',
    floorUsd: okxLive?.floorUsd ?? cachedMarketBundle?.floorUsd ?? null,
    bestOffer: okxLive?.bestOffer ?? cachedMarketBundle?.bestOffer ?? null,
    bestOfferCurrency:
      okxLive?.bestOfferCurrency ??
      cachedMarketBundle?.bestOfferCurrency ??
      'OKB',
    bestOfferUsd:
      okxLive?.bestOfferUsd ?? cachedMarketBundle?.bestOfferUsd ?? null,
    tct1LastSaleOkb:
      tct1LastSaleOkb ?? cachedMarketBundle?.tct1LastSaleOkb ?? null,
    fetchedAt: Date.now(),
  };
  cachedMarketBundle = bundle;
  return bundle;
}
