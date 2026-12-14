# wc44

> `../shared` is an optional sibling checkout. Without it, only this file applies.

## Overview

A wallet-connection library for on-chain dapps: browser wallets by EIP-6963 and phone wallets by the WalletConnect v2 relay, behind one interface, with no dependencies. The code under `src/` is the prototype moved in unchanged and is not yet the shape § Modular Architecture asks for.

## Repo Structure

- `src/wc44.js` — `createWalletLink()`, the relay client (pairing, the envelope cipher, session requests), and `createWallet()`, the front that adds browser wallets. `src/qr.js` — the QR code, separate so a page that does not draw one does not pay for it.
- `demo/index.html` — the dev wallet page. `tools/serve.mjs` serves it and `src/` from a fixed table of paths.
- `test/*.test.mjs` — the library as the dapp against the official `@walletconnect/sign-client` as the wallet, over `test/relay.mjs`, a stand-in relay; and the QR code read back by `jsqr`. `test/e2e/` — the dev wallet in Chromium.
- `mk/*.mk` make targets, `procs/*.yml` the `make serve` processes.

## Commands

`make check` is what a PR must pass: `make test` and `make e2e`. `make size` prints each module minified and gzipped. Run through `devbox run --`.

`RELAY=wss://relay.walletconnect.org PROJECT=<reown project id> node test/interop.test.mjs` runs the interop checks through the real relay. It is not part of `make check`: CI is offline.

## Conventions

- No runtime dependencies. Everything in `package.json` is a dev dependency, and the official client is there only as the test's other side.
- Size is a feature: the library is meant to fit in a contract. A change that grows `make size` says by how much in its PR.
- A Reown project ID is never written into a tracked file. The dev wallet takes it from its input or `?projectId=`.

## Gotchas

- **WebCrypto's Ed25519 and X25519 exist only in a secure context**, so the relay path works on `localhost` and over https and nowhere else. A phone on the LAN address gets nothing.
- **The official client, with its request queue on, handles one inbound request twice when its verify lookup is slow**, and then blocks. The tests set `signConfig: { disableRequestQueue: true }` on the wallet side for that reason; it is not a defect in this library.
- **The QR code uses one fixed mask** instead of choosing the best of eight. It is valid and reads back at every size tested; it is the first thing to change if a camera struggles.
- **`make e2e` takes `WC44_CHROMIUM=<binary>`** for a machine where Playwright's own Chromium cannot launch. Measured 2026-12-14 on the development VM: `chrome-headless-shell` 1255 exits 127 on a missing `libnspr4.so`.

- Run anything longer than one command through devbox as a script file:
  `devbox run -- bash scripts/<name>.sh`. Never `devbox run -- bash -c '…'`: inside it `$VAR`
  expands to nothing, `${PIPESTATUS[0]}` is a syntax error, and `node` and the other pinned tools
  resolve to the host's copies, not devbox's.
- `devbox run --` starts in the project root, not in the directory it was called from. A script
  finds the root from `BASH_SOURCE` and `cd`s there itself; a measurement meant for another tree is
  run from that tree's own root.
- A commit message of more than one line goes in a file: `git commit -F <file>`. `-m 'a\n\nb'`
  writes the `\n` into the subject.
- `.envrc` and `.envrc.local` are loaded by direnv in an interactive shell only. A tool shell and
  `devbox run` have none of their values: a script sources the file it needs and stops on an empty
  value, `: "${NAME:?}"`.
- A note about the host or the toolchain carries its date and the command that measured it, and is
  measured again when the host changes. An undated one is a guess.
- No tracked file written here holds an absolute path from one machine.
