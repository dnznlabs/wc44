# DNZN // WC44

A wallet-connection library for on-chain dapps: one interface over the wallets in the browser and the wallets on a phone, small enough to store on chain.

by **Ðenizen.** // dxnzn.wei

## How it Works

A page asks wc44 to connect. A wallet installed in the browser ([EIP-6963](https://eips.ethereum.org/EIPS/eip-6963)) is used directly. A wallet on a phone is reached over the WalletConnect v2 relay, by a QR code from a desktop or a link on the phone itself, and the page stays where it was opened instead of moving into a wallet's own browser. Both give the page the same session, requests and events.

```mermaid
flowchart LR
    P[Page] --> W[wc44]
    W -->|EIP-6963| B[Wallet in the browser]
    W -->|WalletConnect relay| R((Relay)) --> M[Wallet on a phone]
```

No runtime dependencies: the relay messages are encrypted with the browser's own WebCrypto and a ChaCha20-Poly1305 written here. Three optional custom elements, `<wc44-connect>`, `<wc44-account>` and `<wc44-log>`, give a page a ready-made interface, themed by a stylesheet. It pairs with [gw44](https://github.com/dnznlabs/gw44), the gateway that serves contract-hosted pages.

## Motivation

A page stored on chain pays for every byte it loads. A contract holds at most 24,576 bytes of code and each stored byte costs 200 gas, and the official WalletConnect client was not written with that budget in mind:

| LIBRARY | MINIFIED | GZIPPED | CHUNKS ON CHAIN | GAS TO STORE |
|:---|---:|---:|---:|---:|
| `@walletconnect/sign-client` 2.26.1 | 440.1 KB | 133.6 KB | 6 | 27.4 M |
| `wc44.js` | 25.2 KB | 9.6 KB | 1 | 2.0 M |
| `wc44.js` and `qr.js` | 28.1 KB | 11.1 KB | 1 | 2.3 M |
| `wc44.js`, `qr.js`, `widgets.js` and the `dev` theme | 35.7 KB | 13.9 KB | 1 | 2.8 M |

`make size` at `v0.1.3`: minified by esbuild, gzip level 9, 1 KB = 1,024 B; gas is the code deposit alone. The official client is measured without its modal.

The difference is scope, not compression: wc44 is only the dapp's side, only for EVM chains, and uses the browser's cryptography instead of bundling its own.

## Release Info

### Project Status

| STATUS | VERSION | AUDIT |
|:---|:---|:---|
| `pre-mvp` | [`0.1.3`](https://www.npmjs.com/package/@dnzn/wc44) | two-model agent review, 2026-12-19b; no external audit; see [SECURITY.md](SECURITY.md) |

The interface is not settled: in `0.x` a breaking change is a minor version, listed in the [changelog](CHANGELOG.md). Connected by QR code and link with MetaMask and Rainbow, and by QR code with Trust and Tangem, on iPhone and Android. Coinbase Wallet does not take a pairing.

Alpha software is alpha, act accordingly. See [Disclaimer](#disclaimer).

### Disclaimer

Alpha software. Nothing here has been reviewed by anyone but its authors and their agents, and there is no external audit ([SECURITY.md](SECURITY.md)). No warranty. wc44 carries requests between a page and a wallet and vets neither: what a transaction does is the page's, and whether to sign it is the wallet's and its user's. The relay is a third-party service, run by Reown, which sees the page's project ID, its visitors' addresses on the network and when messages pass, though not what they say: they are encrypted end to end.

## Usage

Two ways in: from npm, for a page with a build, or vendored, for a dapp stored on chain.

### From npm

```bash
npm install @dnzn/wc44
```

```html
<link rel="stylesheet" href="node_modules/@dnzn/wc44/lib/themes/dev.css">
<wc44-connect></wc44-connect>
<wc44-account></wc44-account>
<wc44-log></wc44-log>

<script type="module">
  import { createWallet, createLocalStore } from '@dnzn/wc44';
  import '@dnzn/wc44/widgets';

  const wallet = createWallet({
    projectId: '<your Reown project ID>',
    chains: [1], // the first is the default
    metadata: { name: 'My dapp', url: location.origin },
    store: createLocalStore('my-dapp'), // the session survives a reload
  });
  for (const e of document.querySelectorAll('wc44-connect,wc44-account,wc44-log')) e.wallet = wallet;

  // Signing and sending are the page's own code:
  // await wallet.request({ method: 'personal_sign', params: [message, account] });
</script>
```

The bare specifiers need a bundler, or an import map naming `lib/wc44.js` and `lib/widgets.js`.

### Vendored, for an on-chain dapp

A page stored on chain loads no package: copy the built files into your dapp's source, and they are stored with it.

```bash
npm pack @dnzn/wc44@0.1.3 && tar xzf dnzn-wc44-0.1.3.tgz   # npm checks the tarball against the registry
mkdir -p src/wc44 && cp package/lib/{wc44,qr,widgets}.js package/lib/themes/dev.css src/wc44/
```

```html
<link rel="stylesheet" href="wc44/dev.css">
<script type="module">
  import { createWallet, createLocalStore } from './wc44/wc44.js';
  import './wc44/widgets.js'; // loads ./qr.js from beside itself
  // ...the rest as above
</script>
```

The files are minified ES modules with no imports outside themselves, so they need no build step; keep them as published, under one version. Take only what the page uses: `wc44.js` alone, with `qr.js` for your own interface, or all four for the widgets (sizes in [Motivation](#motivation)).

Without the widgets, `wallet.connect()` returns the pairing link for your own interface, and `qr.js` draws it as a QR code; the [guide](docs/GUIDE.md) covers the API, the events, the widgets and their styling.

**A project ID.** A phone wallet needs a Reown project ID: create a project at [dashboard.reown.com](https://dashboard.reown.com) and list your domains on its allowlist. The ID is public; the allowlist is what keeps other sites from using it, so leave `localhost` off. A wallet in the browser needs no ID.

**Browsers.** The relay needs Ed25519 and X25519 in WebCrypto: Safari 17, Chrome 137, Firefox 130 or later, on https or `localhost`. Below that, `wallet.capabilities()` reports `{ relay: false }` and a wallet in the browser still works.

## Documentation

| DOCUMENT | DESCRIPTION |
|----------|-------------|
| [Guide](docs/GUIDE.md) | Using wc44: the library, its events, the widgets, and styling them with themes and parts |
| [Changelog](CHANGELOG.md) | What changed in each version |
| [Development](docs/DEVELOPMENT.md) | Local setup, testing on a phone, the make targets, releasing |
| [Roadmap](docs/ROADMAP.md) | Milestones, decisions and status |
| [Security](SECURITY.md) | Reporting a problem, the review of record, and the findings accepted |
| [Audits](audits/README.md) | How the code is reviewed: two blind adversarial legs and a rollup |
| [Working Conventions](AGENTS.md) | Layout, commands and gotchas for contributors, human or agent |

## Development

```bash
make init           # Initialize the development environment (devbox, git hooks)
make serve          # The dev site on http://localhost:4400/; rebuilds on a change under src/
make check          # Everything a PR must pass
make size           # Size of each module; fails past one chunk
make help           # List every command
```

Needs [devbox](https://www.jetify.com/devbox) and [direnv](https://direnv.net). Setup, the `.envrc.local` variables and the tunnel for testing on a phone are in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Development Team

| Name | GPG Key | GitHub | EOA |
|:-----|:--------|:-------|:----|
| Ðenizen. | [`0DC6C60CFBD5E456`](https://keys.openpgp.org/search?q=CD435BB6A7BED718D95616450DC6C60CFBD5E456) | [`dxnzn`](https://github.com/dxnzn) | [`0x3578...902B`](https://etherscan.io/address/0x357836fFcB45307FA7ff2A574F505753c961902B) *dxnzn.wei* |
| Elanik. | [`70B6B0BB5F26178A`](https://keys.openpgp.org/search?q=DC49D48844590FA752780FFE70B6B0BB5F26178A) | [`elanikk`](https://github.com/elanikk) | [`0x5A15...C50d`](https://etherscan.io/address/0x5A158aF8DC28FE756dB81Ef669e4Db2536bBC50d) *elanik.wei* |
| Lakos. | [`591DE0ECA387697A`](https://keys.openpgp.org/search?q=B7EABCBD80422BCC1AE0B23F591DE0ECA387697A) | [`lakkoss`](https://github.com/lakkoss) | [`0x9a54...4529`](https://etherscan.io/address/0x9a5489bB67d68ABABdA050A3b52d4F98Fe224529) *lakos.wei* |

## License

MIT — see [LICENSE](LICENSE).
