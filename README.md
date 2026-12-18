# TapeBank PRO

Open-source multichain portfolio, Live Radar, Ecosystem NFT Vault, Mining Rig Desk, and DeWEB (`tape://`) inspector & deployer for the **TapeOut Protocol** across **BNB Smart Chain (56)**, **X Layer (196)**, and **Base (8453)**.

## Features

- **All-Chain Live Radar:** Real-time multichain `$BEM` transfers, whale moves (`25+ BEM`), Circuit NFT mints, Mining Rig trades, newest deployed CPUs across all 3 chains, and `$BEM` Proof-of-Design mining progress (`21M` cap · `8` decimals).
- **`$BEM` Pro Trading Terminal:** Live 1s on-chain PancakeSwap v3 `BEM/USDT` pool price & swaps stream, `1H / 6H / 24H / 7D / 1M / 1Y` chart with Area/Candles toggle, EMA, Bollinger Bands, S/R levels, RSI(14), Measure, and Trendline tools.
- **100% Multichain Portfolio & Net Worth:** Cached `Multicall3` scanner across all deployed TapeOut CPUs (`BNB`, `X Layer`, `Base`) plus live balances for `BNB`, `WBNB`, `OKB`, `WOKB`, `ETH`, `WETH`, `USDT`/`USD₮0`, `$BEM`, `NAND`/`LATCH` gates, Mining Rigs (`CPU #30`), ERC-6551 DeWEB containers, and 1-click approval revokes.
- **Ecosystem NFTs Vault:** Displays owned TapeOut ecosystem NFTs (including `TapeCode-Test1 (TCT1)` on X Layer) with real artwork, real-time OKX Floor Price & Best Offer, and direct OKX Marketplace links.
- **Pure Black `2400×1260` Flex Card Studio:** Dynamic collector cards showing only held assets, `♛ WHALE` gold rank badge for high-value holders, live embedded NFT artwork with multi-NFT switcher, and 1-click Copy / Download / Share on X.
- **Mining Rig Desk, DeWEB Directory & `Deploy tape://`:** Live BNB Rig sales & floor stats, browsable on-chain `tape://` website directory with SHA-256 verification, and 1-click `SiteRegistry` / `DomainBinding` deployer.
- **Official Multi-Wallet Support:** EIP-6963 browser extensions (OKX, MetaMask, Rabby, Trust, Bitget, Coinbase), WalletConnect v2 QR, and Read-Only address inspection.

## Core TapeOut Contracts

| Contract | BNB Smart Chain (56) | X Layer (196) & Base (8453) |
| :--- | :--- | :--- |
| ProcessorFactory | `0x68224F668083c29e9800Be2a646d42d18cedF7e2` | `0x1f09DAeFA827f02CBb40967cc91b259763760761` |
| ContainerOpener | `0x021745DE2f42A7839d96f2d3634d0294487D81F1` | `0x536adD8F30f03b69f6fbF29d425A816A0dC50106` |
| SiteRegistry | `0xd006ffdd5Ae313B17729621A00999cD3C71CE5e6` | `0xd6EFb7adCc9c83dC4924Ad56f6a8E4e969b9ADB6` |
| DomainBinding | `0x861EE183de2BBE4a6ecf9D15812C123b566a3DB7` | `0x68809Fd2fb343aA57D0aeB7f33Defe477c9666f9` |
| Transistors (NAND/LATCH) | `0x1d23Bf70ec6bAAD95f396Ea38f8A8415119dFDE6` | `0xbe0eeE424C49d44592e4D498740F5B031Ef8e26D` |
| `$BEM` Token (`8` dec) | `0x5ce033b2bfca3af30b3e8c8457deaf776a8b695a` | `0x60e62efa9405d6873c5deabd4e6cc91c25363952` (X Layer) |
| Mining Rig NFT (`CPU #30`) | `0xb1024b89886B9a34Aa4ff5F31C411D708b20a14C` | — |
| `TapeCode-Test1 (TCT1)` | — | `0x0e91460D6823C711643e650A9a4C0cc21DE41614` (X Layer) |

## Quick Start

```bash
npm install
npm run dev
```

## Build & Pack for TapeOut DeWEB (`tape://`)

```bash
npm run build
npm run pack:deweb
```

`scripts/deweb_pack.py` generates `deweb-manifest.json` with SHA-256 digests and 24,000-byte chunk plans ready for `SiteRegistry` deployment via the built-in `Deploy tape://` view.

## Open-Source Deployment

- **GitHub Pages:** Pushing to `main` triggers `.github/workflows/deploy-pages.yml` automatically.
- **Vercel (with live `/api/nft-market` Floor & Best Offer):** Import this repository on Vercel — zero configuration required.
- **TapeOut DeWEB (`tape://`):** Connect a wallet owning an official TapeOut Circuit NFT, open `Deploy tape://`, select the built `dist/` folder, and publish on-chain.

## License

MIT — Built & Developed by [Prince](https://x.com/0xstormx)
