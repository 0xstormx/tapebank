interface ApiRequest {
  query?: Record<string, string | string[] | undefined>;
}

interface ApiResponse {
  status: (code: number) => ApiResponse;
  setHeader: (key: string, value: string) => void;
  json: (data: unknown) => void;
}

function extractPriceBlock(
  unescaped: string,
  anchor: string
): { price: number; currency: string; usdPrice: number | null } | null {
  const idx = unescaped.indexOf(anchor);
  if (idx < 0) return null;
  const slice = unescaped.slice(idx, idx + 480);
  const priceM = slice.match(/"price"\s*:\s*([0-9]+(?:\.[0-9]+)?)/);
  if (!priceM) return null;
  const price = Number(priceM[1]);
  if (!Number.isFinite(price) || price <= 0) return null;
  const currM = slice.match(/"currency"\s*:\s*"([A-Za-z0-9]+)"/);
  const usdM = slice.match(/"usdPrice"\s*:\s*([0-9]+(?:\.[0-9]+)?)/);
  return {
    price,
    currency: currM?.[1] ?? 'OKB',
    usdPrice: usdM ? Number(usdM[1]) : null,
  };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const chainRaw = Array.isArray(req.query?.chain)
    ? req.query?.chain[0]
    : req.query?.chain;
  const slugRaw = Array.isArray(req.query?.slug)
    ? req.query?.slug[0]
    : req.query?.slug;

  const chain = String(chainRaw ?? 'xlayer').toLowerCase();
  const slug = String(slugRaw ?? '').trim();

  const validChain = chain === 'xlayer' || chain === 'bsc' || chain === 'base';
  const validSlug = /^[a-z0-9-]+$/i.test(slug) || /^0x[a-f0-9]{40}$/i.test(slug);
  if (!validChain || !validSlug) {
    res.status(400).json({ error: 'Invalid chain or collection slug' });
    return;
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const upstream = await fetch(
      `https://web3.okx.com/nft/collection/${chain}/${slug}`,
      {
        signal: ctrl.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/json,*/*',
        },
      }
    );
    const html = await upstream.text();
    const unescaped = html.replace(/\\"/g, '"');
    const statsIdx = unescaped.indexOf('"collectionProjectStats"');
    const block =
      statsIdx >= 0 ? unescaped.slice(statsIdx, statsIdx + 2400) : unescaped;

    const floor =
      extractPriceBlock(block, '"floorPrice":{') ??
      extractPriceBlock(unescaped, '"floorPrice":{');
    const offer =
      extractPriceBlock(block, '"bestProjectOffer":{') ??
      extractPriceBlock(unescaped, '"bestOffer":{');
    const ownersM = block.match(/"numOwners"\s*:\s*"?(\d+)"?/);

    res.setHeader('Cache-Control', 's-maxage=12, stale-while-revalidate=30');
    res.status(200).json({
      floorPrice: floor?.price ?? null,
      floorCurrency:
        floor?.currency ??
        (chain === 'xlayer' ? 'OKB' : chain === 'bsc' ? 'BNB' : 'ETH'),
      floorUsd: floor?.usdPrice ?? null,
      bestOffer: offer?.price ?? null,
      bestOfferCurrency:
        offer?.currency ??
        (chain === 'xlayer' ? 'OKB' : chain === 'bsc' ? 'BNB' : 'ETH'),
      bestOfferUsd: offer?.usdPrice ?? null,
      owners: ownersM ? Number(ownersM[1]) : null,
      source: 'OKX',
      updatedAt: Date.now(),
    });
  } catch {
    res.status(502).json({ error: 'Upstream market unavailable' });
  } finally {
    clearTimeout(timer);
  }
}
