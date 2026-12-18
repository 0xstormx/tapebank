import {
  type Address,
  createPublicClient,
  fallback,
  formatEther,
  formatUnits,
  hexToBytes,
  http,
  isAddress,
} from 'viem';
import {
  BEM_DECIMALS,
  CHAIN_LIST,
  type ChainKey,
  CONTAINER_OPENER_ABI,
  DOMAIN_BINDING_ABI,
  ERC1155_ABI,
  ERC20_ABI,
  ERC721_ABI,
  PROCESSOR_FACTORY_ABI,
  SITE_REGISTRY_ABI,
  TAPE_CHAINS,
  VIEM_CHAINS,
} from '../config/tapeout';
import type { MarketPrices } from './prices';

const MULTICALL3_ADDRESS: Address =
  '0xcA11bde05977b3631167028862bE2a173976CA11';
const CPU_REGISTRY_STORAGE_KEY = 'tapebank_cpu_registry_v1';
const CUSTOM_ECO_NFTS_STORAGE_KEY = 'tapebank_custom_eco_nfts_v1';
const CPU_BATCH_SIZE = 250;
const CPU_RETRY_BATCH_SIZE = 60;
const CPU_MAX_CONCURRENT_BATCHES = 4;

export interface CustomEcoNftEntry {
  chain: ChainKey;
  address: Address;
  name: string;
  symbol: string;
}

export function loadCustomEcoNfts(): CustomEcoNftEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_ECO_NFTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (x): x is CustomEcoNftEntry =>
        x !== null &&
        typeof x === 'object' &&
        (x.chain === 'bnb' || x.chain === 'xlayer' || x.chain === 'base') &&
        typeof x.address === 'string' &&
        isAddress(x.address) &&
        typeof x.name === 'string' &&
        typeof x.symbol === 'string'
    );
  } catch {
    return [];
  }
}

export function saveCustomEcoNfts(entries: CustomEcoNftEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      CUSTOM_ECO_NFTS_STORAGE_KEY,
      JSON.stringify(entries)
    );
  } catch {
    // Ignore storage quota errors
  }
}

export async function verifyAndAddCustomEcoNft(
  chainKey: ChainKey,
  rawContract: string
): Promise<CustomEcoNftEntry> {
  const trimmed = rawContract.trim();
  if (!isAddress(trimmed)) {
    throw new Error('Enter a valid 0x EVM NFT contract address.');
  }
  const client = rpcClients[chainKey];
  const code = await client.getCode({ address: trimmed });
  if (!code || code === '0x') {
    throw new Error(`No smart contract found at ${trimmed} on ${TAPE_CHAINS[chainKey].name}.`);
  }
  const [name, symbol] = await Promise.all([
    client
      .readContract({ address: trimmed, abi: ERC721_ABI, functionName: 'name' })
      .catch(() => 'Custom Ecosystem NFT'),
    client
      .readContract({ address: trimmed, abi: ERC721_ABI, functionName: 'symbol' })
      .catch(() => 'NFT'),
  ]);
  // Verify balanceOf(address) responds cleanly as an ERC-721 contract
  await client.readContract({
    address: trimmed,
    abi: ERC721_ABI,
    functionName: 'balanceOf',
    args: ['0x0000000000000000000000000000000000000001'],
  });

  const entry: CustomEcoNftEntry = {
    chain: chainKey,
    address: trimmed,
    name: name || 'Custom Ecosystem NFT',
    symbol: symbol || 'NFT',
  };
  const existing = loadCustomEcoNfts();
  const deduped = [
    ...existing.filter(
      (e) =>
        !(
          e.chain === chainKey &&
          e.address.toLowerCase() === trimmed.toLowerCase()
        )
    ),
    entry,
  ];
  saveCustomEcoNfts(deduped);
  return entry;
}

export function removeCustomEcoNft(chainKey: ChainKey, address: Address): void {
  const existing = loadCustomEcoNfts();
  saveCustomEcoNfts(
    existing.filter(
      (e) =>
        !(
          e.chain === chainKey &&
          e.address.toLowerCase() === address.toLowerCase()
        )
    )
  );
}

const cpuRegistryMemory: Record<ChainKey, Address[]> = {
  bnb: [],
  xlayer: [],
  base: [],
};
let cpuRegistryHydrated = false;

function hydrateCpuRegistryFromStorage(): void {
  if (cpuRegistryHydrated) return;
  cpuRegistryHydrated = true;
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(CPU_REGISTRY_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<Record<ChainKey, unknown>>;
    for (const key of ['bnb', 'xlayer', 'base'] as const) {
      const list = parsed[key];
      if (!Array.isArray(list)) continue;
      const valid: Address[] = [];
      for (const item of list) {
        if (typeof item === 'string' && isAddress(item)) {
          valid.push(item);
        } else {
          break; // Preserve strictly contiguous index prefix
        }
      }
      cpuRegistryMemory[key] = valid;
    }
  } catch {
    // Ignore storage read errors in restricted/private environments
  }
}

function persistCpuRegistryToStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      CPU_REGISTRY_STORAGE_KEY,
      JSON.stringify(cpuRegistryMemory)
    );
  } catch {
    // Ignore storage quota errors
  }
}

async function multicallWithRetry<T>(
  chainKey: ChainKey,
  contracts: ReadonlyArray<{
    address: Address;
    abi: typeof PROCESSOR_FACTORY_ABI | typeof ERC721_ABI;
    functionName: string;
    args?: readonly unknown[];
  }>
): Promise<Array<{ ok: true; value: T } | { ok: false }>> {
  const client = rpcClients[chainKey];
  if (contracts.length === 0) return [];

  const runChunk = async (
    slice: typeof contracts
  ): Promise<Array<{ ok: true; value: T } | { ok: false }>> => {
    try {
      const res = await client.multicall({
        multicallAddress: MULTICALL3_ADDRESS,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        contracts: slice as any,
        allowFailure: true,
      });
      return res.map((r) =>
        r.status === 'success'
          ? { ok: true as const, value: r.result as T }
          : { ok: false as const }
      );
    } catch {
      return slice.map(() => ({ ok: false as const }));
    }
  };

  const out: Array<{ ok: true; value: T } | { ok: false }> = new Array(
    contracts.length
  );

  for (
    let waveStart = 0;
    waveStart < contracts.length;
    waveStart += CPU_BATCH_SIZE * CPU_MAX_CONCURRENT_BATCHES
  ) {
    const waveTasks: Promise<void>[] = [];
    for (
      let b = 0;
      b < CPU_MAX_CONCURRENT_BATCHES &&
      waveStart + b * CPU_BATCH_SIZE < contracts.length;
      b++
    ) {
      const start = waveStart + b * CPU_BATCH_SIZE;
      const end = Math.min(contracts.length, start + CPU_BATCH_SIZE);
      const slice = contracts.slice(start, end);
      waveTasks.push(
        runChunk(slice).then(async (res) => {
          const allFailed = res.every((r) => !r.ok);
          if (allFailed && slice.length > CPU_RETRY_BATCH_SIZE) {
            for (let sub = 0; sub < slice.length; sub += CPU_RETRY_BATCH_SIZE) {
              const subSlice = slice.slice(sub, sub + CPU_RETRY_BATCH_SIZE);
              const subRes = await runChunk(subSlice);
              for (let k = 0; k < subRes.length; k++) {
                out[start + sub + k] = subRes[k];
              }
            }
          } else {
            for (let k = 0; k < res.length; k++) {
              out[start + k] = res[k];
            }
          }
        })
      );
    }
    await Promise.all(waveTasks);
  }

  return out;
}

async function getAllCpuAddresses(
  chainKey: ChainKey,
  totalCpus: number
): Promise<Array<Address | null>> {
  hydrateCpuRegistryFromStorage();
  if (totalCpus <= 0) return [];

  const cached = cpuRegistryMemory[chainKey];
  if (cached.length >= totalCpus) {
    return cached.slice(0, totalCpus);
  }

  const cfg = TAPE_CHAINS[chainKey];
  const startIdx = cached.length;
  const missingContracts = Array.from(
    { length: totalCpus - startIdx },
    (_, offset) => ({
      address: cfg.contracts.processorFactory,
      abi: PROCESSOR_FACTORY_ABI,
      functionName: 'cpuAt',
      args: [BigInt(startIdx + offset)] as const,
    })
  );

  const fetched = await multicallWithRetry<Address>(chainKey, missingContracts);
  const result: Array<Address | null> = [...cached];
  let contiguous = true;
  let appendedAny = false;

  for (const item of fetched) {
    if (item.ok && isAddress(item.value)) {
      result.push(item.value);
      if (contiguous) {
        cached.push(item.value);
        appendedAny = true;
      }
    } else {
      result.push(null);
      contiguous = false;
    }
  }

  if (appendedAny) {
    persistCpuRegistryToStorage();
  }

  return result;
}

export const rpcClients = {
  bnb: createPublicClient({
    chain: VIEM_CHAINS.bnb,
    transport: fallback(
      TAPE_CHAINS.bnb.rpcUrls.map((u) => http(u, { timeout: 9000 }))
    ),
  }),
  xlayer: createPublicClient({
    chain: VIEM_CHAINS.xlayer,
    transport: fallback(
      TAPE_CHAINS.xlayer.rpcUrls.map((u) => http(u, { timeout: 9000 }))
    ),
  }),
  base: createPublicClient({
    chain: VIEM_CHAINS.base,
    transport: fallback(
      TAPE_CHAINS.base.rpcUrls.map((u) => http(u, { timeout: 9000 }))
    ),
  }),
};

export interface ChainPulse {
  chain: ChainKey;
  name: string;
  shortName: string;
  nativeSymbol: string;
  online: boolean;
  blockNumber: bigint | null;
  cpuCount: number | null;
  genesisCpu: Address | null;
  monthlyDomainFeeNative: string | null;
  error?: string;
}

interface HostedFileRecord {
  path: string;
  size: number;
  contentType: string;
  sha256Hash: string;
  updatedAt: number;
  chunkCount: number;
}

export interface ContainerSummary {
  chain: ChainKey;
  address: Address;
  isOpened: boolean;
  isLive: boolean;
  paidUntil: number;
  pathCount: number;
  fallbackPath: string;
  totalBytes: number;
  files: HostedFileRecord[];
  nativeBalance: string;
  bemBalance: string;
  cpuIndex?: number;
  processorContract?: Address;
  tokenId?: bigint;
  owner?: Address;
}

export interface CircuitHolding {
  chain: ChainKey;
  cpuIndex: number;
  processorContract: Address;
  name: string;
  symbol: string;
  balance: number;
  isRigNft?: boolean;
}

export interface EcosystemNftHolding {
  chain: ChainKey;
  contract: Address;
  name: string;
  symbol: string;
  standard: 'ERC-721' | 'ERC-1155';
  tag: string;
  collectionUrl: string;
  balance: number;
  nandCount?: number;
  latchCount?: number;
  isCustom?: boolean;
}

export interface ApprovalItem {
  chain: ChainKey;
  assetLabel: string;
  tokenAddress: Address;
  standard: 'ERC-20' | 'ERC-1155' | 'ERC-721';
  spenderLabel: string;
  spenderAddress: Address;
  isActive: boolean;
  allowanceFormatted?: string;
}

interface ChainWalletSnapshot {
  chain: ChainKey;
  online: boolean;
  nativeBalance: string;
  nativeUsd: number;
  bemBalance: string;
  bemUsd: number;
  usdtBalance: string;
  usdtUsd: number;
  ethTokenBalance: string;
  ethTokenUsd: number;
  ethTokenLabel: string;
  wrappedNativeBalance: string;
  wrappedNativeUsd: number;
  wrappedNativeLabel: string;
  wrappedNativeName: string;
  nandBalance: string | null;
  latchBalance: string | null;
  circuits: CircuitHolding[];
  ecosystemNfts: EcosystemNftHolding[];
  rigCount: number;
  scannedCpus: number;
  totalCpus: number;
  container: ContainerSummary | null;
  approvals: ApprovalItem[];
  error?: string;
}

export interface WalletScanResult {
  kind: 'wallet';
  address: Address;
  totalUsd: number;
  totalBem: number;
  totalUsdt: number;
  totalEth: number;
  totalBnb: number;
  totalOkb: number;
  totalNand: number;
  totalLatch: number;
  totalCircuits: number;
  totalEcosystemNfts: number;
  totalRigs: number;
  totalHostedFiles: number;
  activeApprovals: number;
  chains: ChainWalletSnapshot[];
  scannedAt: number;
}

export interface TapeInspectResult {
  kind: 'tape';
  queryLabel: string;
  container: ContainerSummary;
  ownerWallet: WalletScanResult | null;
  scannedAt: number;
}

type ParsedTarget =
  | { kind: 'wallet'; address: Address }
  | { kind: 'tape'; chain: ChainKey; tokenId: bigint; cpuIndex: number; label: string }
  | { kind: 'invalid'; message: string };

export function parseSearchInput(raw: string): ParsedTarget {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { kind: 'invalid', message: 'Enter an EVM address (0x...) or a TapeOut address (e.g. 4246.0.tape).' };
  }

  if (isAddress(trimmed)) {
    return { kind: 'wallet', address: trimmed };
  }

  // Match optional tape:// prefix, optional chain prefix (bnb:|xlayer:|base:), tokenId.cpuIndex(.tape)
  const cleaned = trimmed
    .toLowerCase()
    .replace(/^tape:\/\//, '')
    .replace(/\/.*$/, '');

  let chain: ChainKey = 'bnb';
  let body = cleaned;
  const prefixMatch = body.match(/^(bnb|bsc|xlayer|base):(.+)$/);
  if (prefixMatch) {
    chain = prefixMatch[1] === 'bsc' ? 'bnb' : (prefixMatch[1] as ChainKey);
    body = prefixMatch[2];
  }

  const tapeMatch = body.match(/^(\d+)\.(\d+)(?:\.tape)?$/);
  if (tapeMatch) {
    const tokenId = BigInt(tapeMatch[1]);
    const cpuIndex = Number(tapeMatch[2]);
    return {
      kind: 'tape',
      chain,
      tokenId,
      cpuIndex,
      label: `${chain === 'bnb' ? '' : `${chain}:`}${tokenId}.${cpuIndex}.tape`,
    };
  }

  return {
    kind: 'invalid',
    message: 'Invalid format. Use a 0x wallet address or <tokenId>.<cpuIndex>.tape (e.g. 4246.0.tape or xlayer:1.0.tape).',
  };
}

export async function fetchProtocolPulse(): Promise<ChainPulse[]> {
  return Promise.all(
    CHAIN_LIST.map(async (cfg): Promise<ChainPulse> => {
      const client = rpcClients[cfg.key];
      try {
        const [blockNumber, cpuCountRaw, monthlyFeeRaw] = await Promise.all([
          client.getBlockNumber(),
          client.readContract({
            address: cfg.contracts.processorFactory,
            abi: PROCESSOR_FACTORY_ABI,
            functionName: 'cpuCount',
          }),
          client
            .readContract({
              address: cfg.contracts.domainBinding,
              abi: DOMAIN_BINDING_ABI,
              functionName: 'monthlyFee',
            })
            .catch(() => null),
        ]);

        const cpuCount = Number(cpuCountRaw);
        let genesisCpu: Address | null = null;
        if (cpuCount > 0) {
          genesisCpu = await client
            .readContract({
              address: cfg.contracts.processorFactory,
              abi: PROCESSOR_FACTORY_ABI,
              functionName: 'cpuAt',
              args: [0n],
            })
            .catch(() => null);
        }

        return {
          chain: cfg.key,
          name: cfg.name,
          shortName: cfg.shortName,
          nativeSymbol: cfg.nativeSymbol,
          online: true,
          blockNumber,
          cpuCount,
          genesisCpu,
          monthlyDomainFeeNative:
            monthlyFeeRaw === null
              ? null
              : monthlyFeeRaw === 0n
                ? 'Free'
                : `${Number(formatEther(monthlyFeeRaw)).toFixed(4)} ${cfg.nativeSymbol}`,
        };
      } catch (err) {
        return {
          chain: cfg.key,
          name: cfg.name,
          shortName: cfg.shortName,
          nativeSymbol: cfg.nativeSymbol,
          online: false,
          blockNumber: null,
          cpuCount: null,
          genesisCpu: null,
          monthlyDomainFeeNative: null,
          error: err instanceof Error ? err.message : 'RPC unavailable',
        };
      }
    })
  );
}

async function readTransistorBalances(
  chainKey: ChainKey,
  contract: Address,
  owner: Address
): Promise<{ nand: string; latch: string }> {
  const client = rpcClients[chainKey];
  // Genesis CPU Transistors ERC-1155 uses tokenId 0 = NAND, tokenId 1 = LATCH
  const [nandRaw, latchRaw] = await Promise.all([
    client
      .readContract({
        address: contract,
        abi: ERC1155_ABI,
        functionName: 'balanceOf',
        args: [owner, 0n],
      })
      .catch(() => 0n),
    client
      .readContract({
        address: contract,
        abi: ERC1155_ABI,
        functionName: 'balanceOf',
        args: [owner, 1n],
      })
      .catch(() => 0n),
  ]);
  return { nand: nandRaw.toString(), latch: latchRaw.toString() };
}

async function readContainerSummary(
  chainKey: ChainKey,
  containerAddress: Address,
  meta?: {
    cpuIndex?: number;
    processorContract?: Address;
    tokenId?: bigint;
    owner?: Address;
  }
): Promise<ContainerSummary | null> {
  const cfg = TAPE_CHAINS[chainKey];
  const client = rpcClients[chainKey];

  const isOpened = await client
    .readContract({
      address: cfg.contracts.siteRegistry,
      abi: SITE_REGISTRY_ABI,
      functionName: 'isOpenedContainer',
      args: [containerAddress],
    })
    .catch(() => false);

  if (!isOpened && !meta) {
    return null;
  }

  const [isLive, paidUntilRaw, pathCountRaw, fallbackPath, nativeBalRaw, bemBalRaw] =
    await Promise.all([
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
      isOpened
        ? client
            .readContract({
              address: cfg.contracts.siteRegistry,
              abi: SITE_REGISTRY_ABI,
              functionName: 'pathCount',
              args: [containerAddress],
            })
            .catch(() => 0n)
        : Promise.resolve(0n),
      isOpened
        ? client
            .readContract({
              address: cfg.contracts.siteRegistry,
              abi: SITE_REGISTRY_ABI,
              functionName: 'fallbackPath',
              args: [containerAddress],
            })
            .catch(() => '')
        : Promise.resolve(''),
      client.getBalance({ address: containerAddress }).catch(() => 0n),
      cfg.contracts.bemToken
        ? client
            .readContract({
              address: cfg.contracts.bemToken,
              abi: ERC20_ABI,
              functionName: 'balanceOf',
              args: [containerAddress],
            })
            .catch(() => 0n)
        : Promise.resolve(0n),
    ]);

  const pathCount = Number(pathCountRaw);
  const files: HostedFileRecord[] = [];
  let totalBytes = 0;

  if (isOpened && pathCount > 0) {
    const fetchLimit = Math.min(pathCount, 24);
    const paths = await client
      .readContract({
        address: cfg.contracts.siteRegistry,
        abi: SITE_REGISTRY_ABI,
        functionName: 'pathsRange',
        args: [containerAddress, 0n, BigInt(fetchLimit)],
      })
      .catch(() => [] as readonly string[]);

    const infos = await Promise.all(
      paths.map(async (p) => {
        try {
          const info = await client.readContract({
            address: cfg.contracts.siteRegistry,
            abi: SITE_REGISTRY_ABI,
            functionName: 'fileInfo',
            args: [containerAddress, p],
          });
          return {
            path: p,
            size: Number(info[0]),
            contentType: info[1],
            sha256Hash: info[2],
            updatedAt: Number(info[3]),
            chunkCount: Number(info[4]),
          } satisfies HostedFileRecord;
        } catch {
          return null;
        }
      })
    );

    for (const item of infos) {
      if (item) {
        files.push(item);
        totalBytes += item.size;
      }
    }
  }

  return {
    chain: chainKey,
    address: containerAddress,
    isOpened,
    isLive,
    paidUntil: Number(paidUntilRaw),
    pathCount,
    fallbackPath,
    totalBytes,
    files,
    nativeBalance: formatEther(nativeBalRaw),
    bemBalance: formatUnits(bemBalRaw, BEM_DECIMALS),
    ...meta,
  };
}

function getNativePriceUsd(chain: ChainKey, prices: MarketPrices): number {
  if (chain === 'bnb') return prices.bnbUsd;
  if (chain === 'xlayer') return prices.okbUsd;
  return prices.ethUsd;
}

async function scanChainWallet(
  chainKey: ChainKey,
  address: Address,
  prices: MarketPrices
): Promise<ChainWalletSnapshot> {
  const cfg = TAPE_CHAINS[chainKey];
  const client = rpcClients[chainKey];

  try {
    const customEcoList = loadCustomEcoNfts()
      .filter((c) => c.chain === chainKey)
      .filter(
        (c) =>
          !(cfg.ecosystemNfts ?? []).some(
            (builtIn) => builtIn.address.toLowerCase() === c.address.toLowerCase()
          )
      );
    const allEcoSpecs: Array<{
      address: Address;
      name: string;
      symbol: string;
      standard: 'ERC-721' | 'ERC-1155';
      tag: string;
      collectionUrl: string;
      isCustom: boolean;
    }> = [
      ...(cfg.ecosystemNfts ?? []).map((e) => ({ ...e, isCustom: false })),
      ...customEcoList.map((c) => ({
        address: c.address,
        name: c.name,
        symbol: c.symbol,
        standard: 'ERC-721' as const,
        tag: 'Custom ERC-721',
        collectionUrl: `${cfg.explorerUrl}/address/${c.address}`,
        isCustom: true,
      })),
    ];

    const [
      nativeRaw,
      bemRaw,
      usdtTotalNum,
      ethTokenRaw,
      wrappedNativeRaw,
      transistorsBal,
      cpuCountRaw,
      container,
      ecoNftRaw,
    ] = await Promise.all([
      client.getBalance({ address }),
      cfg.contracts.bemToken
        ? client
            .readContract({
              address: cfg.contracts.bemToken,
              abi: ERC20_ABI,
              functionName: 'balanceOf',
              args: [address],
            })
            .catch(() => 0n)
        : Promise.resolve(0n),
      cfg.contracts.usdtTokens && cfg.contracts.usdtTokens.length > 0
        ? Promise.all(
            cfg.contracts.usdtTokens.map((t) =>
              client
                .readContract({
                  address: t.address,
                  abi: ERC20_ABI,
                  functionName: 'balanceOf',
                  args: [address],
                })
                .then((raw) => Number(formatUnits(raw, t.decimals)))
                .catch(() => 0)
            )
          ).then((vals) => vals.reduce((sum, v) => sum + v, 0))
        : Promise.resolve(0),
      cfg.contracts.ethToken
        ? client
            .readContract({
              address: cfg.contracts.ethToken.address,
              abi: ERC20_ABI,
              functionName: 'balanceOf',
              args: [address],
            })
            .catch(() => 0n)
        : Promise.resolve(0n),
      cfg.contracts.wrappedNative
        ? client
            .readContract({
              address: cfg.contracts.wrappedNative.address,
              abi: ERC20_ABI,
              functionName: 'balanceOf',
              args: [address],
            })
            .catch(() => 0n)
        : Promise.resolve(0n),
      cfg.contracts.transistors
        ? readTransistorBalances(chainKey, cfg.contracts.transistors, address)
        : Promise.resolve(null),
      client
        .readContract({
          address: cfg.contracts.processorFactory,
          abi: PROCESSOR_FACTORY_ABI,
          functionName: 'cpuCount',
        })
        .catch(() => 0n),
      readContainerSummary(chainKey, address),
      allEcoSpecs.length > 0
        ? Promise.all(
            allEcoSpecs.map(async (eco): Promise<EcosystemNftHolding | null> => {
              if (eco.standard === 'ERC-1155') {
                const gates = await readTransistorBalances(
                  chainKey,
                  eco.address,
                  address
                ).catch(() => ({ nand: '0', latch: '0' }));
                const nandCount = Number(gates.nand);
                const latchCount = Number(gates.latch);
                const total = nandCount + latchCount;
                if (total <= 0) return null;
                return {
                  chain: chainKey,
                  contract: eco.address,
                  name: eco.name,
                  symbol: eco.symbol,
                  standard: 'ERC-1155',
                  tag: eco.tag,
                  collectionUrl: eco.collectionUrl,
                  balance: total,
                  nandCount,
                  latchCount,
                  isCustom: eco.isCustom,
                };
              }
              const bal = await client
                .readContract({
                  address: eco.address,
                  abi: ERC721_ABI,
                  functionName: 'balanceOf',
                  args: [address],
                })
                .catch(() => 0n);
              if (bal <= 0n) return null;
              return {
                chain: chainKey,
                contract: eco.address,
                name: eco.name,
                symbol: eco.symbol,
                standard: 'ERC-721',
                tag: eco.tag,
                collectionUrl: eco.collectionUrl,
                balance: Number(bal),
                isCustom: eco.isCustom,
              };
            })
          )
        : Promise.resolve([]),
    ]);
    const ecosystemNfts = ecoNftRaw.filter(
      (n): n is EcosystemNftHolding => n !== null
    );
    const nandBal = transistorsBal ? transistorsBal.nand : null;
    const latchBal = transistorsBal ? transistorsBal.latch : null;

    const totalCpus = Number(cpuCountRaw);
    const cpuAddresses = await getAllCpuAddresses(chainKey, totalCpus);

    // Scan 100% of deployed CPUs on this chain via batched Multicall3
    const validSlots: Array<{ idx: number; addr: Address }> = [];
    for (let idx = 0; idx < cpuAddresses.length; idx++) {
      const addr = cpuAddresses[idx];
      if (addr) validSlots.push({ idx, addr });
    }

    const balContracts = validSlots.map((slot) => ({
      address: slot.addr,
      abi: ERC721_ABI,
      functionName: 'balanceOf',
      args: [address] as const,
    }));
    const balResults = await multicallWithRetry<bigint>(chainKey, balContracts);

    let scannedCpus = 0;
    const heldSlots: Array<{ idx: number; addr: Address; balance: number }> = [];
    for (let i = 0; i < validSlots.length; i++) {
      const res = balResults[i];
      if (!res?.ok) continue;
      scannedCpus += 1;
      if (res.value > 0n) {
        heldSlots.push({
          idx: validSlots[i].idx,
          addr: validSlots[i].addr,
          balance: Number(res.value),
        });
      }
    }

    // Fetch name() and symbol() only for CPUs where the wallet actually holds >= 1 Circuit NFT
    const metaContracts = heldSlots.flatMap((slot) => [
      { address: slot.addr, abi: ERC721_ABI, functionName: 'name' },
      { address: slot.addr, abi: ERC721_ABI, functionName: 'symbol' },
    ]);
    const metaResults = await multicallWithRetry<string>(chainKey, metaContracts);

    const rigNftLower = cfg.contracts.rigNft?.toLowerCase() ?? null;
    const circuits: CircuitHolding[] = heldSlots.map((slot, i) => {
      const nameRes = metaResults[i * 2];
      const symRes = metaResults[i * 2 + 1];
      const isRigNft =
        rigNftLower !== null && slot.addr.toLowerCase() === rigNftLower;
      return {
        chain: chainKey,
        cpuIndex: slot.idx,
        processorContract: slot.addr,
        name:
          nameRes?.ok && nameRes.value
            ? nameRes.value
            : `TapeOut CPU #${slot.idx}`,
        symbol: symRes?.ok && symRes.value ? symRes.value : `CPU${slot.idx}`,
        balance: slot.balance,
        isRigNft,
      };
    });

    // Determine BNB Mining Rig balance (CPU #30 on BNB; fallback direct check if factory missed it)
    let rigCount = 0;
    if (rigNftLower && cfg.contracts.rigNft) {
      const rigHolding = circuits.find((c) => c.isRigNft);
      if (rigHolding) {
        rigCount = rigHolding.balance;
      } else if (scannedCpus < totalCpus) {
        const directRig = await client
          .readContract({
            address: cfg.contracts.rigNft,
            abi: ERC721_ABI,
            functionName: 'balanceOf',
            args: [address],
          })
          .catch(() => 0n);
        rigCount = Number(directRig);
      }
    }

    // Security / Approval scan across core TapeOut spenders
    const approvals: ApprovalItem[] = [];
    const approvalTasks: Promise<ApprovalItem | null>[] = [];

    if (cfg.contracts.bemToken) {
      const spenders: { label: string; addr: Address }[] = [
        { label: 'ContainerOpener', addr: cfg.contracts.containerOpener },
        { label: 'SiteRegistry', addr: cfg.contracts.siteRegistry },
        { label: 'DomainBinding', addr: cfg.contracts.domainBinding },
      ];
      for (const sp of spenders) {
        approvalTasks.push(
          client
            .readContract({
              address: cfg.contracts.bemToken,
              abi: ERC20_ABI,
              functionName: 'allowance',
              args: [address, sp.addr],
            })
            .then((val): ApprovalItem => ({
              chain: chainKey,
              assetLabel: '$BEM',
              tokenAddress: cfg.contracts.bemToken!,
              standard: 'ERC-20',
              spenderLabel: sp.label,
              spenderAddress: sp.addr,
              isActive: val > 0n,
              allowanceFormatted:
                val > 10n ** 20n
                  ? 'Unlimited'
                  : Number(formatUnits(val, BEM_DECIMALS)).toFixed(2),
            }))
            .catch(() => null)
        );
      }
    }

    if (cfg.contracts.transistors && cpuAddresses[0]) {
      approvalTasks.push(
        client
          .readContract({
            address: cfg.contracts.transistors,
            abi: ERC1155_ABI,
            functionName: 'isApprovedForAll',
            args: [address, cpuAddresses[0]],
          })
          .then((approved): ApprovalItem => ({
            chain: chainKey,
            assetLabel: 'NAND / LATCH',
            tokenAddress: cfg.contracts.transistors!,
            standard: 'ERC-1155',
            spenderLabel: 'Genesis CPU #0',
            spenderAddress: cpuAddresses[0]!,
            isActive: approved,
          }))
          .catch(() => null)
      );
    }

    if (cpuAddresses[0]) {
      approvalTasks.push(
        client
          .readContract({
            address: cpuAddresses[0],
            abi: ERC721_ABI,
            functionName: 'isApprovedForAll',
            args: [address, cfg.contracts.containerOpener],
          })
          .then((approved): ApprovalItem => ({
            chain: chainKey,
            assetLabel: 'Genesis CPU #0 NFT',
            tokenAddress: cpuAddresses[0]!,
            standard: 'ERC-721',
            spenderLabel: 'ContainerOpener',
            spenderAddress: cfg.contracts.containerOpener,
            isActive: approved,
          }))
          .catch(() => null)
      );
    }

    if (cfg.contracts.rigNft && cfg.contracts.rigMarketplace) {
      approvalTasks.push(
        client
          .readContract({
            address: cfg.contracts.rigNft,
            abi: ERC721_ABI,
            functionName: 'isApprovedForAll',
            args: [address, cfg.contracts.rigMarketplace],
          })
          .then((approved): ApprovalItem => ({
            chain: chainKey,
            assetLabel: 'Mining Rig NFT (CPU #30)',
            tokenAddress: cfg.contracts.rigNft!,
            standard: 'ERC-721',
            spenderLabel: 'Rig Marketplace',
            spenderAddress: cfg.contracts.rigMarketplace!,
            isActive: approved,
          }))
          .catch(() => null)
      );
    }

    const approvalResults = await Promise.all(approvalTasks);
    for (const a of approvalResults) {
      if (a) approvals.push(a);
    }

    const nativeBalance = formatEther(nativeRaw);
    const bemBalance = formatUnits(bemRaw, BEM_DECIMALS);
    const usdtBalance = usdtTotalNum > 0 ? String(usdtTotalNum) : '0';
    const ethTokenDecimals = cfg.contracts.ethToken?.decimals ?? 18;
    const ethTokenBalance = formatUnits(ethTokenRaw, ethTokenDecimals);
    const wrappedDecimals = cfg.contracts.wrappedNative?.decimals ?? 18;
    const wrappedNativeBalance = formatUnits(wrappedNativeRaw, wrappedDecimals);
    const nativePriceUsd = getNativePriceUsd(chainKey, prices);
    const nativeUsd = Number(nativeBalance) * nativePriceUsd;
    const bemUsd = Number(bemBalance) * prices.bemUsd;
    const usdtUsd = usdtTotalNum; // Tether USD peg = $1.00
    const ethTokenUsd = Number(ethTokenBalance) * prices.ethUsd;
    const wrappedNativeUsd = Number(wrappedNativeBalance) * nativePriceUsd;

    return {
      chain: chainKey,
      online: true,
      nativeBalance,
      nativeUsd,
      bemBalance,
      bemUsd,
      usdtBalance,
      usdtUsd,
      ethTokenBalance,
      ethTokenUsd,
      ethTokenLabel: cfg.contracts.ethToken?.label ?? 'WETH',
      wrappedNativeBalance,
      wrappedNativeUsd,
      wrappedNativeLabel: cfg.contracts.wrappedNative?.label ?? '',
      wrappedNativeName: cfg.contracts.wrappedNative?.name ?? '',
      nandBalance: nandBal,
      latchBalance: latchBal,
      circuits,
      ecosystemNfts,
      rigCount,
      scannedCpus,
      totalCpus,
      container,
      approvals,
    };
  } catch (err) {
    return {
      chain: chainKey,
      online: false,
      nativeBalance: '0',
      nativeUsd: 0,
      bemBalance: '0',
      bemUsd: 0,
      usdtBalance: '0',
      usdtUsd: 0,
      ethTokenBalance: '0',
      ethTokenUsd: 0,
      ethTokenLabel: cfg.contracts.ethToken?.label ?? 'WETH',
      wrappedNativeBalance: '0',
      wrappedNativeUsd: 0,
      wrappedNativeLabel: cfg.contracts.wrappedNative?.label ?? '',
      wrappedNativeName: cfg.contracts.wrappedNative?.name ?? '',
      nandBalance: null,
      latchBalance: null,
      circuits: [],
      ecosystemNfts: [],
      rigCount: 0,
      scannedCpus: 0,
      totalCpus: 0,
      container: null,
      approvals: [],
      error: err instanceof Error ? err.message : 'RPC error',
    };
  }
}

export async function scanWallet(
  address: Address,
  prices: MarketPrices
): Promise<WalletScanResult> {
  const chains = await Promise.all(
    CHAIN_LIST.map((c) => scanChainWallet(c.key, address, prices))
  );

  let totalUsd = 0;
  let totalBem = 0;
  let totalUsdt = 0;
  let totalEth = 0;
  let totalBnb = 0;
  let totalOkb = 0;
  let totalNand = 0;
  let totalLatch = 0;
  let totalCircuits = 0;
  let totalEcosystemNfts = 0;
  let totalRigs = 0;
  let totalHostedFiles = 0;
  let activeApprovals = 0;

  for (const ch of chains) {
    totalUsd +=
      ch.nativeUsd +
      ch.bemUsd +
      ch.usdtUsd +
      ch.ethTokenUsd +
      ch.wrappedNativeUsd;
    totalBem += Number(ch.bemBalance);
    totalUsdt += ch.usdtUsd;
    totalEth +=
      (ch.chain === 'base' ? Number(ch.nativeBalance) : 0) +
      Number(ch.ethTokenBalance);
    if (ch.chain === 'bnb') {
      totalBnb += Number(ch.nativeBalance) + Number(ch.wrappedNativeBalance);
    }
    if (ch.chain === 'xlayer') {
      totalOkb += Number(ch.nativeBalance) + Number(ch.wrappedNativeBalance);
    }
    totalNand += Number(ch.nandBalance ?? '0');
    totalLatch += Number(ch.latchBalance ?? '0');
    totalCircuits += ch.circuits.reduce((acc, c) => acc + c.balance, 0);
    totalEcosystemNfts += ch.ecosystemNfts
      .filter((n) => n.standard === 'ERC-721')
      .reduce((acc, n) => acc + n.balance, 0);
    totalRigs += ch.rigCount;
    totalHostedFiles += ch.container?.pathCount ?? 0;
    activeApprovals += ch.approvals.filter((a) => a.isActive).length;
  }

  return {
    kind: 'wallet',
    address,
    totalUsd,
    totalBem,
    totalUsdt,
    totalEth,
    totalBnb,
    totalOkb,
    totalNand,
    totalLatch,
    totalCircuits,
    totalEcosystemNfts,
    totalRigs,
    totalHostedFiles,
    activeApprovals,
    chains,
    scannedAt: Date.now(),
  };
}

export interface ContainerFileContent {
  path: string;
  contentType: string;
  size: number;
  onChainHash: string;
  computedHash: string;
  verified: boolean;
  text: string;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  const arr = Array.from(new Uint8Array(digest));
  return '0x' + arr.map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function readContainerFile(
  chainKey: ChainKey,
  containerAddress: Address,
  filePath: string
): Promise<ContainerFileContent> {
  const cfg = TAPE_CHAINS[chainKey];
  const client = rpcClients[chainKey];

  const info = await client.readContract({
    address: cfg.contracts.siteRegistry,
    abi: SITE_REGISTRY_ABI,
    functionName: 'fileInfo',
    args: [containerAddress, filePath],
  });

  const size = Number(info[0]);
  const contentType = info[1] || 'text/plain; charset=utf-8';
  const onChainHash = info[2];

  let allBytes: Uint8Array;
  if (size <= 90_000) {
    const rawHex = await client.readContract({
      address: cfg.contracts.siteRegistry,
      abi: SITE_REGISTRY_ABI,
      functionName: 'read',
      args: [containerAddress, filePath],
    });
    allBytes = hexToBytes(rawHex);
  } else {
    const step = 64_000;
    const chunks: Uint8Array[] = [];
    for (let offset = 0; offset < size; offset += step) {
      const len = Math.min(step, size - offset);
      const rawHex = await client.readContract({
        address: cfg.contracts.siteRegistry,
        abi: SITE_REGISTRY_ABI,
        functionName: 'readRange',
        args: [containerAddress, filePath, BigInt(offset), BigInt(len)],
      });
      chunks.push(hexToBytes(rawHex));
    }
    const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
    allBytes = new Uint8Array(totalLen);
    let pos = 0;
    for (const c of chunks) {
      allBytes.set(c, pos);
      pos += c.length;
    }
  }

  const computedHash = await sha256Hex(allBytes);
  const verified = computedHash.toLowerCase() === onChainHash.toLowerCase();
  const text = new TextDecoder('utf-8', { fatal: false }).decode(allBytes);

  return {
    path: filePath,
    contentType,
    size: allBytes.length,
    onChainHash,
    computedHash,
    verified,
    text,
  };
}

export async function inspectTapeAddress(
  chainKey: ChainKey,
  cpuIndex: number,
  tokenId: bigint,
  queryLabel: string,
  prices: MarketPrices
): Promise<TapeInspectResult> {
  const cfg = TAPE_CHAINS[chainKey];
  const client = rpcClients[chainKey];

  const cpuCount = Number(
    await client.readContract({
      address: cfg.contracts.processorFactory,
      abi: PROCESSOR_FACTORY_ABI,
      functionName: 'cpuCount',
    })
  );

  if (cpuIndex >= cpuCount) {
    throw new Error(
      `CPU #${cpuIndex} does not exist on ${cfg.name} (total deployed CPUs: ${cpuCount}).`
    );
  }

  const processorContract = await client.readContract({
    address: cfg.contracts.processorFactory,
    abi: PROCESSOR_FACTORY_ABI,
    functionName: 'cpuAt',
    args: [BigInt(cpuIndex)],
  });

  const [containerAddress, isOpened, owner] = await Promise.all([
    client.readContract({
      address: cfg.contracts.containerOpener,
      abi: CONTAINER_OPENER_ABI,
      functionName: 'accountOf',
      args: [processorContract, tokenId],
    }),
    client
      .readContract({
        address: cfg.contracts.containerOpener,
        abi: CONTAINER_OPENER_ABI,
        functionName: 'isOpened',
        args: [processorContract, tokenId],
      })
      .catch(() => false),
    client
      .readContract({
        address: processorContract,
        abi: ERC721_ABI,
        functionName: 'ownerOf',
        args: [tokenId],
      })
      .catch(() => undefined),
  ]);

  const container = await readContainerSummary(chainKey, containerAddress, {
    cpuIndex,
    processorContract,
    tokenId,
    owner,
  });

  if (!container) {
    throw new Error(`Could not resolve container ${containerAddress}.`);
  }
  container.isOpened = container.isOpened || isOpened;

  const ownerWallet = owner ? await scanWallet(owner, prices) : null;

  return {
    kind: 'tape',
    queryLabel,
    container,
    ownerWallet,
    scannedAt: Date.now(),
  };
}
