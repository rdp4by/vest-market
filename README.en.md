# Vesting Market

[Русский](README.md)

![GNK now, more GNK later](site/preview-en.png)

A website for the [VestSwap](https://github.com/DmitriyVoronov00/vestswap-contracts) market on the Gonka network. A miner sells a reward that is locked for 180 epochs (almost half a year) and gets GNK at once. The buyer receives it in portions, at a discount.

- This is an independent site for market v4.1. Rewards and purchases on this market also show on the market author's own site. Whatever you bought or listed on the earlier markets v2 and v4 shows here too: you can collect the portions and take a reward off sale. Other offers from those markets are not shown here.
- With every purchase the site sends limits to the market: the discount must not be lower than on the screen, and the GNK must be at least 99% of the amount shown. If the terms have become worse, the market rejects the purchase.
- The site fee is 0%. The market takes 0.1% of a purchase, at least 0.1 GNK, and the network charges a fee for every transaction.
- There is no server: the pages ask public Gonka nodes themselves, and your wallet signs, Keplr or GGWallet.
- Languages: Russian, English, Chinese.

## Run your own copy

The site is a folder of files. Anyone can build it; you only need Node 20 or newer:

```sh
git clone https://github.com/rdp4by/vest-market
cd vest-market
```

Put your own address into `siteUrl` in `site/mainnet.json`: the messenger preview picture and the link from shared IPFS gateways point to it. If you have no address, leave empty quotes: then there is no picture and no link. Then build:

```sh
node site/build.cjs site/mainnet.json dist
```

**On your computer.** Serve the folder with any web server:

```sh
python3 -m http.server 8090 --bind 127.0.0.1 -d dist
```

The site opens at `http://127.0.0.1:8090/`, the English version at `http://127.0.0.1:8090/en/`. Use Keplr here: GGWallet works only on https pages.

**On IPFS.** Add the whole `dist` folder to IPFS: with your own node (`ipfs add -r --cid-version 1 dist`) or through a pinning service that accepts folders. You can look at the site at `https://<CID>.ipfs.dweb.link/`; the browser will move on to `https://<CID>.ipfs.inbrowser.link/`, which is the same site. For a permanent address an `.eth` name is better: put `ipfs://<CID>` into its Content hash, and the site opens at `https://<name>.eth.limo`. At an address like `…/ipfs/<CID>/` the app is switched off on purpose: on such a gateway all sites share one browser storage.

## Audit of the market

[Report](audit/AUDIT.en.md) ([PDF](audit/AUDIT.en.pdf)). The contract was checked by the AI agents Claude, DeepSeek and GLM. There was no human auditor.

The full audit covers market v2. The changes in v4 were checked separately: the main weakness is closed if the site sends purchase limits. This site always sends them and will not sign a purchase without them. In v4.1 the author also made the other fixes from the report, except one (VS-04). Market v4.1 was built from source and matches the code on chain, and the site's own tests compare its rules with that code; v4.1 has not had a full audit.

## What is where

| Folder | What is inside |
|---|---|
| `site/` | pages, market maths, wallets, translations and the build |
| `site/mainnet.json` | market addresses, nodes, fees |
| `audit/` | the audit report |

Fonts are under the SIL Open Font License, `site/fonts/OFL.txt`.
