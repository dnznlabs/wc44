# Full report — leg "opus"

## What was and was not run

All 22 scoped files were read in full. The core was also executed in Node 24.22.2. The scripts were
piped on stdin, so nothing was written to the tree. They used the library's real cipher, envelope
and WebCrypto adapter, with a fake relay, clock, store and provider.

- **[ran]** means the effect was observed that way.
- **[read]** means it follows from the source and was not executed.

Not run:

- **The custom elements.** There was no DOM, so every widget claim is [read].
- **`tools/build.ts`.** It writes into the tree, and `package.json`, `tsconfig.dom.json` and
  `npm/` are not in it.
- **A real relay, wallet or browser.** Statements about how a real relay or website behaves are
  marked as assumptions.

## Severity scale

| Level | Meaning |
|---|---|
| High | An untrusted party gets a signature or funds, or a session key, or runs code in the page, with no unusual condition |
| Medium | A request reaches a chain the page excluded, the wrong wallet is connected, or the client is wedged, under a realistic condition or by one hostile party |
| Low | Bounded wrong state, misleading UI, a privacy leak or resource use; or it needs an unusual condition |
| Info | Hardening, or a contract worth writing down |

No High was found.

| # | Severity | Location | Finding |
|---|---|---|---|
| F1 | Medium | `src/core/wallet.ts:102-105` | The browser-wallet chain guard trusts a cached chain |
| F2 | Medium | `src/core/link.ts:284`, `:363` | A relay can keep `resume()` from ever settling |
| F3 | Medium | `src/core/link.ts:120-121`, `:523` | The pairing key goes to third-party web hosts in a query string |
| F4 | Low | `src/core/link.ts:411`, `:552` | A withheld `chainChanged` undoes the page's later `switch()` |
| F5 | Low | `src/core/link.ts:309` | The duplicate filter keys on base64 text, which the relay can vary |
| F6 | Low | `src/core/link.ts:368`, `:393` | A refused update is answered `true` when delivered again |
| F7 | Low | `src/core/link.ts:192`, `:184` | A second tab brings back a disconnected session |
| F8 | Low | `src/core/link.ts:541` | A request that was sent but not acknowledged looks like one never sent |
| F9 | Low | `src/core/link.ts:260`, `:272` | Held messages past 2 MiB cause an endless reconnect loop |
| F10 | Low | `src/core/link.ts:138-145` | No cap on the size or count of wallet-supplied fields |
| F11 | Low | `src/core/link.ts:131`, `src/widgets/index.ts:161` | A wallet-chosen icon URL is fetched by the visitor's browser |
| F12 | Low | `src/core/link.ts:134`, `:137`, `:524` | `wake()` and the wallet's name link lead where the peer chooses |
| F13 | Low | `src/core/link.ts:185-186`, `:501` | A pairing restored after a reload has no expiry timer |
| F14 | Low | `src/core/link.ts:162`, `:249` | A stored relay key pair whose halves do not match is never replaced |
| F15 | Low | `src/adapters/wallets/eip6963.ts:17` | The first announcer of an `rdns` hides the real wallet |
| F16 | Low | `src/core/wallet.ts:184` | A relay `connect()` that cannot start still ends the browser session |
| F17 | Low | `src/widgets/index.ts:104`, `:112-117` | The picker can auto-pair right after the visitor disconnected |
| F18 | Low | `src/core/link.ts:304-314`, `src/widgets/index.ts:180-185` | One relay frame yields about 20,000 `error` events in one task |
| F19 | Low | `src/core/link.ts:415` | Withdrawn or reordered account changes leave an old account shown |
| F20 | Low | `src/core/wallet.ts:82` | An account change sent with the connect answer is discarded |
| F21 | Low | `src/core/link.ts:103-105`, `:192` | Session and private keys are stored in clear |
| I1–I11 | Info | see below | |

---

## Medium

### F1 — The browser-wallet chain guard trusts a cached chain

**`src/core/wallet.ts:102-105`**; also `:194` and `:74`. **[ran]**

`request({chain})` compares `chain` with `s.chain`. That value changes only at `open()`, on a
`chainChanged` event, or after the library's own `switch()`. `Provider.on` is optional
(`ports.ts:55`), and the comment at `:106` expects wallets that send no `chainChanged`. For those
wallets nothing asks `eth_chainId` again before a send. `resume()` does not help: `:194` returns
the cached `l.session()`.

The page can therefore show chain 1, name chain 1 in the request, pass the guard, and have the
transaction signed on another chain. That includes a chain the page never listed, which is the case
the comment at `:100-101` says is prevented. A page that calls
`request({method:'wallet_switchEthereumChain'})` directly reaches the same state with such a wallet.

**Reproduction:** a provider with no `on` answers `eth_chainId` with `0x1` at connect and `0x89`
afterwards. `resume()` returned chain `1`, and
`request({method:'eth_sendTransaction', chain:1})` was forwarded with the wallet on `0x89`.

A provider that lies about its chain cannot be caught by any check. This finding is about an honest
one that sends no event.

### F2 — A relay can keep `resume()` from ever settling

**`src/core/link.ts:284`** (held messages are awaited one at a time), **`:363`** (an already-handled
request is answered again, and the answer is awaited), **`:224`**; shared at
**`src/core/wallet.ts:188`**. **[ran]**

`online()` resolves only after every held message has been processed in turn. A repeated request
waits for `reply()`, a publish that the relay may leave unacknowledged for `relayMs` (15 s). The
timeout closes the socket, the next reply opens a new one, and that opening fetches another batch.
The relay needs one genuine old message. Text variants of it pass the duplicate filter (F5).

`composeWallet` shares a single `resuming` promise, so every later `resume()` joins the stuck one.
A page that awaits `resume()` at load never continues. `#auto` (`widgets/index.ts:116`) waits on the
same promise.

**Reproduction:** after a reload, `irn_batchFetchMessages` returns 3,000 whitespace variants of one
old `wc_sessionPing`, and `irn_publish` is never acknowledged. After 60 simulated minutes `resume()`
had not settled and about 240 sockets had been opened. With 40 variants that differed only in
trailing spaces it took 195 s. `session()` was correct throughout.

This goes beyond ordinary refusal of service, because the promise has no deadline and the session is
already known locally.

### F3 — The pairing key goes to third-party web hosts in a query string

**`src/core/link.ts:120-121`, `:523`**; drawn at **`src/widgets/index.ts:129`**.
**[ran]** for the URLs, **[read]** for the consequence.

`links()` puts the whole `wc:` URI, `symKey` included, in the query of
`https://metamask.app.link/wc?uri=` and `https://rnbwapp.com/wc?uri=`. When the app does not claim
the link (not installed, an in-app browser, a long-press "open in new tab"), the browser makes an
ordinary HTTPS request. The key then reaches that host, its logs, any redirect, and browser history.

Any holder of the link can answer the proposal, and the first answer stands (`:338`). That holder
becomes the connected wallet. The page then shows their account, which matters wherever a dapp uses
the connected account as a recipient, and they control `wake()` (F12). They do not gain the
visitor's keys. The window is the five minutes of the pairing.

**Reproduction:** `links(uri)[0].href` is
`https://metamask.app.link/wc?uri=wc%3A<topic>%402%3F…symKey%3D<key>`. Open it on a phone without
MetaMask.

These are the ecosystem's usual links, so this may be an accepted risk. The `trust://` and `wc:`
forms do not have the problem. The anchors also set no `rel="noreferrer"`.

---

## Low

### F4 — A withheld `chainChanged` undoes the page's later `switch()`

**`src/core/link.ts:411`, `:552-553`**. **[ran]**

`switch()` protects itself with `last.chain = max(last.chain, ...done)`, the newest id already
heard. A `chainChanged` the wallet sent before the switch, but which the relay held back, has a
higher id and is applied afterwards. The relay so picks the moment the default chain moves between
two chains that the page listed and the wallet approved. A request that omits `chain` follows it
(`:532`).

**Reproduction:** the wallet emits `chainChanged:1` at t=0 and the relay holds it. The page calls
`switch(137)` at t=60 s. The relay delivers at t=120 s. `session().chain` went from 137 to 1, and
the next `eth_sendTransaction` carried `eip155:1`.

Limits: a `chain` event fires, the chain is never one the page did not list, and naming `chain` in
the request avoids it. Ids carry the sender's time, so an event older than the switch is
recognisable, give or take clock skew.

### F5 — The duplicate filter keys on base64 text, which the relay can vary

**`src/core/link.ts:309`, `:313`**; **`src/core/bytes.ts:9`**. **[ran]**

`seen` keys on the last 24 characters of the text. `atob` ignores ASCII whitespace, so a relay can
add spaces or tabs to a genuine envelope and get a new mark for identical sealed bytes. `bad` uses
the whole text and has the same weakness.

The persisted `done` list still stops a settled session's requests from being acted on twice, so
this is not a replay of effects. What remains:

- Each variant is decrypted again and draws a signed, published reply.
- It resets the reconnect backoff (`delay = 0`, `:317`).
- It enables F2 and lets the relay trigger F6 alone.

**Reproduction:** one old ping replayed with 1 to 200 trailing spaces produced 24 published replies.
Past 24 spaces the mark is the same; mixing spaces and tabs removes that limit.

### F6 — A refused update is answered `true` when delivered again

**`src/core/link.ts:368`, `:393`, `:363`**. **[ran]**

A `wc_sessionUpdate` naming no usable account or chain is deliberately "ignored, unanswered"
(`:390-393`). Its id was already added to `done` at `:368`. A second delivery, either a wallet's
retry or a relay variant (F5), takes the early return at `:363` and is answered `result: true`. The
wallet then believes the page accepted an update it did not apply, and the two sides disagree about
the session's accounts.

**Reproduction:** `wc_sessionUpdate` with `accounts: []` drew no reply. The same envelope plus one
space drew `{id, result: true}`, with the session unchanged.

### F7 — A second tab brings back a disconnected session

**`src/core/link.ts:184`, `:192`**; **`src/adapters/store/local.ts:5`**. **[ran]**

The record is read once, at construction, and every `save()` writes the whole in-memory state.
Nothing compares versions or listens for `storage` events. With `createLocalStore`, any save by
another tab overwrites what this tab wrote. Even the five-minute timer of a request already answered
saves (`:543-545`).

- **Disconnect is undone.** The session and its key return to storage after the visitor ended it.
- **A pending request is lost.** A tab with an older `reqs` erases another tab's id, so the late
  answer after a reload is dropped. For `eth_sendTransaction`, the page never learns the hash.

**Reproduction:** tabs A and B share a store. A calls `disconnect()` and the stored session is
`null`. B calls `request()` and the stored session is back. A reloads, and `resume()` returned the
session.

The comment at `:202` shows two tabs on one record is an expected setup. The tabs share a relay
identity, and by the comment in `jwt.ts:4-6` the relay does not hand a client its own messages, so
B would not hear A's delete.

### F8 — A request that was sent but not acknowledged looks like one never sent

**`src/core/link.ts:541-543`, `:224`**. **[ran]**

If the relay delivers an `irn_publish` but withholds its acknowledgement, the promise rejects after
15 s with `the relay did not answer`, while the wallet is showing the prompt. The code knows the
difference (`sent`) and keeps the id for a late `result`. The error carries no code or flag to tell
the page. A page that offers "try again" can have the visitor approve the same transaction twice.

**Reproduction:** the relay forwards `wc_sessionRequest` and does not acknowledge it. The wallet
received it; the page got an `Error` with no own enumerable properties.

### F9 — Held messages past 2 MiB cause an endless reconnect loop

**`src/core/link.ts:260`, `:272`**. **[ran]**

A frame over 2,097,152 characters is dropped without failing the call it answers. When that frame is
the `irn_batchFetchMessages` response, the call times out, the socket is closed, and the next
opening asks for the same batch. While those messages stay held, the client never finishes opening.

**Reproduction:** two held messages of 1.1 MB each. 16 sockets opened in 10 simulated minutes and
none completed an opening.

A wallet can cause this with a few large messages if the relay accepts and batches them (an
assumption about relay limits). Separately, only `messages` is read from the fetch result. As I know
the protocol it also carries `hasMore`, which is ignored, so a longer backlog is not asked for.

### F10 — No cap on the size or count of wallet-supplied fields

**`src/core/link.ts:138-145`, `:174`, `:383`, `:399`**. **[ran]** for sizes.

`name`, `description`, `url`, the number and length of `icons`, and the number of accounts
(duplicates included) are bounded only by the 2 MiB frame. All of them are written to the store,
JSON inside JSON, which doubles escaping. They are also copied on every `session()` and drawn.

**Reproduction:** a settle whose `name` is 700,000 `"` characters, then an update with 29,000 copies
of one account, gave a stored record of 4,424,613 characters.

A typical `localStorage` quota is about 5 million characters per origin. A wallet can therefore fill
the dapp's own storage, making the dapp's other writes fail. When the library's own write fails, the
previous record stays and is what the next load reads.

### F11 — A wallet-chosen icon URL is fetched by the visitor's browser

**`src/core/link.ts:131`, `:141`**; drawn at **`src/widgets/index.ts:161`**.
**[ran]** for the value, **[read]** for the fetch.

A relay wallet's `icons[0]` may be any `https` URL, and the account element loads it as soon as a
session exists and on every later load. The peer's chosen host learns the visitor's IP address, user
agent and visit times. It can also be a local-network address. `no-referrer` hides only the page.
This contradicts `link.ts:2-3`, "a page that uses it contacts the relay host only". Browser wallets
are already limited to inline icons (`wallet.ts:10`).

**Reproduction:** a settle with `icons: ["https://192.168.1.1/cgi?x"]` is kept, and becomes
`img.src`.

### F12 — `wake()` and the wallet's name link lead where the peer chooses

**`src/core/link.ts:134`, `:137`, `:524`**; drawn at **`src/widgets/index.ts:162`, `:167`**.
**[ran]** for the values, **[read]** for the drawing.

Script-bearing schemes are refused. Any other bare scheme and any `https` URL pass. The dapp's own
UI then shows "Open the wallet to approve", at the moment the visitor expects an approval, leading
to a page the peer controls. The wallet's `name` is the visible text of a link to the peer's `url`,
so the two can disagree. `name` may also hold bidirectional control characters.

**Reproduction:** metadata `{name:"MetaMask", url:"https://evil.example/login",
redirect:{native:"tel://"}}` gave `wake()` = `tel://`. Without `native`, it is the `universal` link
`https://evil.example/approve`.

This matters most together with F3, where the peer is not the visitor's own wallet.

### F13 — A pairing restored after a reload has no expiry timer

**`src/core/link.ts:185-186`, `:501`**. **[ran]**

The 300 s timer is set only in `connect()`. After a reload, `resume()` reopens the socket for the
pending pairing but sets no timer. At expiry nothing is emitted, the socket stays open, and the
record keeps the pairing's X25519 private key and symmetric key until something calls `resume()`
again. The picker repaints only on events, so it can keep showing an expired QR code, although
`pairing()` already returns `null`.

**Reproduction:** `connect()`, reload, `resume()`, then advance 400 s. `pairing()` was `null`, no
event had fired, `pending.priv` was still stored, and the socket was open.

### F14 — A stored relay key pair whose halves do not match is never replaced

**`src/core/link.ts:162`, `:248-249`**. **[ran]**

A stored key is replaced only when signing throws. If `rk.pub` is well-formed but belongs to another
key, signing succeeds and every sign-in token is invalid. A relay that verifies tokens would refuse
every connection, across reloads, until storage is cleared. A corrupt write or another script on the
origin can cause this.

**Reproduction:** a stored record `{rk:{pub:<key A>, priv:<key B>}, reqs:{}}`. The token on the
socket URL failed Ed25519 verification against its own `iss`, and the pair was kept.

### F15 — The first announcer of an `rdns` hides the real wallet

**`src/adapters/wallets/eip6963.ts:17`**; resume at **`src/core/wallet.ts:193-194`**. **[ran]**

Announcements are deduplicated by `rdns`, which the announcer chooses. Whoever announces
`io.metamask` first is the only one listed, under any name and icon; the genuine wallet is dropped
silently. Twenty made-up announcements likewise shut out every later wallet. The stored record names
the same string, so on the next load an impostor is resumed with no click, and its accounts become
the session.

**Reproduction:** two `eip6963:announceProvider` events with `rdns: "io.metamask"`, the first named
`MetaMask (fake)`. `list()` returned only the fake.

EIP-6963 cannot authenticate a wallet. The specific defect is that the visitor sees one entry rather
than two, so there is nothing to notice. The `uuid` field is not read.

### F16 — A relay `connect()` that cannot start still ends the browser session

**`src/core/wallet.ts:184`**. **[ran]**

`connect()` with no id clears the record and emits `disconnect` before `relay.connect()` has checked
that the browser supports the relay's cryptography, or reached the relay. The browser-wallet path
does the opposite: only an approval changes the way in (`:175`).

**Reproduction:** connect a browser wallet where `crypto.available()` is `false`, then call
`connect()`. It rejected with `this browser cannot reach a wallet by relay`, and `session()` was
`null`.

### F17 — The picker can auto-pair right after the visitor disconnected

**`src/widgets/index.ts:104`, `:112-117`**. **[read]**

The rule "a page that has had a session pairs again only when asked" is kept by `h.tried`, which
only `Wc44Connect.state()` sets. A page that mounts `<wc44-account>` while connected and
`<wc44-connect>` only once disconnected never runs that line. The new picker finds `tried` unset and
starts a pairing on a phone.

**Reproduction:** on a phone with no browser wallet, render only the account element, disconnect,
then insert `<wc44-connect>` on screen.

**What unasked pairing costs a visitor generally:** scrolling the picker into view opens a WebSocket
to the third-party relay. That discloses the visitor's IP address, the project id, and the relay
public key. With a persistent store, that key is the same on every visit and is not cleared by
disconnecting, so the relay can link visits. `manual` turns this off, and it is opt-in.

### F18 — One relay frame yields about 20,000 `error` events in one task

**`src/core/link.ts:284`, `:304-314`**; **`src/widgets/index.ts:180-185`, `:197`**.
**[ran]** for the core, **[read]** for the log.

Held messages are handled in a microtask loop, and each unreadable one emits `error`. There is no
rate limit and no yield to the browser.

**Reproduction:** one 1.9 MB fetch response holding 20,445 short junk messages for the session topic
gave 20,445 `error` events and a 63 ms block in Node with a trivial listener.

With `<wc44-log>` mounted, every event also rebuilds the joined text of up to 200 lines and replaces
the DOM, inside the same uninterrupted loop. A relay may repeat this with new texts.

### F19 — Withdrawn or reordered account changes leave an old account shown

**`src/core/link.ts:415`**. **[ran]**

- **Withdrawal.** An `accountsChanged` with an empty list is answered `true` and ignored, so the
  page goes on showing an account the wallet withdrew. The browser-wallet path treats the same
  message as the end of the session (`wallet.ts:76`).
- **Order.** An `accountsChanged` for chain B that arrives before its `chainChanged` to B is
  discarded, because the session is not yet on B. When the move arrives, the older namespace account
  is shown. The relay chooses the order.

**Reproduction:** deliver `accountsChanged [0xbb…]` on `eip155:137` with the higher id, then
`chainChanged 137` with the lower. The session ended on chain 137 showing `0xaa…`.

### F20 — An account change sent with the connect answer is discarded

**`src/core/wallet.ts:79-84`**. **[ran]**

`heard = null` runs after the awaited answer. If the provider resolves `eth_requestAccounts` and
emits `accountsChanged` in the same tick, the listener runs first and the reset then erases the
newer value. The session shows one account while the wallet uses another, until the next event.

**Reproduction:** a provider resolves `[0xaa…]` and synchronously emits `accountsChanged([0xbb…])`.
`session().accounts` was `[0xaa…]`.

### F21 — Session and private keys are stored in clear

**`src/core/link.ts:103-105`, `:192`**; **`src/adapters/crypto/webcrypto.ts:14-15`**. **[read]**

With a persistent store, the session key, the pairing's private key and the relay signing key are
plain text under one `localStorage` key. Keys are generated extractable for this purpose. Any script
that runs once on the origin can copy the session key and, with access to the relay, send requests
to the visitor's wallet from elsewhere for up to a week. Surviving a reload requires storing
something, and the default store is memory.

Writing is as powerful as reading. A planted, well-formed, settled record is resumed silently, and
its `accounts` need not appear in its `namespaces` (`:167-169`).

**Reproduction:** `JSON.parse(JSON.parse(localStorage.wc44).wc).session.key`.

---

## Info

- **I1 — Default chain.** `link.ts:532`. A request without `chain` takes the session's current
  chain. A wallet may move that between the page's chains just before the click. `Ask.chain` is
  optional and the type's comment does not warn.
- **I2 — `switch()` can resolve without moving.** `wallet.ts:111`. **[ran]** A provider that
  answered `null` and stayed on chain 1 made `switch(137)` resolve. The doc comment says to trust
  the `chain` event.
- **I3 — An answer with neither `result` nor `error` resolves `undefined`.** `link.ts:325-326`.
  **[ran]** An `eth_sendTransaction` can appear to succeed with no hash. Results reach the page
  unvalidated in general.
- **I4 — Inherited method names pass the allow-list.** `link.ts:355`. **[ran]** `INBOUND` is a plain
  object, so method `constructor` is accepted. On a second delivery it was answered with an
  `irn_publish` whose `tag` and `ttl` were missing.
- **I5 — `disconnect()` can be slow.** `link.ts:425`, `:431-440`, `:563`. **[read]** The page is
  told at once, but the promise waits for up to eight owed deletes in turn, 15 s each when the relay
  is silent: about two minutes.
- **I6 — `resume()` rejects when the relay is unreachable,** even with a valid session in memory.
  `link.ts:481`. **[read]** A page that treats rejection as "not connected" will be wrong.
- **I7 — No liveness check.** **[read]** No ping is sent, so a silently dead socket is noticed only
  at the next call or when the browser closes it. An answer can wait until then.
- **I8 — `close()` is partial.** `wallet.ts:210`, `link.ts:555`. **[read]** Browser-wallet events
  are still emitted afterwards, and open promises settle only on their timers.
- **I9 — Trusted Types.** `widgets/index.ts:128`, `:155`. **[read]** Both `innerHTML` uses are
  library-built and carry no outside input. A page enforcing
  `require-trusted-types-for 'script'` would have them throw.
- **I10 — Late results are logged in full.** `widgets/index.ts:198`. **[read]** A signature that
  arrives after a reload is written to the visible log.
- **I11 — Stored `byes[].expiry` has no upper limit.** `link.ts:161`. **[read]** The session's
  expiry is capped at a week, but a tampered owed delete and its key are kept until the relay
  accepts it.

---

## The named surfaces: what was checked

**Cipher (`cipher.ts`).**
- `seal` matched Node's `chacha20-poly1305` on 3,306 cases: every length from 0 to 299, then 1,023
  to 1,025, 65,535 to 65,537, and 3,000 further cases with all-`0xff` plaintext. A flipped tag bit
  was refused wherever it was tried. No finding.
- *Zero length:* the tag covers only the length block, and matches.
- *Block boundary:* no padding is added at a multiple of 16, and no extra keystream block is used.
- *Counter:* data starts at 1 and the Poly1305 key uses 0. The 4 GiB limit is reached at about 2^26
  blocks, well before the 32-bit counter wraps.
- *Comparison:* accumulates over all 16 bytes with no early exit. BigInt arithmetic is not
  constant-time; I found no way for a remote party to use that here.
- *Nonce:* assumed unique per key and not enforced. All three senders (`link.ts:290`, `:437`, and
  through `publish`) draw 12 fresh random bytes.

**Envelope (`envelope.ts`).** Only type 0 is accepted. Type 1 and anything else is refused by the
first byte, which is not authenticated, so relabelling only causes refusal. A short message fails as
`short message`. Nothing is parsed as JSON before the tag is checked. The encoding is malleable (F5).

**Key agreement and key lives.** The pairing key and X25519 pair are new for each `connect()`. The
peer key must be 64 lowercase hex characters. Five low-order public keys were all refused by Node's
WebCrypto; the library has no check of its own and relies on the platform for it. Pairing secrets
are dropped at settle, refusal, disconnect or expiry, except as in F13. The relay key is never
dropped (F17).

**Fields from a wallet.**

| Field | Checked at | Remaining concern |
|---|---|---|
| accounts | `link.ts:128`, `:145`, `:415` | count (F10); staleness (F19) |
| chains | `:378`, `:391`, `:411`, filtered to the page's | timing (F4) |
| expiry | `:382`, `:404`, capped at a week | none found |
| name, description | `:139`, type only | length (F10); bidirectional text (F12) |
| url, redirect | `:134`, `:137` | destination (F12) |
| icons | `:131` | remote fetch (F11); size (F10) |
| error | `:173`, text and integer code | none found |
| result | not checked | I3, I10 |

**Which chain a request goes to.** Over the relay, every path that sets `s.chain` (settle, update,
event, `switch`, stored record) is limited to the page's list, and I found no way past it. Movement
within the list is F4 and I1. For a browser wallet, a chain outside the list is shown and requests
are refused, except where the cached chain is stale (F1).

**State machine.** A second settle is ignored (`:366`). Messages from an earlier session fail on
topic and key. Requests before the settle are queued, at most eight, and applied after it. A
repeated delete is harmless. A second answer to the proposal is refused before and during key
derivation.

**Answers and requests.** An answer is matched by session topic and a stored id, then removed.
Answers never asked for, and repeats, are dropped. After a reload an answer becomes a `result` event
(exception: F7).

**Relay as adversary.** F2, F4, F5, F8, F9 and F18. `seen`, `bad`, `early`, `done`, `reqs` and `byes`
are all bounded. Reconnection backs off to 30 s, though F5 lets the relay reset it.

**Storage.** A malformed record is discarded. A well-formed hostile one is F21, F14 and I11.
`__proto__` as a request id is refused by the id pattern.

**Browser provider.** Accounts and chains are validated, and synchronous throws and silence are
handled. F1, F15, F20 and I2 remain.

**Links and the way back.** The key appears in the four `links()` values, the QR code, the copy
button and the stored record. Only two of those send it to a web host (F3). `wake()` is F12.

**Custom elements.** No path from a wallet's or provider's field to markup was found: text goes
through `textContent`, and both `innerHTML` uses are library-built. Attributes set from fields are
`img.src`, `a.href` and `title`. The copy buttons put exactly the pairing link, or the full first
account, on the clipboard.

**QR code (`qr.ts`).** The output contains only numbers computed by the module and fixed markup, so
input cannot add markup; 425 `<` characters produced none. Input is capped at 425 bytes: 425 gave a
33,295-character SVG and 426 threw.

**Build (`tools/build.ts`, `tsconfig.lib.json`).** **[read]**
- *Contents:* three JavaScript bundles, two theme stylesheets, declaration files, `LICENSE`,
  `README.md` and `package.json`.
- *From the building machine:* no source maps, defines or environment values are requested, and
  stray files are refused at `:18` and `:54`. I found no path that puts machine data in the package.
- *Limits:* the check at `:18` looks at names only, so the contents of `package.json` and
  `README.md` are packed as they are. `tsconfig.dom.json` and esbuild's automatic `tsconfig.json`
  also affect output and could not be seen. Declaration comments ship with internal issue references.
