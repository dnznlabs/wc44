# M01 — The core, in TypeScript

Status: closed 2026-12-16 at `4d0d044` · the phone matrix is recorded in #18, on an iPhone and the Android emulator, which stands in for a phone (ROADMAP § Decisions 8). Criterion 1's run on the prototype was not made; #18 is the one recorded run. Coinbase Wallet is dropped (#19) and Trust is reached by its app scheme (#20). Carried into M02: #10

The prototype's protocol is confirmed against the wallets people hold, on real phones. Then the library is rewritten in strict TypeScript behind ports, as gw44 is (decision 1), with its types, and packed as `@dnzn/wc44` but not published. A developer can use it standalone, with no widget. When this milestone closes, the Product Owner holds a library whose interface M02's widgets can be built on, proven on real devices both before and after the rewrite, and still storable in one chunk. It comes first because everything later is built on this interface, and the phone matrix that opens it is the one check that could send the core back to the drawing board.

## Acceptance criteria

Every command runs from the repo root through `devbox run --`. Baseline at `182af6b` (`main`, after #1), measured 2026-12-14: `make size` prints `wc44.js` 5,538 B and `wc44.js` with `qr.js` 6,975 B gzipped; `make test` passes its two test files; `make e2e` cannot launch Playwright's Chromium on the development VM (ROADMAP § Findings carried forward), so e2e results are read from CI. Criteria 2–8 fail today. Re-run rather than quote.

1. **Real phones, on the prototype.** The Product Owner runs the dev wallet as it stands at `182af6b`, over https, against the real relay with the dev project ID. The rows are MetaMask, Trust, Rainbow and Coinbase Wallet, each reached by QR code from desktop Chrome and by link from the phone's own browser (Safari on iOS, Chrome on Android), plus Tangem by QR code. Each row connects, signs with `personal_sign`, sends 0 ETH to the account on Sepolia with a transaction that mines, and disconnects from the wallet's side with the page noticing. Rows are recorded in an issue linked here, with the device, OS, browser and wallet versions; a row not run is counted apart, not as a pass. A row that fails is a `carried` issue, opened before the rewrite starts.
2. **Strict TypeScript.** `make typecheck` exits 0 with `tsconfig.json` carrying gw44's strictness flags (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noPropertyAccessFromIndexSignature`, `noUnusedLocals`, `noUnusedParameters`), and `git ls-files 'src/*.js' 'src/**/*.js'` prints nothing. `make check` runs `make typecheck`.
3. **Behind ports.** `grep -rn 'adapters/' src/core` prints nothing. The relay transport, the cryptography, browser-wallet discovery, session storage, the clock and randomness are each a port in `src/core`, with a local adapter in `src/adapters`. One node test drives a pairing, a request and a disconnect through an in-memory transport adapter, with `WebSocket` replaced by a stub that throws, so the run proves it opens no socket.
4. **Parity with the prototype.** Every assertion `test/interop.test.mjs` makes at `182af6b` holds against the packed build, imported by package name from the tarball `npm pack` writes. That is the library as the dapp against `@walletconnect/sign-client` 2.26.1 as the wallet, over `test/relay.mjs`: the cipher round trip and tamper refusal, the pairing URI's shape, the session's accounts, chains and wallet metadata, the proposal's metadata, acknowledgement, `eth_sendTransaction`'s hash and params, a rejected `personal_sign` as 4001, a wallet-side `chainChanged` to 8453, a request answered across a reload, resume, and disconnect on both sides. No assertion is dropped; one that moves says so in its PR.
5. **A package with its types, and nothing published.** `npm pack --dry-run --json` for `@dnzn/wc44` lists a `.d.ts` beside the core entry point and beside the QR entry point, and `package.json` `exports` names both. A fixture `.ts` file that imports each entry point typechecks under criterion 2's flags against the tarball. `npm ls --omit=dev --parseable` prints one line, so there are no runtime dependencies. At close, `npm view @dnzn/wc44` answers 404.
6. **Standalone, and on older browsers.** In Chromium (CI's `make e2e`), a page with no widget and no markup of wc44's own connects a stubbed EIP-6963 wallet and pairs over the stand-in relay with nothing but the library's API, and its `document.body` has the same number of nodes after connecting as before. Under #3's default: with the crypto adapter reporting no Ed25519 or X25519, the library reports the relay path as unavailable, read as a capability before any connect rather than thrown by one, and the browser wallet still connects. If #3 rules for a fallback instead, the same run completes a relay pairing on the fallback adapter.
7. **Still one chunk.** `make size` prints the core and the core with QR, minified and gzipped, and fails when the core with QR exceeds 24,000 B gzipped, one SSTORE2 chunk as the `dapp` fragment budgets it (`MAX_CHUNK`). CI runs it. At close, README § Motivation's figures equal what `make size` prints at the closing commit.
8. **Real phones, on the build that ships.** Criterion 1's rows, rerun on the dev wallet built from the tarball of criterion 5, recorded in the same issue beside the first run. A row that passed in criterion 1 and fails here blocks close. The Product Owner also runs `git log -p --all | grep -c '<dev project id>'`, which prints `0`.

## Out of scope

- Widgets, themes, the dev site's pages and the documentation page: M02. The dev wallet stays the prototype's page, with only its import changed to the package.
- Choosing the QR mask among eight: M02, and only if a camera in criterion 1 or 8 fails to read the code (ROADMAP § Findings carried forward).
- Publishing, going public and the Reown project: M03. Domain verification and the on-chain site: M04.
- Loading through `deck`, and any chain family other than `eip155`.

## Needs from the Product Owner

- **Devices and wallets for criteria 1 and 8:** an iPhone and an Android phone, with MetaMask, Trust, Rainbow and Coinbase Wallet installed, plus a Tangem card, and each wallet's account holding enough Sepolia ETH for one transaction's gas. A phone reaches the page only over https, so the dev wallet is served through a tunnel (README § Development).
- **A ruling on #3,** or its default, before criterion 6's test is written.
- **Nothing else:** no funds on a public chain, no credential beyond the dev project ID the Product Owner already holds, and no external action.

## Order

The loop here is `solo`, so there are no task plans. Each step is one PR or one recorded run, and the next starts from what the last one merged.

1. **The phone matrix on the prototype**, criterion 1. A recorded run, not a PR. Any failure becomes a `carried` issue that the rewrite answers.
2. **The rewrite**, criteria 2–7. **Class B**, because it changes what ships. It may be split at a criterion: the ports and the typecheck first, then the package and the size gate.
3. **The phone matrix on the build**, criterion 8, and the README's figures. The close-out.

## One-way doors

None: nothing is published and nothing leaves the repository, which criterion 5 checks. One sticky door: **merging the rewrite fixes the interface M02's widgets are built on.** It stays changeable until M03 publishes it, and after that a change is a new major version.
