# M02 — Widgets, themes and the dev site

Status: closed 2026-12-17 at `bf3a50b` · criterion 11, the phone matrix through the widgets, is recorded in #41: all thirteen rows and the checks by eye ticked by the Product Owner, on an iPhone and the Android emulator (ROADMAP § Decisions 8). The device, browser and wallet versions the criterion asks for were not written down. Carried into M03: #51

When this milestone closes, M01's library has a standard set of widgets that drop into any page and are themed by a stylesheet alone, the dev wallet is rebuilt as one theme of them, and `make serve` serves a dev dapp, one page per widget and a documentation page, all plain static pages (decisions 2 and 3). It comes before M03 because what M03 publishes is the library together with its widgets. Publishing the core first would make `0.x` an interface the widgets then break.

## Acceptance criteria

Every command runs from the repo root through `devbox run --`. Baseline at `6f9464e` (`main`, M01 closed), measured 2026-12-16: `make size` prints `wc44.js` 6,357 B and `wc44.js` with `qr.js` 7,789 B gzipped. There are no widgets, and criteria 1–11 fail today. Re-run rather than quote.

1. **The wallet's own fields are checked before anything renders them** (#10). Where `src/core/link.ts` reads a wallet's metadata, `url` is kept only if `safeUrl` accepts it. An icon is kept only if it is `https:` or a `data:image/` URI. EIP-6963 requires a browser wallet's icon to be a data URI, so `safeUrl`'s refusal of every `data:` would drop all of them. A unit test asserts the property, not a payload: for every value in its table, the kept `url` equals what `safeUrl` returns and the kept icons equal the input filtered by that icon rule. A `wc_sessionUpdate` whose namespaces hold no valid account is ignored (`link.ts:237`), and a test asserts that the accounts and the `accounts` event are unchanged.
2. **The widgets are a module of their own.** `make build` writes `widgets.js` beside `wc44.js` and `qr.js`, with a `.d.ts`, and `npm/package.json` `exports` names it. Importing `wc44.js` alone defines no custom element. M01's `standalone.e2e.ts` passes unchanged, so a page that writes its own interface pays nothing for the widgets.
3. **The widget set of decision 9, working on a blank page.** In Chromium (CI's `make e2e`), a page that imports `widgets.js` and hands each element the `Wallet` object from `createWallet()` runs four steps through the elements alone: connect a stubbed EIP-6963 wallet; pair over the stand-in relay with the official client as the wallet; disconnect from either side; and see the page notice. The page has no other script and no markup of its own beyond the elements. The elements are `<wc44-connect>`, `<wc44-account>` and `<wc44-log>`.
4. **What a wallet sends renders as text.** The same run, with the official client's metadata giving a name, URL and icons that `src/core/link.ts` would refuse or that contain markup. The wallet's name in the shadow root has a `textContent` equal to the metadata name. The shadow root has the same number of elements as it does for a plain name. Every `href` and `src` in it equals what criterion 1 kept.
5. **A theme is a stylesheet.** Each element renders in a shadow root and is styled only through `--wc44-*` custom properties and `::part()`, and every visible piece carries a `part`. `make check` runs a check that fails on any colour, font, radius or spacing in the widgets' CSS that is not a `var(--wc44-…, <default>)`. Two themes ship as CSS files: `dev`, the dev wallet's look, and one light theme. An e2e run renders the same page under each theme with no markup change. For each theme, the connect button's computed background equals that theme's variable. Rejected: light DOM, where the host page's own selectors reach inside and a theme becomes whatever they happen to hit.
6. **The dev wallet is one theme of the widgets.** `demo/index.html` is rebuilt on the elements with the `dev` theme. Signing and sending stay its own page code (decision 9). Every assertion `test/e2e/page.e2e.ts` makes at `6f9464e` holds against it: selectors may move, no assertion is dropped, and one that changes says so in its PR. The log can be turned off, and an e2e run with it off finds no log element.
7. **The dev site.** `make serve` serves the dev dapp at `/`, the three elements on one page at `/widget`, a styled example with its source at `/style` (the Product Owner, 2026-12-17: one page in place of one per element) and the documentation page at `/docs`. An e2e run loads each with status 200 and no page error. Any other path is a 404, from `tools/serve.ts`'s fixed table, which stays a lookup. Editing a file under `src/` reaches the served `/wc44.js` without restarting `make serve`: change a string, and `curl` shows it within 10 seconds.
8. **The documentation is complete by check.** `/docs` shows how to use the library alone and with the widgets. `make check` runs a check that fails when an element name, an attribute, an event or a `--wc44-` property in the widgets' source does not appear on that page.
9. **By keyboard.** An e2e run connects the stubbed browser wallet through `<wc44-connect>` with Tab and Enter alone. Every control in each element's shadow root is a `button` or an `a` with an accessible name.
10. **Still one chunk.** `make size` prints `widgets.js` and the `dev` theme, minified and gzipped. It fails when `wc44.js`, `qr.js`, `widgets.js` and the `dev` theme together pass 24,000 B gzipped. At close, README § Motivation's figures equal what `make size` prints at the closing commit.
11. **Real phones, through the widgets, on the build that ships.** The Product Owner runs the dev wallet from the closing build, over https, against the real relay, using the same devices as #18 (decision 8 for the Android rows, unless he rules otherwise). The rows are MetaMask, Trust and Rainbow by QR code from desktop Chrome and by link from the phone's own browser, plus Tangem by QR code. Each row connects, signs with `personal_sign`, sends 0 ETH to its own account on Sepolia with a transaction that mines, and disconnects from the wallet's side with the page noticing. On the link rows, signing and sending go through `<wc44-account>`'s "Open the wallet to approve". Rows are recorded in an issue with device, OS, browser and wallet versions. A row not run is counted apart, not as a pass. These link rows are also the first written result for MetaMask and Rainbow under the app-scheme-first `wake()` of #23.

## Out of scope

- Publishing, the Reown project and going public: M03. The on-chain site, the design base and domain verification: M04.
- Choosing the QR mask among eight: every wallet that takes a pairing read the fixed one (ROADMAP § Findings carried forward).
- Coinbase Wallet (decision 7), and wallets beyond the four in criterion 11.
- Elements that sign or send (decision 9). Wrappers for a framework such as React. Text in languages other than English.
- Loading through `deck`, and any chain family other than `eip155`.

## Needs from the Product Owner

- **Devices and wallets for criterion 11:** those of #18. Each wallet's account needs enough Sepolia ETH for one transaction's gas. The Android rows run on the emulator under decision 8 unless he says otherwise.
- **Nothing else:** no funds on a public chain, no credential beyond the dev project ID, and no external action.

## Order

The loop is `solo`, so there are no task plans. Each step is one PR or one recorded run, and the next starts from what the last one merged.

1. **#10 in the core**, criterion 1. **Class B**: code that ships. It comes first because the widgets render these fields.
2. **The widgets, the themes and the size gate**, criteria 2–5, 9 and 10. **Class B.** It may be split at a criterion: the module and the elements first, then the themes.
3. **The dev wallet, the dev site and the documentation**, criteria 6–8. Class A, unless a step changes a criterion.
4. **The phones on the closing build**, criterion 11, and the README's figures. The close-out.

## One-way doors

None: nothing is published. One sticky door: **the element names, their attributes and events, and the `--wc44-` property names become public interface when M03 publishes.** Until then they are changeable; after that, a change is a new major version.
