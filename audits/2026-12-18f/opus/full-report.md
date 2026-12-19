# Adversarial review: leg `opus`

## What was and was not run

- All 22 scoped files were read in full. No network, no dependency install.
- `src/core` and the adapters were executed under Node 24 (type stripping) with a fake relay, a fake wallet holding the real session key, and a fake clock. Findings marked **Reproduced** were observed that way; **By reading** means they were not executed.
- **Not run:** a browser, so nothing in `src/widgets` was executed; a real relay; `tools/build.ts` (no `esbuild`, `npm/` or parent tsconfig in the tree). Statements about real relay, OS link-handling or WebSocket behaviour are labelled as assumptions.
- The harness was fed to Node on stdin. Its text sat briefly in this output directory and was removed. The reviewed tree was not written to.

## Severity scale

- **High**: a listed untrusted party gets a signature, funds, a session key or script execution without help from the visitor or an unusual condition.
- **Medium**: an untrusted party, or ordinary use, causes wrong account, chain or session state, or loses control of a key, under a realistic condition.
- **Low**: bounded denial of service, privacy loss, a misleading display, a lost message, or a fault needing an unusual condition.
- **Info**: an assumption or a defence-in-depth gap worth recording.

No finding was rated High.

| # | Severity | Location | Finding |
|---|---|---|---|
| 1 | Medium | `src/core/link.ts:466` | A second tab erases a live session, or restores one the visitor ended |
| 2 | Medium | `src/core/link.ts:540` | A delayed `chainChanged` undoes the page's `switch()`, and the next request goes to the other chain |
| 3 | Medium | `src/core/link.ts:120` | The pairing key is put in the query of two third-party https links |
| 4 | Low | `src/core/link.ts:403` | Reordered events leave one chain's account shown on another chain |
| 5 | Low | `src/core/link.ts:376` | A refused settle closes the socket before its delete is sent |
| 6 | Low | `src/core/link.ts:302` | The duplicate filter is bypassed with whitespace; `resume()` can be held open for hours |
| 7 | Low | `src/core/link.ts:307` | One relay frame yields an unbounded number of `error` events, or a long main-thread stall |
| 8 | Low | `src/core/link.ts:469` | A pairing restored from storage has no expiry timer |
| 9 | Low | `src/core/link.ts:319` | An answer with neither `result` nor `error` resolves as success |
| 10 | Low | `src/core/link.ts:442` | A delete discards the ids of requests in flight, so a sent transaction's hash is lost |
| 11 | Low | `src/core/link.ts:522` | The 51st open request makes the first one's answer undeliverable |
| 12 | Low | `src/core/wallet.ts:104` | A provider with no events is trusted for its chain indefinitely |
| 13 | Low | `src/adapters/wallets/eip6963.ts:17` | The first announcer of an `rdns` hides the genuine wallet and inherits its stored session |
| 14 | Low | `src/core/link.ts:131` | A relay wallet's icon makes the visitor's browser fetch a URL the wallet chose |
| 15 | Low | `src/core/link.ts:512` | `wake()` sends the visitor wherever the wallet's peer chose |
| 16 | Low | `src/core/link.ts:138` | Wallet text and lists have no size limit, in storage, the DOM and the log |
| 17 | Low | `src/core/link.ts:191` | A failed write leaves the old record, so an ended session returns on reload |
| 18 | Low | `src/core/link.ts:187` | Sessions dropped by configuration, or by a new pairing, are never ended with the wallet |
| 19 | Low | `src/core/wallet.ts:191` | A relay session under a forgotten browser wallet stays connected but invisible |
| 20 | Low | `src/widgets/index.ts:116` | Showing the picker on a phone contacts the relay without being asked |
| 21 | Low | `src/core/link.ts:387` | An update that withdraws every usable account is ignored |
| 22 | Info | several | Smaller observations |

---

## Medium

### 1. A second tab erases a live session, or restores one the visitor ended

**`src/core/link.ts:184`, `:191`, `:466`; trigger at `src/widgets/index.ts:36`. Reproduced.**

The record is read once, at construction. Every later `save()` writes the whole in-memory state over it. `resume()` always saves, and the widgets call it each time the page becomes visible. Nothing listens for `storage` events or re-reads before writing. With `createLocalStore`, every tab on the origin shares one key.

- **Erased.** Tab A is open and unconnected. Tab B connects. The visitor returns to tab A, whose `resume()` writes `session: null`. Tab B's session key is gone from storage, so B's next reload is disconnected, with no delete sent to the wallet.
- **Restored.** Tabs A and B share a session. The visitor disconnects in B, which clears the record. Returning to A writes the session and its key back, and A still shows it connected. A comment at `src/core/jwt.ts:4-7` says the relay never returns a client's own messages. Both tabs use the same stored relay key, so on that account A would never receive B's delete.

**Reproduction:** two `composeWalletLink` on one store; connect through the second; call `resume()` on the first; `JSON.parse(store.get()).session` is `null`. For the reverse, resume both, `disconnect()` one, `resume()` the other: the record holds the session again and `session()` returns it.

Two tabs with one relay identity also each acknowledge deliveries. If the relay delivers an answer to only one of them, the tab that did not ask drops it (`:315`). That last part depends on relay behaviour and was not tested.

### 2. A delayed `chainChanged` undoes the page's `switch()`, and the next request goes to the other chain

**`src/core/link.ts:540`, `:403`, `:520`. Reproduced.**

`switch()` protects itself only against ids the client has *already received* (`Math.max(last.chain, ...done)`). A `chainChanged` the wallet sent before the switch but the relay delivers after it has a higher id, so it is applied. A request that names no `chain` takes `s.chain` at the moment of the call. The relay therefore picks when the default chain moves. It cannot forge the event, only hold one the wallet really sent. A wallet can do the same at will.

The destination is always one of the page's own chains that the wallet approved, and a `chain` event is emitted. The exposure is a page that switched, prepared a transaction for chain 10, and calls `request()` without `chain`.

**Reproduction:** session on 1 and 10; `switch(10)`; deliver a withheld `wc_sessionEvent {event:{name:'chainChanged',data:1}}`; `request({method:'eth_sendTransaction'})` is published with `chainId: 'eip155:1'`.

`wc_sessionUpdate` moves the chain the same way when its accounts omit the current chain (`:385`, `:391`). It announces `accounts` before `chain`.

### 3. The pairing key is put in the query of two third-party https links

**`src/core/link.ts:120-121`, `:511`; drawn at `src/widgets/index.ts:129`. By reading.**

The MetaMask and Rainbow links are `https://metamask.app.link/wc?uri=<wc:…&symKey=…>` and `https://rnbwapp.com/wc?uri=…`. If the operating system does not hand the link to the app (not installed, association failed, opened in an in-app browser, long-press and open), the browser requests it. The topic and `symKey` then reach that host, its CDN and its logs, and browser history.

Whoever reads the link before the intended wallet answers can answer the proposal. The first valid answer stands (`:331`), so they become the session's wallet. The page then shows accounts of their choosing, for instance as a deposit address. The window is up to five minutes. The widget's anchors also navigate the current tab and set no `rel` or referrer policy, unlike its wallet-name link.

Other places the link goes:

- `trust://` and `wc:` can be claimed by any installed app.
- "Copy the pairing link" puts the key on the system clipboard (`src/widgets/index.ts:130`).
- The store holds it in clear.

**Reproduction:** on a phone without MetaMask, tap "MetaMask" in `<wc44-connect>`; the request line to `metamask.app.link` contains `symKey%3D…`.

---

## Low

### 4. Reordered events leave one chain's account shown on another chain

**`src/core/link.ts:366-368`, `:403`, `:407`. Reproduced.**

`last.accounts` is advanced before the event is judged. An `accountsChanged` for a chain the session is not on yet is discarded but still counts as the newest. When the older `chainChanged` arrives, `m.id > last.accounts` is false, so `move()` keeps the account list of the chain being left.

**Reproduction:** accounts `1:0xaa…`, `10:0xbb…`. Deliver `accountsChanged [eip155:1:0xaa…]` (id 1), `accountsChanged [eip155:10:0xbb…]` (id 10), then `chainChanged 10` (id 5). `session()` is `chain: 10, accounts: ['0xaa…']`, and `0xbb…` is absent.

The same early bookkeeping applies to an update ignored at `:387`: it is not applied, but older valid messages are then refused as stale.

### 5. A refused settle closes the socket before its delete is sent

**`src/core/link.ts:376`, with `:414-417` and `:225`. Reproduced.**

`bye(s)` queues the delete behind `online().then(farewell)`. The same synchronous line ends with `idle()`, which calls `ws.close()`. `farewell` then sends on a closing socket, which discards the frame. The delete stays owed, and nothing reopens the relay for it: `wanted()` ignores `byes`. The wallet shows a live session until a later `resume()` or `connect()`, or until it expires. With the default memory store and a reload, the delete is never sent.

**Reproduction:** answer the proposal, then settle with only `eip155:999:0x…`. No tag 1112 message is published, and the record has `byes.length === 1`.

### 6. The duplicate filter is bypassed with whitespace; `resume()` can be held open for hours

**`src/core/link.ts:302`, `:356`, `:277`; root cause `src/core/bytes.ts:9`. Reproduced.**

`atob` ignores ASCII whitespace and accepts missing padding, so one authenticated envelope has many spellings. The `seen` mark is the last 24 characters *of the text*. A space among them makes a new mark, and the copy decrypts again without any key. Request ids in `done` stop the action being repeated, but not the reply.

- **Amplification:** 20 respelled copies of one ping produced 20 published replies; an exact copy produced none.
- **Hang:** fetched messages are handled in sequence, each awaiting its reply's publish, which waits 15 s for an acknowledgement. 40 copies with acknowledgements withheld kept `resume()` pending for 624 s. It is linear: a 2 MiB frame holds thousands, which is many hours. `Wallet.resume()` shares that one promise (`src/core/wallet.ts:186`), so every later resume and the picker's automatic pairing wait too.
- Each respelling also resets the reconnect backoff (`:310`).

**Reproduction:** put `{topic, message: t.slice(0,-k) + ' ' + t.slice(-k)}` for many positions in the `irn_batchFetchMessages` result and never answer `irn_publish`.

### 7. One relay frame yields an unbounded number of `error` events, or a long main-thread stall

**`src/core/link.ts:253`, `:277`, `:307`; cost at `src/core/cipher.ts:30` and `src/widgets/index.ts:33`, `:197`. Core reproduced; widget cost by reading.**

There is a frame-size limit but no count or rate limit.

- 20,000 short garbage messages in one fetch result (under 2 MiB) emitted 20,000 `error` events. With the widgets loaded, each event runs every element's `paint` and makes the log rebuild its whole text.
- One distinct 2 MiB garbage envelope took about 127 ms to reject on this machine, because Poly1305 uses a BigInt step per 16 bytes on the main thread. A stream of distinct ones keeps the page busy. Changing one character defeats the `bad` set.

This goes beyond refusing service: the relay can freeze the dapp's page, not just the wallet connection.

**Reproduction:** answer `irn_batchFetchMessages` with `{messages: [{topic, message:'AAAA00000001'}, …]}`.

### 8. A pairing restored from storage has no expiry timer

**`src/core/link.ts:469` (the only timer is at `:489`, inside `connect()`). Reproduced.**

After a reload, `resume()` reopens the relay for a pending pairing but schedules nothing for its expiry. Once it passes, no error is emitted, the socket stays open with nobody needing it, and the record keeps the X25519 private key and pairing key. `pairing()` does return null, but no event says so, so the picker keeps drawing an expired QR code and links until something else repaints it.

**Reproduction:** `connect()`, then a new client on the same store, `resume()`, advance 400 s. `pairing()` is null, there are zero events, the socket's `readyState` is 1, and `pending.priv` is still stored.

### 9. An answer with neither `result` nor `error` resolves as success

**`src/core/link.ts:318-322`. Reproduced.**

Only a truthy `error` is a failure. `{id}`, or `{id, error: 0}`, resolves the page's promise with `undefined`. A dapp that awaits `eth_sendTransaction` takes that as success with no hash. No result is checked against its method, and the port documents none, so the page must treat every result as hostile.

**Reproduction:** answer a pending request with `{"id":<id>}`; the promise resolves to `undefined`.

### 10. A delete discards the ids of requests in flight, so a sent transaction's hash is lost

**`src/core/link.ts:442`, `:298`. Reproduced.**

The code goes to some trouble so that a late answer still arrives as `result` (`:320-322`). `drop()` clears `reqs` and the topic's key, so this does not hold once the session ends. A delete delivered ahead of an answer, which the relay can arrange with a wallet that sends both, rejects the request with "the wallet disconnected". The transaction may have been sent, and the page may retry. Nothing in the error distinguishes "not sent" from "unknown". Expiry and `connect()` (`:482-485`) do the same.

**Reproduction:** `request()`, deliver `wc_sessionDelete`, then `{id, result:'0xhash'}`. The promise rejects and no `result` event fires.

### 11. The 51st open request makes the first one's answer undeliverable

**`src/core/link.ts:522`, `:315`. Reproduced.**

Eviction removes the oldest id from `reqs` but leaves its waiter. The wallet's real answer then fails the `st.reqs[m.id]` test and is dropped. At five minutes the page is told "the wallet did not answer", for something the wallet may have signed or sent.

**Reproduction:** 51 `request()` calls, answer the first; it rejects after 300 s and no `result` event fires. This needs an unusually busy page.

### 12. A provider with no events is trusted for its chain indefinitely

**`src/core/wallet.ts:74`, `:104`; also `:192`. Reproduced.**

`on` is optional in the `Provider` port. Without it, or with one that never fires, `s.chain` is whatever `eth_chainId` said at connect or at the last `switch()`. `request({chain})` promises to refuse unless the wallet is on that chain, but compares with that old value. `resume()` returns the cached session without asking again.

**Reproduction:** a provider without `on`, chain 1; connect; move the provider to `0x5`; `request({method:'eth_sendTransaction', chain:1})` is forwarded while the wallet is on 5, and `session().chain` is 1.

A provider that lies about `eth_chainId` cannot be detected at all.

### 13. The first announcer of an `rdns` hides the genuine wallet and inherits its stored session

**`src/adapters/wallets/eip6963.ts:17`, `:23`; `src/core/wallet.ts:187-192`. Reproduced.**

Wallets are keyed by the self-declared `rdns`, and a later announcement with the same one is dropped silently. An extension that announces `io.metamask` first is listed as MetaMask, and the real one never appears. The stored `via` is the same string, so on the next load `resume()` accepts the impostor's accounts with no click.

Two related cases:

- Twenty junk announcements exhaust the limit, and later genuine wallets are hidden.
- An announcement with `rdns: ''` or `'relay'` is filtered from the list but makes `found.size` non-zero, which hides the `window.ethereum` fallback. The page then shows no browser wallet.

A script already in the page could do worse. The case that matters is one extension against another.

**Reproduction:** dispatch two `eip6963:announceProvider` events with the same `rdns`; `list()` has only the first. With `{"via":"io.metamask"}` stored, `resume()` returns the first announcer's accounts.

### 14. A relay wallet's icon makes the visitor's browser fetch a URL the wallet chose

**`src/core/link.ts:131`, `:141`; `src/widgets/index.ts:161`. Filter reproduced; fetch by reading.**

Browser wallets are limited to `data:image/` icons. A relay wallet's icon may be any https URL, and the account element loads it at settle and on every later load while the session lasts. That gives the peer the visitor's IP address and visit times, and sends a GET to any https host, including private addresses. `no-referrer` hides the page but not the request. It also contradicts the header comment that a page "contacts the relay host only" (`:1-3`).

The check also stops at the host: quotes, spaces and angle brackets are allowed after it, and anything after `data:image/`. The widgets set `src` as a property, so this is not injection here. A page that builds markup or a CSS `url()` from `icons[0]` is less protected than with `url`, whose filter does exclude those characters.

**Reproduction:** settle with `icons: ['https://192.168.1.1/x?"><b>']`; `session().wallet.icons[0]` is that string.

### 15. `wake()` sends the visitor wherever the wallet's peer chose

**`src/core/link.ts:134`, `:139`, `:512`; `src/widgets/index.ts:167`. Reproduced for the value returned.**

`wake()` returns the settle message's `redirect.native` if it is `scheme://` outside a short deny-list, else any https `redirect.universal`. The peer is whoever answered the pairing first. The link appears as "Open the wallet to approve", when the visitor expects a wallet prompt, and replaces the dapp in the same tab. An https target can imitate the dapp or a wallet page asking for a recovery phrase. `tel://` and `intent://` also pass, though with nothing after the slashes.

The wallet's `url` is linked under the wallet's own `name` in the same way (`src/widgets/index.ts:162`), in a new tab.

**Reproduction:** settle with `redirect: {universal: 'https://evil.example/approve'}`, make a request, click the link.

### 16. Wallet text and lists have no size limit, in storage, the DOM and the log

**`src/core/link.ts:138-145`, `:407`; `src/widgets/index.ts:182`, `:193-198`. Core reproduced; log by reading.**

The only limit is the 2 MiB frame. `name`, `description`, `icons`, namespace accounts and `accountsChanged` lists are kept as sent.

- A 700,000-character name and a 600,000-character icon gave a stored record of 1.3 million characters. A 20,000-entry `accountsChanged` was kept whole. The record is serialised again inside another record (`src/core/wallet.ts:132`) on every save. `localStorage` quota is shared with the dapp, so this can make the dapp's own writes fail.
- The log keeps 200 *lines* of any length. Repeated large `accounts` events retain up to roughly 200 messages of a megabyte each, and every new line rebuilds all of it as one string.
- Names are not stripped of bidirectional or invisible characters, so a name can be drawn misleadingly. The log strips only line breaks.

**Reproduction:** settle with `controller.metadata.name = 'n'.repeat(700000)`.

### 17. A failed write leaves the old record, so an ended session returns on reload

**`src/core/link.ts:191`, `src/core/wallet.ts:132`. Reproduced.**

When `set` throws, the previous value remains. After `disconnect()` with a store that refuses writes, the record still holds the settled session and its key, and a reload restores it. The page gets an `error` event, but `disconnect()` resolves normally. The port has no remove operation to fall back on. Finding 16 gives a wallet a way to press on the quota.

**Reproduction:** wrap a store holding a session so `set` throws; `disconnect()`; `JSON.parse(store.get()).session` is still there.

### 18. Sessions dropped by configuration, or by a new pairing, are never ended with the wallet

**`src/core/link.ts:187`, `:484-485`, `:151`. Reproduced.**

- A dapp that changes its `chains` so the stored chain is missing sets `st.session = null` at load: no delete, no `disconnect` event, key discarded.
- `connect()` sends a delete only for a *settled* session. If the wallet has answered the old pairing and its settle is in transit, it keeps a session the page has forgotten.
- A record that fails validation is dropped whole, including its owed deletes.

The wallet goes on listing a connection the page cannot use or end.

**Reproduction:** settle on chain 1, reopen the store with `chains: [8453]`, `resume()`. `session` is null and `byes` is empty.

### 19. A relay session under a forgotten browser wallet stays connected but invisible

**`src/core/wallet.ts:187-191`, `:137`, `:158`. Reproduced.**

If the record names a browser wallet that is not found and also holds a live relay session, `resume()` clears `via` and returns null. The next `resume()` resumes the relay session: it subscribes, holds the socket open and forwards `status`, `accounts` and `chain` to the page, while `session()` and `via()` are null. The visitor has no Disconnect button for it. Normal use ends the relay session when a browser wallet connects, so this needs a crash in between, a failed write, or a record written by something else.

**Reproduction:** store `{"via":"gone.wallet","wc":"<record with a settled session>"}`, call `resume()` twice, send a `wc_sessionUpdate`; an `accounts` event fires with `session()` null.

### 20. Showing the picker on a phone contacts the relay without being asked

**`src/widgets/index.ts:98`, `:112-117`. By reading.**

On a touch device with no browser wallet, the picker starts a pairing the first time it is on screen, unless it has `manual`. Cost to a visitor who only scrolled past:

- a WebSocket to a third party carrying their IP address, the page's origin, the project id and a signed client identity;
- keys generated and written to the store;
- a connection held for up to five minutes, with retries.

With a persistent store the relay signing key is never rotated, not even by `disconnect()` (`src/core/link.ts:240`), so the relay can link visits over time. Opting out requires the page to know the attribute.

**Reproduction:** load a page with `<wc44-connect>` in view with `(hover:none) and (pointer:coarse)` matching; a socket opens with no tap.

### 21. An update that withdraws every usable account is ignored

**`src/core/link.ts:384-387`. Reproduced.**

A `wc_sessionUpdate` with no account on the page's chains is neither applied nor answered. This is deliberate, per the comment, but it fails open: the wallet has withdrawn its accounts and the page goes on showing them as connected and sending requests. A browser wallet's empty `accountsChanged` is treated as a disconnect (`src/core/wallet.ts:76`), so the two paths disagree.

**Reproduction:** `wc_sessionUpdate {namespaces:{eip155:{accounts:[]}}}`; `session().accounts` is unchanged.

---

## Info (22)

- **22a. Keys are stored in clear, exportable.** `src/adapters/crypto/webcrypto.ts:14`, `src/core/link.ts:103-107`. A script that reads the store once gets the session key and topic, and can ask the wallet to sign as the dapp until expiry, from anywhere. Keys of ended sessions stay in `byes` until the relay takes the delete. Reload survival requires storage; non-extractable keys in IndexedDB would not cover the symmetric key.
- **22b. A planted record is believed.** `src/core/link.ts:150-171`. The checks cover shape, not origin. A script with brief access can plant a session with its own topic, key, accounts and peer name, then extend it week by week with `wc_sessionExtend`. Reproduction: store a well-formed settled session under a chosen key.
- **22c. A mismatched relay key is never replaced.** `src/core/link.ts:242`. Only a key that fails to *sign* is regenerated. A valid private key beside another key's `pub` signs a token a relay should reject, on every attempt, until storage is cleared. Reproduced up to opening the socket; the refusal is assumed.
- **22d. `INBOUND` is a plain object looked up by the wallet's string.** `src/core/link.ts:348`. `method: 'toString'` or `'__proto__'` passes the `!spec` test. Reproduced: its id was recorded in `done`. No branch matches, so the effect is spent `done` slots, or a malformed reply on a repeat. `keys()[topic]` (`:298`) has the same shape for the relay's `topic: '__proto__'`, which fails in `unhex` and is reported as an error.
- **22e. Messages are acknowledged before they are handled.** `src/core/link.ts:288`. If the page is unloaded between the two, the relay may consider an answer delivered that was never stored. Messages parked in `early` (`:360`) are likewise in memory only.
- **22f. A subscribe the relay refuses is not retried.** `src/core/link.ts:344`. Inside `online()` a failed subscribe closes the socket so the loop retries. Here an *error* reply leaves the socket open and unsubscribed to the session topic, so the settle is not heard unless the socket drops before the pairing expires.
- **22g. `rpc` can find no socket.** `src/core/link.ts:214`. `ws!` is null if the socket drops while `online()` is still handing over held messages. The `calls` entry is added before the throw and no timer is set, so it stays until a later socket closes, and the page sees a raw `TypeError`.
- **22h. Elements removed from the document stay subscribed.** `src/widgets/index.ts:100`, `:56`. `subs` shrinks only when `wallet` is reassigned, so a single-page app leaks each element, and the "no element shows any more" guard at `:36` does not hold. Each log's `fails` and `on` listeners are never removed.
- **22i. A late hub shows the wrong relay status.** `src/widgets/index.ts:29`. Status starts as `offline`; if the page resumed before any element was given the wallet, it stays so until the next change.
- **22j. The account is shown as four characters at each end.** `src/widgets/index.ts:164`. Lookalike addresses are cheap to generate. The full value is in the `title`, which touch devices do not show.
- **22k. Overtaken browser connects keep their permission.** `src/core/wallet.ts:85`. If the visitor approves in wallet A after choosing B, A's approval is discarded but not revoked.
- **22l. Build inputs outside the scope decide part of the package.** `tools/build.ts:18`, `:50`, `:54`, `:67`. See the build note below.

---

## What was checked on each named surface

Recorded so that silence is not mistaken for omission.

**Cipher.**
- `seal` and `open` matched Node's ChaCha20-Poly1305 on 220 random cases at lengths 0, 1, 15, 16, 17, 63, 64, 65, 128, 1000 and 5000.
- By reading: block 0 makes the Poly1305 key, data starts at counter 1, `r` is clamped correctly, and the lengths block has zero associated data.
- At zero length the tag covers only the lengths block. The 2^32-1 byte cap is far below counter wrap (about 2^38 bytes).
- The tag is compared without early exit and before decryption. BigInt arithmetic is not constant-time, and no practical remote use of that was identified.
- Nonces must be unique per key. Both callers (`src/core/link.ts:283`, `:425`) pass 12 fresh random bytes.

**Envelope.** Only type 0 is accepted; type 1 is refused. Before authentication only base64, the type byte and the lengths are processed. Short input throws. JSON is parsed after the tag passes. The type byte is not authenticated, but no other value is accepted. The encoding is malleable (finding 6).

**Key agreement.** The peer key must be 64 lowercase hex digits. The code has no all-zero check of its own and relies on WebCrypto; Node rejected the two low-order points tried (0 and 1). The first answer wins, including over a later refusal.

**Wallet fields.** Account and chain patterns are anchored, expiry is capped at one week, and `url` and `universal` must be https. Gaps are in 4, 9, 14, 15 and 16.

**Chain.** No path was found, over the relay, that sends a request to a chain the page did not name. Movement *among* named chains is in 2 and 4. For a browser wallet, see 12.

**State machine.** A second settle is ignored. Replayed requests are answered but not applied, including after a reload, through `done`. Messages on the pairing topic other than the proposal's answer are ignored. Old-session messages have no key to open them.

**Answers.** An unasked id is ignored, and a repeat finds its id gone. A late answer after a reload arrives as `result`, except as in 10 and 11.

**Markup.** The two `innerHTML` uses take a constant and `qrSvg`, whose output contains only numbers and fixed text. Every wallet or provider string goes through `textContent` or a property. The copy buttons write a pattern-checked address and the pairing link.

**QR code.** Input is capped at 425 bytes (69 modules); 426 throws. A 50 MB string was refused in 17 ms.

**Build.** By reading only.
- No source maps are requested, and any `.map` from the compiler is caught by the `extra` check.
- What else is packed depends on `npm/package.json`, `npm/README.md`, `LICENSE` and `tsconfig.dom.json`, none of them in this tree.
- `npm/` is checked by name only, so a listed name that is a symlink or directory passes.
- `npm pack` runs with the building machine's npm configuration and whichever `npm` and `tar` come first on `PATH`.
- The `.ts` to `.js` rewrite covers `from "…"` but not inline `import("…")` types. That would break types, not leak anything.
- Comments in declarations are published.
