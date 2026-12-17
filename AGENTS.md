# wc44

> `../shared` is an optional sibling checkout. Without it, only this file applies.

## Overview

A wallet-connection library for on-chain dapps: browser wallets by EIP-6963 and phone wallets by the WalletConnect v2 relay, behind one interface, with no dependencies. Strict TypeScript, ports and adapters, in gw44's shape.

## Repo Structure

- `src/core/` — the protocol, with no I/O: `link.ts` is `composeWalletLink()`, the relay client (pairing, session, requests); `wallet.ts` is `composeWallet()`, the front that adds browser wallets; `envelope.ts` and `cipher.ts` the message envelope and its ChaCha20-Poly1305; `jwt.ts` the relay sign-in; `qr.ts` the QR code, a build entry of its own. `ports.ts` is every port: `Store`, `Transport` and `Socket`, `Clock`, `Random`, `Cryptography`, `WalletSource`.
- `src/adapters/` — `socket/websocket.ts` and `socket/memory.ts` (a relay in one process, with a `peer()` a test plays the wallet through); `store/local.ts` and `store/memory.ts`; `crypto/webcrypto.ts` (also the randomness); `wallets/eip6963.ts` and `wallets/memory.ts`; `clock/system.ts` and `clock/memory.ts`.
- `src/index.ts` — what a page imports: `createWallet()` and `createWalletLink()`, which are the two `compose` functions with a browser's adapters filled in, plus `createLocalStore()` and the types. A name is exported when a page needs it.
- `src/widgets/index.ts` — the custom elements `<wc44-connect>`, `<wc44-account>` and `<wc44-log>`, over the `Wallet` a page hands them. A build entry of its own, `widgets.js`, which imports `./qr.js` beside it instead of bundling a copy. It is the one place under `src/` that touches the DOM. `css.ts` is its one stylesheet, and `themes/dev.css` and `themes/light.css` the two themes, each built to `lib/themes/`.
- `demo/index.html` — the dev wallet page: the three elements under the `dev` theme, with the project ID, the chain, signing and sending as its own page code. `?log=off` leaves the log out. Beside it, the rest of the dev site: `demo/widget.html`, the three elements each in a named frame; `demo/style.html`, two styled examples in a pretend dapp, an account chip built with the elements and one built on the API alone, each printing its own source; `demo/docs.html`, the documentation; `demo/site.js` and `site.css`, what those pages share. `tools/serve.ts` serves them and the packed library from a fixed table of paths, at `/`, `/widget`, `/style` and `/docs`.
- `npm/` — the package `@dnzn/wc44`: its own `package.json` and `README.md`, with `lib/` built into it (`wc44.js`, `qr.js`, `widgets.js`, a `.d.ts` beside each, and `types/`).
- `tools/` — `build.ts` (esbuild and declarations to `npm/lib/`, then `npm pack ./npm` unpacked into `node_modules/@dnzn/wc44`), `serve.ts`, `size.ts`.
- `test/*.test.ts` — unit tests through the memory adapters, with the official client's own libraries as the reference for the cipher, the key agreement and the sign-in; `interop.test.ts`, the packed library as the dapp, imported as `@dnzn/wc44`, against the official `@walletconnect/sign-client` as the wallet over `test/relay.ts`, a stand-in relay on a real socket; the QR code read back by `jsqr`. `pack.test.ts`, what the tarball lists and exports; `widgets-css.test.ts` and `docs.test.ts`, the two checks on the widgets' source: nothing a theme sets is hard-coded, and `demo/docs.html` names every element, event, part and `--wc44-` property; `fixtures/consumer.ts`, a consumer of the library and the QR code, and `fixtures/consumer-widgets.ts`, a page using the widgets, both typechecked only. `test/e2e/` — in Chromium, on the packed library: `page.e2e.ts` the dev wallet, `standalone.e2e.ts` a blank page using the API alone, with and without the curves, `widgets.e2e.ts` a blank page using the elements alone.
- `audits/` — the security review: `README.md` the method, `SCOPE` the files read, one to a line with each exclusion's reason, `KNOWN_ANSWER.md` what was known before a run, `prompts/` what each pass is told, and one directory to a run. `scripts/audit.sh` runs it and `scripts/audit-redact.sh` reduces its transcripts.
- `mk/*.mk` make targets, `procs/*.yml` the `make serve` processes.

## Commands

`make check` is what a PR must pass: `make test` (the package built and installed, five strict typechecks, then the unit and interop tests) and `make e2e` (builds first). `make size` prints each built module minified and gzipped, and fails when all of them together pass 24,000 B gzipped, one chunk. Run through `devbox run --`.

`make audit` runs the security review of record: two language models in two harnesses read `audits/SCOPE` independently, blind, in a tree outside the repository, and a third pass reconciles them into `audits/<date>/AUDIT.md`. It needs the `codex` and `claude` CLIs signed in, a clean tree, and tens of minutes of rate limit, so it is not part of `make check` and not in CI. A file added under `src/` that ships goes in `audits/SCOPE`. Audits are append-only, and the run refuses a date that already has one.

`RELAY=wss://relay.walletconnect.org PROJECT=<reown project id> node test/interop.test.ts` runs the interop checks through the real relay. It is not part of `make check`: CI is offline.

## Conventions

- Strict TypeScript, erasable syntax only: Node runs `tools/` and `test/` directly, with no build step. Imports carry the `.ts` extension.
- No runtime dependencies. Everything in `package.json` is a dev dependency, and the official client and its libraries are there only as the tests' other side and reference.
- **Nothing under `src/core` imports an adapter or touches a global that does I/O**: no `WebSocket`, `crypto`, `localStorage`, `window` or `Date`. `grep -rn 'adapters/' src/core` prints nothing. Timers go through `Clock.after`, so a test moves time with `createMemoryClock().advance()`.
- A new consumer calls `createWallet()` or `createWalletLink()`; a test calls `composeWallet()` or `composeWalletLink()` with the memory adapters.
- **A theme is a stylesheet.** `src/widgets/css.ts` takes every colour, font, radius and spacing from a `--wc44-*` property with a default, and `test/widgets-css.test.ts` fails on one that is hard-coded. A new property goes in both themes, which the same test checks. Every element a widget draws carries a `part`.
- Size is a feature: the library is meant to fit in a contract. A change that grows `make size` says by how much in its PR. A type costs nothing; a property name on a port does, because the minifier keeps it.
- Tests do not check the library against itself where the official client's libraries can be the other side.
- A Reown project ID is never written into a tracked file. The dev wallet takes it from its input, from `?projectId=`, or from `WC44_REOWN_PROJECT_ID` in the untracked `.envrc.local`, which `make serve` sources and `tools/serve.ts` hands the page at `/project-id`.
- **What a wallet sends is hostile**, however well the envelope authenticates it: whoever scanned the code is the peer. `src/core/link.ts` keeps an account only as an address on a numbered chain, a chain only as a positive integer, metadata only as strings, a `url` and a redirect only with a scheme that cannot run script (`safeUrl`), and an icon only as `https:` or `data:image/` (`safeIcon`); `wake()` is the one way to the redirect. An update that names no valid account is ignored. A settle is taken once, and only with an account on one of the page's chains and an expiry, which is capped at a week; every other request waits for it. Each inbound request is acted on once, by its id kept with the session, because a relay can hand an old message over again after a reload. The stored record is checked for shape before it is believed (`stored`). A new field read from a message gets its check where it is read.

## Gotchas

- **WebCrypto's Ed25519 and X25519 exist only in a secure context**, so the relay path works on `localhost` and over https and nowhere else; there, and on a browser below the floor, `capabilities()` gives `relay: false` and `connect()` with no id is refused (#3: a floor, no fallback curves). A phone on the LAN address gets nothing.
- **The official client, with its request queue on, handles one inbound request twice when its verify lookup is slow**, and then blocks. The tests set `signConfig: { disableRequestQueue: true }` on the wallet side for that reason; it is not a defect in this library.
- **A widget repaints only when what it shows would differ**, by comparing a JSON key of its state, so an unrelated wallet event does not take the focus from under a keyboard. Something new to show goes in the element's `state()` as well as its `draw()`, or it never appears.
- **`<wc44-connect>` behaves differently on a phone**, which it takes to be `(hover: none) and (pointer: coarse)`: it shows the links to wallet apps only there, and with no wallet in the browser it starts the pairing itself when it is first on screen, once, after the resume has settled, because starting a pairing ends a stored session, and never while `pairing()` gives one already offered, which a reload on the way back from the wallet would otherwise throw away. The attribute `manual` turns it off. An e2e run that wants the links uses a context with `isMobile` and `hasTouch`.
- **A browser wallet's request cannot name a chain**, so the two paths keep to `LinkOptions.chains` differently. A relay session never leaves them and `switch()` only changes which one its requests name. A browser wallet's session shows the chain the wallet last said it is on, which is all a page can know of the signer; off the page's chains it is asked back to the first, at a connect and once for each chain it moves to, never at a resume, and `request()` passes only a switch or an added chain until it is there (#51). A request that names a chain the wallet is not on is refused.
- **While a browser wallet is the way in, nothing from the relay reaches the page**, and a relay session that settles then is ended (`composeWallet` in `src/core/wallet.ts`). Connecting a browser wallet withdraws a pairing still on offer, so a link shown and then left cannot become the session later. A provider's listeners cannot be removed, so there is one `injectedLink` for each wallet and only the one the record names is heard.
- **Nothing waits for ever.** A relay call and the socket's opening have `relayMs`, a request and a pairing five minutes (a request's id is kept, the newest fifty, so an answer after that still arrives as `result`), and a session ends at its expiry by a timer, never inside `session()`. A browser wallet has fifteen seconds for a question with no prompt and five minutes for a connect or a switch; its requests wait, because its prompt is still open. Of two connects, only the newer one's approval counts. The socket is reopened while a request or a live pairing waits, after 1, 2, 4… seconds up to 30, and the delay starts over when the wallet is heard from. A test moves time with `createMemoryClock().advance()`.
- **`Wallet.on` cannot stop listening**, so the widgets keep one set of listeners for each wallet in a `WeakMap` (`hub()` in `src/widgets/index.ts`), which also resumes the session when the page comes back to the front.
- **The QR code uses one fixed mask** instead of choosing the best of eight. It is valid and reads back at every size tested; it is the first thing to change if a camera struggles.
- **Three tsconfigs are typechecked, because Node and a page have different globals**: `tsconfig.json` (core, the memory adapters, tools, unit tests), `tsconfig.dom.json` (`src/index.ts` and through it the browser adapters, and `src/widgets`), `tsconfig.e2e.json`. The core is checked under both, so it names no type only one of them has: `CryptoKey` is a type in the DOM's library and a value in Node's.
- **The memory relay answers a subscribe before it hands over what it held**, and knows a client by the `iss` of its sign-in, as the real relay does. A test that publishes as the wallet uses `relay.peer()`, never a second client.
- **Everything outside the unit tests runs the tarball, not the source.** `make build` packs `npm/` and unpacks it into `node_modules/@dnzn/wc44`; `test/interop.test.ts` imports it by name, and `make serve`, `make e2e` and `make size` read its `lib/`. So a change under `src/` is not on the page until the next `make build`; every target that needs it builds first, and `make serve` runs `tools/serve.ts --watch`, which rebuilds on a change under `src/` with nothing restarted (measured 2026-12-17: an edit is in the served `/wc44.js` 0.6 s later). An edit to `tools/serve.ts` itself still needs a restart. `npm ci` removes the installed copy, and with it in place `npm ls` lists it as extraneous, which is why CI counts dependencies before the build.
- **The package is the `npm/` directory**, packed by naming it: `npm pack ./npm`. It is `private` until the pull request that publishes it, and a test says so. With no directory npm packs the repository root, which stays `private`.
- **`tsconfig.pack.json` typechecks `test/fixtures/consumer.ts` against the installed package with no Node types, no DOM and `skipLibCheck` off**, so a global leaking into a declaration fails there. `Bytes` lives in `ports.ts` for that reason. `tsconfig.pack-dom.json` does the same for `test/fixtures/consumer-widgets.ts` with the DOM, which the widgets' declarations need. `tsconfig.lib.json` only emits the declarations.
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
