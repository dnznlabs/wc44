# DNZN // WC44

A small wallet-connection library for on-chain dapps: one interface over the wallets in the browser and the wallets on a phone, without sending the page into a wallet's own browser.

by **Denizen.** // dxnzn.wei

A page asks wc44 to connect. A wallet installed in the browser (EIP-6963) is used directly. A wallet on a phone is reached over the WalletConnect relay, by a QR code from a desktop or a link from the same phone, and the page stays where it was opened. Both give the page the same session, requests and events. The library has no dependencies and is written to be small enough to be stored on chain beside the ERC-8244 and ERC-5219 pages that load it; `make size` prints what it costs. It pairs with [gw44](https://github.com/dnznlabs/gw44), the gateway that serves those pages.

## Release Info

### Project Status

| STATUS | VERSION | AUDIT |
|:---|:---|:---|
| `pre-mvp` | `0.0.0` | no external audit |

Not published. The library is the prototype it was proven with, moved here unchanged; its interface will change. It will be served at `wc44.dnzn.dev`.

**Alpha software is alpha, act accordingly.**

## What is here

| PATH | WHAT |
|:---|:---|
| `src/wc44.js` | The library: `createWallet()` over browser wallets and the relay, and `createWalletLink()`, the relay client by itself |
| `src/qr.js` | The QR code for a pairing link, as an optional module |
| `demo/index.html` | The dev wallet: connect, sign, send, and a log of everything that passes |

## Development

### Common Helpers

```bash
make init           # Initialize the development environment (devbox, git hooks)
make serve          # The dev wallet on http://localhost:4400/
make check          # Everything a PR must pass: make test and make e2e
make size           # Minified and gzipped size of each module
make help           # List every command
```

The dev wallet needs a Reown project ID to reach a phone wallet; it asks for one and keeps it in the browser. A wallet in the browser needs none. A phone reaches the page only over https, so serve it through a tunnel.

`make e2e` needs Playwright's Chromium: `make browsers` installs it.

## Documentation

| DOCUMENT | DESCRIPTION |
|----------|-------------|
| [Working Conventions](AGENTS.md) | Layout, commands and gotchas for contributors, human or agent |

## License

MIT — see [LICENSE](LICENSE).
