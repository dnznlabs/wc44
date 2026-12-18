# Full report: leg "opus"

## What was done, and what was not

All 22 files in scope were read in full. Nothing was fetched and nothing was written into the tree.

A throwaway Node 24 script imported the modules from the tree and drove them with a fake relay, a fake wallet, a fake provider and a manual clock. It was deleted afterwards. Findings marked **[ran]** were reproduced that way. Findings marked **[read]** come from the source only.

Not done:

- **No browser.** The custom elements were reviewed by reading. Nothing was rendered.
- **No real relay or real wallet.** Where a finding depends on how a relay behaves, it says so.
- **The build was not run.** It writes inside the tree, and `package.json`, `tsconfig.dom.json` and `npm/` are not present.
- **No QR decoder.** The block tables were checked by arithmetic only.

## Severity scale

| Level | Meaning |
|---|---|
| Critical | Keys or signatures obtained by an untrusted party with no unusual user action |
| High | An untrusted party makes the visitor sign or send something the page did not ask for, or takes over a session |
| Medium | Realistic conditions lead to a wrong chain, a duplicated transaction, or a session state that is wrong in a way that matters |
| Low | Needs unusual conditions or a hostile peer harming mostly itself; or a privacy, robustness or bounded denial-of-service defect |
| Info | Hardening, or a trade-off worth recording |

No Critical or High finding was made.

## Index

| # | Severity | Location | Finding |
|---|---|---|---|
| 1 | Medium | `src/core/link.ts:501-503`, `:213`, `:253` | A request the wallet already has is reported to the page as failed when the relay's acknowledgement is lost |
| 2 | Medium | `src/core/wallet.ts:102-105`, `:74`, `:186` | The browser-wallet chain guard trusts a cached chain, so a request naming one chain can be sent on another |
| 3 | Medium | `src/core/link.ts:181`, `:188`; `src/adapters/store/local.ts:4-5` | Two tabs overwrite each other's record: a disconnected session comes back and open requests are lost |
| 4 | Low | `src/core/link.ts:494` | The 51st open request makes the oldest one's answer vanish |
| 5 | Low | `src/core/link.ts:117-120`, `:483`; `src/widgets/index.ts:125` | The pairing key goes into the query string of two third-party web links |
| 6 | Low | `src/core/link.ts:132-135`, `:484`; `src/widgets/index.ts:162` | The peer chooses where "Open the wallet to approve" leads |
| 7 | Low | `src/core/link.ts:129`, `:139`; `src/widgets/index.ts:156` | A relay wallet's icon makes the visitor's browser fetch any https host, including a private one |
| 8 | Low | `src/core/link.ts:136-143`, `:370`, `:384`, `:400`; `src/widgets/index.ts:177-193` | No length limit on wallet fields that are stored, emitted, drawn and logged |
| 9 | Low | `src/core/link.ts:249`, `:261` | Held messages over 2 MiB put the client in a reconnect loop that never comes online |
| 10 | Low | `src/core/link.ts:434-446`, `:183`, `:221`, `:475` | A pairing restored after a reload has no expiry timer |
| 11 | Low | `src/core/link.ts:159`, `:236-238` | A stored relay key whose halves do not match is kept forever |
| 12 | Low | `src/core/link.ts:349`, `:360` | The replay filter also discards a genuine `wc_sessionDelete` with a low id |
| 13 | Low | `src/core/wallet.ts:107-111` | A browser wallet's `switch()` resolves when the chain did not change |
| 14 | Low | `src/widgets/index.ts:76-79`, `:177`, `:194` | A provider's rejection value can suppress `wc44-error` |
| 15 | Low | `src/widgets/index.ts:36`, `:58`, `:96-98`, `:109-113` | Auto-pairing contacts the relay unasked, races itself, and outlives removal from the page |
| 16 | Low | `src/core/link.ts:236`, `:516-525`; `src/core/jwt.ts:4-7` | The relay identity is never retired, so the relay can link a visitor across sessions |
| 17 | Low | `src/adapters/wallets/eip6963.ts:17`; `src/core/wallet.ts:145-146` | First announcement wins: a wallet id can be claimed, and the 20 places filled |
| 18 | Low | `src/core/link.ts:411-417`, `:513` | A page's chain switch can put a stale account first |
| 19 | Info | `src/core/link.ts:126`, `:143`, `:354` | An account that cannot be made text throws halfway through a settle, after its id is marked done |
| 20 | Info | `src/core/link.ts:103-105`, `:148-160`; `src/adapters/crypto/webcrypto.ts:14` | Session keys are plaintext in storage, and a well-formed planted record is believed |
| 21 | Info | `src/core/link.ts:261-262` | Nothing but `messages` is read from the fetch answer |
| 22 | Info | `src/core/link.ts:342` | The method table is looked up through the prototype chain |
| 23 | Info | `src/core/ports.ts:45-46` | The cryptography port does not require refusal of a low-order public key |
| 24 | Info | `src/widgets/index.ts:124`, `:150` | `innerHTML` fails under a Trusted Types policy |
| 25 | Info | `tools/build.ts:18`, `:54`, `:67-69` | The package check covers names, not contents |

---

## Medium

### 1. A request the wallet already has is reported as failed when the acknowledgement is lost [ran]

`src/core/link.ts:501-503`, with `:213` and `:253`.

`request()` rejects the page's promise when `publish()` rejects. `publish()` rejects when the relay does not acknowledge within `relayMs` (15 s), and also the moment the socket drops. Neither means the message was not delivered. The code knows this: it keeps the id in `st.reqs` for a late answer. But it removes the waiter, so the caller is told "the relay did not answer" or "relay connection lost" while the wallet is showing a live prompt.

The rejection carries no mark separating "never sent" from "sent, outcome unknown". A page that offers "try again" gets a second transaction. `wallet.ts:49-51` avoids exactly this hazard for browser wallets.

- A hostile relay can do it at will: deliver `irn_publish`, withhold the reply.
- It can also happen without malice. A phone drops the socket when the wallet app comes forward, which may be before the acknowledgement.

**Reproduction:** the relay forwards the `wc_sessionRequest` and never answers the `irn_publish`. At 15 s `request({method:'eth_sendTransaction'})` rejects. The wallet then answers `0xhash`, which arrives only as a `result` event. Closing the socket instead gives an immediate rejection.

### 2. The browser-wallet chain guard trusts a cached chain [ran]

`src/core/wallet.ts:102-105`. The cached value is set at `:89` and moved only at `:69`.

The comment at `:100-101` says a request naming a chain "is refused unless the wallet is on it". What is checked is `s.chain`, the last chain the library heard of. It changes only on a `chainChanged` event or after the page's own `switch()`. `eth_chainId` is not read before a request. `resume()` returns the existing session without asking (`:186`), so returning to the page does not correct it either.

The cached chain is wrong when:

- the provider has no `on`, which `:74` explicitly supports;
- the provider's event is missed, late or suppressed;
- the event's value does not parse. `num()` gives 0 and `:69` drops it silently, leaving the old chain in place rather than marking it unknown.

The page then shows one chain while the wallet signs for another, and naming `chain` does not help. An honest provider without events is enough. The library adds no chain id to the transaction and does not tell the page that its check is only as fresh as the last event.

**Reproduction:** a provider with only `request`, connected on `0x1`. Its `eth_chainId` becomes `0x38`, and the page's chains are `[1,137]`. After `resume()`, `session().chain` is still 1 and `request({method:'eth_sendTransaction',params:[{}],chain:1})` is forwarded.

### 3. Two tabs overwrite each other's record [ran]

`src/core/link.ts:181` (read once) and `:188` (whole state written); `src/adapters/store/local.ts:4-5` (one fixed key); the same pattern at `src/core/wallet.ts:127` and `:132`.

Each client reads the record once at construction and afterwards writes its whole in-memory state. There is no merge, version, lock or `storage` listener. Two tabs of one dapp using `createLocalStore()` is ordinary use. Effects:

- **A disconnected session comes back.** Tab A disconnects and the record is cleared. Tab B still has the session, and its next `save()` writes the topic and key back. A fresh load then shows "connected". Tab B may never hear of the end: the tabs share the relay key, and `jwt.ts:4-7` says the relay does not return a client's own messages to it.
- **Open requests are lost.** Tab B's write drops the ids tab A stored. If tab A then reloads, the wallet's answer matches nothing, so no `result` event fires for a transaction that was sent.
- **The replay state (`done`, `last`) goes backwards** to the older tab's copy.
- **A new session is replaced** by the old one if tab A re-paired.

**Reproduction:** A and B share one store with a settled session. `await A.disconnect()`, and the stored session is null. `await B.switch(137)`, and the stored session is back. A third client built on that store returns a session. Separately, one pending id in the store went to zero after another client's `switch()`.

---

## Low

### 4. The 51st open request makes the oldest answer vanish [ran]

`src/core/link.ts:494`. With 50 ids recorded, a new request deletes the oldest from `st.reqs` but leaves its waiter in `waits`. The wallet's genuine answer then fails the `st.reqs[m.id]` test at `:309` and is dropped, with neither a resolution nor a `result` event. At five minutes the page is told "the wallet did not answer". Ids of unanswered requests stay for the session's life, but they are evicted first, so this needs about 50 newer requests while one is open.

**Reproduction:** 51 calls to `request()`, then the wallet answers the first. Its promise rejects at 300 s and no `result` event fires.

### 5. The pairing key is put in the query string of two web links [read]

`src/core/link.ts:117-120` and `:483`; drawn at `src/widgets/index.ts:125`.

`https://metamask.app.link/wc?uri=…` and `https://rnbwapp.com/wc?uri=…` carry the whole `wc:` URI, including `symKey`. When the app does not intercept the link, the browser loads it as a page. The key then reaches that host, its logs, any redirector, and the browser history. `trust://` and `wc:` go to whichever app registered the scheme. The copy button also puts the same link on the clipboard.

Whoever reads the link within 300 s, before the intended wallet answers, can answer the proposal and become the session's peer, because the first answer stands (`:325`). The page then shows the attacker's account as the visitor's. The links are the ecosystem's convention, and the key is worthless after the first answer or expiry, which limits this to Low.

**Reproduction:** tap "MetaMask" on a phone without the app. The request line sent to `metamask.app.link` contains `symKey%3D…`.

### 6. The peer chooses where "Open the wallet to approve" leads [ran for `wake()`; read for the element]

`src/core/link.ts:132-135` and `:484`; `src/widgets/index.ts:162`.

`redirect.universal` may be any https URL with any path and query. `redirect.native` may be any scheme outside a short deny-list, so `facetime://`, `tel://`, `intent://` or another wallet's scheme all pass. The element draws it as a trusted-looking link whenever a request is open. It does not show the destination, opens in the same tab, and sets no `rel`, so the referrer policy is the page's. The dapp's tab is replaced by a page the peer chose, at the moment the visitor expects an approval. The peer is whoever answered the pairing, which finding 5 widens.

**Reproduction:** settle with `controller.metadata.redirect = {universal:'https://evil.example/login?x=1'}`, then call `request()`. The link's `href` is that URL. With `native:'facetime://'` also present, `wake()` returns `facetime://`.

### 7. A relay wallet's icon fetches any https host [ran for the filter; read for the element]

`src/core/link.ts:129` and `:139`; drawn at `src/widgets/index.ts:156`.

`safeIcon` accepts any https host, and the account element loads `icons[0]` with no action by the visitor. The peer learns the visitor's IP address, user agent and when the page is open, on every redraw that is not cached. It can also aim a blind GET at a host on the visitor's network, subject to the certificate and the browser's private-network rules. This contradicts `link.ts:2-3`, "a page that uses it contacts the relay host only". Browser-wallet icons are already limited to `data:` (`wallet.ts:10`).

**Reproduction:** settle with `controller.metadata.icons = ['https://192.168.1.1/reboot']`. `session().wallet.icons` contains it and it becomes the `src`.

### 8. No length limit on wallet fields [ran for the record; read for the log]

`src/core/link.ts:136-143`, `:370`, `:384`, `:400`; `src/widgets/index.ts:177-193`.

The only bound is the 2 MiB frame. `name`, `description`, `url`, the number and size of `icons`, and the number of accounts are unlimited. They are written to `localStorage` on every `save()`, cloned by every `session()` call, and stringified by every element on every event. Consequences:

- **Storage.** The record can consume the origin's quota, so the dapp's own writes fail. Once `store.set` throws, the previous record stays, and later changes (chain, `done`, `reqs`) are lost at the next reload.
- **The log.** It is limited to 200 lines, not in length. `accounts`, `session`, `late answer` and `error` lines can each be over a megabyte, and the whole text is rejoined and redrawn for each new line.

**Reproduction:** a settle whose `name` is 1.4 million characters gives a record of 1,400,712 characters. One `accountsChanged` with 30,000 addresses raises it to 2,750,769.

### 9. Held messages over 2 MiB cause an endless reconnect loop [ran]

`src/core/link.ts:249` and `:261`.

A frame over 2,097,152 characters is dropped without reading its id. If that frame is the reply to `irn_batchFetchMessages`, the call times out after 15 s and the socket is closed. The loop opens another and asks for the same messages. The client never emits `online` and `resume()` rejects, for as long as the relay holds them. Nothing falls back to opening without the fetch, and the page sees only a generic timeout. Whether a given relay would send a reply this large depends on its own paging, which could not be checked here.

**Reproduction:** two held, authentic `wc_sessionPing` messages with 900,000 characters of padding each. Over 372 s of simulated time the client reopened 6 times with no `online` event.

### 10. A pairing restored after a reload has no expiry timer [ran]

`src/core/link.ts:434-446`. The timer at `:463` exists only in the client that called `connect()`.

After a reload, nothing runs when the restored pairing expires:

- no `error` event is emitted;
- the pairing's private key and symmetric key stay in storage;
- the socket stays open, although `:220` says the relay is not kept listening once nobody needs it;
- the picker is not told to repaint, so a dead QR code stays on screen until some other event.

A related gap: when `connect()` fails because the relay refused the publish, the `catch` at `:475` clears the pairing but does not call `idle()`, so that socket also stays open.

**Reproduction:** `connect()`, build a new client on the same store, `resume()`, advance 400 s. `pairing()` is null, no error was emitted, the socket is open and `pending` is still stored.

### 11. A stored relay key whose halves do not match is kept forever [ran for retention]

`src/core/link.ts:159` and `:236-238`.

Only the base64 shape of `rk.pub` and `rk.priv` is checked. The key is replaced only when signing throws. If both halves are individually valid but belong to different pairs, signing succeeds and the JWT names the wrong key. A relay that verifies it will refuse every connection. Neither `connect()` nor `disconnect()` replaces the key, so relay pairing stays broken on that browser until storage is cleared. A partial write or any script on the origin can cause it.

**Reproduction:** store `{"rk":{"pub":<A.pub>,"priv":<B.priv>},"pending":null,"session":null,"reqs":{}}`. After `connect()` the same mismatched pair is still stored.

### 12. The replay filter also discards a genuine `wc_sessionDelete` [ran]

`src/core/link.ts:349`, and `:360` for updates and events.

Once 50 ids are kept, any message with an id below the smallest is answered `true` and ignored. That includes a delete seen for the first time. The assumption is that a wallet's ids always rise. A phone whose clock is corrected backwards, or a wallet with another id scheme, breaks it. The wallet is told its delete was accepted while the page stays "connected" for up to a week. A delete is terminal and its topic is never reused, so replaying one is harmless and it does not need this filter. The same applies at `:360`: after one message with a very high id, later account and chain changes are acknowledged and dropped.

**Reproduction:** settle with id `N`, send 50 pings with ids `N+100…N+149`, then `wc_sessionDelete` with id `N+1`. `session()` is still set.

### 13. `switch()` resolves when the chain did not change [ran]

`src/core/wallet.ts:107-111`. The answer to `eth_chainId` goes to `on()`, which silently ignores an unusable value and accepts any other chain. The promise resolves in both cases. A page that does `await switch(137); await request({method:'eth_sendTransaction',…})` without naming `chain` can send on the old chain, if that is one of the page's own. The documentation says the `chain` event marks the change, but a resolved promise reads as success.

**Reproduction:** a provider that answers `wallet_switchEthereumChain` with `'ok'` and then `eth_chainId` with `'garbage'`. `switch(137)` resolves and `session().chain` is still 1.

### 14. A provider's rejection value can suppress `wc44-error` [read; the throwing expression was run]

`src/widgets/index.ts:194`, `:177` and `:76-79`.

`fail()` calls each log's handler before dispatching the event. The handler passes a non-`Error` value to `write()`, where `parts.join(' ')` throws for a value that cannot become text. The throw leaves `fail()` before `dispatchEvent`, so a page that has a log element never gets `wc44-error` for that failure.

**Reproduction:** with a `wc44-log` on the page, a provider whose `eth_requestAccounts` returns `Promise.reject(Object.create(null))`.

### 15. Auto-pairing: what it costs, and where it misbehaves [read]

`src/widgets/index.ts:109-113`, `:96-98`, `:36` and `:58`.

**Cost to a visitor.** On a touch device with no browser wallet, seeing the picker is enough to:

- open a socket to a third party, giving it the visitor's IP address, the `projectId` and a relay key that persists with a persistent store (finding 16);
- write a private key and a symmetric key to the store;
- hold or retry the connection for five minutes.

No consent is asked. The `manual` attribute turns this off; the default is on.

**Two pickers on one page pair twice.** Both wait on the same `resume()`. `pairing()` is still null while the first is making keys, so both call `connect()`. The first fails with "a new pairing was started" and fires `wc44-error`.

**Removal from the page does not stop an element.** `disconnectedCallback` disconnects only the observer. The element stays in `hub.subs`, so it keeps repainting, can still auto-pair if it had been seen but had not yet tried, and keeps `made.subs.size` above zero. The resume at `:36` therefore continues to contact the relay for a wallet no element shows, contrary to the comment at `:35`. A framework that mounts and unmounts elements without setting `wallet = null` accumulates them.

**Reproduction:** place two `<wc44-connect>` with the same wallet on a phone-sized touch page. Separately: set `wallet`, call `remove()`, and toggle page visibility.

### 16. The relay identity is never retired [read]

`src/core/link.ts:236` and `:516-525`; reason given at `src/core/jwt.ts:4-7`.

`rk` is made once and kept through `disconnect()`, through new pairings and after session expiry. With `createLocalStore()` the relay sees one stable `did:key` for that visitor on that dapp for as long as storage lasts. It can link sessions with different wallets and visits that never connected (finding 15). The stated reason for keeping it, not receiving one's own messages, applies only while a pairing or session is alive.

**Reproduction:** `connect()`, `disconnect()`, reload, `connect()`. The `iss` claim in both JWTs is the same.

### 17. First announcement wins in EIP-6963 discovery [read]

`src/adapters/wallets/eip6963.ts:17`; `src/core/wallet.ts:145-146` and `:185`.

- **A claimed id.** The first provider to announce an `rdns` keeps it for the page's life, and later ones with the same `rdns` are dropped silently. An unrelated extension that announces `io.metamask` first replaces the real one in the list, with any name and icon. It is also what `resume()` picks for a record naming that id. EIP-6963 gives no authentication, but the library hides the conflict instead of listing both.
- **Filled places.** Twenty announcements with made-up ids stop any later wallet from being listed.
- **A stale provider.** `made` caches by id, so if `window.ethereum` is replaced after an `injected` connection, connecting again still uses the old object.

**Reproduction:** before the real wallet announces, dispatch `eip6963:announceProvider` with `info.rdns='io.metamask'` and another provider.

### 18. A page's chain switch can put a stale account first [read]

`src/core/link.ts:411-417`, called from `:513`.

An `accountsChanged` sets `s.accounts`. When the page calls `switch()`, that list is deleted and the accounts come from the namespaces again. If the visitor had moved to account B and the wallet did not also send a `wc_sessionUpdate`, `accounts[0]` goes back to A, and the page is told so by an `accounts` event. The wallet did not change account, so it has no reason to correct it. The comment at `:413-414` shows this is deliberate, but the result is a `from` the visitor had moved away from.

**Reproduction:** settle with account A on chains 1 and 137, send `accountsChanged` `[B]` with `chainId:'eip155:1'`, then `switch(137)`. `accounts[0]` is A.

---

## Info

### 19. An account that cannot be made text throws halfway through a settle [ran]

`src/core/link.ts:126` and `:143`. `String(v)` throws for `{"toString":null,"valueOf":null}`. In a settle this happens after `done.push(m.id)` at `:354`, so a resend with the same id is answered `true` although no session exists. The page waits until the pairing expires. `bare ? String(a)` at `:400` has the same flaw. Only the wallet can cause it, and it harms only its own pairing.

**Reproduction:** a settle whose `accounts` includes that object. An `error` event fires and there is no session. A clean settle with the same id gets `result:true`, and there is still no session.

### 20. Keys in storage, and a planted record is believed [read]

`src/core/link.ts:103-105` and `:148-160`; `src/adapters/crypto/webcrypto.ts:14` (`extractable: true`).

The session key, the pairing key, the X25519 private key and the Ed25519 private key are stored as plaintext. One read by a script on the origin allows use of the session from elsewhere for up to a week, after that script is gone.

In the other direction, a planted record with a chosen topic, key, peer and accounts passes every check in `stored()`. The page then resumes a session with the planter's "wallet". The one-week limit at `:186` counts from each load, and the peer can send `wc_sessionExtend`, so it can persist. A script on the origin is already inside the trust boundary; what this adds is persistence after the script is removed. `HEX.test()` also accepts a one-element array, because it coerces to text.

**Reproduction:** write a settled session with a known `topic` and `key` to the `wc` field of `localStorage['wc44']` with `via:'relay'`, then load the page.

### 21. Nothing but `messages` is read from the fetch answer [read]

`src/core/link.ts:261-262`. If the relay pages its answer and marks that more is waiting, the rest is not asked for, and the client announces `online` as if it had caught up. Whether the relay does this could not be checked offline.

**Reproduction:** answer the fetch with `{"messages":[…],"hasMore":true}`. No second fetch is sent.

### 22. The method table is looked up through the prototype chain [ran: no effect seen]

`src/core/link.ts:342`. `INBOUND[m.method!]` with `method:'constructor'` finds `Object`, so the unknown-method guard does not stop it. The message uses up a place in `done` and reaches no branch. `keys()[topic]` at `:292` has the same shape: a relay topic of `constructor` gives a function as the key, decoding throws, and the result is only an `error` event.

**Reproduction:** an authenticated `{"id":N,"method":"constructor"}` after the settle.

### 23. The cryptography port does not require refusal of a low-order key [read]

`src/core/ports.ts:45-46`. `link.ts:327` checks only that the peer's key is 64 lowercase hex digits, and relies on the adapter to refuse a key that gives an all-zero secret. To my knowledge WebCrypto's X25519 does that, so the supplied adapter is sound. An adapter handed in by a page is not told it must. With one that does not, the session key is a public constant and the relay could read the session.

**Reproduction:** `responderPublicKey` of 64 zeros, with a custom `Cryptography` that does not check the result.

### 24. `innerHTML` fails under Trusted Types [read]

`src/widgets/index.ts:124` and `:150`. Both strings are safe (see below). On a page with `require-trusted-types-for 'script'` the assignment throws inside `draw()`. `#key` is already set at that point (`:71`), so the element is not redrawn until its state changes.

**Reproduction:** serve the page with that policy and start a pairing.

### 25. The package check covers names, not contents [read]

`tools/build.ts:18`, `:54` and `:67-69`. The checks limit which files are under `npm/`, and `npm/lib` is rebuilt each time. What is inside `README.md` and `package.json` is not looked at. `npm` and `tar` are taken from `PATH`, and `npm` reads the user's own configuration, which the `.npmrc` check on `npm/` does not cover. The compiler options come from `tsconfig.dom.json`, which is outside the scope, though a source map or build-info file it caused would be caught at `:54`. No path by which a build-machine file or variable enters the package was found.

**Reproduction:** add a private note to `npm/README.md`. The build packs it without comment.

---

## What was checked on each surface, beyond the findings

**The cipher.** Output matched Node's `chacha20-poly1305` for every length from 0 to 400, and for 1 MiB and 2 MiB + 7 bytes of `0xff` with an `0xff` key **[ran]**. That covers the zero-length message and the 16- and 64-byte boundaries. Flipping a bit in the first byte of the tag was refused at each length from 0 to 400.

- Block 0 makes the Poly1305 key and data starts at counter 1. The maximum length uses about 2^26 blocks, so the counter cannot wrap.
- The clamp, padding, little-endian lengths and final reduction are correct. The associated-data length is always zero.
- The tag comparison does not exit early. The `BigInt` arithmetic is not constant-time, and no practical way to use that here was found.
- Decryption happens only after the tag is verified.
- The one caller that seals (`link.ts:277`) takes 12 fresh random bytes each time.

**The envelope.** Only type 0 is read. Type 1 and every other type are refused. Short input throws before any slice is used. Nothing but the base64 and the type byte is handled before authentication. The type byte is not authenticated, but no other value is accepted.

**Key agreement.** Keys are made per pairing, and the pairing's private key is dropped from the record at settle. The first answer stands. The relay cannot forge an answer. Both directions share one key, so it can reflect the client's own messages, but no reflected message was found to have an effect: requests and proposals are not inbound methods, and the client's own delete goes out as the topic is forgotten.

**Which chain, over the relay.** Every place that sets `s.chain` was followed: settle, update, `chainChanged`, `switch()` and load. All are limited to the page's own chains that the wallet approved. A wallet can move the session between those at will, so a request without `chain` goes to whichever is current; the page is told by an event. No path to a chain the page did not name was found. For a browser wallet, see findings 2 and 13.

**The state machine.**

- A second settle is ignored, or only re-acknowledged if it repeats the first.
- Messages before the settle are held, at most eight.
- Messages from an earlier session use a topic whose key is gone.
- Extends only lengthen, up to a week.
- Updates and events are ordered by id.

**Matching answers.** An id must be a safe integer recorded in `st.reqs`, on the session's topic. An answer never asked for is dropped. A repeated answer finds nothing. A late one becomes a `result` event. The result value itself is passed to the page unchecked, typed `unknown`.

**The relay as an adversary.** Calls time out, an opening has a limit, and retries back off to 30 s. `seen`, `bad` and `early` are bounded. Each malformed frame costs an `error` event and a repaint of every element, with no rate limit.

**The elements.** Two places set markup from a string: the QR code and a constant icon. All wallet and provider text goes in as `textContent` or as a property. The copied account matches an address pattern. No script injection was found.

**The QR code.** The text enters only as bits. The SVG string is built from numbers and constants, so input cannot add markup. The size is limited: 425 bytes is the longest accepted, giving about 34 KB of SVG, and longer text throws **[ran]**. The block tables add up to the correct codeword totals for versions 7 to 13.
