# wc44 · roadmap

A wallet-connection library for ERC-8244 and ERC-5219 on-chain dapps, paired with gw44 and meant to become the wallet library and interface of every dnzn labs project. Browser wallets are used directly (EIP-6963), and phone wallets over the WalletConnect v2 relay by QR code or link, without sending the page into a wallet's own browser. It must be small enough to store on chain. The brief and the rulings it came with are [#2](https://github.com/dnznlabs/wc44/issues/2). § Decisions below is the decision log.

Milestones run in order. A milestone is done when every acceptance criterion in its `MILESTONE.md` is demonstrably met.

| Milestone | Goal | Status |
|:----------|:-----|:-------|
| [M01 — The core, in TypeScript](milestones/m01/MILESTONE.md) | The prototype's protocol confirmed on real phones, then rewritten in strict TypeScript behind ports, with types, packed but not published, still one chunk | closed 2026-12-16 |
| [M02 — Widgets, themes and the dev site](milestones/m02/MILESTONE.md) | Web components themed by CSS variables, with the dev wallet as one theme; `make serve` serves the dev dapp, a page of the widgets, a styled example and a documentation page, all as plain static pages | closed 2026-12-17 |
| [M03 — Public](milestones/m03/MILESTONE.md) | The Reown project settled, the repository public, and `@dnzn/wc44` published from CI with npm provenance | ruled 2026-12-17, in progress |
| M04 — On chain | wc44's own dapp on the dnzn design base, stored on chain through `add.sh onchain-dapp ../design-base` and served at `wc44.dnzn.dev` by gw44, with the domain verified for the relay | not started |

## Order

**M01 starts with phones, not code.** The question that could invalidate the most work is whether the prototype's protocol, a minimal dapp side, is accepted by the wallets people actually hold. Trust, Rainbow, Coinbase and Tangem have never been tried on a real device (#2). A wallet that refuses it changes the core, and finding that out after the rewrite and the widgets means redoing both. So M01's first phase runs the device matrix on the prototype as it stands. The rewrite then ports a protocol already known to work.

**M02 before M03** because what is published is the library together with its widgets: publishing the core first would make `0.x` an interface the widgets then break. **M03 before M04** for two measured reasons. npm accepts provenance only from a public repository (GitHub changelog, 2023-07-26: provenance from private source repositories is no longer supported), so the package cannot be published from this repository while it is private. And a page served from chain links its own source at a commit; links into a private repository are dead for every visitor. Decision 5 puts the Reown project ahead of going public, so M03 is the first point at which `wc44.dnzn.dev` can be registered with Reown at all.

Loading the library through `deck` is not this project's work (#2).

## Decisions

Ruled by Denizen in Claude Code on 2026-12-14 and written on #2. His ruling 1 was the switch of focus to this project, recorded in the handbook's `FOCUS.md`.

1. **The core is rewritten in strict TypeScript behind ports, as gw44 is, and ships its types.** Ruling 2 on #2. The prototype in `src/` is the behavioural reference and is replaced, not extended.
2. **Widgets, themes and documentation are plain static pages first; the on-chain site is its own later milestone,** added with `add.sh onchain-dapp ../design-base`. Ruling 3 on #2. Rejected: installing the fragment at the start, which brings Foundry and contract review in before there is a site to store.
3. **Widgets are web components:** custom elements styled by CSS variables, so a theme is a stylesheet and the dev wallet is one theme. Ruling 4 on #2.
4. **The npm name is `@dnzn/wc44`.** Ruling 5 on #2.
5. **The Reown project is settled before the repository goes public.** Until then the dev project ID is used and is never written into a tracked file. Ruling 6 on #2.

A default that stood, recorded as a default and not as a ruling:

6. **Ed25519 and X25519 on older browsers: a stated floor, not a fallback.** [#3](https://github.com/dnznlabs/wc44/issues/3). The relay path needs WebCrypto's Ed25519 and X25519 (Safari 17, Chrome 137, Firefox 130, in a secure context). Below that, the crypto port reports the curves missing, `capabilities()` gives `relay: false` before anything is offered, a relay `connect()` is refused in plain words without opening a socket, and browser wallets keep working. Stood 2026-12-14, when #12 merged built on it, with no ruling given and the default stated in that PR's review. The issue named no deadline, which the five-line form requires. Rejected: a pure-JavaScript fallback adapter, which costs a second implementation of two curves and is estimated, not measured, at about the library's own size. It stays possible as an adapter behind the same port if a device in M01's matrix fails on the floor.

Ruled by Denizen in Claude Code on 2026-12-15 and written on [#18](https://github.com/dnznlabs/wc44/issues/18), from M01's device matrix:

7. **Coinbase Wallet is not offered.** It takes a pairing by neither its camera nor its link ([#19](https://github.com/dnznlabs/wc44/issues/19)), so the library carries no link for it. Rejected: looking for a route that connects.
8. **The Android Studio emulator stands in for a real Android phone in M01's criterion 8.** The matrix ran on an iPhone and the emulator, and their failures were the same.

Ruled by Denizen on Telegram on 2026-12-17, on [#29](https://github.com/dnznlabs/wc44/issues/29), taking its option 1:

9. **M02's widget set is three elements: `<wc44-connect>`, `<wc44-account>` and `<wc44-log>`.** `<wc44-connect>` is the picker: browser wallets, the QR code, the links and a copy button. `<wc44-account>` shows the wallet, account, chain and relay status, with "Open the wallet to approve" and Disconnect. `<wc44-log>` is the event log, which a page may leave out. Signing and sending stay page code, the dev wallet's included. Rejected: one `<wc44-wallet>` element with attributes hiding its parts, because a site could not place the account and the picker apart; and adding `<wc44-sign>` and `<wc44-send>`, because what a dapp signs or sends is its own, so every real site would replace them while they still added size and became public interface at M03.

Asked for by Denizen on 2026-12-17 after using the widgets on a phone, and built by him in [#48](https://github.com/dnznlabs/wc44/pull/48):

10. **On a phone, the widgets offer what a phone can use, and nothing else.** Decision 9's three elements and its boundary are unchanged. What two of them show is refined:
    - **Pairing on its own.** On a phone or tablet (`(hover: none) and (pointer: coarse)`) with no wallet in the browser, `<wc44-connect>` starts the relay pairing itself the first time it is on screen, once, and not again after a session has been there and ended (#74, ruled 2026-12-17). It waits for `resume()` and leaves alone a pairing already offered (`Wallet.pairing()`), so a tab the phone reloads while its user is in the wallet keeps the pairing they approved. The attribute `manual` turns this off.
    - **Wallet links only where they open something.** Links to wallet apps are shown only on a phone. The code and the copy button are shown everywhere.
    - **The way back only when there is something to approve.** "Open the wallet to approve" is shown only while a request waits (`Wallet.asking()`).
    - **The account** is shown shortened, with the whole of it in `title` and a button that copies it.

    **Cost, accepted:** a phone visitor's page connects to the Reown relay, a third party, as it loads, with no action from them, and each such visit counts against the project ID. `manual` is what a page that does not want that uses. Rejected: pairing only on the button, as before, which on a phone with no wallet in the browser is one extra tap on the only path there is.

## Findings carried forward

- **The QR code uses one fixed mask** instead of the best of eight (`AGENTS.md` § Gotchas). It is valid and reads back at every size tested. It stays as it is unless a camera in M01's device matrix fails to read it, which would make choosing among the eight M02's work.
- **Playwright's Chromium does not launch on the development VM** (`libnspr4.so` missing, measured 2026-12-14). `WC44_CHROMIUM` is the workaround, and CI installs its own browser, so CI is where e2e results are read. This affects the machine, not the project.

## Not on the roadmap

- **Loading through `deck`.** A later project (#2).
- **Chains other than EVM.** wc44 is the dapp side for `eip155` only. That is where its size comes from (README § Motivation).
- **The wallet's side of the protocol.** The official client stays a dev dependency, used only as the other side in tests.
