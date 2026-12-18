import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

interface CachedOkxMarket {
  ts: number;
  payload: Record<string, unknown>;
}

const okxMarketCache = new Map<string, CachedOkxMarket>();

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

async function fetchOkxCollectionMarket(
  chain: string,
  slug: string
): Promise<Record<string, unknown>> {
  const cacheKey = `${chain}:${slug}`;
  const cached = okxMarketCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 12_000) {
    return cached.payload;
  }

  const targetUrl = `https://web3.okx.com/nft/collection/${chain}/${slug}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(targetUrl, {
      signal: ctrl.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/json,*/*',
      },
    });
    const html = await res.text();
    const unescaped = html.replace(/\\"/g, '"');
    const statsIdx = unescaped.indexOf('"collectionProjectStats"');
    const block = statsIdx >= 0 ? unescaped.slice(statsIdx, statsIdx + 2400) : unescaped;

    const floor =
      extractPriceBlock(block, '"floorPrice":{') ??
      extractPriceBlock(unescaped, '"floorPrice":{');
    const offer =
      extractPriceBlock(block, '"bestProjectOffer":{') ??
      extractPriceBlock(unescaped, '"bestOffer":{');
    const ownersM = block.match(/"numOwners"\s*:\s*"?(\d+)"?/);

    const payload: Record<string, unknown> = {
      floorPrice: floor?.price ?? null,
      floorCurrency: floor?.currency ?? (chain === 'xlayer' ? 'OKB' : chain === 'bsc' ? 'BNB' : 'ETH'),
      floorUsd: floor?.usdPrice ?? null,
      bestOffer: offer?.price ?? null,
      bestOfferCurrency: offer?.currency ?? (chain === 'xlayer' ? 'OKB' : chain === 'bsc' ? 'BNB' : 'ETH'),
      bestOfferUsd: offer?.usdPrice ?? null,
      owners: ownersM ? Number(ownersM[1]) : null,
      source: 'OKX',
      updatedAt: Date.now(),
    };

    if (floor || offer) {
      okxMarketCache.set(cacheKey, { ts: Date.now(), payload });
    }
    return payload;
  } finally {
    clearTimeout(timer);
  }
}

function okxNftMarketProxyPlugin(): Plugin {
  const attachMiddleware = (
    middlewares: {
      use: (
        route: string,
        fn: (
          req: { url?: string },
          res: {
            statusCode: number;
            setHeader: (k: string, v: string) => void;
            end: (body: string) => void;
          }
        ) => void
      ) => void;
    }
  ) => {
    middlewares.use('/api/nft-market', (req, res) => {
      const parsed = new URL(req.url ?? '', 'http://localhost');
      const chain = (parsed.searchParams.get('chain') ?? 'xlayer').toLowerCase();
      const slug = (parsed.searchParams.get('slug') ?? '').trim();

      const validChain = chain === 'xlayer' || chain === 'bsc' || chain === 'base';
      const validSlug = /^[a-z0-9-]+$/i.test(slug) || /^0x[a-f0-9]{40}$/i.test(slug);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');

      if (!validChain || !validSlug) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: 'Invalid chain or collection slug' }));
        return;
      }

      void fetchOkxCollectionMarket(chain, slug)
        .then((payload) => {
          res.statusCode = 200;
          res.end(JSON.stringify(payload));
        })
        .catch(() => {
          res.statusCode = 502;
          res.end(JSON.stringify({ error: 'Upstream market unavailable' }));
        });
    });
  };

  return {
    name: 'tapebank-okx-nft-market',
    configureServer(server) {
      attachMiddleware(server.middlewares);
    },
    configurePreviewServer(server) {
      attachMiddleware(server.middlewares);
    },
  };
}

// base: './' ensures every asset path is relative so TapeBank runs
// identically on https://, local preview, and TapeOut DeWEB (tape://) containers.
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), okxNftMarketProxyPlugin()],
  server: {
    allowedHosts: true,
  },
  preview: {
    allowedHosts: true,
  },
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          viem: ['viem'],
          react: ['react', 'react-dom'],
        },
      },
    },
  },
});
