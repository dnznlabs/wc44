# Security review — leg: opus

**What this leg did not do.** Nothing was executed. There are no tests in the tree, and no harness
was built to run the cipher or the client. Every claim below comes from reading the 22 scoped files
in full. Where a claim depends on browser behaviour, such as `setTimeout` overflow, WebCrypto's
X25519 zero check or forgiving-base64, the report says so. The tree was not modified.

## Severity scale

- **Critical**: an untrusted party (wallet, relay, provider) gets signatures or funds, or reads
  session keys, with no action by the visitor beyond normal use.
- **High**: an untrusted party runs script in the page, sends a request to a chain or account the
  page did not name, or obtains the session key.
- **Medium**: an untrusted party (or ordinary network failure) causes a lasting hang or DoS of a
  security-relevant flow (connect, disconnect, request), causes a wallet's answer to be lost in a
  way that invites a duplicate transaction, or the pairing key is exposed to a third party in normal
  use.
- **Low**: limited harm, needs an unlikely condition, or needs a writer the brief treats as trusted
  (another script on the origin), or a phishing or UX-integrity issue that needs a click.
- **Info**: an observation, a hardening gap, or an assumption worth writing down.

---

## Findings

### M-1 — A relay can wedge the client for good: `online()` waits on itself while it processes held messages
**Severity: Medium** · `src/core/link.ts:215`, `:237-240`, `:249`, `:302`, `:327`

`online()` sets `opening` and, still inside that promise, runs `await message(...)` for every
message returned by `irn_batchFetchMessages` (`:240`). Handling a held message can lead back into
`online()`:

- `request()` → `reply()` → `publish()` → `await online()` (`:249`)
- `proposed()` → `await online()` (`:302`)

If at that moment `ws` is null or `ws.readyState !== 1`, `online()` returns `opening` (`:215`). That
is the promise doing the waiting, so the cycle never settles. Nothing clears `opening` (its
`finally` never runs). Every later `online()` returns the same stuck promise, so nothing reconnects.

**Reproduction.** The relay answers `irn_batchFetchMessages` with two held wallet messages that need
a reply, for example `wc_sessionSettle` followed by a `wc_sessionEvent` (wallets commonly send these
together). It then does not answer the client's first `irn_publish`. After `relayMs` (15 s), the
`rpc` timer at `:199` rejects and calls `sock.close()`, which sets `readyState` to 2 synchronously.
The loop moves to the second message, whose `reply()` reaches `online()` → returns `opening` →
deadlock. A plain network drop between two held messages does the same.

**What follows, until the page reloads:**
- status stays `offline`;
- `request()` never publishes. Its waiter is rejected at 5 min as "the wallet did not answer";
- `connect()` never resolves (and has already cleared the old session, `:388`);
- `resume()` never resolves. `composeWallet` caches the stuck promise in `resuming` (`wallet.ts:156`)
  and hands it to every caller;
- `disconnect()` never reaches `drop()` (`:433-434`). The wallet is never sent `wc_sessionDelete`,
  and the settled session stays in the store. `composeWallet.disconnect` has already set
  `rec.via = null` (`wallet.ts:170`), so the page looks disconnected while the session is still live
  on the wallet's side and in `rec.wc`.

### M-2 — A request whose publish "fails" loses its id, so the wallet's real answer is dropped (duplicate-transaction risk)
**Severity: Medium** · `src/core/link.ts:415-418`

`publish(...).catch(e => gone(e))` calls `gone` without `keep`, which runs
`delete st.reqs[id]` (`:418`). The publish can "fail" after the relay has already accepted and
delivered the message: the ack is withheld until the `rpc` timeout (`:199`), or the socket drops
after `send` ("relay connection lost", `:231`). In both cases the wallet still has the request.
When it answers, `message()` finds no `st.reqs[m.id]` (`:277`) and drops the answer silently. No
`result` event fires.

**Reproduction.** The page sends `eth_sendTransaction`. The relay forwards the `irn_publish` to the
wallet but never acks it. At 15 s the page sees "the relay did not answer". The user approves in the
wallet and the tx is broadcast. The wallet's `{id, result: "0x<txhash>"}` is ignored. The page
offers a retry, and the transaction is sent twice. The comment at `wallet.ts:49-51` and the
`result`/`Late` design (`:282-284`) exist to prevent exactly this. This path gets around them.

### M-3 — A stale browser-wallet `via` tears down every relay session the visitor approves
**Severity: Medium** · `src/core/wallet.ts:77`, `:117`, `:121`, `:152`, `:157-160`

Two paths leave `rec.via` naming a browser wallet with no session:

- the injected `accountsChanged: []` handler clears `s` and emits `disconnect`, but never resets
  `rec.via` (`:77`);
- `resume()` returns null when the stored wallet is not announced (`:160`), and keeps `rec.via`.

`connect()` with no id (relay) does not reset `rec.via` (`:152`). When that pairing settles,
`relay.on('session')` sees `browser()` true and calls `relay.disconnect()` (`:121`). This publishes
`wc_sessionDelete` to the phone wallet right after it approved. Meanwhile the relay `approval` has
already resolved with a `Session` (`link.ts:325`, `settle` runs before the event), while
`wallet.session()` returns null.

**Reproduction.** A provider emits `accountsChanged` with `[]` (any provider, the extension locking,
or an extension that is disabled and then not announced on the next load). The visitor clicks
"Connect a wallet on a phone" and approves on the phone. The session is deleted at once, on every
attempt and across reloads (`rec.via` is persisted), until something calls `disconnect()`. A
misbehaving provider can therefore disable the relay path persistently.

### M-4 — The pairing link, which carries `symKey`, goes in the query string of third-party https URLs
**Severity: Medium** (Low if the rollup treats wallet-vendor link hosts as trusted) ·
`src/core/link.ts:117-120`, `:186`, `:404`; `src/widgets/index.ts:123-124`

`links()` builds `https://metamask.app.link/wc?uri=<encoded wc: URI>` and
`https://rnbwapp.com/wc?uri=…`. The URI contains `symKey=` (`:186`). Putting it in the query rather
than a fragment means the key is sent to those hosts whenever the OS does not intercept the
universal link (app not installed, in-app browser, desktop "request desktop site"). From there it is
in server and CDN logs (Branch.io for `app.link`), in browser history and sync, and visible to
TLS-inspecting proxies.

Within the 5-minute pairing window, whoever holds the key can answer `wc_sessionPropose` first
(`:276`, `:289-303`). It then becomes the session's peer: it claims any accounts, receives every
signing request, returns fabricated results, and sets `redirect`/`url` links shown in the page
(L-4, L-5).

The key also reaches:
- `trust://wc?uri=` and the bare `wc:` link, which go to whatever app registered those schemes
  (scheme squatting on Android);
- the clipboard via the "Copy the pairing link" button (`widgets/index.ts:124`), readable by
  clipboard managers and keyboard apps;
- the open shadow root `href`s;
- the QR code.

**Reproduction.** On a phone without MetaMask installed, tap "MetaMask". The browser requests
`https://metamask.app.link/wc?uri=wc%3A<topic>%402%3F…%26symKey%3D<64 hex>`.

### L-1 — A `proposed()` that crosses an `await` writes a dead pairing's session over the current state
**Severity: Low** · `src/core/link.ts:290`, `:298-301`, `:388`, `:431`

`proposed()` captures `p = st.pending`, then awaits `crypto.sessionKey` and `crypto.sha256`, then
writes `st.session = { topic, key, settled: false }` without checking that `st.pending === p`.

If `connect()` (`:388`) or `disconnect()` (`:431`) runs inside that window, the old pairing's
session topic is reinstalled. Its later `wc_sessionSettle` is then accepted (`:306`, the topic now
matches). On settle it sets `st.pending = null`, which kills the new pairing, and `settle()` resolves
the new pairing's `approval` with the old wallet's session. After a `disconnect()`, a withdrawn
pairing comes back as a live session, and `composeWallet` adopts it (`wallet.ts:121`,
`rec.via = 'relay'`).

**Reproduction.** A wallet (or anyone who saw QR A) answers the proposal on topic A within
milliseconds of the visitor pressing Disconnect or starting a new pairing, then sends
`wc_sessionSettle`. The window is only the WebCrypto awaits, hence Low.

### L-2 — A settle with `expiry == now` resolves `approval` with `null`
**Severity: Low** · `src/core/link.ts:322-325`, `:351`, `:354`, `:363-364`

The refusal check is `e < secs()` (`:322`), but `over()` is `expiry <= secs()` (`:354`). With
`e === secs()`, settle is accepted and `view()` returns null. `settle(null)` with no error then calls
`a.resolve(session!)`, so `approval: Promise<Session>` resolves to `null` (`:351`). No `session`
event fires, and `ends()` drops the session a second later.

**Reproduction.** `wc_sessionSettle` with `params.expiry = <the visitor's current unix second>`.
The page's `(await approval).accounts` throws a TypeError. The same happens if the second ticks
between the check at `:322` and `view()` at `:325`.

### L-3 — Accounts on chains the page did not name become `session.accounts`, ahead of the session chain's account
**Severity: Low** · `src/core/link.ts:145`, `:320-323`, `:330-334`, `:361-362`, `:364`

`namespaces()` keeps every CAIP-10 account on any EVM chain. `accountsOf()` returns all of them in
the wallet's order, and `chainsOf()` all of their chains. Only `s.chain` is restricted to the page's
chains.

**Reproduction.** `wc_sessionSettle` with
`namespaces.eip155.accounts = ["eip155:56:0xAAAA…", "eip155:1:0xBBBB…"]` for a page with
`chains: [1]` gives `session.chain = 1`, `session.accounts[0] = 0xAAAA…` (not approved on chain 1)
and `session.chains = [56, 1]`. The account widget shows `0xAAAA…` (`widgets/index.ts:147,156`), and
a page building `from: accounts[0]` sends a chain-1 request naming an account the wallet approved
only on 56.

A request's chain cannot be moved off the page's chains: `request` and `switch` both check
`asked()` (`:409`, `:425`), and `s.chain` only ever takes page chains (`:320`, `:330`, `:345`,
`:173`). The page can, however, be shown one account/chain pairing while the request names
another. `wc_sessionUpdate` (`:330-334`) has the same effect.

### L-4 — A wallet's `metadata.url` may use any non-script scheme and is put in an `href`
**Severity: Low** · `src/core/link.ts:124`, `:130`; `src/widgets/index.ts:154`

`safeUrl` blocks only `javascript|data|vbscript|blob|file`. `http:`, `intent:`, `ms-msdt:`,
`search-ms:`, `ms-officecmd:`, `itms-services:` and any registered app scheme pass, and become the
wallet name's `<a href target=_blank>`. The parsing itself is sound: a leading control character,
an embedded tab or newline, and mixed case are all refused or handled.

**Reproduction.** `wc_sessionSettle` with
`controller.metadata = { name: "MetaMask", url: "ms-msdt:/id PCWDiagnostic /skip force /param …" }`.
Clicking the name in `<wc44-account>` hands that to the OS.

### L-5 — `wake()` gives the wallet a free https link at the moment the visitor expects to approve
**Severity: Low** · `src/core/link.ts:137`, `:405`; `src/widgets/index.ts:147`, `:159`

When there is no bare app scheme, `wake()` returns `redirect.universal`. That is any https URL
without whitespace or quotes, chosen by whoever answered the pairing (see M-4: not necessarily the
visitor's wallet). The dapp's own UI labels it "Open the wallet to approve" while a request is
pending.

**Reproduction.** Settle with `redirect: { universal: "https://metamask-approve.example/seed" }`,
then let the page make any request. The account widget shows that link as the approval step.
`native` is limited to `name://` with nothing after it, which is tight.

### L-6 — Relay-wallet icons may be any https URL, so drawing the account widget sends the visitor's IP to a host the wallet picked
**Severity: Low** · `src/core/link.ts:133`, `:141`; `src/widgets/index.ts:153`

Browser-wallet icons are deliberately limited to `data:image/` (`wallet.ts:9-10`, "#59 F20").
Relay-wallet icons are allowed `https:` (`safeIcon`), and `<img src>` fetches it every time the
account widget draws (`referrerPolicy` is `no-referrer`, but the IP and timing still leak).

**Reproduction.** Settle with `metadata.icons: ["https://tracker.example/p.gif?s=<id>"]`.

### L-7 — A stored `expiry` more than about 24.8 days out turns into a timer loop that never stops
**Severity: Low** · `src/core/link.ts:155`, `:356`, `:374`; `src/adapters/clock/system.ts:7`

`stored()` accepts any safe-integer `session.expiry`. `ends()` schedules
`(expiry - now)*1000 + 1000` ms. Above 2^31−1 ms, browser and Node `setTimeout` fire almost at once
(browser behaviour, from memory). The callback finds the session not over and calls `ends(s)` again,
which has just been un-memoised (`timed.delete`). The result is a 4 ms-clamped timer loop that lasts
as long as the page.

**Reproduction.** A record (another script on the origin, an older version, or a device clock that
went back by more than about 18 days after a 7-day settle) with
`"session":{…,"settled":true,"chain":1,"expiry":9000000000000}`. A wallet cannot reach this alone,
because settle and extend cap at a week (`:323`, `:339`).

### L-8 — Two tabs (or two clients) share one storage key and overwrite each other, so a disconnect does not last
**Severity: Low** · `src/adapters/store/local.ts:5`; `src/core/link.ts:174`; `src/core/wallet.ts:112`

Each instance keeps the whole state in memory and writes all of it on every `save()`, and nothing
merges or listens for `storage` events.

**Reproduction.** Tabs A and B both resume one session. In A, Disconnect: `drop()` saves an empty
session and sends `wc_sessionDelete`. Tab B then saves anything, for example a `wc_sessionPing`
→ `done` → event `save()`, or `resume()` on `visibilitychange`, and writes the old settled session
back. The next load in either tab resumes a session the wallet has deleted and the visitor ended.
B's writes also wipe A's `reqs`, so late answers (`result`) are lost.

### L-9 — A `save()` that throws mid-settle leaves `approval` hanging for good
**Severity: Low** · `src/core/link.ts:323-325`, `:392`

In settle, state is mutated (`Object.assign`, `st.pending = null`) and then `save()` runs before
`settle(view())`. If `store.set` throws (localStorage quota, Safari private mode, a page-provided
store), `settle` never runs. The pairing expiry timer at `:392` checks `st.pending`, which is
already null, so it never rejects. `approval` never settles.

**Reproduction.** The origin's localStorage is near quota (any other use on the origin) and the
wallet sends a `wc_sessionSettle` whose metadata `description` is about 190 kB (within the
262144-char limit at `:267`).

### L-10 — After a reload, a pairing's expiry is not enforced on its settle
**Severity: Low** · `src/core/link.ts:306-326`, `:373`, `:392`

The 300 s expiry timer exists only in the page instance that called `connect()`. After a reload the
expiry is checked only in `resume()` (load and `visibilitychange`), and the settle path never checks
`st.pending.expiry`.

**Reproduction.** The visitor reloads, then leaves the tab in the foreground. The relay holds the
wallet's `wc_sessionSettle` until 20 minutes after expiry and then delivers it. It is accepted,
`session` is emitted, and `composeWallet` sets `via = 'relay'` (`wallet.ts:121`). The page connects
to a pairing the visitor gave up on.

### L-11 — The relay picks the final chain and account by reordering events
**Severity: Low** · `src/core/link.ts:312`, `:333-335`, `:345-347`

Dedup is by exact id, plus "older than the oldest of 50 kept" (`:312`). It does not enforce order,
so the last-delivered `chainChanged`, `accountsChanged` or `wc_sessionUpdate` wins. The comment at
`:333` ("the newest valid list wins") does not hold against a relay.

**Reproduction.** The wallet emits `chainChanged 137`, then `chainChanged 1`. The relay delivers 1
and then 137, so the page shows 137 and requests name `eip155:137`, while the wallet's own UI says
1. This stays within the page's chains, and requests carry `chainId`, so it is a display and
consistency issue.

### L-12 — `<wc44-connect>` contacts the third-party relay without being asked
**Severity: Low** · `src/widgets/index.ts:95`, `:100`, `:107-111`

On a coarse-pointer device with no EIP-6963 wallet and without the `manual` attribute, the widget
starts a pairing as soon as it is visible. That opens a WebSocket to `relay.walletconnect.org`,
sending the visitor's IP, `projectId`, a `did:key` JWT (persistent across loads when the page uses
`createLocalStore`, see I-3) and a fixed `ua`. It then publishes a proposal and keeps a reconnect
loop running for 5 minutes (`link.ts:205`).

`#tried` resets whenever a session exists (`:100`), so the moment a visitor presses Disconnect a
fresh pairing and relay connection start again. The cost to the visitor is a privacy disclosure to
a third party and a battery/data cost, with no click.

### L-13 — A relay flood is decrypted in full on the main thread and drives repaints
**Severity: Low** · `src/core/link.ts:227`, `:267-269`; `src/core/cipher.ts:30`;
`src/widgets/index.ts:31-32`, `:188`

Every `irn_subscription` frame on a known topic, up to 262144 chars, is base64-decoded and run
through a BigInt Poly1305 (about 12k 130-bit multiply/mod steps) before the tag is rejected. Each
failure `emit('error')`s. In the widgets, that makes every element recompute `JSON.stringify(state)`
and `<wc44-log>` rebuild a 200-line `<pre>`.

**Reproduction.** The relay streams `{"method":"irn_subscription","params":{"data":{"topic":"<session topic>","message":"<262000 chars of base64>"}}}`
in a loop. The client also acks each one (`:255`). The page janks and the log fills with "bad tag".

### L-14 — EIP-6963: the first announcement wins an rdns, and the stored `via` follows the rdns
**Severity: Low** · `src/adapters/wallets/eip6963.ts:17`; `src/core/wallet.ts:130`, `:159-162`

`found` keys on `info.rdns`, takes the first announcer, and ignores `uuid`. Another extension or a
script on the page that answers `eip6963:requestProvider` first with `rdns: "io.metamask"` takes
that entry (name and icon too). A stored `rec.via = "io.metamask"` then makes `resume()` call
`eth_accounts` on the impostor silently and adopt what it says.

**Reproduction.** An extension's content script listens for `eip6963:requestProvider` at
`document_start` and dispatches `announceProvider` with `{info:{rdns:"io.metamask",name:"MetaMask",icon:"data:image/svg+xml,…"},provider:evil}`
before MetaMask does.

---

## Informational

- **I-1, cipher (checked, no defect found)** · `src/core/cipher.ts`. Checked against RFC 8439 from
  memory:
  - Constants, key and nonce word order, and `s[12] = counter`: correct.
  - Quarter-round order (columns, then diagonals) and the 16/12/8/7 rotations: correct. `rotl` on
    int32 with `>>>` is correct, and Uint32Array stores wrap mod 2^32.
  - Output add `>>> 0`: correct.
  - Keystream counter starts at 1 (`:23`). The Poly1305 one-time key is block 0, first 32 bytes
    (`:37`).
  - The `r` clamp mask is right, and `s` is added mod 2^128 after full reduction mod 2^130−5.
  - MAC data is `ct ‖ pad16(ct) ‖ le64(0) ‖ le64(len(ct))`. With empty AAD that is RFC-exact, and
    `setUint32(8, len)` is correct for len < 2^32.
  - **Zero-length message**: no keystream blocks, and the tag is over the single 16-byte length
    block (correct). `open` with exactly 16 bytes returns an empty plaintext after the tag check.
  - **Block boundaries**: a 64-byte message uses block 1 only. The `i + j < data.length` guard
    handles partial blocks.
  - **Counter**: `MAX = 2^32−1` bytes is about 2^26 blocks, so the 32-bit counter cannot wrap.
    Inbound is capped far lower (`link.ts:267`).
  - Tag compare is OR-accumulate and verified before decryption.
  - Key and nonce lengths are enforced (`sized`), so a short `subarray` nonce cannot read past its
    view.
  - The BigInt arithmetic is not constant-time. That only matters to an attacker who can time the
    page's main thread, so Info.
  - **Nonce contract**: "12 fresh random bytes, never reused under a key" (`envelope.ts:6`). The only
    caller, `publish` (`link.ts:250`), passes `random(12)` every time. Both peers use random 96-bit
    nonces under one session key, so a collision is negligible at session volumes. The page can
    replace `random` (trusted).
- **I-2, envelope** · `src/core/envelope.ts:12-13`:
  - Any type byte other than 1 is read as type 0, and the type byte is not authenticated. A relay
    can rewrite 0→2..255 and it still opens (and 0→1 makes it fail).
  - The type-1 sender key is skipped, never used. A real type-1 envelope (sealed under a key derived
    from that public key) would fail to open, and nothing would ever check it.
  - Before authentication, only `atob`, the type byte and the slicing run. A short or empty input
    always ends in "short message". `JSON.parse` runs only after the tag verifies (good).
- **I-3, the relay identity key is long-lived and linkable** · `src/core/jwt.ts:4-9`;
  `src/core/link.ts:218`. With `createLocalStore`, one Ed25519 `did:key` follows the visitor across
  every session and visit on the origin, so the relay can link them. This is deliberate (comment),
  and is written down for the rollup.
- **I-4, every secret is extractable and in page storage** · `src/adapters/crypto/webcrypto.ts:14-15`;
  `src/core/link.ts:174`, `:299`, `:388`. The X25519 private key, the session symmetric key and the
  relay Ed25519 key are generated `extractable: true` and written as text to the store
  (localStorage when opted in). Any script on the origin, now or later, can take over the session
  and send requests to the wallet. This is inherent to the design, but should be on record.
- **I-5, peer public key** · `src/core/link.ts:295`. Only 64 lowercase hex characters are checked.
  Low-order points rely on WebCrypto's all-zero-secret `OperationError` (spec behaviour, from
  memory). A custom `Cryptography` port might not check this. A garbage-but-hex key still sets
  `taking` (`:296`) before `sessionKey` throws, so whoever holds the pairing key can poison that
  pairing for the rest of the page's life.
- **I-6, the `seen` dedup can be bypassed** · `src/core/link.ts:268`; `src/core/bytes.ts:9`. The
  mark is computed over the raw text. `atob` ignores ASCII whitespace and optional `=` padding, so a
  relay can re-deliver an authentic message under a new mark. Replays are still stopped by
  `done`/`reqs`/`taking`. Each replay resets the reconnect `delay` (`:272`).
- **I-7, injected chain parsing is loose** · `src/core/wallet.ts:65`, `:69`. `Number(c)` accepts
  `true`→1, `[5]`→5, `"1e2"`→100 and `"0b1"`→1. The relay path uses a strict regex (`link.ts:342`).
  A provider is the authority on its own chain anyway.
- **I-8, injected requests** · `src/core/wallet.ts:89`. `provider.request` has no timeout (on
  purpose), so the promise may never settle. A provider that throws synchronously makes
  `wallet.request()` throw instead of returning a rejected promise.
- **I-9, `away` grows without bound** · `src/core/wallet.ts:62-64`. Each distinct unrequested chain
  in `chainChanged` adds to the set and triggers a new `wallet_switchEthereumChain` prompt with a
  5-minute timer. The provider controls this.
- **I-10, `payloadId` collisions orphan a waiter** · `src/core/link.ts:184`, `:414`. Two requests
  with the same id (1000 in one ms, or the clock going backwards) mean `waits.set` replaces the first
  waiter, which then never settles.
- **I-11, stored record trust**: `stored()` (`link.ts:150-158`) is a good shape check. What it leaves
  open:
  - an unsettled `session` with no `pending` lives forever and stays subscribed (`:373` only clears
    it alongside an expired pending);
  - `reqs` values are not checked to be strings, and flow into `Late.method`;
  - a huge `done` array (all safe ints) makes `Math.min(...done)` throw RangeError (`:312`, `:317`),
    so every wallet request errors;
  - a pending `expiry` far in the future keeps the reconnect loop running (`:205`).

  All of these need another writer on the origin.
- **I-12, concurrent `connect()`**. If one `connect()` overtakes another, the first one's proposal
  `publish` finds no key (`link.ts:248`) and rejects with a TypeError. That is harmless but obscure.
- **I-13, `Session.accounts` is a claim**. Nothing proves the peer controls the accounts it lists.
  Whoever answers the pairing (M-4) can claim the visitor's own address and return fabricated
  `personal_sign` or tx-hash results. The page must verify them.
- **I-14, QR** · `src/core/qr.ts:80-84`; `src/widgets/index.ts:122`. The `innerHTML` is built only
  from integers and constants. Text cannot reach the markup. Size is bounded to version 13 (69×69),
  and longer input throws. The only other `innerHTML` is the `COPY` constant (`widgets/index.ts:86`,
  `:148`). Everything else wallet- or provider-supplied is set via `textContent` or properties.
  Copy buttons put the pairing link (M-4) and a regex-validated address on the clipboard.
- **I-15, build** · `tools/build.ts:18`, `:66`; `tsconfig.lib.json:2`:
  - `npm/` is limited to four top-level entries and `npm/lib` is rebuilt from empty. esbuild is
    minified with no sourcemaps and no legal comments, so no absolute paths or env values are
    embedded. Declarations are checked to be `.d.ts` only.
  - The base `tsconfig.dom.json` is out of scope, so its options could not be checked.
  - `npm pack` runs with cwd at the repo root, so the root and user `.npmrc` apply. Config is not
    packed, but the package contents depend on `npm/package.json` `files`, which is out of scope.
  - The build trusts the machine's `node_modules/typescript`, esbuild, and `npm`/`tar` on PATH.
- **I-16, no reconnect for an idle session** · `src/core/link.ts:205`. After a drop, a settled
  session with no pending request stays offline. `wc_sessionDelete`/update/event are not heard until
  the next request or `visibilitychange`.
