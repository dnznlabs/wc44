# Leg report: opus

## What ran, and what did not

- All 22 scoped files were read in full. Nothing in the tree was changed (`git status` clean afterwards). No network, no subagents.
- A throwaway Node 24 harness, kept outside the tree and deleted afterwards, imported the modules directly and drove them with a fake relay, wallet, provider and clock. Findings marked **[run]** were reproduced with it; **[read]** means established from the source only.
- **Not run:** the custom elements (no browser or DOM here), `tools/build.ts` (its dependencies, `npm/` and `tsconfig.dom.json` are not in the tree), and X25519/Ed25519 in any real browser. Claims about a real relay's behaviour are from memory of the protocol.

## Severity scale

- **High**: an untrusted party alone gets a signature, a key or script execution, or sends a request to the wrong chain, against a normally behaving visitor.
- **Medium**: a guarantee about where a request goes, or whether it was sent, is broken under realistic conditions or by one untrusted party, but the wallet's own prompt still stands in the way.
- **Low**: limited harm, an unusual precondition, denial of service beyond the relay simply refusing, or a privacy cost.
- **Info**: a design property or hardening gap worth recording.

No finding was rated High.

| # | Severity | Location | Finding |
|---|---|---|---|
| 1 | Medium | `src/core/wallet.ts:69,74,102` | Browser-wallet chain guard trusts a stale chain; requests go to a chain the page did not name |
| 2 | Medium | `src/core/link.ts:500` | A lost publish acknowledgement reports a delivered transaction as failed |
| 3 | Low | `src/core/wallet.ts:108` | `switch()` resolves although the wallet did not move |
| 4 | Low | `src/core/link.ts:295` | Duplicate filter is bypassed by whitespace in the base64 |
| 5 | Low | `src/core/link.ts:270` | Held messages are handled serially, so a relay can hold `resume()` for as long as it likes |
| 6 | Low | `src/core/link.ts:248` | A fetch answer over 2 MiB is dropped silently and the session cannot come online |
| 7 | Low | `src/core/link.ts:337` | A refused subscribe leaves the client online but deaf to the session |
| 8 | Low | `src/core/link.ts:445` | A pairing restored after a reload has no expiry timer |
| 9 | Low | `src/core/link.ts:187` | A second tab writes a disconnected session and its key back |
| 10 | Low | `src/core/link.ts:135,142` | No size limit on wallet fields, which can fill the origin's storage |
| 11 | Low | `src/core/link.ts:484` | `wake()` sends the visitor wherever the wallet says |
| 12 | Low | `src/core/link.ts:117,483` | The pairing key is sent in the query string of third-party https links |
| 13 | Low | `src/widgets/index.ts:156` | A relay wallet's icon is fetched from a host it chose |
| 14 | Low | `src/widgets/index.ts:109` | Automatic pairing contacts the relay without a gesture |
| 15 | Low | `src/core/link.ts:400,423` | Accounts approved on one chain are shown for another |
| 16 | Low | `src/core/link.ts:395,492` | The default chain of a relay request can be moved by the wallet, at a time the relay picks |
| 17 | Low | `src/adapters/wallets/eip6963.ts:17` | First announcer owns an `rdns`, also across reloads; 20 announcements shut out the rest |
| 18 | Low | `src/core/link.ts:300` | Unauthenticated 2 MiB frames block the page's main thread |
| 19 | Low | `src/core/link.ts:187` | Session, agreement and sign-in private keys are stored in clear |
| 20 | Info | `src/core/link.ts:409` | Every `wc_sessionExtend` adds a long timer |
| 21 | Info | `src/core/link.ts:368,328` | Socket is kept open after a refused or declined pairing |
| 22 | Info | `src/widgets/index.ts:98` | Removed elements stay subscribed and can still resume or pair |
| 23 | Info | `src/core/link.ts:312` | An answer with neither result nor error resolves as success |
| 24 | Info | `src/core/link.ts:147-159` | Stored records that pass the check but break the client |
| 25 | Info | `src/widgets/index.ts:177-178` | The log is bounded in lines, not in size, and keeps bidi characters |
| 26 | Info | `tools/build.ts:18,54` | The package check covers names, not contents |

---

## Medium

### 1. The browser-wallet chain guard trusts a stale chain
**`src/core/wallet.ts:69`, `:74`, `:91`, `:98-103`, with `:169`** · [run]

`request()` compares `chain` with `s.chain`, the last chain the library *heard*. It never asks `eth_chainId` before sending. The comment at `:98` says a request that names a chain "is refused unless the wallet is on it". Three ways that fails, each ending with the page showing chain 1 and the request reaching a provider on chain 137, which the page never listed (`chains: [1, 10]`):

- **(a) Provider with no `on`.** `:74` supports this case and wires nothing. Reproduction: connect with `eth_chainId` = `0x1`, the visitor changes the wallet to `0x89`, then `request({ method: 'eth_sendTransaction', chain: 1 })`. It was sent on `0x89`.
- **(b) Unreadable `chainChanged`.** `num()` returns 0 and `on()` returns early (`:69`), so the old chain stays trusted. Reproduction: `emit('chainChanged', { chainId: '0x89' })`, then the same request. It was sent on `0x89`. A chain that cannot be read should not count as no change.
- **(c) An event in the commit gap.** `open()` sets `s` at `:89`, but `rec.via` is set in a later microtask at `:169`. Between the two, `live()` is false and `on()` drops the event; `moved` was already read at `:84`. Reproduction: the provider emits `chainChanged('0x89')` two microtasks after `eth_chainId` resolves. No `chain` event fired, the session said 1, and the request was sent on `0x89`. Delays of 0, 1, 3, 4 and 5 microtasks were handled. An `accountsChanged` in the same gap is recorded only in `heard` and lost the same way, including an empty list that withdraws every account.

Not High, because the wallet's own prompt normally shows the chain and (b) and (c) need an odd or hostile provider. (a) needs only a minimal one.

### 2. A delivered transaction is reported as failed when the relay's acknowledgement is lost
**`src/core/link.ts:500`, with `:212` and `:252`** · [run]

The request promise is rejected when `irn_publish` is not acknowledged within `relayMs` (15 s), or when the socket closes first. The wallet may already hold the message and have its prompt open for five minutes. `wallet.ts:49-51` names this hazard for browser wallets ("an answer thrown away could be a transaction sent twice"); the relay path has it.

- **Reproduction, hostile relay:** forward the `irn_publish` of a `wc_sessionRequest` to the wallet and never answer the call. The wallet had the request; the page got `the relay did not answer` at 15 s; the wallet's later `0xhash` arrived only as a `result` event.
- **Reproduction, ordinary phone:** drop the socket after the publish and before its acknowledgement, as a phone does when the wallet app comes to the front. The page got `relay connection lost` at once.

The error has no `code`, and nothing separates "never sent" from "sent, outcome unknown", although the client knows which it is (`sent`, `:499`). A page that offers a retry raises a second `eth_sendTransaction` while the first is pending. The visitor must still approve both.

---

## Low

### 3. `switch()` resolves although the wallet did not move
**`src/core/wallet.ts:108`** · [run]

After the switch call, `on(await ask('eth_chainId'))` records the answer, but nothing compares it with the chain requested.
**Reproduction:** the provider answers `wallet_switchEthereumChain` with `null` and stays on `0x1`. `await switch(10)` resolved, and the following `request({ method: 'eth_sendTransaction' })` with no `chain` was sent on chain 1. An unreadable `eth_chainId` answer also resolves.

### 4. The duplicate filter is bypassed by whitespace
**`src/core/link.ts:295`, with `src/core/bytes.ts:9`** · [run]

`seen` is keyed on the last 24 characters of the base64 text, and `atob` ignores ASCII whitespace. The relay can therefore make any number of "new" copies of an authentic message without the key.
**Reproduction:** deliver one genuine `wc_sessionPing` again with 1 to 20 trailing spaces. The client published 20 replies; 20 exact copies produced none.

The stored `done` ids stop an action being repeated, so the effects are:
- one encryption and one publish for each copy;
- `delay = 0` at `:303`, which undoes the reconnect backoff. A relay that sends one copy and then drops the socket got 36 connections in a simulated 300 s, against 13 without the copy;
- an amplifier for finding 5.

### 5. The relay decides how long `resume()` takes
**`src/core/link.ts:270`, reached from `:445`, `:465`, `src/core/wallet.ts:178`** · [run]

`online()` awaits every held message in turn. An authentic request makes the client publish a reply and wait up to 15 s for its acknowledgement. There is no overall deadline and no limit on the number of held messages.
**Reproduction:** answer `irn_batchFetchMessages` with 40 respaced copies of one old message and never acknowledge a publish. `resume()` took 386 simulated seconds and 25 sockets. The time grows with the number of copies, and thousands fit in a 2 MiB frame. `Wallet.resume()` shares the one promise, so every later caller waits too, as does the picker's automatic pairing.

### 6. An oversized fetch answer is dropped silently
**`src/core/link.ts:248`, with `:260`** · [run]

A frame over 2,097,152 characters is discarded without a word. If it was the answer to `irn_batchFetchMessages`, the call times out, the socket is closed and the loop asks for the same backlog again.
**Reproduction:** a fetch answer holding one 2,100,000-character message. `resume()` rejected with `the relay did not answer`, and ten connections in 300 s never reached `online`. The session is unusable until the backlog expires or the user disconnects. A wallet's large genuine answers can cause this without a hostile relay.

Related [read]: `hasMore`, which the protocol's fetch answer carries as I remember it, is never read, so messages beyond the first page wait for a later reconnect.

### 7. A refused subscribe leaves the client deaf to the session
**`src/core/link.ts:337`** · [run]

In `connect()` a failed subscribe withdraws the pairing, and in `online()` it closes the socket. In `proposed()` it only becomes an `error` event.
**Reproduction:** answer the `irn_subscribe` for the session topic with `{ error: { message: 'nope' } }`. The socket stayed open and there was no retry in the following 60 s, so a settle cannot be heard. The visitor has approved in the wallet while the page waits for the pairing to expire.

### 8. A pairing restored after a reload never expires on screen
**`src/core/link.ts:445`; the only timer is set at `:463`** · [run]

`resume()` restores the timer of a session but not of a pairing.
**Reproduction:** `connect()`, reload, `resume()`, wait 400 s. No `error` event fired, the socket was still open, and the pairing's X25519 private key and symmetric key were still in the store. `pairing()` does return null, but the widget repaints only on an event, so it keeps showing a dead QR code and links [read].

### 9. A second tab brings a disconnected session back
**`src/core/link.ts:187`, store read once at `:180`, `src/adapters/store/local.ts:5`** · [run]

Each client reads the record once and afterwards writes its whole in-memory state. Nothing re-reads it or listens for `storage` events.
**Reproduction:** tabs A and B share `createLocalStore()`. A disconnects and the stored session is null. B becomes visible, which calls `resume()` and `save()`. The stored session and its key were back, and B still reported it connected.

The same overwrite can erase a new session made in the other tab, unanswered request ids, and the `done` and `last` replay markers.

### 10. No size limit on wallet fields
**`src/core/link.ts:135-142`, stored at `:372`** · [run]

`name`, `description`, the number and length of `icons`, `url`, `redirect` and the account list are checked for form, not length. Only the 2 MiB frame limit applies.
**Reproduction:** a `wc_sessionSettle` with a 1,400,000-character `metadata.name` was accepted and wrote a 1,400,717-character record. `localStorage` is commonly limited to about 5 MB per origin, so this can make the dapp's *own* `setItem` calls fail. Every `save()` rewrites it synchronously and every `session()` copies it; the account widget does both that copy and a `JSON.stringify` on each event.

### 11. `wake()` sends the visitor wherever the wallet says
**`src/core/link.ts:131,134,484`; drawn at `src/widgets/index.ts:162`** · [run] for the value, [read] for the widget

Any `https` host and any bare scheme outside a short blocklist pass.
**Reproduction:** a settle whose `redirect.universal` is `https://evil.example/approve`; `wake()` returned exactly that. `native: 'tel://'` was returned too.

The widget labels the link "Open the wallet to approve" and shows no host, at the moment the visitor expects an approval page. It opens in the dapp's own tab, with no `rel`. The wallet's `metadata.url` (`widgets/index.ts:157`) likewise appears under whatever name the wallet chose. The attacker must be the paired wallet, for example through finding 12.

### 12. The pairing key is sent in third-party https URLs
**`src/core/link.ts:117-118`, `:483`; drawn at `src/widgets/index.ts:125`** · [read]

The MetaMask and Rainbow links put the whole `wc:` URI, with `symKey`, in the query string of `https://metamask.app.link/wc?uri=` and `https://rnbwapp.com/wc?uri=`.
**Reproduction:** follow either link on a phone where the app does not intercept it. The browser requests that URL, and the host, its logs and the browser history get the key. `trust://` and `wc:` links go to whichever app registered the scheme, and "Copy the pairing link" puts the key on the system clipboard.

For up to five minutes, whoever holds the link and reaches the relay can answer first and *become* the wallet, because the first answer wins (`:324`). The page then shows the attacker's account, which matters where a dapp credits or pays "the connected account". This is how the WalletConnect ecosystem's links work, and the key grants nothing over the real wallet.

### 13. A relay wallet's icon is fetched from a host the wallet chose
**`src/widgets/index.ts:156`, allowed by `src/core/link.ts:128`** · [read]

`wallet.ts:9` refuses remote icons for browser wallets; a relay wallet's are loaded.
**Reproduction:** a settle with `icons: ['https://evil.example/beacon?v=1']` was kept as-is in `session().wallet.icons` [run], and the widget sets it as an `img` `src`. The host learns the visitor's IP address and user agent, again on each reload and, if the answer is uncacheable, potentially on each repaint, because `paint()` builds a new `img`. `referrerPolicy` hides only the page. It also contradicts `link.ts:2-3`, "a page that uses it contacts the relay host only".

### 14. The picker pairs without being asked
**`src/widgets/index.ts:109-113`** · [read]

On a touch device with no browser wallet, scrolling `<wc44-connect>` into view starts a pairing unless `manual` is set.
**Reproduction:** open such a page on a phone and touch nothing. The relay operator receives the visitor's IP address, the project id, the `Origin` header a browser sends with a WebSocket, and a `did:key` that is kept across loads when the store persists (`link.ts:235`), so visits can be linked. It also starts a five-minute pairing whose key is in an open shadow root, keeps a socket with retries, and produces a "pairing expired" error the visitor never caused. It repeats on each load with no pairing on offer.

### 15. Accounts from one chain are shown for another
**`src/core/link.ts:400`, `:423`** · [run]

`Session.accounts` is a flat list with no chain attached, although the wallet approves accounts for each chain.
**Reproduction:** settle with `eip155:1:0xaa…` and `eip155:10:0xbb…`; `accounts` is `[0xaa…, 0xbb…]` with `chain: 1`. Then send `accountsChanged` with `['eip155:10:0xbb…']`. The session became `accounts: [0xbb…]`, still `chain: 1`. The page now shows as current, and will use as `from` on chain 1, an account approved only on chain 10. For a contract wallet that address may not be controlled by the same party on chain 1.

### 16. The default chain of a relay request can move underneath the page
**`src/core/link.ts:395`, `:383`, `:492`** · [read]

A request with no `chain` uses `s.chain` at the moment of the call. A `chainChanged` event or an update may move that among the page's approved chains.
**Reproduction:** with `chains: [1, 10]`, the wallet goes to 10 and back to 1. The relay delivers the first event just before the page's call and withholds the second. A transaction built for chain 1 is sent with `chainId: 'eip155:10'`. The page is told by `chain`, and a wallet cannot move it off the named chains, so only pages that omit `chain` are exposed.

### 17. The first announcer owns an `rdns`
**`src/adapters/wallets/eip6963.ts:17`; used by `src/core/wallet.ts:149`, `:181-184`** · [read]

Wallets are identified by `rdns`, which anyone can claim, and the first claim is kept. EIP-6963's per-load `uuid` is ignored, so a later wallet with the same `rdns` is hidden rather than shown beside it.
- **Reproduction (impersonation):** another extension announces `{ rdns: 'io.metamask', name: 'MetaMask' }` before MetaMask does. Only the impostor is listed. On a later load, `resume()` attaches the saved session to it with no prompt, and the dapp's requests go there.
- **Reproduction (crowding out):** announce twenty invented `rdns` values first; `found.size < 20` then drops every real wallet.

A script in the page's own origin could do worse; the case that matters is a second extension.

### 18. Garbage frames block the main thread
**`src/core/link.ts:248`, `:300`, `src/core/cipher.ts:45-53`** · [run]

Poly1305 uses BigInt, synchronously, over anything the relay sends on a known topic.
**Reproduction:** send distinct frames whose `message` is 2,096,000 base64 characters starting with a zero byte. Each took 77 to 93 ms to reject on this machine, so a little over ten a second leaves the whole dapp page unresponsive. Each also emits an `error` event. This is listed because it freezes the page, not only the relay feature.

### 19. Private keys are stored in clear
**`src/core/link.ts:187`, `src/adapters/crypto/webcrypto.ts:14-15`, `src/adapters/store/local.ts:5`** · [read]

With `createLocalStore()`, the session `symKey`, the pairing's X25519 private key and the Ed25519 sign-in key are readable text.
**Reproduction:** `localStorage.getItem('wc44')` from any script on the origin. With `symKey`, a one-time read lets someone decrypt the session's traffic and publish `wc_sessionRequest` messages from elsewhere, after the script is gone, until the session ends.

The keys are also kept longer than needed. `p.priv` stays after the session key is derived (`:334`), and an expired pairing or session is erased only when a page next runs `resume()`. The two asymmetric keys could be non-extractable `CryptoKey` objects in IndexedDB; the symmetric one cannot be while the cipher is the library's own. The default store is in memory and is not affected.

---

## Info

### 20. Every extension adds a timer
**`src/core/link.ts:409`** · [run]
An extension with a new expiry sets another timer without cancelling the last. **Reproduction:** 300 `wc_sessionExtend` messages, each one second later than the one before, left 301 timers more than an hour away. The wallet can add one for each second up to the one-week limit.

### 21. The socket stays open after a refused or declined pairing
**`src/core/link.ts:368`, `:328`** · refused settle [run], decline [read]
These branches do not call `idle()`, contrary to `:219`. **Reproduction:** a settle offering only `eip155:137` to a page on 1 and 10; 400 s later there was no session and no pairing, and the socket was still open. The expiry timer calls `idle()` only if that pairing is still pending.

### 22. Removed elements stay subscribed
**`src/widgets/index.ts:98`, `:36`, `:112`** · [read]
`disconnectedCallback` stops the observer but does not take `paint` out of `hub.subs`. **Reproduction:** remove `<wc44-account>` from the document and bring the tab back to the front; `subs.size` is still 1, so the hub calls `resume()`, contrary to the comment at `:35`. A `<wc44-connect>` removed while its `#auto` promise is pending still starts a pairing. Elements that are repeatedly created are never released while the wallet lives.

### 23. An empty answer is a success
**`src/core/link.ts:311-312`** · [run]
**Reproduction:** answer an `eth_sendTransaction` request with `{ "id": <id> }`. The promise resolved to `undefined`. A falsy `error` such as `""` also counts as success [read]. JSON-RPC requires one of the two fields.

### 24. Stored records that pass the check but break the client
**`src/core/link.ts:147-159`** · [read]
Any script that can write the record can already read the keys, so this is about corruption and old versions.
- `session.done` holding fifty very large integers: every later wallet request, including `wc_sessionDelete`, is taken for an old one at `:348`, answered `true` and ignored.
- `session.last = { accounts: 9007199254740991 }`: account updates are ignored for the rest of the session.
- `rk.pub` and `rk.priv` from different pairs: signing succeeds, so the replacement at `:237` does not happen. The relay should refuse each sign-in, and the client retries with the same pair on every load.

A hostile wallet can cause the first two in its own session by the ids it chooses.

### 25. The log is bounded in lines, not size
**`src/widgets/index.ts:177-178`, `:197`** · [read]
**Reproduction:** repeated `irn_publish` errors whose `message` is nearly 2 MiB, each caused by delivering a wallet request that needs a reply. 200 such lines are kept and the whole text is rebuilt on each write. Only line breaks are removed, so a right-to-left override (U+202E) in a wallet's name or error can reorder how its line reads.

### 26. The package check covers names, not contents
**`tools/build.ts:18`, `:54`, `:67`** · [read]
The check allows any `.js` directly in `npm/lib`, any `.d.ts` anywhere under it, and whatever `npm/README.md` and `npm/package.json` contain. Nothing examines the tarball after packing.
**Reproduction:** a local path or token left in `npm/README.md` is published. A declaration file in which the compiler wrote an absolute path would pass as well; I have no evidence that it does.

`npm/lib` is deleted first, unexpected names in `npm/` stop the build, source maps are not requested, and `--ignore-scripts` is set. `npm` is taken from `PATH` and obeys the machine's npm configuration. Whether `tsconfig.dom.json` or `package.json` adds anything could not be checked, as both are out of scope.

---

## The listed surfaces: what was checked beyond the findings

- **Cipher.** Output and tag matched OpenSSL's ChaCha20-Poly1305 at 15 chosen lengths (0, 1, 15, 16, 17, 63, 64, 65, 127, 128, 129, 255, 1000, 4096, 70001) and 3,000 random inputs of 0 to 199 bytes; altered tags were refused [run]. A zero-length message yields the tag alone. The counter starts at 1 for data and 0 for the Poly1305 key; the 2^32 - 1 byte limit needs about 2^26 blocks, so the counter cannot wrap. The tag loop does not exit early, but BigInt arithmetic is not constant-time. The code assumes unique nonces; the only caller, `link.ts:276`, uses twelve fresh random bytes each time.
- **Envelope.** Only type 0 is read and type 1 is refused. A short message throws before any key use. Only the base64 and the type byte are handled before authentication, and JSON is parsed after it.
- **Key agreement.** The peer key must be 64 lowercase hex characters. The library has no all-zero check and relies on WebCrypto: Node refused the four low-order points tried [run]; browsers were not tested.
- **Chains over the relay.** I found no way for a wallet or relay to move the session to a chain outside `o.chains`. Findings 15 and 16 are what remains within them.
- **State machine.** A second settle is ignored. Messages on the wrong topic are dropped. A session from an earlier pairing has a different topic and key. Requests that arrive before the settle are held, up to eight.
- **Matching answers.** An id never asked is ignored. After a reload the answer arrives as a `result` event.
- **Markup.** `innerHTML` is used twice: for a constant icon and for `qrSvg()`, whose output contains only numbers and fixed text, whatever the input [run]. Other text goes through `textContent` or properties. The account copy button writes an address already checked by `ACCOUNT`.
- **QR size.** Text over 425 bytes throws, so the drawing is at most version 13.
