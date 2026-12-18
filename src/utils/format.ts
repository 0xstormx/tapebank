import { type ChainKey, TAPE_CHAINS } from '../config/tapeout';

export function shortAddr(addr: string, start = 6, end = 4): string {
  if (!addr) return addr;
  if (!addr.startsWith('0x') && addr.length <= 20) return addr;
  if (addr.length <= start + end + 2) return addr;
  return `${addr.slice(0, start)}…${addr.slice(-end)}`;
}

export function formatUsd(val: number): string {
  if (!Number.isFinite(val)) return '$0.00';
  if (val === 0) return '$0.00';
  if (val < 0.01) return `$${val.toFixed(5)}`;
  if (val >= 1_000_000_000) return `$${(val / 1_000_000_000).toFixed(2)}B`;
  if (val >= 1_000_000) return `$${(val / 1_000_000).toFixed(2)}M`;
  if (val >= 1_000) {
    return `$${val.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  return `$${val.toFixed(2)}`;
}

export function formatToken(raw: string | number, maxDecimals = 4): string {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num) || num === 0) return '0';
  if (num < 0.0001) return '<0.0001';
  if (num >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(2)}B`;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  return num.toLocaleString('en-US', { maximumFractionDigits: maxDecimals });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTimestamp(unixSec: number): string {
  if (!unixSec) return '—';
  const d = new Date(unixSec * 1000);
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function daysRemaining(unixSec: number): number | null {
  if (!unixSec) return null;
  const diff = unixSec * 1000 - Date.now();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

export function explorerAddressUrl(chain: ChainKey, address: string): string {
  return `${TAPE_CHAINS[chain].explorerUrl}/address/${address}`;
}
