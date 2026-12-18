import { type Address, defineChain, parseAbi } from 'viem';

export type ChainKey = 'bnb' | 'xlayer' | 'base';

export interface EcosystemNftConfig {
  address: Address;
  name: string;
  symbol: string;
  standard: 'ERC-721' | 'ERC-1155';
  tag: string;
  collectionUrl: string;
}

interface TapeChainConfig {
  key: ChainKey;
  id: number;
  name: string;
  shortName: string;
  nativeSymbol: string;
  accent: string;
  explorerUrl: string;
  rpcUrls: readonly string[];
  ecosystemNfts?: readonly EcosystemNftConfig[];
  contracts: {
    processorFactory: Address;
    containerOpener: Address;
    siteRegistry: Address;
    domainBinding: Address;
    erc6551Registry: Address;
    bemToken?: Address;
    transistors?: Address;
    rigNft?: Address;
    rigMarketplace?: Address;
    usdtTokens?: readonly { address: Address; decimals: number }[];
    ethToken?: { address: Address; decimals: number; label: string };
    wrappedNative?: {
      address: Address;
      decimals: number;
      label: string;
      name: string;
    };
  };
}

export const BEM_DECIMALS = 8;
export const BEM_MAX_SUPPLY = 21_000_000;

const ERC6551_REGISTRY: Address =
  '0x000000006551c19487814612e58FE06813775758';

export const TAPE_CHAINS: Record<ChainKey, TapeChainConfig> = {
  bnb: {
    key: 'bnb',
    id: 56,
    name: 'BNB Smart Chain',
    shortName: 'BNB',
    nativeSymbol: 'BNB',
    accent: '#f0b90b',
    explorerUrl: 'https://bscscan.com',
    rpcUrls: [
      'https://bsc-rpc.publicnode.com',
      'https://bsc-dataseed1.binance.org',
      'https://bsc-dataseed2.defibit.io',
    ],
    contracts: {
      processorFactory: '0x68224F668083c29e9800Be2a646d42d18cedF7e2',
      containerOpener: '0x021745DE2f42A7839d96f2d3634d0294487D81F1',
      siteRegistry: '0xd006ffdd5Ae313B17729621A00999cD3C71CE5e6',
      domainBinding: '0x861EE183de2BBE4a6ecf9D15812C123b566a3DB7',
      erc6551Registry: ERC6551_REGISTRY,
      bemToken: '0x5ce033b2bfca3af30b3e8c8457deaf776a8b695a',
      transistors: '0x1d23Bf70ec6bAAD95f396Ea38f8A8415119dFDE6',
      rigNft: '0xb1024b89886B9a34Aa4ff5F31C411D708b20a14C',
      rigMarketplace: '0xa0d81c19ee476184e6042aa8ec98924751c436f2',
      usdtTokens: [
        { address: '0x55d398326f99059fF775485246999027B3197955', decimals: 18 },
      ],
      ethToken: {
        address: '0x2170Ed0880ac9A755fd29B2688956BD959F933F8',
        decimals: 18,
        label: 'ETH',
      },
      wrappedNative: {
        address: '0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',
        decimals: 18,
        label: 'WBNB',
        name: 'Wrapped BNB',
      },
    },
  },
  xlayer: {
    key: 'xlayer',
    id: 196,
    name: 'X Layer',
    shortName: 'X Layer',
    nativeSymbol: 'OKB',
    accent: '#e2e8f0',
    explorerUrl: 'https://www.oklink.com/xlayer',
    rpcUrls: [
      'https://rpc.xlayer.tech',
      'https://xlayer.drpc.org',
      'https://xlayerrpc.okx.com',
    ],
    ecosystemNfts: [
      {
        address: '0x0e91460D6823C711643e650A9a4C0cc21DE41614',
        name: 'TapeCode-Test1',
        symbol: 'TCT1',
        standard: 'ERC-721',
        tag: 'TapeRelay NFT',
        collectionUrl: 'https://web3.okx.com/nft/collection/xlayer/tapecode-test1',
      },
    ],
    contracts: {
      processorFactory: '0x1f09DAeFA827f02CBb40967cc91b259763760761',
      containerOpener: '0x536adD8F30f03b69f6fbF29d425A816A0dC50106',
      siteRegistry: '0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6',
      domainBinding: '0x68809Fd2fb343aA57D0aeB7f33Defe477c9666f9',
      erc6551Registry: ERC6551_REGISTRY,
      bemToken: '0x60e62efa9405d6873c5deabd4e6cc91c25363952',
      transistors: '0xbe0eeE424C49d44592e4D498740F5B031Ef8e26D',
      usdtTokens: [
        { address: '0x779Ded0c9e1022225f8E0630b35a9b54bE713736', decimals: 6 },
        { address: '0x1E4a5963aBFD975d8c9021ce480b42188849D41d', decimals: 6 },
      ],
      ethToken: {
        address: '0x5A77f1443D16ee5761d310e38b62f77f726bC71c',
        decimals: 18,
        label: 'WETH',
      },
      wrappedNative: {
        address: '0xe538905cf8410324e03a5a23c1c177a474d59b2b',
        decimals: 18,
        label: 'WOKB',
        name: 'Wrapped OKB',
      },
    },
  },
  base: {
    key: 'base',
    id: 8453,
    name: 'Base',
    shortName: 'Base',
    nativeSymbol: 'ETH',
    accent: '#3b82f6',
    explorerUrl: 'https://basescan.org',
    rpcUrls: [
      'https://base-rpc.publicnode.com',
      'https://mainnet.base.org',
    ],
    contracts: {
      processorFactory: '0x1f09DAeFA827f02CBb40967cc91b259763760761',
      containerOpener: '0x536adD8F30f03b69f6fbF29d425A816A0dC50106',
      siteRegistry: '0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6',
      domainBinding: '0x68809Fd2fb343aA57D0aeB7f33Defe477c9666f9',
      erc6551Registry: ERC6551_REGISTRY,
      transistors: '0xbe0eeE424C49d44592e4D498740F5B031Ef8e26D',
      usdtTokens: [
        { address: '0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2', decimals: 6 },
      ],
      ethToken: {
        address: '0x4200000000000000000000000000000000000006',
        decimals: 18,
        label: 'WETH',
      },
    },
  },
};

export const CHAIN_LIST: TapeChainConfig[] = [
  TAPE_CHAINS.bnb,
  TAPE_CHAINS.xlayer,
  TAPE_CHAINS.base,
];

export const VIEM_CHAINS = {
  bnb: defineChain({
    id: 56,
    name: 'BNB Smart Chain',
    nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 },
    rpcUrls: { default: { http: [...TAPE_CHAINS.bnb.rpcUrls] } },
    blockExplorers: { default: { name: 'BscScan', url: 'https://bscscan.com' } },
  }),
  xlayer: defineChain({
    id: 196,
    name: 'X Layer',
    nativeCurrency: { name: 'OKB', symbol: 'OKB', decimals: 18 },
    rpcUrls: { default: { http: [...TAPE_CHAINS.xlayer.rpcUrls] } },
    blockExplorers: { default: { name: 'OKLink', url: 'https://www.oklink.com/xlayer' } },
  }),
  base: defineChain({
    id: 8453,
    name: 'Base',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    rpcUrls: { default: { http: [...TAPE_CHAINS.base.rpcUrls] } },
    blockExplorers: { default: { name: 'BaseScan', url: 'https://basescan.org' } },
  }),
} as const;

export const PROCESSOR_FACTORY_ABI = parseAbi([
  'function cpuCount() view returns (uint256)',
  'function cpuAt(uint256 index) view returns (address)',
  'function isCPU(address query) view returns (bool)',
]);

export const CONTAINER_OPENER_ABI = parseAbi([
  'function accountOf(address circuits, uint256 tokenId) view returns (address)',
  'function isOpened(address circuits, uint256 tokenId) view returns (bool)',
  'function open(address circuits, uint256 tokenId)',
]);

export const SITE_REGISTRY_ABI = parseAbi([
  'function isOpenedContainer(address container) view returns (bool)',
  'function pathCount(address container) view returns (uint256)',
  'function pathsRange(address container, uint256 from, uint256 n) view returns (string[])',
  'function fileInfo(address container, string path) view returns (uint32 size, string contentType, bytes32 sha256Hash, uint40 updatedAt, uint256 chunkCount)',
  'function fallbackPath(address container) view returns (string)',
  'function read(address container, string path) view returns (bytes)',
  'function readRange(address container, string path, uint256 offset, uint256 len) view returns (bytes)',
  'function putFile(address container, string path, string contentType, bytes32 sha256Hash, bytes data)',
  'function appendChunk(address container, string path, uint256 expectIndex, bytes data)',
  'function setFallback(address container, string path)',
]);

export const DOMAIN_BINDING_ABI = parseAbi([
  'function isContainerLive(address container) view returns (bool)',
  'function containerPaidUntil(address container) view returns (uint256)',
  'function monthlyFee() view returns (uint256)',
  'function bind(string name, address container, uint256 months) payable',
]);

export const ERC20_ABI = parseAbi([
  'function balanceOf(address account) view returns (uint256)',
  'function totalSupply() view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function approve(address spender, uint256 amount) returns (bool)',
]);

export const ERC721_ABI = parseAbi([
  'function balanceOf(address owner) view returns (uint256)',
  'function ownerOf(uint256 tokenId) view returns (address)',
  'function name() view returns (string)',
  'function symbol() view returns (string)',
  'function isApprovedForAll(address owner, address operator) view returns (bool)',
  'function setApprovalForAll(address operator, bool approved)',
]);

export const ERC1155_ABI = parseAbi([
  'function balanceOf(address account, uint256 id) view returns (uint256)',
  'function isApprovedForAll(address account, address operator) view returns (bool)',
  'function setApprovalForAll(address operator, bool approved)',
]);

interface QuickPreset {
  label: string;
  query: string;
  tag: string;
  note: string;
}

export const QUICK_PRESETS: QuickPreset[] = [
  {
    label: '4246.0.tape',
    query: '4246.0.tape',
    tag: 'DeWEB Site',
    note: 'Genesis CPU container on BNB Smart Chain',
  },
  {
    label: 'xlayer:1.0.tape',
    query: 'xlayer:1.0.tape',
    tag: 'X Layer',
    note: 'Container #1 on X Layer CPU #0',
  },
  {
    label: '0x571d…aF15',
    query: '0x571d447f4f24688eC35Ccf07f1D6993655F6aF15',
    tag: '3-Chain Builder',
    note: 'Active TapeOut builder holding NAND & circuits across all 3 chains',
  },
  {
    label: '1.0.tape',
    query: '1.0.tape',
    tag: 'Genesis #1',
    note: 'First circuit NFT on BNB Genesis CPU #0',
  },
];
