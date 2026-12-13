---
title: Inception Flap Scanner
sdk: docker
app_port: 7860
---

<div align="center">

# Inception Flap Scanner

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Status: 100% Free & Open Source](https://img.shields.io/badge/Status-100%25%20Free%20%26%20Open%20Source-gold)](LICENSE)
[![CI](https://github.com/arbincept/inception-flap-scanner/actions/workflows/ci.yml/badge.svg)](https://github.com/arbincept/inception-flap-scanner/actions/workflows/ci.yml)
[![PWA Ready](https://img.shields.io/badge/PWA-Installable-863BFF?logo=pwa&logoColor=white)](https://inception-flap-scanner.onrender.com)

**Explore BNB Chain token launches, bonding curves, and contract signals as an installable Progressive Web App (PWA).**

Built and maintained by **[Luca Celebrano · @Lukecele](https://github.com/Lukecele)**, founder of [Arbitrage Inception](https://github.com/arbincept).

**[Live Application](https://inception-flap-scanner.onrender.com)** · **[Follow Lukecele](https://github.com/Lukecele)** · **[Watch the 20-second demo](docs/scanner-demo.webm)** · **[MIT license](LICENSE)**

</div>

> [!TIP]
> **Support Open-Source On-Chain Tooling!**  
> If **Inception Flap Scanner** helps your token screening, research, or contract auditing, please **give this repo a ⭐ Star** in the top-right corner! It directly supports ongoing development and live scanner maintenance.


![Inception Flap Scanner launch cards and token screening dashboard](docs/live-scanner.png)

<sub>Application screenshot from this repository. Live data and available routes change over time.</sub>

## What you can explore

- **Token launches:** a live dashboard for BNB Chain launch activity.
- **Bonding curves:** progress, liquidity, and market-cap signals alongside token details.
- **Contract screening:** tax signals, ERC-1167 proxy patterns, social duplication, and developer-wallet indicators.
- **Market context:** links to external token explorers and chart views.

Built with **React, Vite, Node.js, and ethers**, with a live container deployment on [Render](https://inception-flap-scanner.onrender.com).

## Try it

1. Open the public scanner and select a launch card.
2. Inspect bonding-curve progress, holder concentration, and developer holdings where data is available.
3. Compare the automated screening signals with the linked source data.

The [demo recording](docs/scanner-demo.webm) shows the public feed, token selection, curve telemetry, and screening indicators as displayed on October 1, 2026. Unavailable values and automated labels are preserved; no trading actions were taken. See [sharing assets and capture notes](docs/sharing.md).

Browsing the dashboard does not require connecting a wallet. Screening results are heuristics and can be incomplete; they are not a manual contract audit.

## Real-Time Webhook Feed (Self-Hosted & Managed B2B)

Once a newly launched token passes **Phase 3 (ERC-1167 proxy & bytecode classification)** and **Phase 4 (developer cluster, funder tracing & social clone detection)**, the scanner can dispatch the complete audit payload in real time to any JSON webhook endpoint or Discord channel.

### Live JSON Payload Example

```json
{
  "event": "flap_token_full_audit",
  "timestamp": 1797126633875,
  "data": {
    "token": "0x2657a014eba5e141ae0a6239ca23be777a6e7777",
    "name": "首个自动做市销毁分裂发射台 · 羊来 (羊来)",
    "symbol": "羊来",
    "isSafe": true,
    "score": 90,
    "buyTax": 2,
    "sellTax": 2,
    "taxInnovation": "🔁 Standard Flap Proxy (0x024f1829...)",
    "devClusterHistory": "✅ New deployer (10 TX)",
    "funderText": "",
    "pastScamsCount": 0,
    "hasSocialClone": false,
    "cloneWarning": null,
    "webStatus": "No public socials",
    "flags": ["NO_SOCIALS"],
    "marketCapUsd": 0,
    "liquidityUsd": 349.39235066813416,
    "launchpadProgress": 0,
    "socials": { "tg": null, "x": null, "web": null }
  }
}
```

### Self-Hosted Setup

Create a local `subscribers.json` file in the project root (ignored by Git) to route full audits to your Telegram channel/group, custom JSON webhook, or Discord server:

```json
[
  {
    "id": "arbinc_telegram",
    "name": "Arbitrage Inception Telegram Feed",
    "type": "telegram",
    "chatId": "@ArbitrageInception",
    "minScore": 0,
    "delayMs": 120000,
    "onlySafe": false,
    "active": true
  },
  {
    "id": "my_bot",
    "name": "Trading Bot Webhook",
    "type": "webhook",
    "url": "https://your-endpoint.com/flap-alerts",
    "active": true,
    "minScore": 70
  }
]
```

For `"type": "telegram"`, set `TELEGRAM_BOT_TOKEN` in `.env` (or pass `"botToken"` per subscriber); use `"delayMs"` to run a delayed public preview channel alongside instant private feeds, and `"onlySafe": true` to filter out high-risk tokens. You can also configure a single Telegram feed directly via `.env` (`TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`) without creating `subscribers.json`. Set `"type": "discord"` to format alerts as color-coded Discord embeds.

### Managed Live Webhook Feed (B2B)

Building a trading bot, alpha group, or research desk and prefer not to maintain GMGN credentials, RPC nodes, or uptime infrastructure?

| Feature | Self-Hosted (MIT) | Managed Live Feed (B2B) |
| :--- | :--- | :--- |
| **Full Audit Signals** (Proxy, Dev Cluster, Social Clones) | ✅ Included | ✅ Included |
| **Custom `minScore` & Flag Filtering** | Manual config | ✅ Pre-configured per endpoint |
| **Delivery Targets** (Telegram / JSON Webhook / Discord) | Local instance | ✅ 24/7 Managed Push |
| **API Keys, RPC & Server Maintenance** | Self-managed | ✅ Zero setup required |

For dedicated B2B webhook access, custom filtering, or private Discord feed integration, reach out on **[Telegram](https://t.me/ArbitrageInception)** or sponsor via **[GitHub Sponsors](https://github.com/sponsors/Lukecele)**.

## Quick start

### Docker

```bash
git clone https://github.com/arbincept/inception-flap-scanner.git
cd inception-flap-scanner
docker build -t inception-flap-scanner .
docker run --rm -p 7860:7860 inception-flap-scanner
```

Open [localhost:7860](http://localhost:7860). The [Dockerfile](Dockerfile) runs Node.js 22 and installs the GMGN CLI used by server routes.

### Local development

With **Node.js 22.12+** and **npm**:

```bash
npm ci
npm run dev -- --host 127.0.0.1 --port 7860
```

Run these commands from the cloned repository. The committed `package-lock.json` is the reproducible dependency set, so `npm ci` is the supported clean install. [.env.example](.env.example) documents optional GMGN API credentials. Some server routes invoke `gmgn-cli`, which is installed from the lockfile as an application dependency. Provider availability and authentication requirements affect which data can be retrieved.

### Project checks

```bash
npm test
npm run lint
npm run build
```

`npm test`, `npm run lint`, and `npm run build` run without provider credentials.
GMGN credentials are optional for local live-data routes; when you clone the
repository, provide your own keys in `.env` if you want to use those routes.

See [tests](tests) for the security and telemetry checks.

## Architecture and deployment

| Component | Responsibility |
| :--- | :--- |
| [Scanner UI](src/components/Scanner.jsx) | Launch cards, feed updates, and token selection. |
| [Token detail view](src/components/TokenDetailModal.jsx) | Token metrics and external research links. |
| [Screening utilities](src/utils/security-auditor.js) | Automated screening helpers. |
| [Webhook dispatcher](src/utils/webhook-dispatcher.js) | Asynchronous Telegram HTML, JSON webhook, and Discord embed delivery for completed token audits. |
| [Vite server configuration](vite.config.js) | Provider proxy routes, GMGN integration, and local social-history storage. |

The backend lives in Vite's development-server middleware. Run `npm run dev` for local development; the same process serves the UI and provider/API routes. A static `dist/` deployment alone does not provide those API routes. The Docker image starts this server on port `7860`, which is the runtime used by the Hugging Face Space.

The server also exposes GMGN integration routes, including a swap route; review them before exposing a self-hosted instance. Keep API signing credentials private. The dashboard's screening labels should not be interpreted as guarantees about a token.

## Open-source references

Included in **Awesome-Web3** through [merged submission #795](https://github.com/ahmet/awesome-web3/pull/795).

## Contribute

Reproducible bug reports, clearer documentation, and focused improvements are welcome. Start with an [issue](https://github.com/arbincept/inception-flap-scanner/issues) describing the behavior, environment, and expected result. Include the relevant checks with a pull request.

For sensitive reports, use the organization's [security policy](https://github.com/arbincept/.github/blob/main/SECURITY.md).

## More from Lukecele

This project is part of an independent ecosystem built by **[Luca Celebrano (@Lukecele)](https://github.com/Lukecele)**.

[Arb-Inc All-in-Dex](https://github.com/arbincept/Arb-Inc-All-in-Dex) · [BSC Arbitrage Scanner](https://github.com/arbincept/bsc-arbitrage-scanner) · [Arbitrage Inc Earn](https://github.com/arbincept/arbitrage-inc-earn)

If this project helps you, **[give it a star](https://github.com/arbincept/inception-flap-scanner)** and **[follow Lukecele](https://github.com/Lukecele)** for future builds. [Sponsorship](https://github.com/sponsors/Lukecele) helps support ongoing work.

[Telegram](https://t.me/ArbitrageInception) · [Updates on X](https://x.com/Arbitrageincept) · [MIT license](LICENSE)
