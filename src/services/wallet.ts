import { type Address, type EIP1193Provider, getAddress, isAddress } from 'viem';
import { type ChainKey, TAPE_CHAINS } from '../config/tapeout';

export interface DiscoveredWallet {
  id: string;
  name: string;
  icon?: string;
  rdns?: string;
  provider: EIP1193Provider;
}

interface EIP6963ProviderInfo {
  uuid: string;
  name: string;
  icon: string;
  rdns: string;
}

interface EIP6963AnnounceEvent extends Event {
  detail: {
    info: EIP6963ProviderInfo;
    provider: EIP1193Provider;
  };
}

interface ExtendedEIP1193Provider extends EIP1193Provider {
  isMetaMask?: boolean;
  isRabby?: boolean;
  isOkxWallet?: boolean;
  isOKExWallet?: boolean;
  isCoinbaseWallet?: boolean;
  isBinance?: boolean;
  isTrust?: boolean;
  isTrustWallet?: boolean;
  isBitKeep?: boolean;
  isBitget?: boolean;
  providers?: ExtendedEIP1193Provider[];
}

export interface WalletSession {
  address: Address;
  chainId: number | null;
  walletName: string;
  readOnly: boolean;
  provider: EIP1193Provider | null;
  disconnectFn?: () => Promise<void>;
}

interface ActiveWcHandle {
  disconnect: () => Promise<void>;
}

let activeWcProvider: ActiveWcHandle | null = null;

export function getWalletConnectProjectId(): string {
  return (
    (
      import.meta.env as { VITE_WALLETCONNECT_PROJECT_ID?: string }
    ).VITE_WALLETCONNECT_PROJECT_ID?.trim() ?? ''
  );
}

/**
 * Safely parses EIP-1193 / WalletConnect chainId values whether hex ("0x38"),
 * decimal string ("56"), or number (56).
 */
export function parseChainId(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parsed = /^0x/i.test(trimmed)
      ? Number.parseInt(trimmed, 16)
      : Number.parseInt(trimmed, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
}

function sanitizeWalletIcon(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (/^data:image\/(png|jpeg|jpg|webp|gif|svg\+xml);/i.test(trimmed)) {
    return trimmed;
  }
  if (/^https:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return undefined;
}

function inferProviderName(eth: ExtendedEIP1193Provider): string {
  if (eth.isRabby) return 'Rabby Wallet';
  if (eth.isOkxWallet || eth.isOKExWallet) return 'OKX Wallet';
  if (eth.isTrust || eth.isTrustWallet) return 'Trust Wallet';
  if (eth.isBitKeep || eth.isBitget) return 'Bitget Wallet';
  if (eth.isBinance) return 'Binance Web3';
  if (eth.isCoinbaseWallet) return 'Coinbase Wallet';
  if (eth.isMetaMask) return 'MetaMask';
  return 'Browser Wallet';
}

function normalizeWalletKey(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes('okx')) return 'okx';
  if (lower.includes('metamask')) return 'metamask';
  if (lower.includes('trust')) return 'trust';
  if (lower.includes('rabby')) return 'rabby';
  if (lower.includes('bitget') || lower.includes('bitkeep')) return 'bitget';
  if (lower.includes('binance')) return 'binance';
  if (lower.includes('coinbase')) return 'coinbase';
  return lower.replace(/\s+/g, '');
}

export function discoverWallets(
  onUpdate: (wallets: DiscoveredWallet[]) => void
): () => void {
  const eip6963Map = new Map<string, DiscoveredWallet>();

  const emit = () => {
    const merged: DiscoveredWallet[] = [];
    const seenKeys = new Set<string>();
    const seenProviders = new Set<EIP1193Provider>();

    const addUnique = (w: DiscoveredWallet) => {
      const norm = normalizeWalletKey(w.name);
      if (seenProviders.has(w.provider) || seenKeys.has(norm)) return;
      seenProviders.add(w.provider);
      seenKeys.add(norm);
      merged.push(w);
    };

    // 1. Prioritize EIP-6963 announced wallets (highest fidelity & icons)
    for (const w of eip6963Map.values()) {
      addUnique(w);
    }

    // 2. Also scan dedicated wallet globals & window.ethereum.providers[] so wallets
    //    that do not announce via EIP-6963 (or inject lazily) are never missed.
    const win = window as Window & {
      ethereum?: ExtendedEIP1193Provider;
      okxwallet?: ExtendedEIP1193Provider;
      trustwallet?: ExtendedEIP1193Provider;
      bitkeep?: { ethereum?: ExtendedEIP1193Provider };
      binancew3w?: { ethereum?: ExtendedEIP1193Provider };
    };

    if (win.okxwallet && typeof win.okxwallet.request === 'function') {
      addUnique({
        id: 'injected-okx',
        name: 'OKX Wallet',
        provider: win.okxwallet,
      });
    }
    if (win.trustwallet && typeof win.trustwallet.request === 'function') {
      addUnique({
        id: 'injected-trust',
        name: 'Trust Wallet',
        provider: win.trustwallet,
      });
    }
    if (
      win.bitkeep?.ethereum &&
      typeof win.bitkeep.ethereum.request === 'function'
    ) {
      addUnique({
        id: 'injected-bitget',
        name: 'Bitget Wallet',
        provider: win.bitkeep.ethereum,
      });
    }
    if (
      win.binancew3w?.ethereum &&
      typeof win.binancew3w.ethereum.request === 'function'
    ) {
      addUnique({
        id: 'injected-binance',
        name: 'Binance Web3',
        provider: win.binancew3w.ethereum,
      });
    }

    if (win.ethereum) {
      const multi = Array.isArray(win.ethereum.providers)
        ? win.ethereum.providers
        : [win.ethereum];
      multi.forEach((prov, idx) => {
        if (!prov || typeof prov.request !== 'function') return;
        const name = inferProviderName(prov);
        addUnique({
          id: `injected-eth-${idx}-${normalizeWalletKey(name)}`,
          name,
          provider: prov,
        });
      });
    }

    onUpdate(merged);
  };

  const handler = (event: Event) => {
    const e = event as EIP6963AnnounceEvent;
    if (
      !e.detail?.provider ||
      typeof e.detail.provider.request !== 'function' ||
      !e.detail?.info?.name
    ) {
      return;
    }
    const key = e.detail.info.rdns || e.detail.info.uuid;
    eip6963Map.set(key, {
      id: key,
      name: e.detail.info.name,
      icon: sanitizeWalletIcon(e.detail.info.icon),
      rdns: e.detail.info.rdns,
      provider: e.detail.provider,
    });
    emit();
  };

  window.addEventListener('eip6963:announceProvider', handler);
  window.dispatchEvent(new Event('eip6963:requestProvider'));
  const t1 = window.setTimeout(emit, 120);
  const t2 = window.setTimeout(() => {
    window.dispatchEvent(new Event('eip6963:requestProvider'));
    emit();
  }, 800);

  return () => {
    window.removeEventListener('eip6963:announceProvider', handler);
    window.clearTimeout(t1);
    window.clearTimeout(t2);
  };
}

export function requestWalletRescan(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('eip6963:requestProvider'));
  }
}

function clearWalletConnectStorage(): void {
  if (typeof window === 'undefined') return;
  const stores: Storage[] = [];
  try {
    stores.push(window.localStorage);
  } catch {
    // ignore
  }
  try {
    stores.push(window.sessionStorage);
  } catch {
    // ignore
  }
  const keyPattern = /^(wc@2:|walletconnect|w3m|@w3m\/|@appkit\/|wagmi\.)/i;
  for (const store of stores) {
    try {
      const toRemove: string[] = [];
      for (let i = 0; i < store.length; i++) {
        const k = store.key(i);
        if (k && keyPattern.test(k)) toRemove.push(k);
      }
      for (const k of toRemove) {
        store.removeItem(k);
      }
    } catch {
      // ignore storage errors
    }
  }
}

export async function connectWalletProvider(
  wallet: DiscoveredWallet
): Promise<WalletSession> {
  let accounts: unknown;
  try {
    accounts = await wallet.provider.request({
      method: 'eth_requestAccounts',
    });
  } catch (err) {
    const e = err as { code?: number; message?: string };
    if (e?.code === 4001) {
      throw new Error('Connection cancelled in wallet.');
    }
    throw new Error(e?.message || 'Wallet connection request failed.');
  }

  const first = Array.isArray(accounts) ? accounts[0] : undefined;
  if (typeof first !== 'string' || !isAddress(first)) {
    throw new Error('No valid EVM account returned by wallet.');
  }

  let chainId: number | null = null;
  try {
    const rawChain = await wallet.provider.request({
      method: 'eth_chainId',
    });
    chainId = parseChainId(rawChain);
  } catch {
    chainId = null;
  }

  return {
    address: getAddress(first),
    chainId,
    walletName: wallet.name,
    readOnly: false,
    provider: wallet.provider,
    disconnectFn: async () => {
      // Revoke EIP-2255 site account permission where supported (MetaMask/OKX/Rabby)
      await wallet.provider
        .request({
          method: 'wallet_revokePermissions',
          params: [{ eth_accounts: {} }],
        })
        .catch(() => undefined);
      clearWalletConnectStorage();
    },
  };
}

export async function connectWalletConnectV2(
  projectId: string
): Promise<WalletSession> {
  const cleanId = projectId.trim();
  if (!cleanId) {
    throw new Error('WalletConnect is not configured for this deployment.');
  }

  // Clean up any stale WalletConnect relay instance before initializing a fresh pairing
  if (activeWcProvider) {
    await activeWcProvider.disconnect().catch(() => undefined);
    activeWcProvider = null;
  }

  // Dynamic import keeps initial DeWEB bundle fast until user picks WalletConnect QR
  const { EthereumProvider } = await import('@walletconnect/ethereum-provider');

  const dappOrigin =
    typeof window !== 'undefined' &&
    window.location.origin.startsWith('http') &&
    !['localhost', '127.0.0.1'].includes(window.location.hostname)
      ? window.location.origin
      : 'https://0xstormx.github.io/tapebank/';

  const wcProvider = await EthereumProvider.init({
    projectId: cleanId,
    // Use optionalChains so wallets on any default network pair cleanly without rejecting BSC
    optionalChains: [56, 196, 8453],
    showQrModal: true,
    rpcMap: {
      56: TAPE_CHAINS.bnb.rpcUrls[0],
      196: TAPE_CHAINS.xlayer.rpcUrls[0],
      8453: TAPE_CHAINS.base.rpcUrls[0],
    },
    metadata: {
      name: 'TapeBank PRO',
      description: 'Non-custodial TapeOut Multichain Portfolio, Radar & DeWEB Inspector',
      url: dappOrigin,
      icons: [],
    },
  });

  // Reset any stale leftover persisted WC session before opening a fresh QR prompt
  if (wcProvider.session) {
    await wcProvider.disconnect().catch(() => undefined);
  }

  let accounts: string[];
  try {
    accounts = await wcProvider.enable();
  } catch (err) {
    await wcProvider.disconnect().catch(() => undefined);
    const e = err as { code?: number; message?: string };
    if (e?.code === 4001 || /reject|cancel|close/i.test(e?.message ?? '')) {
      throw new Error('WalletConnect QR session cancelled.');
    }
    throw new Error(e?.message || 'WalletConnect connection failed.');
  }

  const first = accounts?.[0];
  if (!first || !isAddress(first)) {
    await wcProvider.disconnect().catch(() => undefined);
    throw new Error('No valid EVM account connected via WalletConnect.');
  }

  activeWcProvider = wcProvider;

  return {
    address: getAddress(first),
    chainId: parseChainId(wcProvider.chainId) ?? 56,
    walletName: 'WalletConnect (Mobile)',
    readOnly: false,
    provider: wcProvider as unknown as EIP1193Provider,
    disconnectFn: async () => {
      if (activeWcProvider === wcProvider) {
        activeWcProvider = null;
      }
      await wcProvider.disconnect().catch(() => undefined);
      clearWalletConnectStorage();
    },
  };
}

export async function switchOrAddTapeChain(
  provider: EIP1193Provider,
  chainKey: ChainKey
): Promise<number> {
  const cfg = TAPE_CHAINS[chainKey];
  const chainIdHex = `0x${cfg.id.toString(16)}`;

  // Avoid triggering an unnecessary wallet prompt if already on the target chain
  try {
    const currentHex = await provider.request({ method: 'eth_chainId' });
    if (parseChainId(currentHex) === cfg.id) {
      return cfg.id;
    }
  } catch {
    // Proceed to switch request if eth_chainId read fails
  }

  try {
    await provider.request({
      method: 'wallet_switchEthereumChain',
      params: [{ chainId: chainIdHex }],
    });
  } catch (err) {
    const e = err as {
      code?: number;
      message?: string;
      data?: { originalError?: { code?: number; message?: string } };
      cause?: { code?: number; message?: string };
    };
    const code = e?.code ?? e?.data?.originalError?.code ?? e?.cause?.code;
    const msg = `${e?.message ?? ''} ${e?.data?.originalError?.message ?? ''} ${e?.cause?.message ?? ''}`;

    if (code === 4001) {
      throw new Error('Network switch cancelled in wallet.');
    }

    if (
      code === 4902 ||
      /unrecognized chain|not been added|unknown chain|try adding the chain/i.test(
        msg
      )
    ) {
      await provider.request({
        method: 'wallet_addEthereumChain',
        params: [
          {
            chainId: chainIdHex,
            chainName: cfg.name,
            nativeCurrency: {
              name: cfg.nativeSymbol,
              symbol: cfg.nativeSymbol,
              decimals: 18,
            },
            rpcUrls: [...cfg.rpcUrls],
            blockExplorerUrls: [cfg.explorerUrl],
          },
        ],
      });
    } else {
      throw new Error(e?.message || 'Network switch failed.');
    }
  }

  // Strictly verify the wallet actually moved to the intended chain before returning
  const verifiedHex = await provider
    .request({ method: 'eth_chainId' })
    .catch(() => null);
  const verifiedId = parseChainId(verifiedHex);
  if (verifiedId !== null && verifiedId !== cfg.id) {
    throw new Error(
      `Wallet remained on chain #${verifiedId}. Switch to ${cfg.name} (#${cfg.id}) and try again.`
    );
  }
  return cfg.id;
}

/**
 * Mandatory pre-flight guard before ANY writeContract transaction:
 * 1. Confirms the connected wallet still exposes the expected signing account.
 * 2. Switches & verifies the active network matches the exact target chain.
 */
export async function assertLiveWalletReady(
  provider: EIP1193Provider,
  expectedAddress: Address,
  chainKey: ChainKey
): Promise<Address> {
  const accountsRaw: unknown = await provider
    .request({ method: 'eth_accounts' })
    .catch(() => []);
  const accounts = Array.isArray(accountsRaw)
    ? accountsRaw.filter(
        (a): a is Address => typeof a === 'string' && isAddress(a)
      )
    : [];

  if (accounts.length === 0) {
    throw new Error('Wallet session expired or locked. Reconnect your wallet first.');
  }

  const matched = accounts.find(
    (a) => a.toLowerCase() === expectedAddress.toLowerCase()
  );
  if (!matched) {
    throw new Error(
      'Active wallet account changed in your extension. Switch back or reconnect.'
    );
  }

  await switchOrAddTapeChain(provider, chainKey);
  return getAddress(matched);
}
