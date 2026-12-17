# Full report — opus leg

## What this leg could and could not do

- All 21 scoped files were read in full. No other file was opened.
- Nothing was fetched from the network.
- One thing was **run**: a short script in a scratch directory **outside** the tree, deleted afterwards.
  It imported `src/core/cipher.ts` and `src/core/envelope.ts` directly with Node 24's type stripping.
  Results:
  - The keystream matches RFC 8439 §2.4.2 (counter 1).
  - `seal()` is byte-for-byte equal to Node's `chacha20-poly1305` with empty AAD in **70 of 70** random
    cases at lengths 0, 1, 15, 16, 17, 31, 32, 63, 64, 65, 100, 1000, 4096 and 65537.
  - Flipping one tag bit is rejected at every length tried.
  - An envelope whose type byte is `2` decodes as type 0.
  - `{}["constructor"]`, `{}["__proto__"]` and `{}["toString"]` are truthy.
  - `Number([137])` is 137 and `Number(true)` is 1.

  `git status` was clean before and after.
- Nothing else was executed. No browser, relay, wallet or provider was available, so every
  finding below about protocol, DOM or provider behaviour comes from reading the code.

## Severity scale

| Level | Meaning |
|---|---|
| **Critical** | An untrusted party (wallet, relay, provider) gets script in the page, steals the session or keys, or makes the page send a signing/sending request the page did not make. No unusual preconditions. |
| **High** | The same outcomes, but they need a plausible precondition, or the result is a request going to a chain or wallet the page did not choose. |
| **Medium** | An untrusted party can: make the page believe something false about the session (which wallet, chain or accounts) in a way that steers real requests; leave a page's promise or the whole client hung for good; or replay state. Also a structural flaw that sends a request somewhere the page did not ask. |
| **Low** | A wrong state that is visible or limited, a privacy leak, a loop or growth with a bound, or a defence-in-depth gap a realistic attacker needs a second foothold to use. |
| **Info** | Checked and correct, or a hazard this code does not currently reach. Recorded so the rollup can tell "looked at" from "missed". |

No finding reached Critical or High. The widgets never build markup from a wallet's or a
provider's string. The cipher is correct. Every envelope is authenticated before its JSON is
parsed.

---

## Medium

### M1 — Relay events and a relay settle take over a page that is using a browser wallet
`src/core/wallet.ts:94`, `src/core/wallet.ts:97`, `src/core/wallet.ts:98`; listeners pile up at
`src/core/wallet.ts:58-62` and `src/core/wallet.ts:115`

`composeWallet` forwards `status`, `accounts`, `chain`, `asking`, `result` and `error` from the
relay client to the page **whatever `rec.via` is** (line 94). It also handles the relay's
`session` event by setting `rec.via = 'relay'` (line 97). The relay client stays subscribed to any
pairing still in flight after the visitor picks a browser wallet: `connect(id)` never cancels
`st.pending`.

**Repro.** The visitor clicks "Connect a wallet on a phone" and the QR is shown. They then click
their extension, so `rec.via = 'io.metamask'`. Anyone who has the pairing URI (from a screen
share, a photo of the QR, or the clipboard after "Copy the pairing link") answers the proposal and
sends `wc_sessionSettle`. Line 97 sets `rec.via = 'relay'`. From then on `active()` (line 103)
returns the relay, so:
- `session()` shows the attacker's accounts;
- the page's next `request({method:'eth_sendTransaction', …})` goes to the attacker's "wallet"
  instead of the extension;
- `wake()` returns the attacker's redirect.

The visitor is never asked.

Without an attacker, the forwarding at line 94 alone has this effect: while `via` is a browser
wallet, a relay `wc_sessionEvent {name:'chainChanged',data:137}` emits `chain: 137` to the page.
The page is told one chain while the extension is on another. Relay `accounts` and `disconnect`
events are forwarded the same way (line 98 emits `disconnect` even when `via` is not `relay`).

The browser side has the same problem in reverse. Every `connect(id)` builds a new
`injectedLink` (line 115) with `wired = false`, so it calls `provider.on` again. The provider
has no `off`, so handlers from earlier instances keep running with their own stale `s`. Each one
emits `accounts`/`chain`/`disconnect` and, off-chain, calls `move()` (line 50). The visitor gets
one `wallet_switchEthereumChain` prompt per earlier connect, and the events reach the page even
after it has moved to the relay.

### M2 — `Ask.chain` is silently ignored for a browser wallet
`src/core/wallet.ts:67-69`

The `Wallet` interface hands both paths the same `Ask { method, params, chain }`. The relay path
puts `chain` into `chainId` (`link.ts:319`). The injected path drops it: `request: ({ method,
params })` only checks that `s.chain` is one of the page's chains and then calls
`provider.request({ method, params })`.

**Repro.** `chains: [1, 137]`, the extension is on chain 1, and the page calls
`wallet.request({ method: 'eth_sendTransaction', params: [{ to, value }], chain: 137 })`. The
transaction is sent on mainnet. There is no error and no prompt to switch, so native value meant
for Polygon goes out as ETH.

### M3 — Nothing stops an old authenticated message being replayed after a reload
`src/core/link.ts:220`, `src/core/link.ts:252-270`, `src/core/link.ts:194-196`

The only duplicate check is `seen` (line 220), which lives in memory for one page load. Every
reload, and every `resume()` on `visibilitychange`, calls `irn_batchFetchMessages`. The relay
picks what that returns, and all of it goes through `message()`. Nothing checks:
- that a request id is fresh or increasing;
- that a settle is the first one;
- that an event is newer than the state it would replace.

**Repro.** After a reload, the relay includes in the fetch an earlier, genuine session-topic
`wc_sessionEvent {event:{name:'chainChanged',data:1}}`. Line 268 sets `s.chain = 1`, so requests
with no `chain` now go to chain 1 instead of the 137 the visitor had moved to. Other replays:
- An old `wc_sessionSettle` reapplies the earlier `namespaces`, `peer` and `expiry` (line 253)
  over a later `wc_sessionUpdate`, and re-emits `session`.
- An old `accountsChanged` puts an earlier account list back (line 269).

All of these are authenticated, because they really were sent by the wallet; the relay only
chooses when. The prompt says the relay "chooses what to deliver, when, and how often", which
covers this.

### M4 — No timeouts anywhere: the relay or the wallet can leave promises, or the whole client, hung for good
`src/core/link.ts:167-169`, `src/core/link.ts:172-201`, `src/core/link.ts:299`,
`src/core/link.ts:298`, `src/core/link.ts:318`, `src/core/link.ts:331`

- `rpc()` (167) has no timeout. `online()` (175-199) keeps one `opening` promise and clears it
  only in `finally`. **Repro.** The relay accepts the WebSocket, then neither answers nor closes
  after `irn_batchSubscribe`. `opening` never settles. Every later `connect()`, `request()`
  (through `publish`), `resume()` and `disconnect()` awaits the same promise for good. In
  particular `disconnect()` (331) never reaches `drop()`, so the session cannot be ended from the
  page.
- `request()`'s waiter (318) settles only on an answer, on `drop()`, or on a failed publish.
  **Repro.** The wallet never answers, or the relay holds the answer back. The promise stays
  pending forever, although the request itself carries `expiryTimestamp: now+300`.
- The approval promise (299) is never rejected when the pairing expires after 300 s.
  **Repro.** Nobody scans. `approval` stays pending, and `#pair` in the widgets waits on it
  forever.
- `connect()` sets `st.session = null` and `st.reqs = {}` (298) without rejecting `waits`,
  sending `wc_sessionDelete` or emitting `disconnect`. **Repro.** Start a pairing while a relay
  request is open. That request's promise never settles, because its topic no longer has a key
  and its answer is dropped at line 218.
- A second `connect()` replaces `approval` (299). The first call's `approval` never settles.

---

## Low

### L1 — The relay can drive an endless reconnect loop, or stop reconnects altogether
`src/core/link.ts:184-190`, `src/core/link.ts:180`

When a socket closes after it opened, another `online()` is scheduled `retryMs` (default 1 s)
later. This happens whenever `waits.size || st.pending`. There is no backoff and no cap, and
`st.pending` is cleared on expiry only inside `resume()` (289), so an expired pairing keeps the
loop going for the life of the page.

**Repro.** The relay accepts every connection and closes it once the subscribe is sent. The
client reconnects, signs a new JWT and resubscribes once a second, indefinitely.

The opposite fault: if the relay refuses the socket *before* `onopen` (line 180's `onerror` or
`onclose`), `online()` rejects, the scheduled `.catch(() => {})` swallows it, and nothing
reschedules. Waiters then hang (see M4) until the page calls `resume()`.

A related race: line 185 rejects **all** `calls` when *any* socket closes, including a stale one
closing after a new socket opened. This happens because line 173 opens a new socket whenever
`ws.readyState !== 1`, for example while the old one is CLOSING.

### L2 — The pairing key is put in third-party https URLs and on the clipboard
`src/core/link.ts:113-116`, `src/core/link.ts:312`, `src/widgets/index.ts:123`,
`src/widgets/index.ts:124`

`links()` builds `https://metamask.app.link/wc?uri=<wc:…symKey=…>` and
`https://rnbwapp.com/wc?uri=…`. If the app is not installed, or the OS does not take the
universal link, the browser loads those pages with the symmetric pairing key in the query
string. It then sits in the server logs of a link-routing service (app.link) and of Rainbow's
site, and is readable by any script on those pages.

Whoever holds the key before the visitor's own wallet answers can answer the proposal
(`link.ts:236-247`) and become "the wallet". The copy button puts the same URI on the system
clipboard, where clipboard history, sync and other apps can read it.

**Repro.** On a phone without MetaMask, tap the "MetaMask" link. A GET to
`metamask.app.link/wc?uri=wc%3A<topic>%402%3F…%26symKey%3D<64 hex>` reaches a third party.

Severity is Low only because the recipients are named wallet vendors. With M1, a leaked key is
also how a browser-wallet page gets taken over.

### L3 — `wake()` and the wallet's `url` accept any scheme except five, and `wake` navigates the dapp's own tab
`src/core/link.ts:119`, `src/core/link.ts:125`, `src/core/link.ts:313`,
`src/widgets/index.ts:153`, `src/widgets/index.ts:158`

`safeUrl` is a deny-list: `javascript`, `data`, `vbscript`, `blob` and `file`. It rejects
tab or newline inside the scheme and a leading control character, which is correct as far as it
goes. Everything else passes, including `intent:`, `ms-msdt:`, `search-ms:`, `ms-officecmd:`,
`filesystem:` and any https page.

The "Open the wallet to approve" anchor has no `target`, so it navigates the dapp tab itself.

**Repro.** A `wc_sessionSettle` sends
`controller.metadata.redirect.universal = "https://dapp-lookalike.example/approve"`. While a
request is open, `wake()` returns it and the account widget shows it as the dapp's own "Open the
wallet to approve" button. One tap replaces the dapp with a page the wallet chose. With
`redirect.native = "search-ms:query=…&crumb=location:\\\\attacker\\share"` on Windows desktop,
the same button opens an OS protocol handler.

A wallet's app scheme has to be allowed, so an allow-list cannot be "http(s) only". It could be
"one custom scheme plus https, opened in a new tab".

### L4 — A browser wallet's accounts are not validated, unlike the relay's
`src/core/wallet.ts:52-55`, `src/core/wallet.ts:60`, `src/widgets/index.ts:146`,
`src/widgets/index.ts:155`

For a relay wallet, accounts must match `^0x[0-9a-f]{40}$` (`link.ts:121`, `269`). For a
browser wallet, `eth_requestAccounts` is cast to `string[]` and stored as is. `accountsChanged`
is the same, and does `a.length` on whatever `v` is.

**Repro.**
- A provider answers `eth_requestAccounts` with `[{"x":1}]`. `session().accounts[0]` is an
  object, and the account widget's `a.slice(0, 6)` (index.ts:155) throws inside `paint`. The
  widget never renders again, and because the emitter does not catch (`emitter.ts:11`), the
  throw goes back to whoever emitted.
- A provider answers `["<img src=x onerror=alert(1)>"]`. A page that relied on the relay's
  guarantee that `accounts` are hex addresses gets markup.
- A provider emits `accountsChanged` with `null`. That throws in the provider's own callback.

### L5 — A wallet can answer under a prototype-property id, producing a `result` event for a request never made
`src/core/link.ts:224-231`, `src/core/link.ts:101`

`st.reqs` is a plain `{}` indexed by `m.id`, whose type is never checked.

**Repro.** The wallet sends `{"id":"constructor","jsonrpc":"2.0","result":"0xdeadbeef…"}` on the
session topic. `st.reqs["constructor"]` is `Object`, which is truthy. There is no waiter, so
`emit('result', { id: "constructor", method: [Function Object], result: "0xdeadbeef…",
error: null })` fires. `"__proto__"`, `"toString"`, `"valueOf"` and so on do the same, and the
wallet can send them as often as it likes.

A page that handles `result` with `r.method.startsWith(…)` crashes. A page that records a tx
hash for a "late answer" gets one the wallet invented. The log widget writes it too
(`index.ts:188`).

### L6 — Chains and accounts from the wallet are not tied to the proposal or to each other
`src/core/link.ts:254`, `src/core/link.ts:268`, `src/core/link.ts:269`, `src/core/link.ts:136`

- At settle, `namespaces()` keeps any well-formed CAIP-10 account on **any** chain. If the
  wallet approved none of the page's chains, `s.chain` still becomes `o.chains[0]` (254).
  **Repro.** A settle with only `eip155:56:0xabc…`: the page shows "connected, chain 1, account
  0xabc", `session().chains` is `[56]`, and requests go to `eip155:1`, which the wallet never
  approved.
- `chainChanged` (268) checks only `asked(chain)`, not `chainsOf(s).includes(chain)`, although
  the page's own `switch()` checks both (325). It also accepts `data: [137]`, `true` (becomes 1)
  and `" 0x89 "` through `Number()`.
- `accountsChanged` (269) keeps the text after the last `:` of each entry, so it accepts an
  account on any chain, or a bare address. It then *shadows* `namespaces` until the next
  `wc_sessionUpdate` (278). **Repro.**
  `wc_sessionEvent {event:{name:'accountsChanged',data:['eip155:999:0x…']}}` makes that address
  the session's account.
- `accountsOf` (278) returns accounts from every approved chain, not just `s.chain`.

### L7 — A second (or later) `wc_sessionSettle` is applied at any time; expiry can be removed
`src/core/link.ts:252-255`, `src/core/link.ts:262`, `src/core/link.ts:288`

Nothing records that a session has already settled. Each settle overwrites `peer` (name, `url`,
`redirect`, icons), `namespaces` and `expiry`, clears `st.pending` and emits `session` again.

`expiry()` returns `undefined` for a missing or non-integer value, and `Object.assign` writes
that over the stored expiry. `resume()` (288) checks `st.session.expiry &&`, so the session then
never expires. **Repro.** `wc_sessionSettle {expiry:"never", namespaces:{…}}` gives a session
with no expiry that `resume()` keeps forever.

`wc_sessionExtend` (262) takes any safe integer, so a wallet can extend far beyond the
protocol's 7-day cap or shorten the session to the past. Expiry is never checked during a page's
life, only in `resume()`.

### L8 — The stored record holds every secret in clear and is believed field by field
`src/core/link.ts:149`, `src/core/wallet.ts:90`, `src/adapters/store/local.ts:4`,
`src/adapters/crypto/webcrypto.ts:14-15`

With `createLocalStore()`, the single `localStorage` key `wc44` (shared by every page on the
origin) holds:
- the session's symmetric key;
- the pairing key;
- the X25519 private key in PKCS#8;
- the Ed25519 relay key.

The keys are generated extractable so that they can be written there. Any script that runs on
the origin once (an XSS, a third-party tag, another app on a shared origin) can copy the record.
From then on it can drive the wallet session from anywhere, sending `eth_sendTransaction`
requests that appear as the dapp, until the session expires. With L7, the session may never
expire.

The read back is `Object.assign(st, JSON.parse(…))` with no shape check:
- `{"reqs":null}` makes `asking()` (162) throw, so `request()` throws synchronously at 317
  instead of returning a rejected promise.
- A record from an older version with a settled session but no `chain` sends
  `chainId: "eip155:undefined"` (319).
- `{"__proto__":{…}}` sets the prototype of `st`.
- A non-hex `key` is turned into zero bytes by `unhex` (`bytes.ts:7`, `parseInt('zz',16)`
  → NaN → 0), not rejected.
- A `pending.topic` hundreds of bytes long makes `qr()` throw on every repaint
  (`qr.ts:28` via `index.ts:122`).

### L9 — The connect element pairs by itself on a phone; what that costs a visitor
`src/widgets/index.ts:95`, `src/widgets/index.ts:107-111`, `src/core/link.ts:177`,
`src/core/jwt.ts:9`

On a phone with no browser wallet, the picker coming into view is enough to start a pairing.
With no click, that:
- opens a WebSocket to a third-party relay, sending the visitor's IP, the `projectId` and a
  fixed `ua` that claims `wc-2/js-2.26.1`;
- creates and (with a local store) **persists** an Ed25519 relay key whose did:key is the JWT's
  `iss` on every later visit. That gives the relay operator a stable identifier for the
  browser across visits;
- publishes the dapp's metadata in a proposal;
- leaves `st.pending` set, which keeps L1's reconnect loop running for as long as the page is
  open, even after the pairing expires. That costs data and battery.

It also stores an X25519 private key and a pairing key the visitor never asked for (L8). The
`manual` attribute turns this off, but auto-pairing is the default.

### L10 — Wallet-chosen icon and link hosts are fetched or offered to the visitor
`src/core/link.ts:128`, `src/core/wallet.ts:55`, `src/core/wallet.ts:101`,
`src/widgets/index.ts:117`, `src/widgets/index.ts:152-153`

`safeIcon` accepts any `https:` URL, including for EIP-6963 wallets. Its own comment says
EIP-6963 allows only `data:` URIs there.

**Repro.** A settle with `icons:["https://tracker.example/p.gif?id=…"]` makes the visitor's
browser fetch that URL when the account widget renders, leaking the visitor's IP and the dapp's
origin to a host the wallet chose. An `img` does not run SVG script, so this is a privacy leak,
not XSS. The wallet `url` is shown as the wallet's name in a link (index.ts:153), which makes a
phishing link look like the wallet's homepage.

### L11 — The duplicate check is unbounded and is marked before authentication
`src/core/link.ts:153`, `src/core/link.ts:220`

`seen` grows by one entry for every message on a known topic and is never pruned. The mark is
added *before* `decode`. **Repro.** The relay sends a stream of distinct garbage frames on the
session topic. Each one costs a base64 decode, a Poly1305 pass, an `error` event and a `seen`
entry, without limit.

A frame that shares the last 24 base64 characters of a genuine message the relay is about to
send would suppress that message. But the relay can simply drop it, so this adds nothing beyond
refusal of service.

### L12 — Open-request ids are never pruned from the record
`src/core/link.ts:162`, `src/core/link.ts:317`

`asking()` *filters* `st.reqs` by age but never deletes. Entries for requests the wallet never
answers stay in storage for the life of the session (`connect()` or `drop()` clears them). The
record grows with every unanswered request and is rewritten in full on every `save()`.

### L13 — EIP-6963: the first announcement for an `rdns` wins, and its fields are not type-checked
`src/adapters/wallets/eip6963.ts:15`

**Repro.** A script or extension that announces `{info:{rdns:'io.metamask',name:'MetaMask',
icon:…},provider:evil}` before MetaMask does is listed as "MetaMask", and MetaMask's own
announcement is dropped. `info.name` is not checked to be a string. `textContent` coerces it,
so it is not a markup risk, but `WalletInfo.name` can be any value. There is no cap on the
number of announcements, so each new `rdns` adds a button.

### L14 — Build: what `npm/` and `npx` can pull in from the build machine
`tools/build.ts:39`, `tools/build.ts:43`, `tools/build.ts:56`

- Only `npm/lib` is wiped (line 15). `npm pack ./npm` packs whatever else is in `npm/` on the
  building machine (stray files, a `.npmrc`, an old artifact), subject only to `npm/package.json`'s
  `files` and `.npmignore`, both out of scope and unverifiable here. `npm pack` also runs that
  package.json's `prepack`/`prepare`/`postpack` scripts.
- `npx tsc` (43): if TypeScript is not installed locally, `npx` resolves the **`tsc`** name on
  the registry, which is a different, unrelated package, and in a non-TTY may install and run it.
- What goes into `npm/lib/types` is decided by `tsconfig.lib.json`, which is out of scope. If it
  includes tests or tools, their declarations ship.
- The JS bundles are minified with `legalComments: 'none'` and no `sourcemap`, so no source paths
  or machine paths go into the `.js` files. No `define` or `process.env` reaches them.

---

## Info (checked; recorded so the rollup knows it was covered)

### I1 — Cipher: correct against RFC 8439 for the no-AAD case
`src/core/cipher.ts:5-49`

- **Block function.** The constants, key and nonce words are read little-endian. There are 20
  rounds (10 double rounds, columns then diagonals). The input is added back mod 2³². The
  keystream was checked against RFC §2.4.2.
- **Counter.** Encryption starts at 1, and the Poly1305 key is block 0's first 32 bytes, which
  is correct. The counter is a JS number stored in a `Uint32Array`, so after 2³² blocks
  (256 GiB) it would wrap to 0 and reuse the Poly1305 key block as keystream. That length is
  unreachable here, but there is no check. `lens` (36) writes only the low 32 bits of the
  ciphertext length, which is also unreachable.
- **Poly1305.** `r` is clamped with the RFC mask. Each block adds `2^(8·len)`, which covers both
  a full block and the short last block. Reduction is mod 2¹³⁰−5, and the result is
  `(a+s) mod 2¹²⁸`. The tag input is `ct ‖ pad16(ct) ‖ le64(0) ‖ le64(len)`, which is correct
  with empty AAD.
- **Zero-length message:** the tag covers just the 16-byte lengths block. Verified to match.
- **Block boundaries** at 63/64/65 and 127/128/129: verified to match.
- **Comparison:** OR of XORs over 16 bytes, with no early exit. The tag is checked before
  decryption. BigInt arithmetic is not constant-time, which is a negligible side channel in this
  setting.
- **Lengths.** A key shorter than 32 bytes makes `DataView` throw. A longer key is silently
  truncated (line 6). The nonce is the same: decode's `subarray` cannot produce a short view over
  a longer buffer, so a short nonce throws.
- **Nonce assumption:** never reused under a key. The only caller, `publish` (`link.ts:204`),
  passes `random(12)` each time, and both sides use random nonces under one shared key. 96-bit
  random nonces are fine at this message volume. A page that supplies its own `random` port is
  trusted.

### I2 — Envelope: what is read before authentication
`src/core/envelope.ts:11-13`

Before the tag check, only the base64, the type byte and the offsets are read. JSON is parsed
only after `open()` succeeds. Any type byte other than `1` is treated as type 0 (a type-2
envelope decoded successfully in the test). For type 1, the 32-byte sender key is skipped and
never used. A short envelope makes `atob`, `DataView` or `'short message'` throw, and the caller
catches it (`link.ts:221`).

The decrypted JSON is not checked to be an object. A wallet sending the authenticated literal
`null` makes `m.method` throw, and the error is reported through the `error` event (link.ts:222,
210). The same happens for a relay frame whose `message` is not a string: `text.slice` at 220
throws before the `try`, and the promise's `.catch` handles it.

### I3 — Key agreement and how long keys live
`src/core/link.ts:241-245`, `src/adapters/crypto/webcrypto.ts:24-29`

- The peer key is checked only as 64 lowercase hex characters, with no low-order point check.
  The code relies on WebCrypto's X25519 `deriveBits` rejecting an all-zero result.
- Whoever holds the pairing key can supply the peer key (see L2). This is inherent to the
  protocol.
- HKDF-SHA256 with no salt and no info, and topic = SHA-256(key), match the protocol.
- The X25519 private key lives in `st.pending` until settle or `resume()` expiry.
- The session key lives in `st.session` until delete or expiry (see L7).
- The relay key lives forever and is never rotated (see L9).

### I4 — A proposal error is honoured even after the wallet has answered
`src/core/link.ts:238-239`

`m.error` is checked before the `p.session` guard. A wallet that has already answered can send
an error response with the proposal id. That clears `st.pending` and rejects `approval`, while
`st.session` (not yet settled) stays. A settle afterwards still succeeds and emits `session`
with nobody holding `approval`.

### I5 — The `wallet_` prefix lets any `wallet_*` method through on an unasked chain
`src/core/wallet.ts:68`

The gate meant for `wallet_switchEthereumChain`/`wallet_addEthereumChain` also passes
`wallet_sendCalls` (EIP-5792 batch send) while the extension is on a chain the page did not name.
The page chooses the method and its `chainId`, so this is not an untrusted-party issue. It is
recorded because the gate is broader than the comment says.

### I6 — Widgets build no markup from data; the QR SVG holds only numbers
`src/widgets/index.ts:14-18`, `src/widgets/index.ts:86`, `src/widgets/index.ts:122`,
`src/core/qr.ts:80-85`

- `innerHTML` is used twice: for the constant `COPY` icon and for `qrSvg(uri)`. The SVG text is
  built only from integers derived from the module grid, so no input can put markup into it.
- Input length is bounded by version 13, about 400 bytes. Anything longer throws, so neither
  size nor length can exhaust the page.
- Wallet and provider names, accounts, log lines and errors go in through `textContent`.
- `href` and `src` are set as properties from `safeUrl`/`safeIcon` values or from the page's own
  pairing URI.
- The copy buttons write the pairing URI (L2) and `accounts[0]`. For a browser wallet,
  `accounts[0]` is unvalidated (L4), and its displayed form is only the first 6 and last 4
  characters.

### I7 — Emitter listeners can throw into library control flow
`src/core/emitter.ts:11`

`emit` does not isolate listeners. A page listener, or a widget `paint` (L4), that throws inside
`settle()` rejects `message()`, which is reported as an `error` event. Inside a provider's
`chainChanged` callback, the same throw goes back into the provider's code. None of these was
seen to corrupt state, but every `emit` call site depends on that.
