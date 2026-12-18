# Full report: leg `opus`

## What was and was not run

- All 22 scoped files were read in full. Nothing in the tree was changed.
- Core and adapters were executed under Node 24 from stdin, against an in-memory relay, a fake wallet, a fake clock and Node's WebCrypto. Findings marked **[ran]** were reproduced that way; **[read]** means derived from the code only.
- **Not run:** the custom elements (no DOM available), any real browser, a real relay or wallet, and `tools/build.ts` (it writes into the tree, and its inputs `npm/`, `LICENSE` and `tsconfig.dom.json` are not in it). Everything about `src/widgets/index.ts` and the build is [read].
- Where a claim depends on how a real relay behaves, it says so.

## Severity scale

- **Critical**: an untrusted party gets a signature, a key or script execution without the visitor's cooperation.
- **High**: an untrusted party causes a wrong signature/send, or takes over a session, under ordinary conditions.
- **Medium**: an untrusted party, or ordinary use, breaks a property the library states or a page relies on (right chain, right session, a promise that settles), with a limiting condition.
- **Low**: limited effect, unusual precondition, resource use, or a misleading display.
- **Info**: hardening, or a property the page author should know.

No Critical or High finding is claimed.

## Index

| # | Sev | Location | Finding |
|---|---|---|---|
| M1 | Medium | `src/core/link.ts:357`, `:392`, `:494` | A withheld, older `chainChanged` undoes the page's `switch()` and redirects the next request |
| M2 | Medium | `src/core/link.ts:481`, `src/core/wallet.ts:99` | A request with no `chain` goes wherever the wallet last moved the session |
| M3 | Medium | `src/core/wallet.ts:99-102` | Browser-wallet chain guard compares with a cached chain |
| M4 | Medium | `src/core/link.ts:434`, `:187`, `src/core/wallet.ts:127` | Tabs overwrite each other's record: sessions lost, ended sessions resurrected |
| M5 | Medium | `src/core/link.ts:430`, `:450` | `resume()` after expiry leaves the pairing's `approval` pending forever |
| M6 | Medium | `src/core/link.ts:212`, `:481-483` | Withheld publish ack: request reported failed while the wallet holds it |
| L1 | Low | `src/core/link.ts:293`, `:301`, `src/core/bytes.ts:9` | Base64 malleability bypasses the replay filter and resets reconnect backoff |
| L2 | Low | `src/core/link.ts:346`, `:351`, `:377` | An update that was ignored is acknowledged as applied when repeated |
| L3 | Low | `src/core/link.ts:438-448`, `:500` | `disconnect()` during `connect()` does not cancel it |
| L4 | Low | `src/core/link.ts:131`, `:134`, `:471`, `src/widgets/index.ts:161` | `wake()` leads where the wallet chose, including any https page |
| L5 | Low | `src/core/link.ts:128`, `src/widgets/index.ts:155` | Wallet-chosen icon URL is fetched from the visitor's browser |
| L6 | Low | `src/core/link.ts:135-142`, `:394` | No size bound on wallet metadata, icons or accounts |
| L7 | Low | `src/core/link.ts:246`, `:256-258` | A fetch answer over 2 MiB makes an endless reconnect loop |
| L8 | Low | `src/core/link.ts:297-298`, `src/core/cipher.ts:26-34` | Garbage frames cost about 140 ms of main thread each |
| L9 | Low | `src/core/link.ts:116-119`, `:470`, `src/widgets/index.ts:125` | Pairing key goes in the query string of two third-party https hosts |
| L10 | Low | `src/core/link.ts:478` | Oldest open request is forgotten at 51, with its waiter left behind |
| L11 | Low | `src/core/link.ts:396`, `:412` | A delete drops open request ids, so a later answer is lost |
| L12 | Low | `src/core/link.ts:182`, `:427-437`, `src/widgets/index.ts:69` | A restored pairing has no expiry timer: dead QR, key left in store |
| L13 | Low | `src/core/link.ts:279`, `:350` | Messages are acked before they are durable |
| L14 | Low | `src/core/link.ts:335` | Refused `irn_subscribe` leaves a pairing deaf on an open socket |
| L15 | Low | `src/core/link.ts:147-159`, `:344-357` | Stored `done`/`last`/`rk` are believed on shape only |
| L16 | Low | `src/core/link.ts:392`, `:417` | Accounts of one chain shown as the accounts of another |
| L17 | Low | `src/core/link.ts:418`, `:421` | `session.chains` includes chains the page never named |
| L18 | Low | `src/core/wallet.ts:104-108` | `switch()` resolves when the wallet did not move |
| L19 | Low | `src/core/wallet.ts:79-83` | An event older than the wallet's answer overrides it |
| L20 | Low | `src/core/wallet.ts:73-78` | A provider whose `on` throws once is never listened to again |
| L21 | Low | `src/core/wallet.ts:171` | Relay `connect()` ends the browser session before knowing the relay is usable |
| L22 | Low | `src/adapters/wallets/eip6963.ts:17`, `src/core/wallet.ts:146` | First announcer of an `rdns` owns it, and is what a reload resumes |
| L23 | Low | `src/core/link.ts:483`, `:274` | Requests that were never sent still count as waiting; params are read late |
| L24 | Low | `src/widgets/index.ts:109-113` | What automatic pairing costs |
| L25 | Low | `src/widgets/index.ts:58`, `:98`, `:193` | Removed elements stay subscribed, painted and retained |
| L26 | Low | `src/widgets/index.ts:174-193` | Log lines are unbounded and keep direction controls |
| I1-I12 | Info | see below | |

---

## Medium

### M1. A relay can undo the page's `switch()` with a withheld `chainChanged` [ran]
`src/core/link.ts:357`, `:392`, `:494`

`switch()` protects itself by raising `last.chain` to `max(done)`, the highest wallet id *already heard*. A message the relay is still holding has not been heard. Its id can be higher than that maximum although the wallet sent it before the page switched. The relay sees topics, sizes and timing and chooses delivery order, so it decides when this fires.

**Reproduction:** page chains `[11155111, 1]`. The wallet sends `wc_sessionEvent chainChanged 1` and the relay holds it. Sixty seconds later the page calls `switch(1)`, then `switch(11155111)`. The relay delivers the held event. `session().chain` becomes `1`, and the next `request({method:'eth_sendTransaction'})` is published with `chainId: "eip155:1"`.

**Limits:** the relay needs a genuine wallet event to hold. The target must be a chain the page named and the wallet approved. A `chain` event is emitted. A request that names `chain` is unaffected. Ids carry milliseconds, so the moment of the page's own switch was available as a bound.

### M2. A request without `chain` goes to whichever page chain the wallet last chose [ran, as part of M1]
`src/core/link.ts:392`, `:481`; `src/core/wallet.ts:69`, `:99-102`

`chain` is optional in `Ask`, and omitting it means "the session's chain when `request()` is called". The wallet can move that at any time among the page's approved chains (relay), or to any page chain (browser wallet). A page that builds a transaction for one chain, awaits something, then calls `request()` sends it on another. The only signal is an event the page may not have handled.

**Reproduction:** session on 11155111. The page awaits a gas estimate. The wallet sends `chainChanged` with data `1`. The page calls `request({method:'eth_sendTransaction', params})`, which goes to `eip155:1`.

**No route was found to a chain the page did not name** over the relay: `asked()` and the namespaces are both applied at settle, update, event, `switch`, request and restore.

### M3. The browser-wallet guard trusts a cached chain, not the wallet's [ran]
`src/core/wallet.ts:99-102` (cache set at `:69`, `:88`, `:107`)

The comment says "A request that names a chain is refused unless the wallet is on it". The code compares with `s.chain`, which only `chainChanged`, `open` and `switch` update. `on` is optional in `Provider`, and an event can be late, missing or never sent. Nothing asks `eth_chainId` before a send, and the chain is not put into the transaction or checked against its `chainId`.

**Reproduction:** the provider answers `eth_chainId` with `0x1` at connect, then moves to `0xa` with no `chainChanged`. `request({method:'eth_sendTransaction', chain: 1})` passes the guard and reaches a wallet on chain 10, while the page shows chain 1.

### M4. Two tabs on one store destroy or resurrect each other's session [ran]
`src/core/link.ts:434` (unconditional `save()` in `resume()`), `:187`; `src/core/wallet.ts:127`; `src/adapters/store/local.ts:4`; triggered by `src/widgets/index.ts:36`

Each client reads the store once, at construction, and afterwards writes its whole in-memory state over it. There is no re-read, version, lock or `storage` listener. `resume()` always saves, and the widgets call `resume()` every time a tab comes to the front. Looking at a tab is therefore enough.

**Reproduction, lost session:** open tab A, not connected. Open tab B and pair it. Look at A: `resume()` writes `{"via":null, … "session":null}`. Reload B: `resume()` returns `null`. The session key is gone, so the page can no longer end a session the wallet still holds.

**Reproduction, resurrected session:** tabs P and Q both hold the session. P disconnects and the record says `session:null`. Q comes to the front and the session, with its key, is written back. The comment at `link.ts:501` promises the opposite. Q also stays connected on screen: both tabs sign in with the same `rk`, and by this code's own account (`jwt.ts:4-7`) the relay never hands a client its own messages, so Q does not hear P's delete.

**Related, assuming the relay queues per client id:** tab P may receive and ack (`link.ts:279`) the answer to a request made in tab Q. `st.reqs[m.id]` is missing in P, so the answer is discarded. Q reports "the wallet did not answer" for a transaction that was sent.

### M5. `approval` never settles if `resume()` notices the expiry first [ran]
`src/core/link.ts:430`, `:450`

The only timer that rejects an expired pairing checks `st.pending && st.pending.id === id`. `resume()` clears an expired `st.pending` itself, without calling `settle()`. When it runs first, the timer finds nothing. The promise from `connect()` then stays pending until another `connect()`, and no `error` event is emitted. The order is realistic: timers freeze while a phone's page is in the background, and the widgets call `resume()` on `visibilitychange`.

**Reproduction:** `connect()`, then advance the clock 301 s without running timers. Call `resume()`, then run all timers. `approval` is still pending and zero events were emitted.

### M6. A withheld relay ack makes a delivered request look failed [ran]
`src/core/link.ts:212`, `:481-483`

The page's promise is tied to the relay's answer to `irn_publish`. A relay that forwards the message but never answers makes the promise reject after 15 s with "the relay did not answer". Dropping the socket gives "relay connection lost". The wallet has the request for five minutes and may approve it. The rejection looks the same as a request that never left, so the obvious handling, showing an error and offering a retry, produces a second transaction. The code knows about this (comment `:482`) but the error does not say so. The only trace is a later `result` event.

**Reproduction:** the relay delivers the `irn_publish` with tag 1108 to the wallet and sends no response. After 15 001 ms the request rejects, while the relay holds a valid `wc_sessionRequest`.

---

## Low

### L1. Base64 variants bypass the replay filter and reset the reconnect backoff [ran]
`src/core/link.ts:293`, `:301`; `src/core/bytes.ts:9`; `src/core/envelope.ts:13`

`seen` is keyed on the last 24 characters of the *text*. `atob` ignores ASCII whitespace and missing padding, so one sealed message has unlimited spellings that all authenticate. The envelope comment explains why a relabelled type byte is refused ("would otherwise open as a new message"); this is the same effect by another route.
- The `done` list still stops a request being acted on twice, but each copy makes the page publish a fresh reply. Five whitespace copies of one ping produced five publishes; five exact copies produce none.
- Each copy runs `delay = 0`. A relay that replays one old message with another newline and then drops the socket holds the client at the base delay. Measured: 20 reopenings in 20 s, against 3 without the replay.

**Reproduction:** redeliver any genuine envelope as `text + "\n".repeat(n)`.

### L2. An ignored update is later acknowledged as accepted [ran]
`src/core/link.ts:346`, `:351`, `:374-377`

An update that keeps none of the page's chains is meant to be "ignored, unanswered". Its id is already in `done`, so a second delivery is answered `result: true` without being applied. The wallet then believes the old permission is gone, while the page still shows the withdrawn account and keeps sending requests for it. More generally, a wallet cannot withdraw its last account: this update is ignored, and so is `accountsChanged: []` (`:394`).

**Reproduction:** send `wc_sessionUpdate` with accounts `["eip155:137:0xbb…"]` twice under one id. The first gets no reply, the second gets `true`, and `session().accounts` is unchanged.

### L3. `disconnect()` does not cancel a `connect()` still making its keys [ran]
`src/core/link.ts:438-448`, `:500`; `src/core/wallet.ts:191-196`, `:166`

`connect()` awaits capability, hash and key generation before it sets `st.pending`. A `disconnect()` in that window finds nothing to withdraw, and the pairing is then published. `attempt` guards only browser wallets. The same window exists at `wallet.ts:166`: a browser wallet approved just then leaves a relay pairing on offer, though `wallet.ts:135` refuses the session if it settles.

**Reproduction:** `const c = link.connect(); await link.disconnect(); await c;` leaves `pairing()` non-null, and whoever scans it connects.

### L4. "Open the wallet to approve" goes where the wallet says [ran for `wake()`, read for the link]
`src/core/link.ts:131`, `:134`, `:471`; `src/widgets/index.ts:161`

The peer is whoever scanned the code. `redirect.universal` may be any https URL with any path and query. It becomes an `href` with a fixed, trustworthy label, no host shown, no `rel`, and no `target`, so it replaces the dapp's page at the moment the visitor expects an approval. `redirect.native` is a blocklist: `tel://`, `intent://`, `ms-settings://`, `about://`, `view-source://` and any unknown app scheme pass. Because native wins over universal, the wallet picks which one is used.

**Reproduction:** settle with `metadata.redirect = {universal:"https://phish.example/approve?x=1"}`. While a request is open, `wake()` returns exactly that. The same applies to `metadata.url` behind a wallet-chosen name (`widgets/index.ts:156`), though that link has `noopener noreferrer`.

### L5. A relay wallet's icon is fetched from a host it chose [read]
`src/core/link.ts:128`, `:138`; `src/widgets/index.ts:155`

`safeIcon` accepts any https URL, and the account element sets it as an `img` `src`. The visitor's browser then makes a GET to the wallet's host, again after each reload that restores the session. That discloses IP address, user agent and times of use. The host may also be a private address (`https://192.168.1.1/…`). It further contradicts the header at `link.ts:1-3`: "a page that uses it contacts the relay host only". Browser wallets were restricted to `data:` for this reason (`wallet.ts:9`).

**Reproduction:** settle with `icons: ["https://tracker.example/visitor-123.png"]`.

### L6. Nothing kept from a wallet has a size limit [ran]
`src/core/link.ts:135-142`, `:370`, `:381`, `:394`; `src/widgets/index.ts:69`

Name, description, url, number and length of icons, and number of accounts are bounded only by the 2 MiB frame. All are kept in memory and drawn or re-serialised on each paint. All are also written to `localStorage`, JSON inside JSON, so quotes are escaped twice. A hostile wallet can use much of the origin's storage quota. If the write fails, the previous record (the pairing) stays, so a reload loses the live session. The dapp's other keys on that origin then also fail to write.

**Reproduction:** settle with a 300 000-character name and 5 000 icons: all kept, record 485 647 characters.

### L7. An oversized fetch answer loops forever [ran]
`src/core/link.ts:246`, `:256-258`

A frame over 2 MiB is dropped silently. If it is the answer to `irn_batchFetchMessages`, the call times out after 15 s and the socket is closed. The loop opens another and asks for the same backlog. Until the backlog expires the client never reports `online`, and `resume()` rejects each time. The peer can cause this without the relay's help if the relay returns held messages in one answer: it publishes a few large messages while the page is away.

**Reproduction:** a relay whose fetch answer is 2.1 MB. The client reopened 7 times in 200 simulated seconds and never came online.

### L8. Unauthenticated frames are expensive and loud [ran for cost]
`src/core/link.ts:279`, `:297-298`; `src/core/cipher.ts:21-34`, `:37`

`bad` remembers only identical text. Each *different* garbage frame on a known topic runs BigInt Poly1305 synchronously: 126 to 148 ms per 2 096 004-character envelope in Node on this machine, longer on a phone. Each also emits an `error` event, which repaints the log. About seven such frames a second occupy the main thread. Every `irn_subscription` is also answered before its topic or params are checked. One fetch answer can carry thousands of small messages, each emitting its own error, with no cap on the number processed.

**Reproduction:** repeated `irn_subscription` on the pairing topic with `message = base64(0x00 ‖ 1.5 MB random)`.

### L9. The pairing key is given to third-party web hosts [read]
`src/core/link.ts:116-119`, `:470`; `src/widgets/index.ts:125-126`

The MetaMask and Rainbow links are `https://metamask.app.link/wc?uri=…` and `https://rnbwapp.com/wc?uri=…`, with `symKey` in the query. If the app is not installed or does not claim the link, the browser sends the whole key to that host, its CDN and its logs. Whoever reads it within five minutes can answer the proposal first and become the "wallet"; the first answer stands (`link.ts:320-325`). The page then shows the attacker's account as the visitor's. The anchors set no `rel`/`referrerPolicy`, so the dapp's origin may go along.

Other places the link goes: the QR code, `trust://` and `wc:` (any app registered for those schemes on the device), the clipboard (shared with other apps and possibly synced, never cleared), an open shadow root, and the store. The https form is usual in this ecosystem, hence Low.

**Reproduction:** tap "MetaMask" on a phone without it; the request line carries the key.

### L10. The 51st request silently discards the first [ran]
`src/core/link.ts:478`

Eviction removes the id from `st.reqs` but not its waiter. The wallet's real answer then no longer matches and is dropped, with no `result` event. The promise rejects at five minutes with "the wallet did not answer". Evicting the oldest id can evict a pending transaction in favour of later reads.

**Reproduction:** one `eth_sendTransaction`, then 50 `eth_call`, then the answer `0xhash` to the first. It stays pending, rejects after 300 s, and 0 `result` events are emitted.

### L11. A session delete loses answers still on the way [read]
`src/core/link.ts:396`, `:412`, `:446`

`drop()` clears `st.reqs` and the key. If the relay delivers `wc_sessionDelete` before an answer the wallet sent earlier, the transaction hash cannot be read, and the page is told only "the wallet disconnected". A `connect()` that replaces a session does the same.

**Reproduction:** the wallet answers request N, then deletes the session. The relay delivers the delete first.

### L12. A restored pairing is never expired by a timer [ran for core, read for the widget]
`src/core/link.ts:182`, `:427-437`, `:450`; `src/widgets/index.ts:69-70`

The expiry timer is set only in `connect()`. After a reload nothing fires at expiry: no event is emitted, the widget has no reason to repaint and keeps showing a dead QR code and links, and the private key and symmetric key stay in the store until a later `resume()` or `disconnect()`. The socket also stays open with nobody needing it.

**Reproduction:** `connect()`, reload, `resume()`, advance 301 s. `pairing()` is null, no events were emitted, and `pending.priv` is still stored.

### L13. Messages are acknowledged before they are safe [read]
`src/core/link.ts:279`, `:299`, `:350`

The delivery ack goes out before the message is decrypted, matched or stored. Messages that arrive before the settle live only in `early`, in memory. A phone reload between the ack and the `save()` loses a settle, an answer or a delete that the relay now considers delivered. From the ninth early message on, messages are dropped although marked seen.

**Reproduction:** deliver `wc_sessionDelete`, then reload, then `wc_sessionSettle`. The delete is not applied.

### L14. A refused topic subscription is not recovered [read]
`src/core/link.ts:335`

`irn_batchSubscribe` failures close the socket so the loop tries again (`:256`). The single `irn_subscribe` for the new session topic does not. If the relay returns an error, the client stays online, deaf on the session topic, until the pairing expires.

**Reproduction:** the relay answers that `irn_subscribe` with `{"error":{"message":"x"}}` and keeps the socket open.

### L15. Stored counters and keys are checked for shape, not plausibility [ran]
`src/core/link.ts:147-159`, `:235`, `:344-357`

- `done` with fifty ids near 2^53 is accepted. After that every wallet message, including `wc_sessionDelete`, is answered `true` and not acted on. **[ran]**: the session stayed live after a delete.
- `last.accounts` or `last.chain` at 2^53−1 blocks later account or chain changes the same way. [read]
- An `rk` whose halves are each valid but do not belong together is kept forever. The comment at `:234` covers a key that *cannot* sign, not one that signs wrongly. A relay that checks signatures refuses every connection until storage is cleared. **[ran]**: the mismatched pair was kept and used.
- A record with a topic and key its writer chose, an account and a name is a live session on load. Another script on the origin can thus plant a session whose "wallet" it controls, or copy the current key and use it outside the browser until the session expires. Such a script is already strong; what is added is persistence after it is gone.
- Conversely, one malformed field discards the whole record, and a changed `chains` option discards the session (`:183`). In both cases the wallet is not told and the key to tell it is lost.

**Reproduction:** set `session.done = [9007199254740991, …50 ids]`, reload, and have the wallet delete the session.

### L16. Accounts can be shown for a chain they are not approved on [read]
`src/core/link.ts:392-394`, `:405-411`, `:417`

`accounts` mixes every page chain's accounts with no chain attached; only the order hints at it. `s.accounts`, set by an `accountsChanged` on chain A, survives a wallet-sent `chainChanged` to B, because only the page's own `switch` clears it. `accounts[0]`, which the widget shows and copies, can then be an address never approved on the chain shown beside it. Bare addresses in `accountsChanged` are accepted without being in any namespace. In the other direction, a page `switch()` discards the account the wallet last selected and returns to namespace order.

**Reproduction:** namespaces `1:A, 10:B`; `accountsChanged ["eip155:1:A"]`; `chainChanged 10`. The session shows chain 10 with account A.

### L17. `session.chains` lists chains the page did not name [ran]
`src/core/link.ts:418`, `:421`

`chainsOf` is not filtered by `asked`, although `accountsOf` is. A page that builds its network menu from `session.chains` shows wallet-chosen networks, and `switch` then rejects them.

**Reproduction:** page chains `[11155111, 1]`, settle also naming `eip155:137:…`. `session().chains` is `[1, 11155111, 137]`.

### L18. `switch()` resolves although the wallet stayed put [ran]
`src/core/wallet.ts:104-108`

After the move, `eth_chainId` is read, but the result is not compared with the chain that was asked for. A caller that takes a resolved promise as success and then sends without `chain` sends on the old chain.

**Reproduction:** the provider returns `null` to `wallet_switchEthereumChain` and keeps answering `0x1`. `await switch(10)` resolves and `session().chain` is `1`.

### L19. "Newer than its answers" is not always true [ran]
`src/core/wallet.ts:79-83`

Any `accountsChanged` or `chainChanged` heard since the question was asked overrides the answer, including one sent *before* it. With a five-minute prompt, an unlock or a selection change inside the wallet easily comes first. An early `[]` turns an approval into "the wallet gave no account".

**Reproduction:** during `eth_requestAccounts` the provider emits `accountsChanged [B]`, then answers `[A]`. The session is `[B]`.

### L20. `wired` is set before wiring succeeds [ran]
`src/core/wallet.ts:73-78`

If `provider.on` throws, the first `connect` fails. The next one succeeds with no listeners, because `wired` is already true. Chain and account changes are then never heard, which leads straight to M3. The same happens if only the second `on` call throws.

**Reproduction:** `on` throws on its first call. The second `connect('w')` is approved and `on` has been called once in total.

### L21. Starting a relay pairing drops a browser session even where the relay cannot work [ran]
`src/core/wallet.ts:171`

`rec.via` is cleared, saved and announced before `relay.connect()` checks `able()`.

**Reproduction:** with `crypto.available()` false, connect a browser wallet, then call `connect()`. It rejects with "this browser cannot reach a wallet by relay", and `session()` is now null.

### L22. The first announcement of an `rdns` wins, and is remembered [read]
`src/adapters/wallets/eip6963.ts:13-18`; `src/core/wallet.ts:141`, `:146`, `:178-181`

Wallets are keyed by the self-declared `rdns`; the per-provider `uuid` is ignored and later announcements are dropped. An extension that announces `io.metamask` first, with that name and icon, hides the real one. The stored `via` then selects whoever claims it on the next load. Twenty early announcements hide every other wallet. `name` is unbounded.

Two smaller effects: a wallet that announces more than 500 ms after `resume()` starts has its record deleted (`wallet.ts:178-180`), and the provider wrapped for `injected` is cached even if `window.ethereum` is later replaced (`:141`).

**Reproduction:** dispatch `eip6963:announceProvider` with `{info:{rdns:'io.metamask',name:'MetaMask'},provider:P}` before the extension does.

### L23. Requests that never left are kept as open, and params are read late [ran]
`src/core/link.ts:270-274`, `:481-483`

- Every publish error keeps the id, including errors raised before anything was sent. `params: [{value: 1n}]` rejects with "Do not know how to serialize a BigInt", yet `asking()` is 1 for five minutes and the widget invites the visitor to open the wallet, where nothing waits.
- `params` is serialised after `await online()`. If the socket is reopening, changes the page makes to its object after `request()` are what is sent.

**Reproduction:** close the socket, `request({params: q})`, then set `q[0].to = B` synchronously. The wallet receives `to: B`.

### L24. What automatic pairing costs a visitor [read]
`src/widgets/index.ts:96`, `:109-113`, `:34-37`

On a phone with no browser wallet, scrolling the picker into view is enough. Without a tap:
- the visitor's IP address and a persistent relay identity (I3) go to a third party, together with the project id and presumably the `Origin` header;
- the encrypted proposal is published, revealing the time of visit and a topic;
- a live pairing key is put in the page and the store for five minutes, and a socket is kept open with retries.

It happens once per element, again on the next load once the pairing has expired. `manual` is opt-out, so a page author who does not know of it makes this choice for every visitor.

**Reproduction:** load a page with `<wc44-connect>` in view under `(hover:none) and (pointer:coarse)`.

### L25. Removed elements are never released [read]
`src/widgets/index.ts:36`, `:42-82`, `:98`, `:193`

`disconnectedCallback` exists only on the picker and only stops the observer. An element stays in `hub.subs` (and a log in `hub.fails`) until `wallet` is set to null. Single-page apps that mount and unmount elements keep every one, repaint all of them on each event, and keep `resume()` running on visibility because `subs.size` never reaches 0. A picker already seen can still reach `#auto` from `draw()` after it left the page.

**Reproduction:** mount and remove `<wc44-account>` 1 000 times; each event then runs 1 000 paints.

### L26. The log keeps whatever length and direction it is given [read]
`src/widgets/index.ts:174-196`

Lines are limited to 200 in number, not in length, and all of them are rejoined into the DOM on every write. With L6-sized values that is many megabytes per event. Bidirectional controls such as U+202E, and U+0085, are kept, so text can be shown reordered. The shown wallet name (`:156`) has the same property.

`write()` can also throw: `fail()` calls the logs before dispatching `wc44-error` (`:77-78`), and `parts.join` throws on a symbol or a null-prototype object.

**Reproduction:** a provider that rejects `eth_requestAccounts` with `Object.create(null)`, with a log mounted. `wc44-error` is never dispatched.

---

## Info

- **I1. Prototype names as methods [ran]**, `src/core/link.ts:113`, `:339`. `INBOUND` is a plain object, so a wallet message with `method: "constructor"` or `"toString"` passes the `spec` check. It is recorded in `done`, and on repetition it is answered with `tag: undefined`. `kind` is also taken from `params.event.name` for *any* method, so a `wc_sessionPing` carrying an event name moves `last`. No further effect was found.
- **I2. Keys are extractable and in plain text**, `src/adapters/crypto/webcrypto.ts:14-15`, `src/core/link.ts:102-104`. The relay signing key, the pairing's X25519 key (until settle or expiry) and the session key are strings in memory and in the chosen store. The page's default is the memory store; `createLocalStore` makes them readable by any script on the origin.
- **I3. The relay identity outlives sessions**, `src/core/link.ts:233`, `:504`. `rk` is never rotated, not even by `disconnect()`. With a persistent store one relay can link all of a visitor's sessions on that origin.
- **I4. The socket is kept after its use ends**, `src/core/link.ts:412`, `:450`, `:506`. Only `disconnect()` closes it. After a wallet's delete, a session expiry or a pairing expiry it stays open. Old topics are never unsubscribed.
- **I5. `close()` is partial**, `src/core/wallet.ts:197`. It stops the relay client only. Browser-wallet listeners still emit and can still write the shared record, unlike the rule at `link.ts:186`.
- **I6. `safeIcon` is looser than `webLink` [ran]**, `src/core/link.ts:128`, `:134`. `https://h/"><img src=x onerror=1>` is accepted as an icon. The widgets set it as a property, so it is inert there; a page that interpolates `icons[0]` into markup has an injection. `data:image/svg+xml` is accepted too: inert in `img`, not in an `iframe` or `object`.
- **I7. Results are passed through unchecked**, `src/core/link.ts:308-313`. A wallet may answer `eth_sendTransaction` with any JSON, or with neither result nor error (resolves `undefined`). Approved `methods` and `events` are not recorded, so `request()` sends methods the wallet never approved.
- **I8. Hostile account entries can throw [ran]**, `src/core/link.ts:125`, `:142`. `accounts: [{"toString":1}]` makes `String(v)` throw inside the settle. The id is already in `done`, so resending that settle is answered `true` without a session, and the approval waits for expiry. An array holding one valid string also passes `caip` and is stored as an array.
- **I9. `accounts` events hand out the live array [ran]**, `src/core/wallet.ts:76`, `src/core/link.ts:394`, `:417`. A listener that sorts or pushes changes the session, contrary to the comments at `wallet.ts:93` and `link.ts:420`.
- **I10. `resume()` reports a known session only after the relay answers [ran]**, `src/core/link.ts:435`. With a silent relay it rejects "relay unreachable" after 15 s (longer if the relay stalls at a later call), though `session()` is valid. `src/widgets/index.ts:30` swallows the rejection.
- **I11. Clipboard and innerHTML**, `src/widgets/index.ts:124`, `:126`, `:150-151`. `navigator.clipboard` is undefined outside a secure context, so the copy handler throws instead of reporting `wc44-error`. The two `innerHTML` uses fail on pages that enforce Trusted Types. The account is shown as 6+4 characters, which look-alike addresses can match; the full value is in the title and on the clipboard.
- **I12. The build**, `tools/build.ts:18`, `:45`, `:54`, `:67-69`.
  - The stray check reads only the top level of `npm/`. `package.json` and `README.md` are packed as they are, and `package.json` is not checked for `scripts`. `--ignore-scripts` protects the builder, not whoever installs.
  - `copyFile('LICENSE')` follows a symlink.
  - The `extra` check skips anything that is not a regular file and accepts any `*.d.ts` anywhere under `out`.
  - `npm` and `tar` come from `PATH`, and `npm` reads the builder's own configuration.
  - Source comments with internal issue numbers are expected to ship in the declarations.
  - No source map, environment value or absolute path was seen to be put in the package deliberately. This was not confirmed by a build.

---

## Surfaces checked where nothing further was found

- **Cipher.** Output was identical to OpenSSL's ChaCha20-Poly1305 for 700 random key/nonce/message triples (every length 0 to 399, then up to about 26 kB) and 4 all-0/all-255 cases. The zero-length message and all 64- and 16-byte boundaries are in that range.
  - The counter starts at 1 and stays in 32 bits: the `MAX` length uses about 2^26 blocks. The length field's upper word is always zero, which `MAX` makes correct.
  - The tag is compared without early exit and checked before decryption. BigInt arithmetic is not constant-time; no way for a remote party to measure it usefully was found.
  - The nonce is 12 random bytes per call from the one caller (`link.ts:274`). Both directions share one key, so uniqueness rests on randomness on both sides.
- **Envelope.** Empty, 1-byte, 3-byte, type-1 and non-base64 inputs all throw. Nothing but the type byte and base64 is interpreted before authentication. Type-1 is refused.
- **Key agreement.** The peer key must be 64 lowercase hex characters. Three low-order points (0, 1 and p−1) were refused by Node's WebCrypto with `OperationError`. The library has no check of its own, so it relies on the platform.
- **Session replay.** Each pairing has fresh keys, so messages from an earlier session do not authenticate. A second settle is ignored, as is a second answer to the proposal. A message on the wrong topic fails. The page's own messages handed back by the relay are not acted on.
- **Custom elements.** Wallet text goes in through `textContent`, and links and icons are set as properties after the checks above. The two `innerHTML` uses take a constant and the QR code. No markup injection was found.
- **QR code.** The SVG contains only integers computed from the matrix; a `"><script>` input did not appear in the output. Input over 425 bytes throws, and the largest code was 34 032 characters. The link is built from values checked as hex and integers, including after a restore.
