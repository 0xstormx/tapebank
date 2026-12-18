import { type Address, parseAbi } from 'viem';
import {
  type ChainKey,
  CONTAINER_OPENER_ABI,
  DOMAIN_BINDING_ABI,
  SITE_REGISTRY_ABI,
  TAPE_CHAINS,
} from '../config/tapeout';
import { rpcClients } from './scanner';

const MULTICALL3_ADDRESS: Address =
  '0xcA11bde05977b3631167028862bE2a173976CA11';

const PROCESSOR_NFT_ABI = parseAbi([
  'function nextId() view returns (uint256)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function netlist(uint256 tokenId) view returns (bytes)',
]);

export interface OwnedCircuitNft {
  chain: ChainKey;
  cpuIndex: number;
  cpuName: string;
  processorContract: Address;
  tokenId: number;
  tapeUri: string;
  byteSize: number;
  nandCount: number;
  latchCount: number;
  totalGates: number;
  fingerprintHex: string;
  wireSamples: Array<{ kind: 'nand' | 'latch'; a: number; b: number }>;
  containerAddress: Address | null;
  containerOpened: boolean;
  domainLive: boolean;
  fileCount: number;
}

export interface OwnedCircuitNftScan {
  items: OwnedCircuitNft[];
  totalOwned: number;
  totalMintedOnCpu: number;
  truncated: boolean;
}

const NFT_SCAN_CACHE_TTL_MS = 120_000;
const nftScanCache = new Map<
  string,
  { cachedAt: number; data: OwnedCircuitNftScan }
>();

function parseTap02Netlist(hex: `0x${string}`): {
  byteSize: number;
  nandCount: number;
  latchCount: number;
  fingerprintHex: string;
  wireSamples: Array<{ kind: 'nand' | 'latch'; a: number; b: number }>;
} {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  const byteSize = Math.floor(clean.length / 2);
  if (byteSize === 0) {
    return {
      byteSize: 0,
      nandCount: 0,
      latchCount: 0,
      fingerprintHex: '00000000',
      wireSamples: [],
    };
  }

  const bytes = new Uint8Array(byteSize);
  for (let i = 0; i < byteSize; i++) {
    bytes[i] = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }

  let offset = 0;
  let nandCount = 0;
  let latchCount = 0;
  const wireSamples: Array<{ kind: 'nand' | 'latch'; a: number; b: number }> = [];

  // TAP-02 variable-length gate encoding: 0x00 = NAND (7B: op + u24 + u24), 0x01 = LATCH (4B: op + u24)
  while (offset < bytes.length) {
    const op = bytes[offset];
    if (op === 0x00 && offset + 7 <= bytes.length) {
      const a =
        (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
      const b =
        (bytes[offset + 4] << 16) | (bytes[offset + 5] << 8) | bytes[offset + 6];
      nandCount += 1;
      if (wireSamples.length < 28) {
        wireSamples.push({ kind: 'nand', a, b });
      }
      offset += 7;
    } else if (op === 0x01 && offset + 4 <= bytes.length) {
      const a =
        (bytes[offset + 1] << 16) | (bytes[offset + 2] << 8) | bytes[offset + 3];
      latchCount += 1;
      if (wireSamples.length < 28) {
        wireSamples.push({ kind: 'latch', a, b: a });
      }
      offset += 4;
    } else {
      break;
    }
  }

  // Deterministic 8-hex-char fingerprint from the raw on-chain netlist bytes
  let hash = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 16777619);
  }
  const fingerprintHex = (hash >>> 0).toString(16).padStart(8, '0').toUpperCase();

  return { byteSize, nandCount, latchCount, fingerprintHex, wireSamples };
}

export async function fetchOwnedCircuitNfts(
  chain: ChainKey,
  cpuIndex: number,
  processorContract: Address,
  cpuName: string,
  ownerAddress: Address,
  expectedBalance: number
): Promise<OwnedCircuitNftScan> {
  const cacheKey = `${chain}:${processorContract.toLowerCase()}:${ownerAddress.toLowerCase()}:${expectedBalance}`;
  const cached = nftScanCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt < NFT_SCAN_CACHE_TTL_MS) {
    return cached.data;
  }

  const client = rpcClients[chain];
  const cfg = TAPE_CHAINS[chain];
  const ownerLower = ownerAddress.toLowerCase();

  const nextIdRaw = await client
    .readContract({
      address: processorContract,
      abi: PROCESSOR_NFT_ABI,
      functionName: 'nextId',
    })
    .catch(() => 0n);

  const totalMintedOnCpu = Math.max(0, Number(nextIdRaw) - 1);
  if (totalMintedOnCpu === 0 || expectedBalance <= 0) {
    return { items: [], totalOwned: expectedBalance, totalMintedOnCpu, truncated: false };
  }

  // Scan newest-first across ALL minted tokenIds via Multicall3 in fast parallel waves of 4×250 = 1,000 tokenIds per wave
  const maxScanId = Math.min(totalMintedOnCpu, 100_000);
  const maxDisplay = 24;
  const targetCount = Math.min(expectedBalance, maxDisplay);
  const foundIds: number[] = [];
  const batchSize = 250;

  for (
    let high = maxScanId;
    high >= 1 && foundIds.length < targetCount;
    high -= batchSize * 4
  ) {
    const waves: Array<Promise<number[]>> = [];
    for (let w = 0; w < 4 && high - w * batchSize >= 1; w++) {
      const e = high - w * batchSize;
      const s = Math.max(1, e - batchSize + 1);
      const contracts = [];
      for (let id = s; id <= e; id++) {
        contracts.push({
          address: processorContract,
          abi: PROCESSOR_NFT_ABI,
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

    const waveFound = (await Promise.all(waves)).flat().sort((a, b) => b - a);
    for (const id of waveFound) {
      if (foundIds.length < targetCount) foundIds.push(id);
    }
  }

  foundIds.sort((a, b) => b - a);

  // Hydrate each owned NFT's on-chain netlist & ERC-6551 DeWEB container metadata in parallel
  const items = await Promise.all(
    foundIds.map(async (tokenId): Promise<OwnedCircuitNft> => {
      const tokenBig = BigInt(tokenId);
      const [netlistHex, containerAddr, opened] = await Promise.all([
        client
          .readContract({
            address: processorContract,
            abi: PROCESSOR_NFT_ABI,
            functionName: 'netlist',
            args: [tokenBig],
          })
          .catch(() => '0x' as `0x${string}`),
        client
          .readContract({
            address: cfg.contracts.containerOpener,
            abi: CONTAINER_OPENER_ABI,
            functionName: 'accountOf',
            args: [processorContract, tokenBig],
          })
          .catch(() => null),
        client
          .readContract({
            address: cfg.contracts.containerOpener,
            abi: CONTAINER_OPENER_ABI,
            functionName: 'isOpened',
            args: [processorContract, tokenBig],
          })
          .catch(() => false),
      ]);

      let domainLive = false;
      let fileCount = 0;
      if (containerAddr && opened) {
        const [live, paths] = await Promise.all([
          client
            .readContract({
              address: cfg.contracts.domainBinding,
              abi: DOMAIN_BINDING_ABI,
              functionName: 'isContainerLive',
              args: [containerAddr],
            })
            .catch(() => false),
          client
            .readContract({
              address: cfg.contracts.siteRegistry,
              abi: SITE_REGISTRY_ABI,
              functionName: 'pathCount',
              args: [containerAddr],
            })
            .catch(() => 0n),
        ]);
        domainLive = Boolean(live);
        fileCount = Number(paths);
      }

      const decoded = parseTap02Netlist(netlistHex);
      const tapeUri = `${chain === 'bnb' ? '' : `${chain}:`}${tokenId}.${cpuIndex}.tape`;

      return {
        chain,
        cpuIndex,
        cpuName,
        processorContract,
        tokenId,
        tapeUri,
        byteSize: decoded.byteSize,
        nandCount: decoded.nandCount,
        latchCount: decoded.latchCount,
        totalGates: decoded.nandCount + decoded.latchCount,
        fingerprintHex: decoded.fingerprintHex,
        wireSamples: decoded.wireSamples,
        containerAddress: containerAddr,
        containerOpened: Boolean(opened),
        domainLive,
        fileCount,
      };
    })
  );

  const result: OwnedCircuitNftScan = {
    items,
    totalOwned: expectedBalance,
    totalMintedOnCpu,
    truncated: expectedBalance > items.length,
  };
  nftScanCache.set(cacheKey, { cachedAt: Date.now(), data: result });
  return result;
}
