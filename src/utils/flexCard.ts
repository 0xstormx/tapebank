import type { WalletScanResult } from '../services/scanner';
import { formatToken, formatUsd, shortAddr } from './format';

export type FlexCardTheme = 'obsidian' | 'gold' | 'cobalt' | 'ivory';

export interface FlexCardFeaturedNft {
  title: string;
  collectionName: string;
  imageUrl: string | null;
  loadedImage?: HTMLImageElement | null;
}

export interface FlexCardOptions {
  theme: FlexCardTheme;
  hideAddress?: boolean;
  hideUsd?: boolean;
  holderTag?: string;
  featuredNft?: FlexCardFeaturedNft | null;
}

interface ThemePalette {
  isDark: boolean;
  bgStops: [string, string, string];
  glowA: [number, number, number, string, string];
  glowB: [number, number, number, string, string];
  borderGrad: [string, string, string];
  specHighlight: string;
  titlePrimary: string;
  titleSecondary: string;
  proBg: string;
  proFg: string;
  muted: string;
  divider: string;
  pillBg: string;
  pillBorder: string;
  pillText: string;
  heroGrad: [string, string];
  heroDollar: string;
  heroCents: string;
  cardBgTop: string;
  cardBgBot: string;
  cardBorder: string;
  cardLabel: string;
  cardVal: string;
  cardSub: string;
  showcaseBgTop: string;
  showcaseBgBot: string;
  showcaseBorder: string;
  footerText: string;
  verifiedColor: string;
  barTrack: string;
  xlayerDot: string;
}

const THEME_PALETTES: Record<FlexCardTheme, ThemePalette> = {
  obsidian: {
    isDark: true,
    bgStops: ['#040406', '#0b0b0f', '#020203'],
    glowA: [975, 220, 440, 'rgba(255, 255, 255, 0.085)', 'rgba(255, 255, 255, 0)'],
    glowB: [170, 520, 460, 'rgba(240, 185, 11, 0.11)', 'rgba(240, 185, 11, 0)'],
    borderGrad: [
      'rgba(255, 255, 255, 0.30)',
      'rgba(255, 255, 255, 0.09)',
      'rgba(245, 208, 97, 0.24)',
    ],
    specHighlight: 'rgba(255, 255, 255, 0.22)',
    titlePrimary: '#ffffff',
    titleSecondary: '#b4b4bd',
    proBg: '#ffffff',
    proFg: '#040406',
    muted: '#9ca3af',
    divider: 'rgba(255, 255, 255, 0.09)',
    pillBg: 'rgba(255, 255, 255, 0.06)',
    pillBorder: 'rgba(255, 255, 255, 0.14)',
    pillText: '#f4f4f5',
    heroGrad: ['#ffffff', '#e4e4e7'],
    heroDollar: '#a1a1aa',
    heroCents: '#a1a1aa',
    cardBgTop: 'rgba(255, 255, 255, 0.055)',
    cardBgBot: 'rgba(255, 255, 255, 0.022)',
    cardBorder: 'rgba(255, 255, 255, 0.11)',
    cardLabel: '#b4b4bd',
    cardVal: '#ffffff',
    cardSub: '#a1a1aa',
    showcaseBgTop: '#131318',
    showcaseBgBot: '#09090c',
    showcaseBorder: 'rgba(255, 255, 255, 0.17)',
    footerText: '#a1a1aa',
    verifiedColor: '#34d399',
    barTrack: 'rgba(255, 255, 255, 0.09)',
    xlayerDot: '#f4f4f5',
  },
  gold: {
    isDark: true,
    bgStops: ['#070604', '#161108', '#040302'],
    glowA: [975, 200, 480, 'rgba(245, 208, 97, 0.18)', 'rgba(245, 208, 97, 0)'],
    glowB: [170, 520, 460, 'rgba(217, 119, 6, 0.13)', 'rgba(217, 119, 6, 0)'],
    borderGrad: [
      'rgba(254, 240, 138, 0.55)',
      'rgba(202, 138, 4, 0.22)',
      'rgba(254, 240, 138, 0.45)',
    ],
    specHighlight: 'rgba(254, 240, 138, 0.35)',
    titlePrimary: '#fffbeb',
    titleSecondary: '#f5d061',
    proBg: '#f5d061',
    proFg: '#141008',
    muted: '#c7b897',
    divider: 'rgba(245, 208, 97, 0.16)',
    pillBg: 'rgba(245, 208, 97, 0.08)',
    pillBorder: 'rgba(245, 208, 97, 0.28)',
    pillText: '#fef3c7',
    heroGrad: ['#fffbeb', '#f5d061'],
    heroDollar: '#d4a644',
    heroCents: '#c7b897',
    cardBgTop: 'rgba(245, 208, 97, 0.07)',
    cardBgBot: 'rgba(245, 208, 97, 0.025)',
    cardBorder: 'rgba(245, 208, 97, 0.22)',
    cardLabel: '#e2d2ad',
    cardVal: '#fffbeb',
    cardSub: '#c7b897',
    showcaseBgTop: '#191309',
    showcaseBgBot: '#0c0905',
    showcaseBorder: 'rgba(245, 208, 97, 0.32)',
    footerText: '#c7b897',
    verifiedColor: '#f5d061',
    barTrack: 'rgba(245, 208, 97, 0.12)',
    xlayerDot: '#fef3c7',
  },
  cobalt: {
    isDark: true,
    bgStops: ['#020612', '#0a1836', '#02050e'],
    glowA: [975, 200, 500, 'rgba(56, 189, 248, 0.22)', 'rgba(56, 189, 248, 0)'],
    glowB: [170, 520, 460, 'rgba(37, 99, 235, 0.19)', 'rgba(37, 99, 235, 0)'],
    borderGrad: [
      'rgba(125, 211, 252, 0.48)',
      'rgba(59, 130, 246, 0.18)',
      'rgba(96, 165, 250, 0.42)',
    ],
    specHighlight: 'rgba(186, 230, 253, 0.3)',
    titlePrimary: '#ffffff',
    titleSecondary: '#7dd3fc',
    proBg: '#38bdf8',
    proFg: '#020612',
    muted: '#a5bddb',
    divider: 'rgba(148, 163, 184, 0.16)',
    pillBg: 'rgba(56, 189, 248, 0.1)',
    pillBorder: 'rgba(96, 165, 250, 0.28)',
    pillText: '#e0f2fe',
    heroGrad: ['#ffffff', '#bae6fd'],
    heroDollar: '#7dd3fc',
    heroCents: '#93c5fd',
    cardBgTop: 'rgba(23, 42, 82, 0.72)',
    cardBgBot: 'rgba(11, 21, 44, 0.72)',
    cardBorder: 'rgba(96, 165, 250, 0.24)',
    cardLabel: '#bae6fd',
    cardVal: '#ffffff',
    cardSub: '#a5bddb',
    showcaseBgTop: '#0d1d3d',
    showcaseBgBot: '#060e21',
    showcaseBorder: 'rgba(96, 165, 250, 0.32)',
    footerText: '#a5bddb',
    verifiedColor: '#38bdf8',
    barTrack: 'rgba(148, 163, 184, 0.15)',
    xlayerDot: '#f1f5f9',
  },
  ivory: {
    isDark: false,
    bgStops: ['#fdfcf8', '#f5f2ea', '#ede9de'],
    glowA: [975, 200, 480, 'rgba(240, 185, 11, 0.14)', 'rgba(240, 185, 11, 0)'],
    glowB: [170, 520, 440, 'rgba(0, 82, 255, 0.08)', 'rgba(0, 82, 255, 0)'],
    borderGrad: [
      'rgba(15, 23, 42, 0.22)',
      'rgba(15, 23, 42, 0.10)',
      'rgba(15, 23, 42, 0.20)',
    ],
    specHighlight: 'rgba(255, 255, 255, 0.9)',
    titlePrimary: '#09090b',
    titleSecondary: '#52525b',
    proBg: '#09090b',
    proFg: '#ffffff',
    muted: '#52525b',
    divider: 'rgba(15, 23, 42, 0.10)',
    pillBg: '#ffffff',
    pillBorder: 'rgba(15, 23, 42, 0.14)',
    pillText: '#18181b',
    heroGrad: ['#09090b', '#27272a'],
    heroDollar: '#71717a',
    heroCents: '#71717a',
    cardBgTop: '#ffffff',
    cardBgBot: '#faf8f3',
    cardBorder: 'rgba(15, 23, 42, 0.11)',
    cardLabel: '#52525b',
    cardVal: '#09090b',
    cardSub: '#52525b',
    showcaseBgTop: '#ffffff',
    showcaseBgBot: '#f8f6f0',
    showcaseBorder: 'rgba(15, 23, 42, 0.14)',
    footerText: '#52525b',
    verifiedColor: '#059669',
    barTrack: 'rgba(15, 23, 42, 0.09)',
    xlayerDot: '#18181b',
  },
};

const SANS =
  '"Inter", "Geist", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
const MONO = '"Geist Mono", ui-monospace, SFMono-Regular, Menlo, monospace';

function rrect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function measureTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  tracking: number
): number {
  if (!text) return 0;
  return (
    ctx.measureText(text).width + Math.max(0, text.length - 1) * tracking
  );
}

function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  tracking: number
): number {
  let cursor = x;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    ctx.fillText(ch, cursor, y);
    cursor += ctx.measureText(ch).width + tracking;
  }
  return cursor - x;
}

function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxSize: number,
  minSize: number,
  weight = 800,
  family = SANS
): number {
  for (let size = maxSize; size >= minSize; size -= 1) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) return size;
  }
  return minSize;
}

function drawVerifiedBadge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r = 7.5
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#0ea5e9';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(cx - r * 0.42, cy + r * 0.02);
  ctx.lineTo(cx - r * 0.1, cy + r * 0.36);
  ctx.lineTo(cx + r * 0.46, cy - r * 0.3);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.restore();
}

function drawCrownIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, 10);
  ctx.lineTo(1.6, 2.5);
  ctx.lineTo(5.2, 6.2);
  ctx.lineTo(8.5, 0.8);
  ctx.lineTo(11.8, 6.2);
  ctx.lineTo(15.4, 2.5);
  ctx.lineTo(17, 10);
  ctx.closePath();
  ctx.fill();
  rrect(ctx, 0.8, 11.2, 15.4, 2.1, 1);
  ctx.fill();
  ctx.restore();
}

function drawTapeBankEmblem(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  isDark: boolean
) {
  ctx.save();
  ctx.translate(x, y);
  const scale = size / 64;
  ctx.scale(scale, scale);

  rrect(ctx, 0, 0, 64, 64, 15);
  const bg = ctx.createLinearGradient(0, 0, 64, 64);
  bg.addColorStop(0, '#131c31');
  bg.addColorStop(1, '#070b14');
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = isDark
    ? 'rgba(255, 255, 255, 0.24)'
    : 'rgba(15, 23, 42, 0.2)';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Pediment roof
  ctx.beginPath();
  ctx.moveTo(32, 10.5);
  ctx.lineTo(52, 22);
  ctx.lineTo(12, 22);
  ctx.closePath();
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(32, 17.5, 2.3, 0, Math.PI * 2);
  ctx.fillStyle = '#F0B90B';
  ctx.fill();

  rrect(ctx, 11, 24.5, 42, 3.2, 1.5);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  // Pillar 1 — BNB Yellow
  rrect(ctx, 14, 38, 9, 10, 1.5);
  ctx.fillStyle = '#F0B90B';
  ctx.fill();

  // Pillar 2 — X Layer Black
  rrect(ctx, 27.5, 34, 9, 14, 1.5);
  ctx.fillStyle = '#0B0D11';
  ctx.fill();
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.82)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Pillar 3 — Base Blue
  rrect(ctx, 41, 30.5, 9, 17.5, 1.5);
  ctx.fillStyle = '#0052FF';
  ctx.fill();
  ctx.strokeStyle = 'rgba(147, 197, 253, 0.65)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  rrect(ctx, 10, 50, 44, 4.2, 1.5);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();

  ctx.restore();
}

export function getWalletTier(data: WalletScanResult): {
  label: string;
  isWhale: boolean;
  bg: string;
  fg: string;
  border: string;
} {
  // High-balance holders receive the prestigious WHALE rank
  if (data.totalUsd >= 10_000 || data.totalBem >= 1_000) {
    return {
      label: 'WHALE',
      isWhale: true,
      bg: '#f5d061',
      fg: '#09090b',
      border: '#fef08a',
    };
  }
  if (data.totalRigs >= 5) {
    return {
      label: 'RIG OPERATOR',
      isWhale: false,
      bg: '#f0b90b',
      fg: '#09090b',
      border: '#f0b90b',
    };
  }
  if (data.totalUsd >= 1_000 || data.totalBem >= 100) {
    return {
      label: 'POD BUILDER',
      isWhale: false,
      bg: '#10b981',
      fg: '#022c22',
      border: '#34d399',
    };
  }
  if (data.totalCircuits >= 3 || data.totalNand >= 5_000) {
    return {
      label: 'CIRCUIT ARCHITECT',
      isWhale: false,
      bg: '#2563eb',
      fg: '#ffffff',
      border: '#60a5fa',
    };
  }
  if (data.totalEcosystemNfts > 0) {
    return {
      label: 'NFT COLLECTOR',
      isWhale: false,
      bg: '#ffffff',
      fg: '#09090b',
      border: '#ffffff',
    };
  }
  return {
    label: 'TAPEOUT MEMBER',
    isWhale: false,
    bg: '#f4f4f5',
    fg: '#09090b',
    border: '#d4d4d8',
  };
}

interface DynamicHoldingCard {
  label: string;
  value: string;
  unit?: string;
  sub: string;
  accent: string;
}

function buildDynamicHoldings(
  data: WalletScanResult,
  options: FlexCardOptions
): DynamicHoldingCard[] {
  const items: DynamicHoldingCard[] = [];
  const bemUsdTotal = data.chains.reduce((s, c) => s + c.bemUsd, 0);
  const totalLatch = data.chains.reduce(
    (s, c) => s + Number(c.latchBalance ?? '0'),
    0
  );
  const totalTransistors = data.totalNand + totalLatch;
  const nonRigCircuits = Math.max(0, data.totalCircuits - data.totalRigs);
  const totalContainers = data.chains.filter((c) => c.container !== null).length;
  const liveContainers = data.chains.filter(
    (c) => c.container !== null && c.container.isLive
  ).length;
  const ecoList = data.chains.flatMap((c) =>
    c.ecosystemNfts.filter((n) => n.standard === 'ERC-721' && n.balance > 0)
  );

  // 1. $BEM — ONLY if held
  if (data.totalBem > 0) {
    items.push({
      label: '$BEM BALANCE',
      value: formatToken(data.totalBem, 2),
      unit: 'BEM',
      sub: options.hideUsd ? 'Verified On-Chain' : formatUsd(bemUsdTotal),
      accent: '#34d399',
    });
  }

  // 2. Ecosystem NFTs — ONLY if held
  if (data.totalEcosystemNfts > 0) {
    const primaryName = ecoList[0]?.name ?? 'TapeOut NFT';
    const subLabel =
      ecoList.length > 1
        ? `${primaryName} +${ecoList.length - 1}`
        : primaryName;
    items.push({
      label: 'ECOSYSTEM NFT',
      value: String(data.totalEcosystemNfts),
      unit: data.totalEcosystemNfts === 1 ? 'NFT' : 'NFTs',
      sub: subLabel,
      accent: '#a78bfa',
    });
  }

  // 3. Mining Rigs — ONLY if held
  if (data.totalRigs > 0) {
    items.push({
      label: 'MINING RIGS',
      value: String(data.totalRigs),
      unit: data.totalRigs === 1 ? 'Rig' : 'Rigs',
      sub: 'BNB CPU #30',
      accent: '#f0b90b',
    });
  }

  // 4. Circuit NFTs — ONLY if held
  if (nonRigCircuits > 0) {
    const cpuChains = data.chains.filter((c) =>
      c.circuits.some((ci) => !ci.isRigNft)
    ).length;
    items.push({
      label: 'CIRCUIT NFTS',
      value: String(nonRigCircuits),
      unit: nonRigCircuits === 1 ? 'CPU' : 'CPUs',
      sub: cpuChains === 1 ? '1 Mainnet' : `${cpuChains} Mainnets`,
      accent: '#38bdf8',
    });
  }

  // 5. Transistors — ONLY if held
  if (totalTransistors > 0) {
    items.push({
      label: 'TRANSISTORS',
      value: totalTransistors.toLocaleString('en-US'),
      sub:
        totalLatch > 0
          ? `${data.totalNand.toLocaleString('en-US')} NAND · ${totalLatch.toLocaleString('en-US')} LATCH`
          : 'NAND Gates',
      accent: '#fbbf24',
    });
  }

  // 6. DeWEB Sites — ONLY if opened
  if (totalContainers > 0) {
    items.push({
      label: 'DEWEB SITES',
      value: String(totalContainers),
      unit: 'tape://',
      sub: liveContainers > 0 ? `${liveContainers} Live` : 'On-Chain Site',
      accent: '#c084fc',
    });
  }

  // 7. Multichain USDT, OKB, BNB & ETH — ONLY if held
  if (data.totalUsdt >= 0.01 && items.length < 4) {
    items.push({
      label: 'USDT HOLDINGS',
      value: formatToken(data.totalUsdt, 2),
      unit: 'USDT',
      sub: 'Across 3 Chains',
      accent: '#14b8a6',
    });
  }
  if (data.totalOkb >= 0.0001 && items.length < 4) {
    const xlChain = data.chains.find((c) => c.chain === 'xlayer');
    const okbUsd = (xlChain?.nativeUsd ?? 0) + (xlChain?.wrappedNativeUsd ?? 0);
    items.push({
      label: 'OKB + WOKB',
      value: formatToken(data.totalOkb),
      unit: 'OKB',
      sub: options.hideUsd ? 'X Layer' : formatUsd(okbUsd),
      accent: '#e4e4e7',
    });
  }
  if (data.totalBnb >= 0.0001 && items.length < 4) {
    const bnbChain = data.chains.find((c) => c.chain === 'bnb');
    const bnbUsd =
      (bnbChain?.nativeUsd ?? 0) + (bnbChain?.wrappedNativeUsd ?? 0);
    items.push({
      label: 'BNB + WBNB',
      value: formatToken(data.totalBnb),
      unit: 'BNB',
      sub: options.hideUsd ? 'BNB Chain' : formatUsd(bnbUsd),
      accent: '#f0b90b',
    });
  }
  if (data.totalEth >= 0.0001 && items.length < 4) {
    const totalEthUsd = data.chains.reduce(
      (s, c) => s + (c.chain === 'base' ? c.nativeUsd : 0) + c.ethTokenUsd,
      0
    );
    items.push({
      label: 'ETH + WETH',
      value: formatToken(data.totalEth),
      unit: 'ETH',
      sub: options.hideUsd ? 'Across 3 Chains' : formatUsd(totalEthUsd),
      accent: '#6366f1',
    });
  }

  // 8. Native Gas Balances — show non-zero chain gas when < 2 protocol cards exist
  if (items.length < 2) {
    for (const ch of data.chains) {
      const nativeNum = Number(ch.nativeBalance);
      if (nativeNum > 0 && items.length < 3) {
        const name =
          ch.chain === 'bnb'
            ? 'BNB CHAIN'
            : ch.chain === 'xlayer'
              ? 'X LAYER'
              : 'BASE CHAIN';
        const sym =
          ch.chain === 'bnb' ? 'BNB' : ch.chain === 'xlayer' ? 'OKB' : 'ETH';
        const accent =
          ch.chain === 'bnb'
            ? '#f0b90b'
            : ch.chain === 'xlayer'
              ? '#e4e4e7'
              : '#3b82f6';
        items.push({
          label: name,
          value: formatToken(ch.nativeBalance),
          unit: sym,
          sub: options.hideUsd ? 'Native Balance' : formatUsd(ch.nativeUsd),
          accent,
        });
      }
    }
  }

  return items.slice(0, 4);
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
) {
  ctx.save();
  rrect(ctx, x, y, w, h, radius);
  ctx.clip();
  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const boxRatio = w / h;
  let dw = w;
  let dh = h;
  let dx = x;
  let dy = y;
  if (imgRatio > boxRatio) {
    dw = h * imgRatio;
    dx = x - (dw - w) / 2;
  } else {
    dh = w / imgRatio;
    dy = y - (dh - h) / 2;
  }
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
}

function renderWhaleFlexCanvas(
  data: WalletScanResult,
  options: FlexCardOptions = {
    theme: 'obsidian',
    hideAddress: false,
    hideUsd: false,
  }
): HTMLCanvasElement {
  const W = 1200;
  const H = 630;
  const DPR = 2; // 2400x1260 2x Retina PNG
  const canvas = document.createElement('canvas');
  canvas.width = W * DPR;
  canvas.height = H * DPR;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(DPR, DPR);

  const pal = THEME_PALETTES[options.theme] ?? THEME_PALETTES.obsidian;
  const isDark = pal.isDark;
  const tier = getWalletTier(data);

  // 1. CNC Matte Black / Collector Backdrop
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, pal.bgStops[0]);
  bg.addColorStop(0.5, pal.bgStops[1]);
  bg.addColorStop(1, pal.bgStops[2]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const [ax, ay, ar, a0, a1] = pal.glowA;
  const gA = ctx.createRadialGradient(ax, ay, 10, ax, ay, ar);
  gA.addColorStop(0, a0);
  gA.addColorStop(1, a1);
  ctx.fillStyle = gA;
  ctx.fillRect(0, 0, W, H);

  const [bx, by, br, b0, b1] = pal.glowB;
  const gB = ctx.createRadialGradient(bx, by, 10, bx, by, br);
  gB.addColorStop(0, b0);
  gB.addColorStop(1, b1);
  ctx.fillStyle = gB;
  ctx.fillRect(0, 0, W, H);

  // Extra subtle gold ambient aura behind the WHALE badge when earned
  if (tier.isWhale && isDark) {
    const wg = ctx.createRadialGradient(W - 140, 68, 8, W - 140, 68, 260);
    wg.addColorStop(0, 'rgba(245, 208, 97, 0.16)');
    wg.addColorStop(1, 'rgba(245, 208, 97, 0)');
    ctx.fillStyle = wg;
    ctx.fillRect(0, 0, W, H);
  }

  // Subtle metallic satin sweep
  if (isDark) {
    const sheen = ctx.createLinearGradient(0, 0, W * 0.95, H * 0.72);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.45, 'rgba(255,255,255,0.022)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.052)');
    sheen.addColorStop(0.55, 'rgba(255,255,255,0)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, W, H);
  }

  // Precision Gradient Metallic Outer Bevel Frame
  const outerStroke = ctx.createLinearGradient(18, 18, W - 18, H - 18);
  outerStroke.addColorStop(0, pal.borderGrad[0]);
  outerStroke.addColorStop(0.5, pal.borderGrad[1]);
  outerStroke.addColorStop(1, pal.borderGrad[2]);
  rrect(ctx, 18, 18, W - 36, H - 36, 26);
  ctx.strokeStyle = outerStroke;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Top edge specular glint
  const topGlint = ctx.createLinearGradient(160, 18, W - 160, 18);
  topGlint.addColorStop(0, 'rgba(255,255,255,0)');
  topGlint.addColorStop(0.5, pal.specHighlight);
  topGlint.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.strokeStyle = topGlint;
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(160, 19);
  ctx.lineTo(W - 160, 19);
  ctx.stroke();

  // 2. Top Brand & Rank Header
  drawTapeBankEmblem(ctx, 52, 44, 48, isDark);

  ctx.font = `800 28px ${SANS}`;
  ctx.fillStyle = pal.titlePrimary;
  ctx.fillText('Tape', 114, 71);
  const tapeW = ctx.measureText('Tape').width;
  ctx.fillStyle = pal.titleSecondary;
  ctx.fillText('Bank', 114 + tapeW, 71);
  const bankW = ctx.measureText('Bank').width;

  rrect(ctx, 114 + tapeW + bankW + 10, 49, 44, 23, 6);
  ctx.fillStyle = pal.proBg;
  ctx.fill();
  ctx.fillStyle = pal.proFg;
  ctx.font = `800 10.5px ${SANS}`;
  drawTrackedText(ctx, 'PRO', 114 + tapeW + bankW + 20, 64.5, 0.8);

  ctx.fillStyle = pal.muted;
  ctx.font = `500 12.5px ${SANS}`;
  ctx.fillText('Multichain On-Chain Portfolio', 114, 91);

  // Top-Right Rank Pill (24K Brushed Gold Crown Pill for WHALE!) + LIVE Pill
  ctx.font = `800 12px ${SANS}`;
  const trackingTier = 1.1;
  const textW = measureTrackedText(ctx, tier.label, trackingTier);
  const iconPad = tier.isWhale ? 24 : 0;
  const tierW = Math.max(tier.isWhale ? 124 : 138, textW + 34 + iconPad);
  const tierX = W - 52 - tierW;

  rrect(ctx, tierX, 49, tierW, 36, 999);
  if (tier.isWhale) {
    const goldGrad = ctx.createLinearGradient(tierX, 49, tierX + tierW, 85);
    goldGrad.addColorStop(0, '#fef08a');
    goldGrad.addColorStop(0.5, '#f5c84c');
    goldGrad.addColorStop(1, '#d99b1e');
    ctx.fillStyle = goldGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(254, 249, 195, 0.7)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    drawCrownIcon(ctx, tierX + 18, 60.5, '#09090b');
    ctx.fillStyle = '#09090b';
    drawTrackedText(ctx, tier.label, tierX + 41, 71.5, trackingTier);
  } else {
    ctx.fillStyle = tier.bg;
    ctx.fill();
    ctx.fillStyle = tier.fg;
    const tx = tierX + (tierW - textW) / 2;
    drawTrackedText(ctx, tier.label, tx, 71.5, trackingTier);
  }

  const liveW = 86;
  const liveX = tierX - liveW - 10;
  rrect(ctx, liveX, 49, liveW, 36, 999);
  ctx.fillStyle = pal.pillBg;
  ctx.fill();
  ctx.strokeStyle = pal.pillBorder;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(liveX + 20, 67, 4, 0, Math.PI * 2);
  ctx.fillStyle = '#34d399';
  ctx.fill();
  ctx.fillStyle = pal.pillText;
  ctx.font = `700 11px ${SANS}`;
  drawTrackedText(ctx, 'LIVE', liveX + 31, 71, 0.9);

  // Header Divider
  ctx.strokeStyle = pal.divider;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(52, 112);
  ctx.lineTo(W - 52, 112);
  ctx.stroke();

  // Check if wallet has a loaded Ecosystem NFT image for the right showcase
  const featured = options.featuredNft;
  const hasNftArt = Boolean(
    featured &&
      featured.loadedImage &&
      featured.loadedImage.complete &&
      featured.loadedImage.naturalWidth > 0
  );

  // Active chains only (chains holding either USD value or NFTs)
  const activeChains = data.chains
    .map((c) => {
      const usd =
        c.nativeUsd + c.bemUsd + c.usdtUsd + c.ethTokenUsd + c.wrappedNativeUsd;
      const nftCount =
        c.circuits.reduce((s, x) => s + x.balance, 0) +
        c.ecosystemNfts
          .filter((n) => n.standard === 'ERC-721')
          .reduce((s, x) => s + x.balance, 0);
      return {
        key: c.chain,
        name:
          c.chain === 'bnb' ? 'BNB' : c.chain === 'xlayer' ? 'X Layer' : 'Base',
        usd,
        nftCount,
        color:
          c.chain === 'bnb'
            ? '#f0b90b'
            : c.chain === 'xlayer'
              ? pal.xlayerDot
              : '#3b82f6',
      };
    })
    .filter((c) => c.usd > 0 || c.nftCount > 0);

  const leftAreaW = hasNftArt ? 790 : 1096;

  // 3. Hero Section (Address Pill + Split Editorial Net Worth + Chain Allocation)
  const cleanTag = (options.holderTag ?? '').trim().slice(0, 26);
  const displayAddr = options.hideAddress
    ? `${data.address.slice(0, 8)}••••••${data.address.slice(-4)}`
    : shortAddr(data.address, 10, 8);

  const addrLabel = cleanTag ? `${cleanTag}  ·  ${displayAddr}` : displayAddr;
  ctx.font = cleanTag ? `700 14px ${SANS}` : `600 13.5px ${MONO}`;
  const addrPillW = Math.min(leftAreaW, ctx.measureText(addrLabel).width + 34);
  rrect(ctx, 52, 134, addrPillW, 35, 999);
  ctx.fillStyle = pal.pillBg;
  ctx.fill();
  ctx.strokeStyle = pal.pillBorder;
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = pal.pillText;
  ctx.fillText(addrLabel, 69, 156.5);

  // Tracked Portfolio Value Eyebrow
  ctx.fillStyle = pal.muted;
  ctx.font = `700 11.5px ${SANS}`;
  drawTrackedText(ctx, 'NET PORTFOLIO VALUE', 52, 204, 1.5);

  // Luxury Split Typography Hero Balance ($ slightly refined, bold integer, crisp muted .cents)
  const rawUsd = options.hideUsd ? '$••,•••.••' : formatUsd(data.totalUsd);
  const baseSize = rawUsd.length > 11 ? 72 : 88;
  const heroGrad = ctx.createLinearGradient(52, 214, 52, 300);
  heroGrad.addColorStop(0, pal.heroGrad[0]);
  heroGrad.addColorStop(1, pal.heroGrad[1]);

  if (!options.hideUsd && rawUsd.startsWith('$') && rawUsd.includes('.')) {
    const dotIdx = rawUsd.indexOf('.');
    const intPart = rawUsd.slice(1, dotIdx);
    const decPart = rawUsd.slice(dotIdx);
    let cursorX = 52;

    // Subtle elevated $ currency symbol
    ctx.font = `700 ${Math.round(baseSize * 0.62)}px ${SANS}`;
    ctx.fillStyle = pal.heroDollar;
    ctx.fillText('$', cursorX, 278);
    cursorX += ctx.measureText('$').width + 4;

    // Bold primary integer
    ctx.font = `800 ${baseSize}px ${SANS}`;
    ctx.fillStyle = heroGrad;
    ctx.fillText(intPart, cursorX, 294);
    cursorX += ctx.measureText(intPart).width + 1;

    // Refined secondary decimals
    ctx.font = `700 ${Math.round(baseSize * 0.56)}px ${SANS}`;
    ctx.fillStyle = pal.heroCents;
    ctx.fillText(decPart, cursorX, 294);
  } else {
    ctx.font = `800 ${baseSize}px ${SANS}`;
    ctx.fillStyle = heroGrad;
    ctx.fillText(rawUsd, 52, 294);
  }

  // Chain Allocation Bar + Bright Crisp Legend
  const barW = hasNftArt ? 740 : 640;
  const barY = 322;
  const totalChainUsd = activeChains.reduce((s, c) => s + c.usd, 0);

  if (totalChainUsd > 0) {
    rrect(ctx, 52, barY, barW, 9, 4.5);
    ctx.fillStyle = pal.barTrack;
    ctx.fill();

    let cx = 52;
    const usdChains = activeChains.filter((c) => c.usd > 0);
    usdChains.forEach((c, i) => {
      const segW = Math.max(12, (c.usd / totalChainUsd) * barW);
      ctx.save();
      rrect(ctx, 52, barY, barW, 9, 4.5);
      ctx.clip();
      ctx.fillStyle = c.color;
      ctx.fillRect(
        cx,
        barY,
        i === usdChains.length - 1 ? barW - (cx - 52) : segW,
        9
      );
      ctx.restore();
      cx += segW + 2;
    });
  }

  let legX = 52;
  const legY = totalChainUsd > 0 ? barY + 32 : barY + 10;
  activeChains.forEach((c) => {
    ctx.beginPath();
    ctx.arc(legX + 4.5, legY - 4.5, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = c.color;
    ctx.fill();

    let text = c.name;
    if (c.usd > 0 && !options.hideUsd) {
      text = `${c.name}  ${formatUsd(c.usd)}`;
    } else if (c.usd > 0 && options.hideUsd && totalChainUsd > 0) {
      text = `${c.name}  ${Math.round((c.usd / totalChainUsd) * 100)}%`;
    } else if (c.nftCount > 0) {
      text = `${c.name} · ${c.nftCount} ${c.nftCount === 1 ? 'NFT' : 'NFTs'}`;
    }

    ctx.fillStyle = pal.pillText;
    ctx.font = `600 13.5px ${SANS}`;
    ctx.fillText(text, legX + 15, legY);
    legX += ctx.measureText(text).width + 32;
  });

  // 4. Right Side: Framed Live Ecosystem NFT Collector Showcase
  if (hasNftArt && featured?.loadedImage) {
    const boxW = 272;
    const boxH = 386;
    const boxX = W - 52 - boxW;
    const boxY = 140;

    // Soft studio rim glow behind showcase
    if (isDark) {
      const sg = ctx.createRadialGradient(
        boxX + boxW / 2,
        boxY + 140,
        24,
        boxX + boxW / 2,
        boxY + 140,
        200
      );
      sg.addColorStop(0, 'rgba(255, 255, 255, 0.08)');
      sg.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = sg;
      ctx.fillRect(boxX - 40, boxY - 30, boxW + 80, boxH + 60);
    }

    rrect(ctx, boxX, boxY, boxW, boxH, 20);
    const sGrad = ctx.createLinearGradient(boxX, boxY, boxX, boxY + boxH);
    sGrad.addColorStop(0, pal.showcaseBgTop);
    sGrad.addColorStop(1, pal.showcaseBgBot);
    ctx.fillStyle = sGrad;
    ctx.fill();
    ctx.strokeStyle = pal.showcaseBorder;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    const imgPad = 12;
    const imgSize = boxW - imgPad * 2;
    drawCoverImage(
      ctx,
      featured.loadedImage,
      boxX + imgPad,
      boxY + imgPad,
      imgSize,
      imgSize,
      14
    );

    // Seamless vignette into card info
    const fade = ctx.createLinearGradient(
      boxX + imgPad,
      boxY + imgPad + imgSize - 56,
      boxX + imgPad,
      boxY + imgPad + imgSize
    );
    fade.addColorStop(0, 'rgba(0,0,0,0)');
    fade.addColorStop(
      1,
      isDark ? 'rgba(11, 11, 15, 0.78)' : 'rgba(255, 255, 255, 0.25)'
    );
    ctx.fillStyle = fade;
    ctx.fillRect(boxX + imgPad, boxY + imgPad + imgSize - 56, imgSize, 56);

    // Crisp Token ID (# muted + bold white number)
    const idClean = featured.title.replace(/^#/, '');
    const idY = boxY + imgPad + imgSize + 36;
    ctx.font = `700 17px ${SANS}`;
    ctx.fillStyle = pal.muted;
    ctx.fillText('#', boxX + 18, idY);
    const hashW = ctx.measureText('#').width;
    ctx.font = `800 22px ${SANS}`;
    ctx.fillStyle = pal.cardVal;
    ctx.fillText(idClean, boxX + 18 + hashW + 2, idY);

    // Collection Name + Real Vector Blue Verified Badge
    const colY = idY + 26;
    ctx.font = `600 14px ${SANS}`;
    ctx.fillStyle = pal.cardLabel;
    ctx.fillText(featured.collectionName, boxX + 18, colY);
    const colW = ctx.measureText(featured.collectionName).width;
    drawVerifiedBadge(ctx, boxX + 18 + colW + 14, colY - 4.5, 7);

    // Subtle chain tag pill at bottom of showcase
    ctx.font = `700 10px ${SANS}`;
    ctx.fillStyle = pal.muted;
    drawTrackedText(ctx, 'X LAYER · VERIFIED NFT', boxX + 18, colY + 28, 1.1);
  }

  // 5. Dynamic Held-Assets Row (ONLY assets with balance > 0, never any 0 cards!)
  const holdings = buildDynamicHoldings(data, options);
  if (holdings.length > 0) {
    const rowY = 394;
    const rowH = 132;
    const gap = 14;
    const rowMaxW = hasNftArt ? W - 104 - 272 - 24 : W - 104;
    const count = holdings.length;
    const cardW = (rowMaxW - gap * (count - 1)) / count;

    holdings.forEach((h, idx) => {
      const cx = 52 + idx * (cardW + gap);
      rrect(ctx, cx, rowY, cardW, rowH, 16);
      const cGrad = ctx.createLinearGradient(cx, rowY, cx, rowY + rowH);
      cGrad.addColorStop(0, pal.cardBgTop);
      cGrad.addColorStop(1, pal.cardBgBot);
      ctx.fillStyle = cGrad;
      ctx.fill();
      ctx.strokeStyle = pal.cardBorder;
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Razor-thin top metallic specular accent on each tile
      if (isDark) {
        const tg = ctx.createLinearGradient(cx + 16, rowY, cx + cardW - 16, rowY);
        tg.addColorStop(0, 'rgba(255,255,255,0)');
        tg.addColorStop(0.5, 'rgba(255,255,255,0.16)');
        tg.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.strokeStyle = tg;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx + 16, rowY + 1);
        ctx.lineTo(cx + cardW - 16, rowY + 1);
        ctx.stroke();
      }

      // Colored accent dot + tracked crisp uppercase label
      ctx.beginPath();
      ctx.arc(cx + 20, rowY + 28, 3.8, 0, Math.PI * 2);
      ctx.fillStyle = h.accent;
      ctx.fill();

      ctx.fillStyle = pal.cardLabel;
      ctx.font = `700 10.5px ${SANS}`;
      drawTrackedText(ctx, h.label, cx + 31, rowY + 32, 0.9);

      // Auto-fitted Value + Colored Unit Suffix (never clips!)
      const innerMaxW = cardW - 36;
      const fullStr = h.unit ? `${h.value} ${h.unit}` : h.value;
      const valSize = fitFontSize(ctx, fullStr, innerMaxW, 28, 17, 800, SANS);

      ctx.font = `800 ${valSize}px ${SANS}`;
      ctx.fillStyle = pal.cardVal;
      ctx.fillText(h.value, cx + 18, rowY + 78);

      if (h.unit) {
        const vw = ctx.measureText(h.value).width;
        const unitSize = Math.max(12, Math.round(valSize * 0.62));
        ctx.font = `700 ${unitSize}px ${SANS}`;
        ctx.fillStyle = h.accent;
        ctx.fillText(h.unit, cx + 18 + vw + 6, rowY + 78);
      }

      // High-contrast crisp subtitle
      const subSize = fitFontSize(ctx, h.sub, innerMaxW, 13, 11, 600, SANS);
      ctx.fillStyle = pal.cardSub;
      ctx.font = `600 ${subSize}px ${SANS}`;
      ctx.fillText(h.sub, cx + 18, rowY + 108);
    });
  }

  // 6. Clean High-Craft Footer
  ctx.strokeStyle = pal.divider;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(52, 558);
  ctx.lineTo(W - 52, 558);
  ctx.stroke();

  ctx.fillStyle = pal.footerText;
  ctx.font = `600 13px ${SANS}`;
  ctx.fillText('TapeBank PRO  ·  BNB · X Layer · Base', 52, 589);

  const dateStamp = `Verified On-Chain  ·  ${new Date().toISOString().slice(0, 10)}`;
  ctx.font = `600 13px ${SANS}`;
  const stampW = ctx.measureText(dateStamp).width;
  ctx.fillStyle = pal.verifiedColor;
  ctx.fillText(dateStamp, W - 52 - stampW, 589);

  return canvas;
}

export function renderWhaleFlexCardDataUrl(
  data: WalletScanResult,
  options: FlexCardOptions = {
    theme: 'obsidian',
    hideAddress: false,
    hideUsd: false,
  }
): string {
  return renderWhaleFlexCanvas(data, options).toDataURL('image/png');
}

export function downloadWhaleFlexCard(
  data: WalletScanResult,
  options: FlexCardOptions = {
    theme: 'obsidian',
    hideAddress: false,
    hideUsd: false,
  }
): void {
  const canvas = renderWhaleFlexCanvas(data, options);
  const link = document.createElement('a');
  link.download = `tapebank-pro-${options.theme}-${shortAddr(data.address, 6, 4).replace('…', '-')}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export async function copyWhaleFlexCardToClipboard(
  data: WalletScanResult,
  options: FlexCardOptions = {
    theme: 'obsidian',
    hideAddress: false,
    hideUsd: false,
  }
): Promise<boolean> {
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
    return false;
  }
  const canvas = renderWhaleFlexCanvas(data, options);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) return false;
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
  return true;
}
