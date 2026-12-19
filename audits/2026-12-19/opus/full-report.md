# Security review, leg `opus`

## How this was done

All 22 scoped files were read in full. Claims marked **[ran]** were reproduced by importing the
unmodified sources into Node 24 from a script on standard input, with a fake relay, wallet, provider and
clock. Nothing was written to the tree. Claims marked **[read]** come from reading only.

Not run:

- **No browser or DOM.** Every finding about the custom elements is **[read]**.
- **No build.** `tools/build.ts` needs `npm/`, `node_modules`, `tsconfig.dom.json` and `LICENSE`, none of
  which are in this tree. `npm/package.json` and `tsconfig.dom.json` decide part of what ships and were
  not seen.
- **No real relay or wallet.** Statements about what a production relay does are from knowledge of the
  protocol or from this code's own comments, and say so.

## Severity scale

- **High**: an untrusted party, with no unusual precondition, gets a signature or a transaction the
  visitor did not intend, or takes session keys.
- **Medium**: a wrong chain, a repeated transaction, or a session that outlives its end, under a
  condition that occurs in ordinary use or that an untrusted party can arrange.
- **Low**: needs an unusual condition, or costs availability, privacy or correctness only.
- **Info**: hardening, or a property the project should know it has.

## Index

| # | Severity | Where | Title |
|---|---|---|---|
| 1 | Medium | `src/core/link.ts:257`, `:531`, `:533`, `:217` | A request the wallet already holds is rejected like one never sent |
| 2 | Medium | `src/core/wallet.ts:102-105`, `:77`, `:192` | A browser wallet's chain is checked against a cached value, not the wallet |
| 3 | Medium | `src/core/link.ts:191`, `src/adapters/store/local.ts:5` | A second tab writes a disconnected session back |
| 4 | Medium | `src/core/wallet.ts:148-151`, `:172` | Connecting to a replaced provider deafens the live session, even if refused |
| 5 | Low | `src/core/link.ts:366-370` | An event that changes nothing cancels an older update, which is still answered `true` |
| 6 | Low | `src/core/link.ts:356`, `:361`, `:388` | A message that was not applied is answered `true` when it comes again |
| 7 | Low | `src/core/link.ts:444`, `:410` | A delete delivered before an answer loses the answer for good |
| 8 | Low | `src/core/link.ts:513`, `:119-122` | The pairing key is sent to web hosts in a query string |
| 9 | Low | `src/core/link.ts:514`, `src/widgets/index.ts:167` | The wallet chooses any https page for "Open the wallet to approve" |
| 10 | Low | `src/core/wallet.ts:110` | `switch()` can overwrite a newer chain, and resolves when nothing moved |
| 11 | Low | `src/core/link.ts:128`, `:145`, `:361` | An account that throws on conversion wedges the settle |
| 12 | Low | `src/core/link.ts:344` | A refused subscribe to the session topic is never retried |
| 13 | Low | `src/core/link.ts:460-475`, `:223-225` | After a reload, nothing ends a pairing at its expiry |
| 14 | Low | `src/core/link.ts:424-426`, `:553-554` | A delete queued during a farewell round is not sent |
| 15 | Low | `src/core/link.ts:265-266` | Only the first page of held messages is fetched |
| 16 | Low | `src/core/link.ts:138-145`, `src/widgets/index.ts:182-198` | No size limit on what a wallet puts in the store, the page and the log |
| 17 | Low | `src/core/link.ts:253`, `:307`, `src/core/cipher.ts:26-34` | Each forged frame can cost about 0.1 s of main thread |
| 18 | Low | `src/core/link.ts:162`, `:242` | A stored relay key whose halves do not match is kept forever |
| 19 | Low | `src/core/link.ts:102-105`, `:191`, `src/adapters/crypto/webcrypto.ts:14` | Session keys are stored in the clear and extractable |
| 20 | Low | `src/widgets/index.ts:112-117` | The picker contacts the relay without being asked |
| 21 | Low | `src/core/wallet.ts:182` | A relay `connect()` that cannot work still ends the browser session |
| 22 | Low | `src/core/wallet.ts:60` | The account check can be bypassed with an array's own `filter` |
| 23 | Low | `src/core/link.ts:187` | A session dropped at load is not ended with its wallet |
| 24 | Info | several | Smaller notes |

---

## Findings

### 1. Medium: a request the wallet already holds is rejected like one never sent [ran]

`src/core/link.ts:257` (socket close rejects every call), `:217` (no acknowledgement in 15 s), `:531`
and `:533` (the failure reaches the page's promise).

`request()` rejects if the `irn_publish` call fails, even though `sent` is true and the relay may already
have delivered the message. The code knows this and keeps the id, so a later answer arrives as a `result`
event. The page's promise has still been rejected, with plain text and no `code` or flag to separate "never
left" from "may be on the wallet's screen". The usual dapp response to a rejected `eth_sendTransaction` is
to offer it again, which puts two live transactions in front of the wallet.

A hostile relay can do this at will. It may also happen without one: the comment at `:221` says a phone
drops the socket while the wallet app is in front, which is the moment a publish may be unacknowledged.

**Reproduction:** call `request({method:'eth_sendTransaction'})`. The relay forwards the `irn_publish` and
closes the socket without answering. Result: the promise rejects with `relay connection lost`, `code`
undefined; the wallet holds the request; its `0xhash` later arrives only as a `result` event.

### 2. Medium: a browser wallet's chain is checked against a cached value, not the wallet [ran]

`src/core/wallet.ts:102-105` (the guard), `:74-78` (the only continuous source), `:192` (resume reuses the
session without asking).

The guard compares `chain` with `s.chain`, which changes only on `chainChanged` or during `open` and
`switch`. `on` is optional in the port (`src/core/ports.ts:55`). With a provider that has no `on`, or that
misses or withholds an event, the cached value is never corrected. `request` does not ask `eth_chainId`
first, and `resume()` returns the cached session. The comment at `:100` says a request naming a chain is
refused unless the wallet is on it, and that does not hold here.

**Reproduction:** connect a provider with no `on` on `0x1`; the wallet moves to `0x89`; call `resume()`,
then `request({method:'eth_sendTransaction', chain:1})`. Result: the session shows chain 1 and the request
is passed to a wallet on `0x89`.

### 3. Medium: a second tab writes a disconnected session back [ran]

`src/core/link.ts:191` and `:468`, `src/core/wallet.ts:132`, `src/adapters/store/local.ts:5`.

Each tab loads the record once, then writes its whole in-memory state on every `save()`. There is no
`storage` listener, version or merge. When one tab disconnects, the other still has the session, and its
next `resume()` saves it. The widgets call `resume()` whenever a tab returns to the front
(`src/widgets/index.ts:36`).

The second tab is unlikely to hear of the disconnect over the relay: both tabs sign in with the same stored
key, and `src/core/jwt.ts:5` says the relay never hands a client its own messages back.

The visitor has pressed Disconnect, but the session key is in storage again and the page shows a connected
wallet. If the wallet did receive the delete, the session is dead and requests time out. If it did not, for
example because the first tab was offline, the session is live and usable. The overwrite also erases the
delete that was still owed. The same race can lose a new pairing or the list of open requests.

**Reproduction:** two clients on one store. `T1.disconnect()` gives a stored `session` of null.
`T2.resume()` stores it again, and a third client created from that store reports a session.

### 4. Medium: connecting to a replaced provider deafens the live session, even if refused [ran]

`src/core/wallet.ts:148-151`, used at `:172`.

`connect(id)` calls `link(d)` before any approval. If the provider object under that id has changed,
`made.set` replaces the entry at once. The old link's `live()` test is
`made.get(d.id)![1] === l`, so it turns false. If the visitor refuses the new prompt, `inj` is still the
old link and still serves `session()` and `request()`, but its `chainChanged` and `accountsChanged` are
ignored from then on. The result is the stale chain of finding 2, on a provider that reports its changes
correctly. Withdrawn accounts are missed too.

It needs a provider replaced under one id: `window.ethereum` swapped, or a custom `WalletSource`. The
EIP-6963 adapter keeps the first provider for an `rdns`, so it is not affected.

**Reproduction:** connect `injected`; replace its provider; `connect('injected')` again and refuse; the old
provider emits `chainChanged 0x89` and `accountsChanged []`. Result: the session still shows chain 1 and
the account, and `request({chain:1})` is sent on `0x89`.

### 5. Low: an event that changes nothing cancels an older update, which is still answered `true` [ran]

`src/core/link.ts:366-370`.

`last[kind] = m.id` is set before the message is known to apply. An `accountsChanged` for another chain, or
with nothing valid in it, changes nothing but raises the mark. An older `wc_sessionUpdate` that arrives
afterwards is then skipped and answered `true`. A *valid* newer `accountsChanged` has a similar effect: it
carries accounts for one chain, but it discards the whole older update, including the chains it granted or
revoked.

The relay chooses the order, so it can arrange this whenever a wallet sends both. The wallet then believes
a revocation was applied while the page keeps the old account and chains. The wallet can still refuse what
it has revoked, which is why this is Low.

`chainChanged` has the same flaw: one naming a chain the page did not ask for raises `last.chain`.

**Reproduction:** deliver `wc_sessionEvent` id 205, `accountsChanged` for `eip155:137`, then
`wc_sessionUpdate` id 204 leaving only account B on chain 10. Result: the session still shows account A on
chain 1, and 204 is answered `result: true`.

### 6. Low: a message that was not applied is answered `true` when it comes again [ran]

`src/core/link.ts:361` (marked done before processing), `:388` (ignored without an answer), `:356`
(anything done is answered `true`).

An update that keeps no account on the page's chains is deliberately left unanswered. Its id is already in
`done`, so a retry with the same id is answered `true`. A wallet that revokes everything by update and
retries is told it worked, while the page still shows the session as connected. Finding 11 shows the same
for a settle.

**Reproduction:** send `wc_sessionUpdate` id 300 with `accounts: []` twice, separately encrypted. Result:
no answer to the first, `result: true` to the second, accounts unchanged.

### 7. Low: a delete delivered before an answer loses the answer for good [ran]

`src/core/link.ts:444`, reached from `:410`.

`drop()` clears `reqs` and the topic key, so an answer arriving after a `wc_sessionDelete` cannot be
decrypted or matched. The page hears `the wallet disconnected` and gets no `result` event. If the visitor
approves a transaction and then disconnects in the wallet, the relay can swap the two messages. The page is
then told that a sent transaction failed, and cannot recover its hash from the session. The same happens on
expiry, and for requests still open when the page disconnects or starts a new pairing.

**Reproduction:** with an `eth_sendTransaction` open, deliver `wc_sessionDelete`, then
`{id, result:'0xhash'}`. Result: the promise is rejected and no `result` event is emitted.

### 8. Low: the pairing key is sent to web hosts in a query string [read]

`src/core/link.ts:119-122` and `:513`; drawn at `src/widgets/index.ts:129`.

The MetaMask and Rainbow links are `https://metamask.app.link/wc?uri=…` and
`https://rnbwapp.com/wc?uri=…`, with the full `wc:` URI, `symKey` included, as a query parameter. When the
app is installed and the system intercepts the link, no request is made. Otherwise the browser loads the
page, and the key reaches that host, its logs, any redirect target and the browser's history.

Whoever holds the URI can answer the proposal. The first answer stands (`:331`), so a reader who is faster
than the visitor's wallet becomes the connected wallet, and the page shows that reader's account as the
visitor's. The exposure is limited to the five-minute pairing and the first answer.

The URI's other destinations are the `trust://` and `wc:` links (any app that claims the scheme), the QR
code, the clipboard through the copy button, the open shadow root, and the page's store until settlement.

**Reproduction:** on a phone without MetaMask, tap the MetaMask link during a pairing. The GET to
`metamask.app.link` has `symKey%3D<64 hex>` in its query.

### 9. Low: the wallet chooses any https page for "Open the wallet to approve" [read]

`src/core/link.ts:514` and `:137`; drawn at `src/widgets/index.ts:167`.

`wake()` returns the peer's `redirect.native` as a bare scheme, else its `redirect.universal`, which may be
any https URL with any path. Nothing ties it to a known wallet. The element draws it under the library's
own label, in the same tab, just when the visitor expects to approve something. The peer is whoever
answered the code, including someone who got in through finding 8.

The bare-scheme check also lets through any scheme outside its short deny list. With nothing after `://` I
found no harmful use. `metadata.url` similarly becomes the link on the wallet's self-chosen name
(`src/widgets/index.ts:162`).

**Reproduction:** a `wc_sessionSettle` with
`controller.metadata.redirect = {universal:'https://evil.example/approve'}`, then any request. The account
element draws `<a href="https://evil.example/approve">Open the wallet to approve</a>`.

### 10. Low: `switch()` can overwrite a newer chain, and resolves when nothing moved [ran]

`src/core/wallet.ts:110`.

After the wallet agrees, `switch` applies the answer to `eth_chainId` unconditionally. A `chainChanged`
that arrives while that question is open is newer, but the late answer replaces it. `open()` guards against
this with `moved` (`:84`); `switch` does not. The session then shows, and the guard accepts, a chain the
wallet has left.

Separately, `switch(10)` resolves if the provider accepts the call but stays where it was. The interface
does point to the `chain` event, but a caller that awaits `switch` gets no sign of failure.

**Reproduction:** `switch(10)`; hold the `eth_chainId` answer; emit `chainChanged 0x89`; answer `0xa`.
Result: the session shows 10 and `request({chain:10})` is sent on `0x89`.

### 11. Low: an account that throws on conversion wedges the settle [ran]

`src/core/link.ts:128` (`String(v)`), used by `:145` and `:408`; `:361`.

`caip` converts before checking the type. JSON can carry `{"toString":1}`, on which `String()` throws. In a
settle the throw comes after the id is marked done and before the session is accepted or refused. The page
gets a conversion error as an `error` event, `approval` stays pending until the five-minute timer,
`pairing()` is null, and a corrected settle with the same id is answered `true` without being applied.

The same conversion accepts a nested array, `[["eip155:1:0x…"]]`, as an account. Later reads go through
`caip` again, so I found no further effect from that.

**Reproduction:** `wc_sessionSettle` with `namespaces.eip155.accounts = [{"toString":1}]`.

### 12. Low: a refused subscribe to the session topic is never retried [ran]

`src/core/link.ts:344`.

If the relay answers this `irn_subscribe` with an error, the error is emitted and nothing else happens. The
socket stays open, so the reconnect loop does not run, and the client never hears the settle. The wallet
may show a connected session while the page waits out the five minutes with no link to show. The batch
subscribe at `:263` closes the socket on failure for exactly this reason.

**Reproduction:** answer the second `irn_subscribe` with `{error:{message:'no'}}`. After 60 s `approval` is
pending, `pairing()` is null, and there is still one socket and no further subscribe.

### 13. Low: after a reload, nothing ends a pairing at its expiry [ran]

`src/core/link.ts:460-475`; the timer exists only in `connect()` at `:491`.

`resume()` picks up a stored pairing without setting a timer. At expiry no event is emitted, the socket
stays open because `idle()` is not called, and the pairing with its keys remains in the store. The picker
repaints only on events, so it goes on showing a dead QR code and links. All of this lasts until the next
`resume()`.

**Reproduction:** `connect()`, reload, `resume()`, wait 400 s. Result: `pairing()` is null, the only event
was `status: online`, the socket is open, and the store still holds `pending`.

### 14. Low: a delete queued during a farewell round is not sent [ran]

`src/core/link.ts:424-426`, `:418`, `:553-554`.

`farewell()` returns the round already in progress, and that round works from a copy of `byes` taken at its
start. A disconnect during it adds its delete to the list, waits for a round that does not include it, and
then closes the socket through `idle()`. The wallet keeps a session the visitor ended, and the key stays in
the store until a later opening. An earlier delete must still be owed. A relay can arrange that by not
acknowledging one, and can stretch each delete in the round to 15 s.

**Reproduction:** load a record with one owed delete and a live session; hold the acknowledgement of the
owed delete; call `disconnect()`; release it. Result: no delete published for the session, one still owed,
socket closed.

### 15. Low: only the first page of held messages is fetched [ran]

`src/core/link.ts:265-266`.

As I know the relay protocol, the answer to `irn_batchFetchMessages` carries `hasMore`. It is never read.
If there is more than one page, the remaining messages, possibly including an answer or a delete, are not
collected at that opening. That the production relay paginates at volumes seen here was not verified.

**Reproduction:** answer with `{messages:[], hasMore:true}`. Result: one fetch, then `status: online`.

### 16. Low: no size limit on what a wallet puts in the store, the page and the log

`src/core/link.ts:138-145`, `:173`, `:322`, `:408`; `src/widgets/index.ts:162`, `:182-198`.

Name, description, icons, error text and account lists are checked for shape but not for length or count.
The only limit is the 2 MiB frame.

- **Store [ran]:** a settle with a 1.4 million character `name` produces a 1,400,565 character record,
  rewritten on every `save()`. `localStorage` is shared by the origin and limited to a few megabytes, so
  the wallet can crowd out the dapp's own data or make `save()` fail. After a failed save, the *previous*
  record is what a reload finds.
- **Log [read]:** it keeps 200 lines of any length. `accounts` events of about a megabyte each can build
  hundreds of megabytes of text, joined and redrawn for every line.

**Reproduction:** `wc_sessionSettle` with `controller.metadata.name = 'x'.repeat(1400000)`.

### 17. Low: each forged frame can cost about 0.1 s of main thread [ran]

`src/core/link.ts:253`, `:303-307`; `src/core/cipher.ts:26-34`.

Poly1305 runs on BigInt in the page's main thread. A forged envelope just under the 2 MiB limit took
86-101 ms to reject here, and a phone will be slower. The `bad` set only stops exact repeats, so changing
one character makes a new message. A few megabytes per second can therefore freeze the dapp's page, which
goes beyond the known ability to refuse service. Each one also emits an `error` event, which repaints the
elements and adds a log line. There is no limit on failures per socket.

**Reproduction:** repeated `irn_subscription` frames on a known topic, each with a distinct base64 text of
about 2,096,000 characters that starts with a zero byte.

### 18. Low: a stored relay key whose halves do not match is kept forever

`src/core/link.ts:162`, `:242`.

The stored key is checked for its alphabet and length, and replaced only if *signing* throws. If `priv` is
valid but `pub` is corrupt or belongs to another key, signing succeeds and the JWT names the wrong
identity. A relay that verifies the JWT refuses every connection, and no path here replaces the key. The
visitor cannot use the relay on that site until storage is cleared. That the key is kept was **[ran]**;
the relay's refusal is inferred.

**Reproduction:** a record with `rk: {pub: 'A'.repeat(44), priv: <valid PKCS#8>}`.

### 19. Low: session keys are stored in the clear and extractable [read]

`src/core/link.ts:102-105`, `:191`; `src/adapters/crypto/webcrypto.ts:14-15`.

With `createLocalStore`, the record holds the pairing key, the X25519 private key, the session key and the
Ed25519 relay key as text. Any script that runs once on the origin can copy them and use the session from
elsewhere, for up to the week `:189` allows, after the script is gone. `byes` keeps the keys of ended
sessions until their deletes are taken. The default store is memory, and a script on the origin is already
powerful; the added harm is that the access persists and can be moved elsewhere.

A related limit: a well-formed record planted by such a script, with its own topic, key, account and peer,
passes every check at `:150-171` and becomes the session. The relay key also never rotates, so it lets the
relay link one visitor's sessions on a site over time.

**Reproduction:** `localStorage.getItem('wc44')` during a session.

### 20. Low: the picker contacts the relay without being asked [read]

`src/widgets/index.ts:112-117`, `:98`.

On a phone with no browser wallet, scrolling the picker into view starts a pairing without a tap. The cost
to the visitor is:

- a WebSocket to a third party, disclosing IP address, user agent, the dapp's origin and `projectId`;
- a signed, persistent identifier where a local store is used (finding 19), so visits can be linked;
- up to five minutes of open connection on a mobile network, with retries if it drops;
- a live pairing key in the page and the store that nobody asked for.

It also uses the project's relay allowance for each such view. `manual` turns it off, so contact is the
default and privacy is the option. It runs once per wallet object per load and does not replace a session
or pairing that `resume()` finds.

**Reproduction:** load a page with `<wc44-connect>` in view on a phone with no browser wallet.

### 21. Low: a relay `connect()` that cannot work still ends the browser session [ran]

`src/core/wallet.ts:182`.

The browser wallet is forgotten and `disconnect` emitted before `relay.connect()` checks whether the
browser can use the relay at all. The same loss follows when the relay is unreachable. `connect(id)` does
the opposite and changes nothing until approval.

**Reproduction:** connect a browser wallet where `crypto.available()` is false, then call `connect()`.
Result: a `disconnect` event, an error, and `session()` null.

### 22. Low: the account check can be bypassed with an array's own `filter` [ran]

`src/core/wallet.ts:60`.

`addresses` calls `v.filter(...)` on the provider's own array. An array with an own `filter` property
returns whatever it likes, so `session().accounts` can hold strings that are not addresses, although the
comment at `:58` says they are checked. The bundled elements draw accounts as text and are safe. A dapp
that relies on the documented guarantee and builds markup from an address is not. A provider that runs in
the page already has script access, so this matters mainly where a wrapper passes on hostile data.

**Reproduction:** answer `eth_requestAccounts` with an array whose `filter` returns
`['<img src=x onerror=alert(1)>']`. `session().accounts` is that array's content.

### 23. Low: a session dropped at load is not ended with its wallet [read]

`src/core/link.ts:187`.

If the dapp ships a new `chains` list that excludes the stored session's chain, the session is set to null
without `bye()`. The key is lost at the next save, so a delete can never be sent, and the wallet lists a
connected site until expiry. No event tells the page. The session is dropped even if the wallet had also
approved a chain that is still on the list.

**Reproduction:** store a session on chain 1 with accounts on 1 and 10, then load with `chains: [10]`.

### 24. Info: smaller notes

- **An empty answer is a success [ran].** `src/core/link.ts:318-319`: `{id}` with neither `result` nor
  `error` resolves the request with `undefined`. Results are never checked for shape, so an
  `eth_sendTransaction` "hash" may be any JSON value.
- **`close()` does not close a browser wallet [ran].** `src/core/wallet.ts:208`: requests still reach the
  provider afterwards, and its events are still emitted.
- **The envelope text is malleable [ran].** `src/core/bytes.ts:9`: `atob` ignores whitespace, so a relay
  can alter a genuine message's text and pass the `seen` filter (`src/core/link.ts:302`). The stored `done`
  ids still stop it being acted on twice. It does cause another reply and resets the reconnect delay
  (`:310`).
- **`bad` is not keyed by topic [read].** `src/core/link.ts:306`: a genuine message first delivered under
  the wrong topic is then dropped under the right one. A relay could withhold it anyway.
- **Inherited names pass the method lookup [read].** `src/core/link.ts:348`: `INBOUND['constructor']` is
  truthy, so such a message takes a place in `done` or `early`. No branch handles it.
- **Any announcement can claim any `rdns` [read].** `src/adapters/wallets/eip6963.ts:17`: the first one
  wins, so a script can take a known wallet's id and name. Twenty false announcements fill the list and
  shut real wallets out. A resumed session trusts the id alone.
- **Accounts from other chains are in one list [read].** `src/core/link.ts:449`: documented, but a page
  cannot tell which address belongs to which chain. That matters for contract wallets, which may not exist
  at that address on another chain.
- **Trusted Types [read].** `src/widgets/index.ts:128` and `:155` assign `innerHTML`. Both strings are the
  library's own, but a page enforcing Trusted Types will see them throw.
- **Removed elements stay subscribed [read].** `src/widgets/index.ts:56-58`, `:100`: removing an element
  without setting `wallet = null` leaves it in `subs`, so it is kept in memory, repainted, and still causes
  a `resume()` whenever the page returns to the front.
- **The log shows answers in full [read].** `src/widgets/index.ts:198`: a late signature is written to the
  DOM, where session-recording scripts can read it.

---

## The surfaces that were asked about

**The cipher.** No finding on correctness. **[ran]** `seal` matched OpenSSL's ChaCha20-Poly1305 for lengths
0, 1, 15-17, 63-65, 127-129, 255, 256, 1000, 65536 and 200 random lengths, and with key, nonce and text all
`0xff` at 16, 32, 48 and 64 bytes. `open` returned the original in the round trips.

- The Poly1305 key is block 0 and encryption starts at block 1. `r` is clamped. The tag covers the
  ciphertext, its zero padding and both lengths.
- A zero-length message gives a bare 16-byte tag. At a block boundary no padding or extra keystream is added.
- The 4 GiB limit needs about 2^26 blocks, far below the 32-bit counter's wrap.
- The comparison reads all 16 bytes without an early exit, and nothing is decrypted before it passes.
  BigInt arithmetic is not constant-time; I found no practical way to use that here.
- The nonce is assumed unique per key. Every caller (`src/core/link.ts:283`, `:427`) draws 12 fresh random
  bytes, including when a delete is sent again. Both sides share one key, which is sound at this volume.

**The envelope.** Only type 0 is read; type 1 and everything else is refused (`src/core/envelope.ts:14`).
Empty, one-byte and three-byte inputs fail cleanly **[ran]**. Only base64, the type byte and the cut
positions are handled before authentication. JSON is parsed after it.

**Key agreement.** The pairing key is 32 random bytes. The X25519 pair is made per pairing and dropped at
settlement. The session key is HKDF-SHA256 of the shared secret. A peer's key must be 64 lowercase hex
digits. Nothing here tests for a low-order point or an all-zero secret: the code relies on WebCrypto to
refuse, as its specification requires. A replacement `Cryptography` port has to do the same. Storage is
finding 19.

**Fields from a wallet's message.**

| Field | Checked at | Reaches | Finding |
|---|---|---|---|
| Accounts, chains | `link.ts:128`, `:145`, `:408`, `:451` | session, store, events | 5, 11, 16 |
| Expiry | `link.ts:146`, `:377-378`, `:397` | session, timers; capped at a week | none |
| Name, description | string only, `link.ts:139` | store, text nodes | 16 |
| `url`, redirect | `link.ts:134-137` | `href` | 9 |
| Icons | `link.ts:131` | `img` `src`: an https icon shows the visitor's IP to a host the wallet chose | none |
| Event data | `link.ts:400-408` | chain, accounts | 5 |
| Result, error | result unchecked; error text and code at `link.ts:173` | promise, event, log | 16, 24 |

**Which chain a request goes to.** Over the relay, every request names a chain and the paths I traced keep
it to the page's list: settle `:373`, update `:386`, event `:404`, `switch` `:540`, request `:518`, stored
record `:187`. A wallet can move the default *among* the page's chains at any time, so a page that omits
`chain` may send on a different one of its own chains than it showed a moment earlier. For a browser
wallet, findings 2, 4 and 10 each let a request go to a chain the page did not name while it shows another.

**The state machine.** A second settle with a new id is ignored; with the same id it is answered and not
applied. A message from an earlier session uses another topic and key and is dropped. A message on the
wrong topic is ignored. Messages before the settle are held, up to eight. The exceptions are findings 5, 6,
7 and 11.

**Matching answers.** An answer needs the session's topic and an id in `reqs`, so an answer nobody asked
for is ignored. After a reload it becomes a `result` event. See findings 1 and 7.

**The relay as an adversary.** Openings and calls time out at 15 s, requests and pairings at five minutes,
and reconnects back off to 30 s. The sets `seen`, `bad`, `early`, `done`, `reqs` and `byes` are all bounded.
See findings 1, 5, 7, 12, 14, 15 and 17.

**Storage.** Malformed records are rejected whole, and displayed fields are checked again. See findings 3,
13, 18, 19 and 23.

**The custom elements.** Names, accounts and links are set as text or as properties, not markup. The two
`innerHTML` uses take no wallet data. The copy buttons write the pairing link, and an account that passed
the address check (subject to finding 22). Pairing without being asked is finding 20.

**The QR code.** No finding. The text affects only which modules are dark, and the SVG is built from
integers, so input cannot add markup. Version 13 is the maximum and longer text throws, so the output size
is bounded.

**The build.** No finding in what could be seen. The output directory is cleared first, source maps are not
requested, unexpected files in `npm/` and `npm/lib` stop the build, and lifecycle scripts are disabled for
the pack. Three limits:

- `LICENSE`, `README.md` and `package.json` ship as they are on the building machine, checked by name only.
- The check at `tools/build.ts:54` looks at names, not contents, and skips symbolic links because
  `isFile()` is false for them. Nothing here creates one.
- `npm pack` still reads the builder's own npm configuration.
