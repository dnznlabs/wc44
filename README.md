# DNZN // WC44

A small wallet-connection library for on-chain dapps: one interface over the wallets in the browser and the wallets on a phone, without sending the page into a wallet's own browser.

by **Denizen.** // dxnzn.wei

A page asks wc44 to connect. A wallet installed in the browser (EIP-6963) is used directly. A wallet on a phone is reached over the WalletConnect relay, by a QR code from a desktop or a link from the same phone, and the page stays where it was opened. Both give the page the same session, requests and events. The library has no dependencies and is written to be small enough to be stored on chain beside the ERC-8244 and ERC-5219 pages that load it; `make size` prints what it costs. It pairs with [gw44](https://github.com/dnznlabs/gw44), the gateway that serves those pages.

## Motivation

A page stored on chain pays for every byte it loads, and so does everyone who deploys it. A contract holds at most 24 KB of code (24,576 bytes), so a library is stored in chunks of that size, and each stored byte costs 200 gas before the transaction's own data is counted. The official WalletConnect client was not written with that budget in mind:

| LIBRARY | MINIFIED | GZIPPED | CHUNKS ON CHAIN | GAS TO STORE |
|:---|---:|---:|---:|---:|
| `@walletconnect/sign-client` 2.26.1 | 440.1 KB | 133.6 KB | 6 | 27.4 M |
| `wc44.js` | 24.3 KB | 9.3 KB | 1 | 1.9 M |
| `wc44.js` and `qr.js` | 27.2 KB | 10.8 KB | 1 | 2.2 M |
| `wc44.js`, `qr.js`, `widgets.js` and the `dev` theme | 34.7 KB | 13.5 KB | 1 | 2.8 M |

Measured 2026-12-18 with `make size`: esbuild, minified, then gzip at level 9; 1 KB is 1,024 bytes. Gas is the gzipped size at 200 gas a byte, the code deposit alone. The official figure is the client with no interface; the modal usually shipped with it is extra.

The difference is scope, not compression. The official client is both sides of the protocol, the wallet's and the dapp's, for every chain family, with its own storage, logging, telemetry and sign-in layers, and it bundles its own elliptic-curve and cipher code. wc44 is the dapp's side for EVM chains only, and uses the browser's own cryptography. The alternative most on-chain pages take today is to support only the wallet in the browser, which on a phone means opening the page inside a wallet app. wc44 exists so that a page can stay where it was opened and still fit in one contract.

## Release Info

### Project Status

| STATUS | VERSION | AUDIT |
|:---|:---|:---|
| `pre-mvp` | `0.1.0` | no external audit; a self-audit of record in [`audits/`](audits/) |

On npm as [`@dnzn/wc44`](https://www.npmjs.com/package/@dnzn/wc44). The interface is not settled: in `0.x` a breaking change is a minor version, listed in [`CHANGELOG.md`](CHANGELOG.md). It will be served at `wc44.dnzn.dev`.

Tried 2026-12-15 on an iPhone and the Android emulator ([#18](https://github.com/dnznlabs/wc44/issues/18)): MetaMask and Rainbow connect by QR code and by link, Trust and Tangem by QR code. Trust's https link opens its website instead of the app ([#20](https://github.com/dnznlabs/wc44/issues/20)), so Trust is linked by its app scheme, and the link back to a wallet for an approval uses the wallet's app scheme before its https link; both were tapped on a phone, not run as full rows. Coinbase Wallet takes a pairing by neither its camera nor its link, so the library offers no link for it.

**Alpha software is alpha, act accordingly.**

## Usage

```bash
npm install @dnzn/wc44
```

A page with the widgets: a wallet picker with the QR code, the connected account, and a log of what happened. The bare specifiers need a bundler, or an import map naming `lib/wc44.js` and `lib/widgets.js`; the theme is also exported as `@dnzn/wc44/themes/dev.css`.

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

The library alone, with an interface of your own, the events, the widgets' parts and properties, and what a wallet's answers are trusted for: [the documentation](demo/docs.html), served by `make serve` at `/docs`.

**Bring your own project ID.** A phone wallet is reached through the WalletConnect relay, which needs a Reown project ID: create a project at [dashboard.reown.com](https://dashboard.reown.com) and list your page's domain on its allowlist. The ID is public, sent by every page that uses it; the allowlist is what keeps other sites from using yours, so it names your domains and not `localhost`. A wallet in the browser needs no ID.

**The browser floor.** Reaching a wallet by relay needs Ed25519 and X25519 in WebCrypto: Safari 17, Chrome 137, Firefox 130, or later, on https or `localhost`. Below that, `wallet.capabilities()` gives `{ relay: false }` before anything is offered, a relay connect is refused, and a wallet in the browser still works.

## What is here

| PATH | WHAT |
|:---|:---|
| `src/index.ts` | What a page imports: `createWallet()` over browser wallets and the relay, and `createWalletLink()`, the relay client by itself. Packed as `@dnzn/wc44` |
| `src/core/` | The protocol, with no I/O of its own: the relay client, the envelope and its cipher, the relay sign-in, and `ports.ts`, everything it reaches outside for |
| `src/core/qr.ts` | The QR code for a pairing link, a module of its own. Packed as `@dnzn/wc44/qr` |
| `src/widgets/` | The custom elements `<wc44-connect>`, `<wc44-account>` and `<wc44-log>`, themed through `--wc44-*` properties and `::part()`, with two themes in `themes/`. Packed as `@dnzn/wc44/widgets` and `@dnzn/wc44/themes/dev.css`, `light.css` |
| `src/adapters/` | What stands behind each port: WebSocket, WebCrypto, `localStorage`, EIP-6963 discovery, and the in-memory ones the tests run on |
| `npm/` | The npm package `@dnzn/wc44`: its manifest and README, with `lib/` built into it. A tag publishes it (`.github/workflows/publish.yml`) |
| `demo/` | The dev site: `index.html`, the dev wallet, which is the widgets under the `dev` theme with signing and sending as its own page code; a page for each widget; and `docs.html`, the documentation |

## Development

### Common Helpers

```bash
make init           # Initialize the development environment (devbox, git hooks)
make build          # The npm package: built into npm/lib/, packed, and installed from the tarball
make serve          # The dev site on http://localhost:4400/ (the dev dapp, /widget, /style, /docs); rebuilds on a change under src/
make check          # Everything a PR must pass: make test (typecheck first) and make e2e
make size           # Minified and gzipped size of each module; fails past one chunk
make help           # List every command
```

### Local setup

1. **Prerequisites: [devbox](https://www.jetify.com/devbox) and [direnv](https://direnv.net).** devbox pins every tool the project uses. direnv, through `.envrc`, enters the devbox environment and loads `.envrc.local` when a shell enters the directory (`direnv allow` once). Without it, run each command as `devbox run -- make <target>`.
2. **`make init`**, once: the git hooks and the devbox environment.
3. **`make browsers`**, once, for `make e2e`: Playwright's Chromium. Where it cannot launch, point `WC44_CHROMIUM` at another Chromium binary.
4. **`.envrc.local`**, untracked, for the values below. direnv loads it in an interactive shell, and `make serve` sources it itself, so it works under `devbox run` too.
5. **`make serve`**: the dev site, rebuilt on a change under `src/`, and the tunnel when it is configured.

| Variable in `.envrc.local` | What it does |
|---|---|
| `WC44_REOWN_PROJECT_ID` | The Reown project ID the dev wallet fills in on every device. An ID saved in the browser, or `?projectId=` in the address, comes first. The dev host hands it out at `/project-id`, so whoever reaches the host, through the tunnel too, can read it. A wallet in the browser needs none. |
| `NGROK_DOMAIN` | A static domain of your ngrok account. With it, `make serve` also serves the site at `https://$NGROK_DOMAIN`, which a phone needs: the relay works only on https or `localhost`. Sign ngrok in once with `devbox run -- ngrok config add-authtoken <token>`. Without it the tunnel is off. |
| `NGROK_AUTH` | `user:password`, a password of 8 to 128 characters: a login in front of the tunnel. Anyone with the domain reaches the site otherwise, and static domains are listed in public certificate logs. A phone asks once; pairing is unchanged. |
| `WC44_PORT`, `WC44_HOST` | Where the dev site listens: `4400` on `127.0.0.1` by default. The tunnel reaches it there, so neither needs changing for a phone. |

**The Reown allowlist** names the tunnel's domain and the production pages' domain, not `localhost`: any developer's browser sends `localhost`, so it would let anyone use the project ID from their own machine. Desktop testing of a phone pairing then goes through the tunnel's address too.

## Documentation

| DOCUMENT | DESCRIPTION |
|----------|-------------|
| [Working Conventions](AGENTS.md) | Layout, commands and gotchas for contributors, human or agent |

## License

MIT — see [LICENSE](LICENSE).
