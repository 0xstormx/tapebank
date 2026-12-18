import { ArrowUpRight, BadgeCheck, Loader2, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchEcosystemMarketBundle,
  getChainNativePriceUsd,
  resolvePartnerVisualNfts,
  TCT1_CONTRACT,
  type EcosystemMarketBundle,
  type ResolvedVisualNft,
} from '../services/ecosystemNftGallery';
import type { MarketPrices } from '../services/prices';
import type { WalletScanResult } from '../services/scanner';
import { formatUsd } from '../utils/format';

interface EcosystemNftsTabProps {
  data: WalletScanResult;
  prices: MarketPrices | null;
}

function formatNftPrice(val: number): string {
  if (val >= 10) return val.toFixed(2);
  if (val >= 1) return val.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
  return val.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

export function EcosystemNftsTab({ data, prices }: EcosystemNftsTabProps) {
  const [nfts, setNfts] = useState<ResolvedVisualNft[]>([]);
  const [loading, setLoading] = useState(false);
  const [market, setMarket] = useState<EcosystemMarketBundle | null>(null);

  const pricesRef = useRef(prices);
  pricesRef.current = prices;

  const holdings = useMemo(
    () =>
      data.chains.flatMap((ch) =>
        ch.ecosystemNfts.filter((n) => n.standard === 'ERC-721' && n.balance > 0)
      ),
    [data.chains]
  );

  // Real-time 15s silent Floor & Best Offer sync (zero flicker)
  const syncMarket = useCallback(async (force = false) => {
    const bundle = await fetchEcosystemMarketBundle(
      pricesRef.current,
      force
    ).catch(() => null);
    if (bundle) setMarket(bundle);
  }, []);

  useEffect(() => {
    void syncMarket(false);
    const id = window.setInterval(() => {
      if (!document.hidden) void syncMarket(true);
    }, 15_000);
    return () => window.clearInterval(id);
  }, [syncMarket]);

  // Load owned Ecosystem NFT artwork
  useEffect(() => {
    let cancelled = false;
    setNfts([]);
    if (holdings.length === 0) {
      setLoading(false);
      return;
    }

    setLoading(true);
    void Promise.all(
      holdings.map((h) =>
        resolvePartnerVisualNfts(h, data.address).catch(() => [])
      )
    )
      .then((batches) => {
        if (!cancelled) {
          setNfts(batches.flat());
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [holdings, data.address]);

  if (holdings.length === 0) {
    return (
      <div className="rounded-2xl border border-white/[0.08] bg-black px-6 py-14 text-center text-white">
        <Sparkles className="mx-auto h-6 w-6 text-zinc-500" />
        <p className="mt-3 text-sm font-semibold tracking-tight text-zinc-200">
          No Ecosystem NFTs in this wallet
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-black p-4 text-white sm:p-6">
      {loading && nfts.length === 0 ? (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({
            length: Math.min(
              holdings.reduce((s, h) => s + h.balance, 0),
              3
            ),
          }).map((_, i) => (
            <div
              key={i}
              className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0c0c0e]"
            >
              <div className="flex aspect-square items-center justify-center bg-[#060607]">
                <Loader2 className="h-6 w-6 animate-spin text-zinc-600" />
              </div>
              <div className="space-y-2.5 p-4">
                <div className="h-5 w-20 rounded-md bg-white/[0.08]" />
                <div className="h-3.5 w-32 rounded-md bg-white/[0.05]" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {nfts.map((nft) => {
            const isTct1 =
              nft.chain === 'xlayer' &&
              nft.contract.toLowerCase() === TCT1_CONTRACT.toLowerCase();
            const nativeUsd = getChainNativePriceUsd(nft.chain, prices);

            const floorVal = isTct1 ? market?.floorPrice ?? null : null;
            const floorCur = isTct1 ? market?.floorCurrency ?? 'OKB' : 'OKB';
            const floorUsd =
              floorVal !== null
                ? nativeUsd > 0
                  ? floorVal * nativeUsd
                  : market?.floorUsd ?? null
                : null;

            const offerVal = isTct1 ? market?.bestOffer ?? null : null;
            const offerCur = isTct1 ? market?.bestOfferCurrency ?? 'OKB' : 'OKB';
            const offerUsd =
              offerVal !== null
                ? nativeUsd > 0
                  ? offerVal * nativeUsd
                  : market?.bestOfferUsd ?? null
                : null;

            const lastSaleVal = isTct1 ? market?.tct1LastSaleOkb ?? null : null;

            return (
              <div
                key={nft.id}
                className="group flex flex-col overflow-hidden rounded-2xl border border-white/[0.09] bg-[#0c0c0e] shadow-[0_12px_36px_rgba(0,0,0,0.75)] transition-all duration-300 hover:-translate-y-1 hover:border-white/[0.22] hover:bg-[#101013]"
              >
                {/* Full-Bleed Pure Dark Artwork Frame */}
                <div className="relative aspect-square w-full overflow-hidden bg-[#050506]">
                  {nft.imageUrl ? (
                    <>
                      <img
                        src={nft.imageUrl}
                        alt={`${nft.collectionName} ${nft.title}`}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.04]"
                      />
                      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#0c0c0e] via-[#0c0c0e]/35 to-transparent" />
                    </>
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-lg font-bold tracking-tight text-zinc-500">
                      {nft.title}
                    </div>
                  )}
                </div>

                {/* Editorial Pure-Dark Info Panel */}
                <div className="flex flex-1 flex-col justify-between px-4 pb-4 pt-2.5">
                  <div>
                    <div className="flex items-baseline gap-0.5 text-[20px] font-bold leading-none tracking-[-0.025em] text-white tabular-nums">
                      <span className="text-[15px] font-semibold text-zinc-500">
                        #
                      </span>
                      <span>{nft.tokenId}</span>
                    </div>

                    <div className="mt-1.5 flex items-center gap-1.5">
                      <span className="truncate text-[13px] font-medium tracking-[-0.01em] text-zinc-400 transition-colors group-hover:text-zinc-200">
                        {nft.collectionName}
                      </span>
                      {nft.verified && (
                        <BadgeCheck className="h-4 w-4 shrink-0 fill-sky-500/20 text-sky-400" />
                      )}
                    </div>
                  </div>

                  {/* Live Floor & Best Offer Split Plate */}
                  <div className="mt-4 grid grid-cols-2 gap-2.5 border-t border-white/[0.08] pt-3.5">
                    <div className="rounded-xl border border-white/[0.06] bg-white/[0.025] px-2.5 py-2">
                      <div className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
                        Floor
                      </div>
                      {floorVal !== null ? (
                        <>
                          <div className="mt-1 text-[14px] font-bold leading-tight tracking-[-0.02em] text-white tabular-nums">
                            {formatNftPrice(floorVal)}{' '}
                            <span className="text-[11px] font-semibold text-zinc-400">
                              {floorCur}
                            </span>
                          </div>
                          {floorUsd !== null && (
                            <div className="mt-0.5 text-[10.5px] font-medium text-zinc-500 tabular-nums">
                              {formatUsd(floorUsd)}
                            </div>
                          )}
                        </>
                      ) : lastSaleVal !== null ? (
                        <div className="mt-1 text-[13px] font-bold tracking-tight text-white tabular-nums">
                          {formatNftPrice(lastSaleVal)} OKB
                        </div>
                      ) : (
                        <a
                          href={nft.collectionUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-flex items-center gap-1 text-[12px] font-semibold text-zinc-300 hover:text-white"
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                          OKX Live
                        </a>
                      )}
                    </div>

                    <div className="rounded-xl border border-white/[0.06] bg-white/[0.025] px-2.5 py-2">
                      <div className="text-[9.5px] font-semibold uppercase tracking-[0.12em] text-zinc-500">
                        Best Offer
                      </div>
                      {offerVal !== null ? (
                        <>
                          <div className="mt-1 text-[14px] font-bold leading-tight tracking-[-0.02em] text-emerald-400 tabular-nums">
                            {formatNftPrice(offerVal)}{' '}
                            <span className="text-[11px] font-semibold text-emerald-400/75">
                              {offerCur}
                            </span>
                          </div>
                          {offerUsd !== null && (
                            <div className="mt-0.5 text-[10.5px] font-medium text-zinc-500 tabular-nums">
                              {formatUsd(offerUsd)}
                            </div>
                          )}
                        </>
                      ) : (
                        <a
                          href={nft.collectionUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1 inline-block text-[12px] font-semibold text-zinc-400 hover:text-white"
                        >
                          View Offers
                        </a>
                      )}
                    </div>
                  </div>

                  {/* Full-Width Pure White Pill Marketplace CTA */}
                  <a
                    href={nft.marketplaceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-full bg-white py-2 text-[12px] font-bold tracking-[-0.01em] text-black transition-all duration-200 hover:bg-[#ffe585] hover:shadow-[0_0_24px_rgba(255,229,133,0.28)]"
                  >
                    View on OKX
                    <ArrowUpRight className="h-3.5 w-3.5 stroke-[2.5]" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
