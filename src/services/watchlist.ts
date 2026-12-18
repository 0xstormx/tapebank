export interface WatchlistEntry {
  id: string;
  query: string;
  label: string;
  note: string;
  addedAt: number;
}

const STORAGE_KEY = 'tapebank_watchlist_v1';

const DEFAULT_WATCHLIST: WatchlistEntry[] = [
  {
    id: 'preset-4246',
    query: '4246.0.tape',
    label: 'Genesis Reference Site',
    note: 'Official TapeKit SPEC example container on BNB CPU #0',
    addedAt: 1734400000000,
  },
  {
    id: 'preset-bem',
    query: '0x5ce033b2bfca3af30b3e8c8457deaf776a8b695a',
    label: '$BEM Token Contract',
    note: 'Core PoD token address on BNB Smart Chain',
    addedAt: 1734400000001,
  },
];

export function loadWatchlist(): WatchlistEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_WATCHLIST;
    const parsed = JSON.parse(raw) as WatchlistEntry[];
    if (!Array.isArray(parsed)) return DEFAULT_WATCHLIST;
    return parsed;
  } catch {
    return DEFAULT_WATCHLIST;
  }
}

export function saveWatchlist(entries: WatchlistEntry[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // ignore storage quota errors
  }
}
