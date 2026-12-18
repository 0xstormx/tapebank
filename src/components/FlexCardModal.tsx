import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  EyeOff,
  Lock,
  Sparkles,
  Tag,
  Unlock,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { resolvePartnerVisualNfts } from '../services/ecosystemNftGallery';
import type { WalletScanResult } from '../services/scanner';
import {
  copyWhaleFlexCardToClipboard,
  downloadWhaleFlexCard,
  type FlexCardFeaturedNft,
  type FlexCardTheme,
  getWalletTier,
  renderWhaleFlexCardDataUrl,
} from '../utils/flexCard';
import { formatToken, formatUsd } from '../utils/format';

interface FlexCardModalProps {
  open: boolean;
  data: WalletScanResult;
  onClose: () => void;
}

const EDITION_SWATCHES: Array<{
  id: FlexCardTheme;
  label: string;
  sub: string;
  swatch: string;
}> = [
  {
    id: 'obsidian',
    label: 'Pure Black',
    sub: 'OLED Matte',
    swatch: 'linear-gradient(135deg, #000000 0%, #18181b 65%, #3f3f46 100%)',
  },
  {
    id: 'gold',
    label: 'Centurion',
    sub: '24K Black Gold',
    swatch: 'linear-gradient(135deg, #090806 0%, #ca8a04 60%, #fef08a 100%)',
  },
  {
    id: 'cobalt',
    label: 'Midnight',
    sub: 'Sapphire Glass',
    swatch: 'linear-gradient(135deg, #030712 0%, #1d4ed8 60%, #38bdf8 100%)',
  },
  {
    id: 'ivory',
    label: 'Ivory',
    sub: 'Editorial Print',
    swatch: 'linear-gradient(135deg, #fcfbf7 0%, #f1efe8 60%, #18181b 100%)',
  },
];

function loadCorsImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export function FlexCardModal({ open, data, onClose }: FlexCardModalProps) {
  const [theme, setTheme] = useState<FlexCardTheme>('obsidian');
  const [hideAddress, setHideAddress] = useState(false);
  const [hideUsd, setHideUsd] = useState(false);
  const [holderTag, setHolderTag] = useState('');
  const [availableNfts, setAvailableNfts] = useState<FlexCardFeaturedNft[]>([]);
  const [selectedNftIdx, setSelectedNftIdx] = useState(0);
  const [copiedImg, setCopiedImg] = useState(false);
  const [shareHint, setShareHint] = useState(false);
  const [tilt, setTilt] = useState<{
    rx: number;
    ry: number;
    gx: number;
    gy: number;
  } | null>(null);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const copyTimerRef = useRef<number | null>(null);
  const shareTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null)
        window.clearTimeout(copyTimerRef.current);
      if (shareTimerRef.current !== null)
        window.clearTimeout(shareTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // Auto-load ALL owned Ecosystem NFT artworks so multi-NFT holders can pick which artwork appears on their Flex Card!
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const ecoHoldings = data.chains
      .flatMap((c) => c.ecosystemNfts)
      .filter((n) => n.standard === 'ERC-721' && n.balance > 0);

    if (ecoHoldings.length === 0) {
      setAvailableNfts([]);
      setSelectedNftIdx(0);
      return;
    }

    void Promise.all(
      ecoHoldings.map((h) =>
        resolvePartnerVisualNfts(h, data.address).catch(() => [])
      )
    )
      .then(async (batches) => {
        const items = batches.flat().filter((i) => Boolean(i.imageUrl));
        if (items.length === 0 || cancelled) return;
        const loaded = await Promise.all(
          items.map(async (item): Promise<FlexCardFeaturedNft> => ({
            title: item.title,
            collectionName: item.collectionName,
            imageUrl: item.imageUrl,
            loadedImage: item.imageUrl
              ? await loadCorsImage(item.imageUrl)
              : null,
          }))
        );
        if (!cancelled) {
          setAvailableNfts(loaded.filter((x) => x.loadedImage !== null));
          setSelectedNftIdx(0);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [open, data]);

  const featuredNft = availableNfts[selectedNftIdx] ?? availableNfts[0] ?? null;

  const cardOptions = useMemo(
    () => ({ theme, hideAddress, hideUsd, holderTag, featuredNft }),
    [theme, hideAddress, hideUsd, holderTag, featuredNft]
  );

  const previewUrl = useMemo(() => {
    if (!open) return '';
    return renderWhaleFlexCardDataUrl(data, cardOptions);
  }, [open, data, cardOptions]);

  const tier = useMemo(() => getWalletTier(data), [data]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      const ok = await copyWhaleFlexCardToClipboard(data, cardOptions);
      if (ok) {
        setCopiedImg(true);
        if (copyTimerRef.current !== null)
          window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = window.setTimeout(() => {
          setCopiedImg(false);
          copyTimerRef.current = null;
        }, 2000);
      } else {
        downloadWhaleFlexCard(data, cardOptions);
      }
    } catch {
      downloadWhaleFlexCard(data, cardOptions);
    }
  };

  const handleShareOnX = async () => {
    try {
      const ok = await copyWhaleFlexCardToClipboard(data, cardOptions);
      if (ok) {
        setShareHint(true);
        if (shareTimerRef.current !== null)
          window.clearTimeout(shareTimerRef.current);
        shareTimerRef.current = window.setTimeout(() => {
          setShareHint(false);
          shareTimerRef.current = null;
        }, 3200);
      }
    } catch {
      // Proceed even if clipboard blocked
    }

    const totalLatch = data.chains.reduce(
      (s, c) => s + Number(c.latchBalance ?? '0'),
      0
    );
    const totalTransistors = data.totalNand + totalLatch;
    const heldParts: string[] = [];
    if (!hideUsd && data.totalUsd > 0) heldParts.push(formatUsd(data.totalUsd));
    if (data.totalBem > 0) heldParts.push(`${formatToken(data.totalBem, 2)} $BEM`);
    if (data.totalEcosystemNfts > 0) {
      heldParts.push(
        `${data.totalEcosystemNfts} ${featuredNft?.collectionName ?? 'Ecosystem'} NFT`
      );
    }
    if (data.totalRigs > 0) heldParts.push(`${data.totalRigs} Rigs`);
    if (data.totalCircuits - data.totalRigs > 0) {
      heldParts.push(`${data.totalCircuits - data.totalRigs} CPUs`);
    }
    if (totalTransistors > 0) {
      heldParts.push(`${totalTransistors.toLocaleString('en-US')} Transistors`);
    }

    const shareSiteUrl =
      typeof window !== 'undefined' &&
      window.location.origin.startsWith('http') &&
      !['localhost', '127.0.0.1'].includes(window.location.hostname)
        ? `${window.location.origin}${window.location.pathname}`
        : 'https://0xstormx.github.io/tapebank/';

    const tweet = [
      `My TapeOut portfolio on TapeBank PRO (${tier.label}):`,
      ...(heldParts.length > 0 ? [`• ${heldParts.join(' · ')}`] : []),
      ``,
      `Generate your card → ${shareSiteUrl}`,
    ].join('\n');

    window.open(
      `https://x.com/intent/tweet?text=${encodeURIComponent(tweet)}`,
      '_blank',
      'noopener,noreferrer'
    );
  };

  const handlePointerMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    setTilt({
      rx: (0.5 - py) * 7,
      ry: (px - 0.5) * 9,
      gx: px * 100,
      gy: py * 100,
    });
  };

  return createPortal(
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 sm:p-4 backdrop-blur-sm"
    >
      <div className="max-h-[94vh] w-full max-w-4xl overflow-y-auto rounded-2xl border border-[#d4d3cd] bg-[#fffef8] shadow-2xl">
        {/* Top Studio Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e4de] bg-white px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-black px-2.5 py-1 font-mono text-[10px] font-bold uppercase text-white">
              <Sparkles className="h-3 w-3 text-[#ffe585]" />
              2× Retina · 2400×1260
            </span>
            <h3 className="text-sm font-extrabold tracking-tight text-[#161a1e]">
              TapeBank PRO Flex Card
            </h3>
            <span
              className={`hidden rounded-full border px-2.5 py-0.5 text-[10px] font-extrabold tracking-wider sm:inline-block ${
                tier.isWhale
                  ? 'border-amber-400 bg-gradient-to-r from-[#fef08a] to-[#f5c84c] text-[#09090b]'
                  : 'border-[#dfded8] bg-[#faf9f5] text-[#161a1e]'
              }`}
            >
              {tier.isWhale ? '♛ ' : ''}
              {tier.label}
            </span>
          </div>
          <button
            onClick={onClose}
            aria-label="Close Flex Card Studio"
            className="rounded-lg border border-[#dfded8] bg-[#faf9f5] p-1.5 text-[#59636d] transition hover:border-[#171717] hover:text-[#161a1e]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {/* Pure Black 3D Collector Stage */}
          <div
            onMouseMove={handlePointerMove}
            onMouseLeave={() => setTilt(null)}
            className="relative overflow-hidden rounded-2xl border border-white/10 bg-black p-3 sm:p-5 shadow-inner"
            style={{ perspective: '1200px' }}
          >
            <div
              className="relative mx-auto overflow-hidden rounded-xl shadow-[0_24px_60px_-14px_rgba(0,0,0,0.85)] transition-transform duration-150 ease-out"
              style={{
                transform: tilt
                  ? `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) scale(1.01)`
                  : 'rotateX(0deg) rotateY(0deg) scale(1)',
                transformStyle: 'preserve-3d',
              }}
            >
              <img
                src={previewUrl}
                alt="TapeBank PRO Flex Card Preview"
                className="block w-full rounded-xl select-none"
              />
              {tilt && (
                <div
                  className="pointer-events-none absolute inset-0 rounded-xl opacity-35 mix-blend-overlay transition-opacity"
                  style={{
                    background: `radial-gradient(circle at ${tilt.gx}% ${tilt.gy}%, rgba(255,255,255,0.6) 0%, rgba(255,229,133,0.16) 28%, transparent 62%)`,
                  }}
                />
              )}
            </div>
          </div>

          {/* Multi-NFT Artwork Switcher (automatically shown when wallet holds 2+ Ecosystem NFTs) */}
          {availableNfts.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#dfded8] bg-[#faf9f5] px-3.5 py-2.5">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-extrabold tracking-tight text-[#161a1e]">
                  Card NFT ({selectedNftIdx + 1}/{availableNfts.length})
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-label="Previous NFT"
                    onClick={() =>
                      setSelectedNftIdx(
                        (i) =>
                          (i - 1 + availableNfts.length) % availableNfts.length
                      )
                    }
                    className="rounded-md border border-[#d4d3cd] bg-white p-1 text-[#161a1e] transition hover:border-[#171717]"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next NFT"
                    onClick={() =>
                      setSelectedNftIdx((i) => (i + 1) % availableNfts.length)
                    }
                    className="rounded-md border border-[#d4d3cd] bg-white p-1 text-[#161a1e] transition hover:border-[#171717]"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {availableNfts.map((nft, idx) => {
                  const active = idx === selectedNftIdx;
                  return (
                    <button
                      key={`${nft.collectionName}-${nft.title}`}
                      type="button"
                      onClick={() => setSelectedNftIdx(idx)}
                      className={`inline-flex items-center gap-2 rounded-lg border px-2 py-1 text-left transition ${
                        active
                          ? 'border-[1.5px] border-[#171717] bg-white shadow-xs'
                          : 'border-[#dfded8] bg-white/70 opacity-75 hover:border-[#171717]/60 hover:opacity-100'
                      }`}
                    >
                      {nft.imageUrl && (
                        <img
                          src={nft.imageUrl}
                          alt={nft.title}
                          referrerPolicy="no-referrer"
                          className="h-7 w-7 rounded-md object-cover"
                        />
                      )}
                      <span className="font-mono text-[11px] font-bold text-[#161a1e]">
                        {nft.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Edition Selector Swatches */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {EDITION_SWATCHES.map((ed) => {
              const active = theme === ed.id;
              return (
                <button
                  key={ed.id}
                  type="button"
                  onClick={() => setTheme(ed.id)}
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition ${
                    active
                      ? 'border-[1.5px] border-[#171717] bg-white shadow-xs'
                      : 'border-[#dfded8] bg-[#faf9f5] hover:border-[#171717]/60 hover:bg-white'
                  }`}
                >
                  <span
                    className="h-7 w-7 shrink-0 rounded-lg border border-black/15 shadow-xs"
                    style={{ background: ed.swatch }}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-extrabold text-[#161a1e]">
                      {ed.label}
                    </div>
                    <div className="truncate font-mono text-[10px] text-[#6b7280]">
                      {ed.sub}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Customization & Privacy Row */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#dfded8] bg-[#faf9f5] p-3">
            <div className="relative flex min-w-[200px] flex-1 items-center">
              <Tag className="pointer-events-none absolute left-3 h-3.5 w-3.5 text-[#6b7280]" />
              <input
                value={holderTag}
                onChange={(e) => setHolderTag(e.target.value)}
                maxLength={26}
                placeholder="Optional name or @handle…"
                className="w-full rounded-lg border border-[#d4d3cd] bg-white py-1.5 pr-3 pl-8 font-mono text-xs text-[#161a1e] placeholder-[#8b919a] focus:border-[#171717] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setHideAddress((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  hideAddress
                    ? 'border-[#171717] bg-[#ffe585] text-[#161a1e]'
                    : 'border-[#d4d3cd] bg-white text-[#4b5563] hover:border-[#171717]'
                }`}
              >
                {hideAddress ? (
                  <EyeOff className="h-3.5 w-3.5" />
                ) : (
                  <Eye className="h-3.5 w-3.5" />
                )}
                {hideAddress ? 'Address Masked' : 'Mask Address'}
              </button>

              <button
                type="button"
                onClick={() => setHideUsd((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  hideUsd
                    ? 'border-[#171717] bg-[#ffe585] text-[#161a1e]'
                    : 'border-[#d4d3cd] bg-white text-[#4b5563] hover:border-[#171717]'
                }`}
              >
                {hideUsd ? (
                  <Lock className="h-3.5 w-3.5" />
                ) : (
                  <Unlock className="h-3.5 w-3.5" />
                )}
                {hideUsd ? 'Balance Hidden' : 'Hide USD'}
              </button>
            </div>
          </div>

          {/* Primary Export & Share Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
            <span className="font-mono text-[11px] text-[#59636d]">
              {shareHint
                ? '✓ PNG copied — press Ctrl+V on X to attach your card!'
                : 'Shows only held assets · Exports at 2400×1260 PNG'}
            </span>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="inline-flex items-center gap-1.5 rounded-lg border-[1.5px] border-[#171717] bg-white px-3.5 py-2 text-xs font-bold text-[#161a1e] transition hover:bg-[#ffe585]/60"
              >
                {copiedImg ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-700" />
                    Copied PNG!
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy PNG
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleShareOnX()}
                className="inline-flex items-center gap-1.5 rounded-lg border-[1.5px] border-[#082755] bg-[#082755] px-3.5 py-2 text-xs font-bold text-white transition hover:bg-[#1F72EA]"
              >
                <svg
                  viewBox="0 0 24 24"
                  className="h-3.5 w-3.5 fill-current"
                  aria-hidden="true"
                >
                  <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                </svg>
                Share on X
              </button>

              <button
                type="button"
                onClick={() => downloadWhaleFlexCard(data, cardOptions)}
                className="inline-flex items-center gap-1.5 rounded-lg border-[1.5px] border-[#171717] bg-[#171717] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#30302f]"
              >
                <Download className="h-3.5 w-3.5" />
                Download PNG
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
