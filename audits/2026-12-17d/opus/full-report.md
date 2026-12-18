# Full report: leg `opus`

## What was and was not run

- All 22 scoped files were read in full. No file outside the tree was opened as a source for this review.
- Claims marked **[ran]** were reproduced on Node v24.22.2 by importing the tree's own modules from
  scripts piped on stdin, with a fake relay, a fake wallet and a fake provider. Nothing was written to
  the tree. `git status` was empty afterwards.
- Claims marked **[read]** come from reading the code only.
- **Not run:** a browser. DOM, `img`, CSP and `IntersectionObserver` statements are from reading, plus
  Node's `URL`. The QR code was not decoded by an independent reader; only its format bits, size and SVG
  text were checked. `tools/build.ts` was not run, because it writes into the tree and needs absent
  packages. `tsconfig.dom.json`, `npm/package.json`, `../README.md` and `../SCOPE` are not in the tree.
- Statements about how the WalletConnect relay or wallets behave are from memory; there was no network.

## Severity scale

| | Meaning |
|---|---|
| **High** | An untrusted party alone causes loss of funds or keys, or script execution, in normal use |
| **Medium** | A wrong chain, a wrong or lost session, a lost transaction answer, or an untrusted party reaching something it should not, under a plausible extra condition |
| **Low** | Bounded or self-healing harm, denial of service beyond plain refusal, privacy, or a broken documented promise |
| **Info** | Worth knowing; no direct harm shown |

## Index

| # | Sev | Where | Finding |
|---|---|---|---|
| M1 | Medium | `src/core/link.ts:456-457`, `:369` | A slow disconnect destroys the *next* session |
| M2 | Medium | `src/core/wallet.ts:176` | `Wallet.disconnect()` does not withdraw a pairing on offer; it can still become the session |
| M3 | Medium | `src/core/link.ts:285`, `:365`, `:377`, `:441` | A store that throws loses transaction answers, hides chain moves and leaves promises unsettled |
| M4 | Medium | `src/core/wallet.ts:78-83`, `:90-93` | A browser request's chain is checked against a cached value that may never be updated |
| M5 | Medium | `src/core/link.ts:129` | `safeIcon` accepts `https:/path`, which resolves to the dapp's own origin |
| M6 | Medium | `src/core/link.ts:172-176`, `src/core/wallet.ts:113-118` | Two tabs overwrite each other's record: ended sessions return, open requests are forgotten |
| L1 | Low | `src/core/wallet.ts:95-99` | Browser `switch()` resolves when the wallet did not move |
| L2 | Low | `src/core/wallet.ts:157` | Starting a relay pairing drops a browser session with no `disconnect` event |
| L3 | Low | `src/core/wallet.ts:72` | Reconnecting to a wallet that returns `[]` ends the live session silently |
| L4 | Low | `src/adapters/wallets/eip6963.ts:17`, `src/core/wallet.ts:121`, `:145` | An announced id of `relay` or `''` is confused with the relay path |
| L5 | Low | `src/adapters/wallets/eip6963.ts:17` | Twenty false announcements hide every real wallet; the first claim to an id wins |
| L6 | Low | `src/core/link.ts:366-367`, `:382` | `accountsChanged` puts an account on a chain it was not approved for |
| L7 | Low | `src/core/link.ts:354-355`, `:449` | Accounts and chain are announced inconsistently when the chain moves |
| L8 | Low | `src/core/link.ts:439`, `:201` | A withheld publish ack looks like a failed send while the wallet holds the request |
| L9 | Low | `src/core/link.ts:434`, `:284` | The 51st request discards the answer to the first, which is still awaited |
| L10 | Low | `src/core/link.ts:275-276` | A corrupted twin makes the client drop the genuine message silently |
| L11 | Low | `src/core/link.ts:230`, `:241` | A fetch reply over 300000 characters causes an endless reconnect loop |
| L12 | Low | `src/core/link.ts:234-235`, `:398` | A failed first connection on resume is never retried |
| L13 | Low | `src/core/link.ts:451`, `:215` | `close()` does not stop a socket that is opening, and later calls reopen the client |
| L14 | Low | `src/core/link.ts:391-400`, `:413` | After a reload a pairing has no expiry timer |
| L15 | Low | `src/core/link.ts:394`, `:413` | An expired but answered pairing is forgotten without telling the wallet |
| L16 | Low | `src/core/link.ts:150`, `:188` | A stored pairing's expiry is not clamped |
| L17 | Low | `src/core/link.ts:118-119`, `:426`, `src/widgets/index.ts:124-125` | The pairing key goes into third-party https URLs |
| L18 | Low | `src/core/link.ts:427`, `src/widgets/index.ts:155`, `:160` | The peer chooses any https page for "Open the wallet to approve" |
| L19 | Low | `src/widgets/index.ts:154` | A relay wallet's icon is fetched from a host it chose |
| L20 | Low | `src/widgets/index.ts:108-112` | Auto-pairing contacts a third party unasked; two pickers fight |
| L21 | Low | `src/core/link.ts:230`, `:276`, `src/core/cipher.ts:30` | Forged frames cost about 14 ms each and emit unthrottled errors |
| L22 | Low | `src/core/link.ts:431`, `:437` | A falsy `chain` (`NaN`, `0`) falls back to the session's chain |
| L23 | Low | `src/core/link.ts:161`, `:382` | A stored session can be live with no accounts |
| L24 | Low | `src/core/wallet.ts:161-169` | `resume()` can return a session that was disconnected meanwhile |
| L25 | Low | `src/core/link.ts:174`, `:221`, `src/adapters/store/local.ts:5` | Extractable keys in plain `localStorage`; a permanent relay identity |
| L26 | Low | `src/widgets/index.ts:174`, `:189-191` | Line breaks in wallet or relay text forge log lines |
| L27 | Low | `tools/build.ts:53`, `:66` | The "declarations only" check misses `npm/lib/*.tsbuildinfo` |
| I1-I8 | Info | various | See the end |

---

## Medium

### M1. A slow disconnect destroys the next session
**`src/core/link.ts:456-457`; same shape at `:369`** [ran]

`disconnect()` captures `s = st.session`, awaits `bye(s)`, then calls `drop()`. `drop()` (`:377`) clears
whatever `st.session` is *at that time*, not `s`. `bye` waits for a relay acknowledgement. The relay can
withhold that for `relayMs` (15 s by default), and longer if the socket must reopen first.
`wc_sessionDelete` has the same gap: `await reply()` and then an unconditional `drop()`.

`Wallet.disconnect()` clears `via` at once, so the picker is already usable during the wait.

**Reproduction:** with a session up, the relay withholds the ack for the `wc_sessionDelete` publish
(tag 1112). The page calls `disconnect()`, then `connect()`, and a second wallet settles. When the ack times out:
```
new session up [ '0xbbbb…' ]
ev disconnect
after old disconnect finishes: session null        (no wc_sessionDelete sent on the new topic)
```
**Effect:** the new session vanishes and its open requests are rejected. The new wallet is not told, so
it keeps a session the page has no key for. If `drop()` lands between the new wallet's key and its
settle, the settle is ignored and the pairing hangs until it expires. `wallet.ts:152` reaches the same
path, because it calls `relay.disconnect()` without awaiting it.

### M2. `Wallet.disconnect()` does not withdraw a pairing on offer
**`src/core/wallet.ts:176`, with `active()` at `:135`** [ran]

`WalletLink.disconnect()` is documented to withdraw a pairing. The `Wallet` wrapper only calls it through
`active()`, which is null until a relay session has settled, because `via` is set to `'relay'` only at
`:125`. During a pairing, `wallet.disconnect()` therefore does nothing to the relay. `Wallet` offers no
other cancel except `close()`.

**Reproduction:** `await w.connect(); await w.disconnect();` then the holder of the link answers and settles:
```
pairing after disconnect true
ev session {…}
via relay session true
```
**Effect:** a visitor who cancelled is connected anyway, by whoever holds the link, for up to five
minutes. Someone who photographed the code can use this to put their own account in the page.

### M3. A store that throws loses answers, hides chain moves and strands promises
**`src/core/link.ts:285`, `:354-355`, `:365`, `:377`, `:435`, `:441`** [ran]

State is changed in memory, then `save()` runs, then the waiter or listener is told. `localStorage.setItem`
throws when the origin's quota is full or storage is blocked. Only the settle path (`:345`) guards it.

**Reproduction:** `store.set` starts throwing `QuotaExceededError` after a session is up. Then:

- The wallet answers a request with `{id, result:"0xhash"}`. Line `:285` deletes the id, `save()` throws,
  and the waiter is never resolved. `request promise: pending`. The transaction hash is lost and no
  `result` event fires.
- At five minutes `gone()` (`:441`) removes the waiter, then `save()` throws before `w.reject(e)`. If the
  store is still failing, **the promise never settles**. [read]
- `chainChanged` to 10: `session().chain` becomes 10 and **no `chain` event is emitted**. A page that
  renders from events shows chain 1, while requests without `chain` go to chain 10. Redelivery does not
  repair it, since the id is already in `done`.
- `wc_sessionDelete`: the session becomes null, with **no `disconnect` event** and waiters left pending.
- `request()` (`:435`) throws synchronously instead of returning a rejected promise. [read]

In `wallet.ts:125`, a throwing `save()` also prevents `emit('session')`. [read]

`composeWalletLink` calls `store.get()` unguarded (`:172`), so `createWalletLink` with blocked storage
throws from the constructor [ran]. `composeWallet` guards the same call.

**Effect:** the likely user response to a transaction that never answers is to send it again.

### M4. A browser wallet's request is checked against a cached chain
**`src/core/wallet.ts:90-93`, wiring at `:78-83`** [ran]

The guard says a request that names a chain "is refused unless the wallet is on it". It actually
compares with `s.chain`, the last value heard. `eth_chainId` is not asked again before a request, and
the request is forwarded without the chain. The cache goes stale in these cases:

1. **The provider has no `on`.** The code explicitly allows this.
   **Reproduction:** connect on chain 1, move the wallet to 137, then
   `request({method:'eth_sendTransaction', chain:1})`:
   `page asked chain 1, wallet on [eth_sendTransaction, 137], session.chain 1`.
2. **`provider.on` throws once.** `wired = true` is set *before* the calls (`:79`). The first connect
   fails; the retry succeeds and never subscribes. Result: `connected; on() calls 1`. Chain and account
   changes are then never heard.
3. **The change happens before wiring.** Listeners are attached only after `eth_requestAccounts` and
   `eth_chainId` have both answered. An `accountsChanged` in that gap is lost. [read]
4. **The provider withholds `chainChanged`, or is slow to send it.** [read]

**Effect:** a transaction goes to a chain the page did not name while the page shows another one. The
wallet's own prompt is the only remaining check. A provider that lies about `eth_chainId` cannot be
caught, but cases 1 to 3 need no lie.

### M5. `safeIcon` lets a wallet make the page request the dapp's own origin
**`src/core/link.ts:129`, reaching `src/widgets/index.ts:154`** [ran for validation and URL resolution; read for the DOM]

The test is `/^(https:|data:image\/)/i`, with no `//` required. On an https page, the URL parser treats
`https:/x` and `https:x` as *relative to the page*:
```
https:/logout      => https://dapp.example/logout
https:logout?x=1   => https://dapp.example/app/logout?x=1
```
**Reproduction:** `wc_sessionSettle` with `controller.metadata.icons: ["https:/logout"]`. The string
survives into `session().wallet.icons`, and `<wc44-account>` sets it as `img.src` without a click.

**Effect:** whoever scanned the code can trigger an arbitrary **same-origin, credentialed GET** in the
visitor's browser. `SameSite=Strict` cookies are included, because the request really is same-site. Any GET
route with a side effect (logout, unsubscribe, one-click actions) is reachable. The icon is also stored,
so it fires again on every reload. `webLink` (`:133`) requires `https://` and does not have this flaw.

`safeIcon` also permits quotes and angle brackets, unlike `webLink`. That matters to a page that places
the icon in an attribute by string building.

### M6. Two tabs on one store overwrite each other
**`src/core/link.ts:172-176`, `src/core/wallet.ts:113-118`, `src/adapters/store/local.ts:4`** [ran]

Each client reads the record once, at construction, and every `save()` writes its whole private copy.
Nothing re-reads it or listens for `storage` events. `resume()` itself saves (`:397`), and the widgets
call it on every return to the tab, so merely focusing a tab overwrites the other's work.

**Reproduction:** tabs 1 and 2 share `createLocalStore()` and one session.
```
stored reqs after tab1 request            1
after tab2 handles an event               0     <- the open request is forgotten
tab1 disconnected: tab2 session true, stored session false
after tab2 saves: stored session resurrected true, via relay
```
**Effect:**
- Tab 1 sends a transaction and the phone reloads it. The late answer matches no id and is dropped, so
  the page never reports a sent transaction.
- After "Disconnect" in tab 1, tab 2 still shows a connected session, and the session key returns to storage.
- A session made in one tab is erased by a save in the other.

---

## Low

### L1. Browser `switch()` resolves when the wallet did not move
**`src/core/wallet.ts:95-99`** [ran]. After the wallet resolves the switch, `eth_chainId` is read and passed
to `on()`, but never compared with the chain asked for.
**Reproduction:** the provider returns `null` to `wallet_switchEthereumChain` and stays on 1. `await
w.switch(10)` resolves, and the next `eth_sendTransaction` without `chain` goes to chain 1. A page that
awaits `switch` and then sends will use the wrong one of its own chains.

### L2. Starting a relay pairing drops a browser session silently
**`src/core/wallet.ts:157`** [ran]. `connect()` clears `via` and saves, with no `disconnect` event, even if
the relay is then unreachable. The relay path does emit the event for the session it replaces (`link.ts:410`).
**Reproduction:** connect wallet `a`, then `w.connect()` with the relay down. `session()` is null, `via()`
is null, and no event was seen. An event-driven page keeps showing the old account.

### L3. Reconnecting to a wallet that returns `[]` ends the session silently
**`src/core/wallet.ts:72`** [ran]. `s = null` runs on the live link.
**Reproduction:** connected to `a`; `connect('a')` again, and the provider answers `eth_requestAccounts`
with `[]`. `via()` is still `a`, `session()` is null, and no `disconnect` is emitted. Later provider
events are ignored because `s` is null.

### L4. A wallet id of `relay` or the empty string is confused with the relay path
**`src/adapters/wallets/eip6963.ts:17`; used at `src/core/wallet.ts:121`, `:135`, `:145`** [ran]. The `rdns`
is any string, and it shares a namespace with the sentinel `'relay'` and with "no id".
- `rdns: 'relay'`: connecting emits `session` with the extension's accounts, but `via()` is `relay` and
  `session()` is null. If a relay session was live, `request()` goes **to the old relay session** until
  its disconnect finishes, which the relay can delay. [last part read]
- `rdns: ''`: its button calls `connect('')`, which is falsy and starts a relay pairing instead.

### L5. Discovery can be filled or squatted
**`src/adapters/wallets/eip6963.ts:17`** [ran]. The cap of 20 is first come, first served, and
`found.has(rdns)` keeps the first claim.
**Reproduction:** 20 announcements `x0…x19`, then the genuine `io.metamask`, which is not listed. One
early announcement as `io.metamask` likewise blocks the genuine one and takes its place. Impersonation is
inherent to EIP-6963, but locking out the later genuine wallet is this code's choice. `name` has no length limit.

Also, `window.ethereum` is recorded as `injected`. If the same wallet announces itself on the next load,
`injected` is no longer listed and the session is forgotten (`wallet.ts:166`). [read]

### L6. `accountsChanged` puts an account on a chain it was not approved for
**`src/core/link.ts:366-367`, `:382`** [ran]. CAIP entries are accepted for *any* chain in the session,
including chains the page never named, and stripped to a bare address. That list then overrides the
namespaces for every chain.
**Reproduction:** approved `eip155:1:0xaa`, `eip155:10:0xbb`, `eip155:137:0xbb`, with page chains `[1,10]`.
The event `accountsChanged: ["eip155:137:0xbb"]` followed by `switch(1)` gives chain 1 with accounts
`["0xbb"]`, which is not approved on 1. `accountsOf` filters by `asked()` for namespaces but not here.

### L7. Accounts and chain are announced inconsistently when the chain moves
**`src/core/link.ts:354-355`, `:365`, `:449`** [ran].
- An update from `eip155:1` to only `eip155:10` emits `accounts` *before* `s.chain` moves. A listener
  sees `chain=1, chains=[10]`, and a request made there without `chain` names the withdrawn chain.
- Account order depends on the chain, but `switch()` and `chainChanged` emit only `chain`. With `0xaa` on 1
  and `0xbb` on 10, `accounts[0]` changes from `0xaa` to `0xbb` with no `accounts` event.

### L8. A withheld ack looks like a failed send
**`src/core/link.ts:201`, `:439`** [ran]. The relay takes the publish and withholds the reply. After
`relayMs` the promise rejects with `the relay did not answer`, while the wallet shows the prompt. The error
carries no marker saying the request may have been delivered. A page that offers "try again" leads to two
transactions. The late `result` event softens this only for a page that listens for it.

### L9. The 51st open request discards the first one's answer
**`src/core/link.ts:434`, `:284`** [ran]. The oldest id is removed from `st.reqs` even if its waiter is still live.
**Reproduction:** 51 requests, then the wallet answers the first. Its promise stays pending, and at five
minutes it rejects with `the wallet did not answer`, although the wallet did.

### L10. A corrupted twin silently blocks the genuine message
**`src/core/link.ts:275-276`** [ran]. The failure fingerprint is length plus the first and last 32
characters, so it does not cover the middle.
**Reproduction:** the relay delivers the genuine settle with one middle character changed (`bad tag`), then
the genuine one. The genuine one is dropped with no error, and the session stays null. A relay can withhold
anyway, but here redelivery cannot repair the fault until a reload.

### L11. A fetch reply over 300000 characters loops forever
**`src/core/link.ts:230`, `:241`, `:201`** [ran]. Oversized frames are dropped before parsing, so the fetch
call times out. The timeout closes the socket, the loop reopens it, and the same reply comes again.
**Reproduction:** `irn_batchFetchMessages` answered with 300001 characters gives
`online,offline,online,offline,…`. An honest relay can do this too, if the stored messages add up to that
size. One wallet message may be 262144 characters, so two large ones suffice. The backoff reaches 30 s,
but the loop lasts as long as the session.

The fetch reply is also never checked for a "more messages" indication, which I recall the protocol having. [read, from memory]

### L12. A failed first connection on resume is never retried
**`src/core/link.ts:398`, `:234-235`** [ran]. `again()` is called only from the `onclose` of a socket that had opened.
**Reproduction:** stored session, relay unreachable at load, reachable 50 ms later. After 14 retry
intervals `sockets opened` is still 1. The session shows as live but hears nothing until the page acts.
This contradicts the comment at `:204`. Likewise, a `connect()` that fails leaves `st.pending` behind and emits a
second error, `the pairing expired`, five minutes later. [read]

### L13. `close()` does not reliably close
**`src/core/link.ts:451`, `:215`** [ran]. `ws` is null while a socket is opening, so `close()` misses it: the
socket state was 0 at close and 1 later, and the proposal was still published. Nothing checks `closed`
in `online()`, so `resume()` after `close()` opens a fresh socket. The widgets' `visibilitychange` handler
(`widgets/index.ts:35`) does exactly that while an element still holds the wallet.

### L14. After a reload a pairing has no expiry timer
**`src/core/link.ts:391-400`; the only timer is at `:413`** [read]. `resume()` rearms the session's timer but not the pairing's.
**Reproduction:** start a pairing, reload, wait five minutes. No `error` event fires, and
`<wc44-connect>` is not repainted, so it keeps showing a dead QR code, dead links and a copy button.

### L15. An expired but answered pairing is forgotten without a goodbye
**`src/core/link.ts:413`, `:394`; also `:409`, where only a *settled* session gets `bye`** [read].
**Reproduction:** the wallet sends its key and its settle, and the relay withholds the settle for 300 s.
The timer clears the unsettled session and its key. The wallet believes it is connected, and the page
can no longer tell it otherwise. The refusal path at `:341` does send `bye`.

### L16. A stored pairing's expiry is not clamped
**`src/core/link.ts:150`, `:188`** [ran]. Sessions are clamped to a week on load (`:175`); a pairing's
`expiry` need only be an integer.
**Reproduction:** a record with `pending.expiry: 9007199254740991, sent: true` and a chosen `key` and
`priv`. `pairing()` offers it on every load.
**Effect:** brief script access to the origin becomes lasting. The visitor later scans a code whose
symmetric key and private key the attacker chose, so the attacker can derive the session key. This needs a
hostile write to storage, hence Low.

### L17. The pairing key is placed in third-party https URLs
**`src/core/link.ts:118-119`, `:426`; `src/widgets/index.ts:124-125`** [read]. `links()` puts the whole `wc:`
URI, including `symKey`, in the query of `https://metamask.app.link/wc?uri=…` and
`https://rnbwapp.com/wc?uri=…`. If the app is missing or the universal link is not taken over, the browser
*loads that URL*. The host, its logs, the browser history and that page's own scripts then hold the key.
Anyone holding it can read the proposal and answer first, and the first answer stands (`:300`). The other places the key goes:
- `trust://` and `wc:`, which any app registered for the scheme can receive
- the clipboard
- the QR code
- the page's store
- an **open** shadow root, as `href`s and the SVG

The widget's link anchors set no `rel` or `referrerPolicy`. The key is not in the *dapp's* URL, so the
dapp's referrer does not leak it.

### L18. The peer chooses where "Open the wallet to approve" leads
**`src/core/link.ts:427`, `:133`; `src/widgets/index.ts:155`, `:160`** [ran for `wake()`].
**Reproduction:** settle with `name: "MetaMask"` and `redirect: {universal: "https://evil.example/approve"}`.
`wake()` returns that URL, and the widget draws it as a same-tab link at the moment an approval is
expected, without showing the host. `url` likewise becomes a link under a name the peer chose. The
scheme checks hold: `javascript:`, `data:`, `blob:`, `file:` and `vbscript:` are refused, as is a native
link with anything after `://`. `webLink` accepts userinfo, such as `https://metamask.io@evil.example/`.

### L19. A relay wallet's icon is fetched from a host it chose
**`src/widgets/index.ts:154`, `src/core/link.ts:129`** [read].
**Reproduction:** `icons: ["https://evil.example/p?id=1"]`. The visitor's IP address, user agent and each page
load are disclosed to the peer, because the icon is stored and redrawn. This contradicts `link.ts:2-3`
("contacts the relay host only"). Browser wallets are restricted to inline images (`wallet.ts:10`), but
relay wallets are not. The number of icons and the length of names have no limit except the message size.

### L20. What the self-starting pairing costs
**`src/widgets/index.ts:95`, `:108-112`** [read]. On a touch device with no browser wallet, merely scrolling
the picker into view does all of this:
- It creates a lasting relay identity (L25) and sends it, with the visitor's IP address, the project id
  and an implied visit to this dapp, to the relay operator, before any consent.
- It puts a live pairing key in the DOM and store, and keeps a socket reconnecting for five minutes.
- It opens the five-minute window that M2 cannot cancel.

`#tried` belongs to each element. Two pickers in view both pass the `!w.pairing()` test before either
pairing is published. The second replaces the first, and the first fires `wc44-error` with `a new pairing was started`.

### L21. Forged frames are expensive and noisy
**`src/core/link.ts:230`, `:276`; `src/core/cipher.ts:26-34`** [ran]. One forged 261 k-character frame costs
about **14 ms** of main-thread time here (BigInt Poly1305 over the whole body), and a phone will be
slower. Roughly 70 such frames a second block the page. The `bad` set does not help when each frame differs.

Every bad frame also emits an `error` event with no limit. Relay-supplied text (`p.error.message`, or the
JSON parser's excerpt) reaches the page through it. Each event makes every widget recompute its state. The
log keeps 200 lines with no length limit, so about 60 MB is possible with 300 k-character messages.

A topic of `constructor` passes the key lookup, because `keys()` is a plain object (`:184`, `:269`), and
emits `s.match is not a function`. I found no effect beyond the stray error.

### L22. A falsy chain falls back to the session's chain
**`src/core/link.ts:431`, `:437`; also `src/core/wallet.ts:92`** [ran]. `request({method, chain: NaN})` is sent as
`eip155:1`. `0` does the same. A page whose chain parsing failed gets a request on a default chain instead
of a refusal. That default moves when the wallet sends `chainChanged` among the page's chains (`:365`),
although `LinkOptions.chains` says a moving wallet "is not followed".

### L23. A stored session can be live with no accounts
**`src/core/link.ts:161`, `:382`** [ran]. Load-time checks require a valid account in `namespaces`, but
`accounts` is filtered separately, and an empty array is truthy.
**Reproduction:** a stored `session.accounts: ["junk"]` loads as a live session with `accounts: []`. On the wire this state is refused.

### L24. `resume()` can return a session that is already disconnected
**`src/core/wallet.ts:161-169`** [ran]. No check follows `inj.open(true)`.
**Reproduction:** `resume()` is waiting on `eth_accounts` when the visitor disconnects and the provider then
answers. `resume()` resolves to the full session while `session()` is null. If another wallet was
connected meanwhile, it returns the wrong wallet's session. [last part read]

### L25. Keys at rest, and a permanent relay identity
**`src/core/link.ts:174-176`, `:221`; `src/adapters/crypto/webcrypto.ts:14-15`; `src/adapters/store/local.ts:5`** [read].
With `createLocalStore`, these are written as plain text: the pairing key, the X25519 private key (while
pairing), the session key, and the Ed25519 relay private key. All are generated extractable. Any script on
the origin, at any later time, can lift the session key and use the session from elsewhere until it
expires, up to a week. The relay key is never rotated, not even on `disconnect()`, so the relay can link
all of a visitor's sessions with the dapp. The default store is memory, which avoids this. Once a browser
wallet is chosen, a relay record whose disconnect did not finish before a reload stays stored, with its
key, until the next pairing.

### L26. Log lines can be forged
**`src/widgets/index.ts:174`, `:189-191`, `:194`** [read]. Lines are joined with `\n` and shown with
`pre-wrap`, and incoming text is not stripped of line breaks.
**Reproduction:** a late refusal whose `error.message` is
`"no\n12:00:00.000  late answer eth_sendTransaction \"0x…\""` draws a second, false entry. It is text and not markup.

### L27. The build's check looks at one directory
**`tools/build.ts:53`** [read; depends on `tsconfig.dom.json`, which is not in the tree]. Only
`npm/lib/types` is checked for non-declarations. If the base config sets `incremental` or `composite`, then
with `outDir: npm/lib/types` and `rootDir: src` TypeScript writes its build-info file one level up, at
`npm/lib/tsconfig.lib.tsbuildinfo`. The check does not look there, and `npm/` was checked before anything
was built. Its contents would include relative paths and file hashes of the building machine's
checkout. Whether it is packed also depends on the manifest's `files`.

Other inputs from the machine:
- `npm` and `tar` are taken from `PATH`.
- `npm pack` runs from the repository root, so it reads the user's and the project's `.npmrc`. The comment
  at `:15` guards only `npm/.npmrc`.
- esbuild reads a root `tsconfig.json` by itself.

No source maps are requested. I found no point where an absolute path, environment variable or timestamp
is written into the bundles.

---

## Info

- **I1. The envelope's type byte is loose and unauthenticated**, `src/core/envelope.ts:12` [ran]. Anything but 1
  is treated as type 0: a type byte of 9 opens normally. The byte is not associated data, so a relay may
  change it. Type-2 (unsealed) envelopes are *not* accepted; they fail the tag. The sender key in a type-1
  envelope is skipped, not used.
- **I2. The duplicate filter can be bypassed**, `src/core/link.ts:273` [ran for decoding]. `atob` ignores white
  space, so a relay can insert a space near the end and get a new `mark` for the same message. The id
  checks behind it (`done`, `reqs`, `p.session`) still hold, so nothing is applied twice. It does reset the reconnect `delay` (`:279`).
- **I3. An answer with neither `result` nor `error` resolves to `undefined`**, `src/core/link.ts:287-288` [ran].
  Results are handed over unchecked in shape, so a "transaction hash" may be any JSON value. The type is
  `unknown`, but nothing in the interface warns of it.
- **I4. Provider arrays are filtered with their own method**, `src/core/wallet.ts:60` [ran]. An array with its own
  `filter` returns anything: `accounts: ['<img src=x>']`. A provider that can do this already runs in the
  page. It matters because the type promises a validated address. The widgets still draw it as text.
- **I5. A withdrawal of every account by `wc_sessionUpdate` is ignored**, `src/core/link.ts:349-352` [read].
  This is stated as deliberate. The page keeps showing accounts the wallet has revoked, the wallet gets no reply, and
  `last.accounts` has already moved, so an older valid update delivered later is dropped.
- **I6. Live references**, `src/core/wallet.ts:84-87` [read]. A browser session is returned as the internal
  object. A page that edits it changes the guard at `:90-92`, and one that keeps it sees it change. The relay path returns a new object.
- **I7. `innerHTML` is used for two constants**, `src/widgets/index.ts:123`, `:149` [read]. A page with
  `require-trusted-types-for 'script'` will refuse them, so the picker and the account element will not draw.
- **I8. Widgets are never released**, `src/widgets/index.ts:57`, `:97` [read]. Removing an element does not drop
  its `paint` from the hub, so `made.subs.size` stays above zero and each return to the tab still resumes the wallet.

---

## The named surfaces, including what was checked and held

**The cipher.** The constants, round order, clamp, little-endian layout, padding and length block match
RFC 8439. The output was compared with OpenSSL's on 1208 cases: every length from 0 to 299, plus 1023, 1024,
1025, 4096, 65535, 65536, 65537 and 262144, including all-`ff` keys and all-`ff` plaintexts. There were no differences. [ran]
- *Zero length:* no keystream block; the tag covers the length block only.
- *Block boundary:* no pad is added when the length is a multiple of 16.
- *Counter:* data starts at 1. The 2^32-1 byte limit uses about 2^26 blocks, so the counter cannot wrap.
- *Comparison:* it folds all 16 bytes without an early exit, and plaintext is released only after the tag matches.
- *Timing:* BigInt arithmetic is not constant time. I have no practical attack through the relay.
- *Nonce:* it is assumed never to repeat under a key. The one caller, `link.ts:255`, draws 12 fresh random
  bytes each time. Both sides share one key, so safety is the random-collision bound, far beyond any session's message count.

**The envelope.** Short and empty input throws `short message` [ran]. Before authentication only base64 and
the type byte are read; JSON is parsed after the tag. See I1.

**Key agreement.** Keys come from WebCrypto; the symmetric pairing key is 32 random bytes. A peer key must be 64
lower-case hex digits. Five low-order or non-canonical X25519 points were all refused by `deriveBits` in
Node [ran]; the library relies on the browser for that and has no check of its own. Lifetimes: L16, L25.

**Wallet fields.**

| Field | Checked at | Open issue |
|---|---|---|
| accounts | `:126`, `:141` | L6, no count limit |
| chains | `:126`, `:338`, `:350` | `session.chains` also lists chains the page did not name |
| expiry | `:142`, `:341-342`, `:359` | none found: an integer, in the future, at most a week |
| name, description | string only | no length limit; L18, L26 |
| url, redirect | `:132-133` | L18 |
| icons | `:129` | M5, L19 |
| event data | `:362`, `:367` | L6 |
| result | not checked | I3 |
| error | `:163` | text of any length; L26 |

**Which chain.** Over the relay, every assignment to `s.chain` (`:342`, `:355`, `:365`, `:449`) is limited to the
page's chains, and each request names its chain in the message. I found no way for a relay wallet to send a
request to a chain the page did not name. It *can* move the default among the page's own chains, and with a failing
store it can do so unseen (M3). For a browser wallet, see M4 and L1. A wallet seen to be off the page's chains has its requests refused.

**State machine.** A second settle is ignored (`:326`). A message from an earlier session finds no key. A
message on the wrong topic is ignored. Repeats are stopped by `done`, and old updates by `last`. Requests that
arrive before the settle are held, at most eight. A page disconnect that overlaps a new pairing is M1, and one during a pairing is M2.

**Matching answers.** Only ids in `st.reqs` on the session's topic match, and an unasked answer is ignored. After a
reload the answer is a `result` event. Exceptions: M3, M6, L8, L9.

**The relay as adversary.** L8, L10, L11, L12, L15, L21. The `seen`, `bad`, `early`, `done` and `reqs` collections are
bounded. Each call has a deadline. The promise that may never settle is in M3.

**Storage.** The record is validated and metadata cleaned on load. Remaining gaps: M3, M6, L16, L23, L25.

**The provider.** M4, L1, L3, L4, L5, I4. Account and chain values are validated, and synchronous throws are caught, apart from `provider.on`.

**Links and the way back.** L17, L18.

**The custom elements.** Wallet text is set with `textContent`. The two `innerHTML` uses take a constant and the QR
SVG only. Attributes set from wallet fields are `src` (M5, L19), `href` (L18) and `title`. The copy buttons write the pairing
link (with its key) and `accounts[0]`. I found no path from a wallet's string to markup.

**The QR code.** The SVG contains numbers and fixed text only; a payload of `"><script>` did not appear in the
output [ran]. Version 13 is the ceiling, and longer text throws before any matrix is made, though it is
encoded to bytes first. The pairing link is 187 bytes and gives a 49-module code. [ran]

**The build.** L27. Besides the modules and stylesheets, the package gets the `.d.ts` files with their source comments, the
licence, the README and the manifest.
