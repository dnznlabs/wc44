# Full report: opus leg

## How this was done, and what could not be run

All 22 scoped files were read in full. Where behaviour could be executed, it was. The sources were
imported unmodified into Node 24 and driven by a fake relay, fake wallet and fake providers.
Findings marked **[ran]** were observed that way; the others come from reading the code.

Not run:

- **No browser.** Claims about the custom elements, `localStorage` quota, navigation and image
  loading come from the code and from known browser behaviour.
- **No build.** `tools/build.ts` and `tsc` need dependencies that are not in the tree.
- **No real relay or wallet.** Claims about what a production relay does are marked as such.

The probe was one temporary script in `/tmp`, since deleted. Nothing was written to the tree.

## Severity scale

- **Critical**: remote key or fund compromise with no unusual precondition.
- **High**: an untrusted party gets a signature or transaction the page did not ask for, runs script
  in the page, or reads a session key.
- **Medium**: an untrusted party, or an ordinary situation, breaks a property the library claims
  (session ended, chain checked, answer delivered), with a precondition or limited effect.
- **Low**: limited, self-inflicted or recoverable effect, or a hardening gap.
- **Info**: worth knowing; no defect claimed.

Nothing was found that I would defend as Critical or High.

## Index

| # | Severity | Finding | Location |
|---|---|---|---|
| 1 | Medium | A session disconnected in one tab is written back by another | `src/core/link.ts:187` |
| 2 | Medium | Browser wallet: the chain guard trusts a cached chain | `src/core/wallet.ts:102` |
| 3 | Medium | Relay can stall `resume()` and release a request after the page was told it failed | `src/core/link.ts:270`, `:499` |
| 4 | Medium | Held messages over 2 MiB make the session unusable, in a reconnect loop | `src/core/link.ts:248`, `:260` |
| 5 | Medium | EIP-6963: the first script to claim an `rdns` owns it, including at silent resume | `src/adapters/wallets/eip6963.ts:17` |
| 6 | Medium | The pairing key goes to third-party web hosts in a query string | `src/core/link.ts:117` |
| 7 | Low | `switch()` resolves when the browser wallet did not move | `src/core/wallet.ts:110` |
| 8 | Low | A wallet moves the default chain of requests that name none | `src/core/link.ts:395`, `:377`, `:491` |
| 9 | Low | No size limit on wallet fields; they can fill the origin's storage | `src/core/link.ts:135`, `:142`, `:399` |
| 10 | Low | The log limits lines, not their length | `src/widgets/index.ts:177` |
| 11 | Low | A failed `request()` may have been sent, and the error does not say so | `src/core/link.ts:499` |
| 12 | Low | A refused `irn_subscribe` strands an approved pairing | `src/core/link.ts:337` |
| 13 | Low | `hasMore` in a fetch is ignored | `src/core/link.ts:260` |
| 14 | Low | Inherited property names pass the inbound method allowlist | `src/core/link.ts:341` |
| 15 | Low | Duplicate filter is keyed on base64 text, which the relay can vary | `src/core/link.ts:295` |
| 16 | Low | Disconnect while offline never reaches the wallet and is not reported | `src/core/link.ts:404`, `:521` |
| 17 | Low | Session keys sit in plaintext storage, and a planted record is believed | `src/core/link.ts:147`, `src/adapters/store/local.ts:5` |
| 18 | Low | The relay identity is never rotated | `src/core/link.ts:235` |
| 19 | Low | "Open the wallet to approve" goes to a host the wallet chose, not shown | `src/widgets/index.ts:162`, `src/core/link.ts:483` |
| 20 | Low | A relay wallet's icon is a remote beacon | `src/core/link.ts:128`, `src/widgets/index.ts:156` |
| 21 | Low | The picker contacts the relay unasked on a phone, and can replace another pairing | `src/widgets/index.ts:109` |
| 22 | Low | Large invalid envelopes block the main thread | `src/core/cipher.ts:26`, `src/core/link.ts:300` |
| 23 | Low | Starting a relay pairing ends the browser session before checking the relay is usable | `src/core/wallet.ts:176` |
| 24 | Low | Removed elements stay subscribed for the wallet's lifetime | `src/widgets/index.ts:58`, `:98` |
| 25 | Low | A provider can raise repeated switch prompts | `src/core/wallet.ts:68` |
| 26 | Low | Wallet-driven timer growth through `wc_sessionExtend` | `src/core/link.ts:408` |
| 27 | Info | The build checks top-level names in `npm/`, not contents | `tools/build.ts:18` |

---

## Medium

### 1. A session disconnected in one tab is written back by another [ran]

**`src/core/link.ts:187`** (`save`), `:180` (the only read), `src/core/wallet.ts:127`, `:132`;
`src/adapters/store/local.ts:5`

The record is read once, at construction. Every later `save()` writes that client's whole in-memory
state. There is no re-read, version or `storage` listener, so two tabs sharing one `localStorage`
key overwrite each other.

The second tab may also never learn of the disconnect. Both tabs use the stored relay key, and
`jwt.ts:5` states that the relay never hands a client its own messages. Tab A's `wc_sessionDelete`
would then not be delivered to tab B.

**Reproduction:** pair in tab A and open tab B on the same store. Call `disconnect()` in A; the
stored session becomes `null`. Any save in B, such as answering a `wc_sessionPing` or making a
request, writes the session back. In the probe a third client then resumed the deleted session.

**Effect:** the symmetric key the visitor discarded is back in storage, and the UI shows a connected
wallet. The same overwrite loses tab A's entries in `reqs`. After a reload, A's answer to a sent
transaction fails the `st.reqs[m.id]` check (`:308`) and is dropped without a `result` event. It can
also lose tab A's pending pairing.

### 2. Browser wallet: the chain guard trusts a cached chain [ran]

**`src/core/wallet.ts:102-105`**; the cached value is set at `:69` and `:89`

`request({ chain })` compares `chain` with `s.chain`, the last value heard, and then sends a request
that does not carry the chain. `provider.on` is optional (`:74`), and the code handles a wallet with
no `chainChanged` in `switch()` (`:106`) but not in `request()`. For such a wallet the value is never
refreshed after connecting. With a normal wallet there is still a window before the event arrives.

**Reproduction:** a provider without `on` answers `eth_chainId` with `0x1` at connect. The user then
moves the wallet to 137. `request({ method: 'eth_sendTransaction', chain: 1 })` passes the guard and
reaches the provider while it is on 137, and `session().chain` still says 1.

**Effect:** the page shows one chain while sending on another, possibly one it never named. The
comment at `:100` says this is what the guard prevents. Asking `eth_chainId` immediately before
sending would narrow the gap. A provider that deliberately lies cannot be fully defended against.

### 3. The relay can stall `resume()` and release a request after the page was told it failed [ran]

**`src/core/link.ts:270`**, `:295`, `:348`, `:499`, `:503`; `src/core/wallet.ts:180`

Three behaviours combine:

1. The caller that opens the socket waits for every held message to be handled, one at a time (`:270`).
2. A repeated wallet request is answered again, and that publish is awaited for up to `relayMs` (`:348`).
3. The duplicate filter uses the last 24 characters of the *text* (`:295`). `atob` ignores ASCII
   whitespace, so a relay can make many distinct copies of one genuine message (finding 15).

A relay holding one genuine envelope can return many copies in a single fetch and answer each reply
just inside the timeout. `resume()` or `request()` then waits for the sum of those delays. With
thousands of copies in one 2 MiB frame and 15 s each, that is hours. `composeWallet.resume` shares the
in-flight promise, so every later `resume()` waits on the same one.

When the wait ends, `online().then(… publish …)` does not check whether the waiter was already
rejected at five minutes.

**Reproduction:** drop the socket after a settle, then call
`request({ method: 'eth_sendTransaction' })`. Answer the fetch with 60 whitespace variants of the
settle and delay each publish acknowledgement by about 10 s. The promise rejected with "the wallet
did not answer" while nothing had been published. The request was published afterwards, 10 s past its
own `expiryTimestamp`.

**Effect:** a page that retries after the rejection can have two transactions outstanding. Only the
wallet's own enforcement of `expiryTimestamp` prevents a prompt for the first. A relay refusing
service is known; sending a request already reported as failed is a separate problem.

### 4. Held messages over 2 MiB make the session unusable, in a reconnect loop [ran]

**`src/core/link.ts:248`**, `:260`, `:221-225`

A frame over 2,097,152 characters is discarded silently. If that frame is the answer to
`irn_batchFetchMessages`, the call times out, the socket is closed and the loop reopens it. The same
fetch then returns the same oversized answer. `online` is never emitted, and every request fails.

**Reproduction:** a relay answers the fetch with one held message of 2.2 million characters. The
client reopened repeatedly, `resume()` rejected with "the relay did not answer", and there were no
`online` events.

**Effect:** a malicious relay can do this at will. A wallet may manage it too, by publishing several
large messages while the page is away, if the relay batches them into one frame; I could not check
that against a real relay. The state lasts until the messages expire or the visitor disconnects. A
single live answer over the limit is also dropped with no error, so its request just times out.

### 5. EIP-6963: the first script to claim an `rdns` owns it, including at silent resume [ran]

**`src/adapters/wallets/eip6963.ts:17`**; `src/core/wallet.ts:183-186`

Wallets are keyed by `info.rdns`, a self-declared string. The first announcement wins and later ones
with that `rdns` are dropped without a trace. `info.uuid` is ignored. The list also stops at twenty,
so twenty made-up announcements hide every wallet that announces later.

The stored `via` is that same string. At load, `resume()` connects to whichever provider claimed it
first, with no prompt from the library.

**Reproduction:** a hostile extension dispatches
`eip6963:announceProvider` with `{ info: { rdns: 'io.metamask', name: 'MetaMask' }, provider: evil }`
before the genuine wallet. The list holds only the hostile entry. A visitor whose record says
`via: 'io.metamask'` is resumed onto `evil`, which picks the accounts shown and receives every request.

**Effect:** substituted accounts and intercepted requests, with no sign that two providers claimed
one identity. The precondition is a hostile extension or script already in the page, which has other
options too. Showing both entries, or flagging the conflict, would make it visible.

### 6. The pairing key goes to third-party web hosts in a query string

**`src/core/link.ts:116-119`**, `:482`; drawn at `src/widgets/index.ts:125`

The MetaMask and Rainbow links are `https://metamask.app.link/wc?uri=…` and
`https://rnbwapp.com/wc?uri=…`, and the `uri` contains `symKey`. If the operating system does not
hand the link to an app, the browser requests it. The key then reaches that host's servers and logs,
any redirect target, and browser history. `trust://` and bare `wc:` links go to whichever app
registered the scheme.

**Reproduction:** tap "MetaMask" on a phone without the app installed. The browser sends
`GET /wc?uri=wc%3A<topic>%402%3F…symKey%3D<key>` to `metamask.app.link`.

**Effect:** for up to five minutes, anyone holding the link can answer the proposal first. The first
answer stands (`:324`), so the page would show the attacker's accounts as the visitor's. A dapp that
pays out to "the connected account" would pay the attacker. The holder cannot read a session agreed
by another wallet, because that key comes from X25519. This is common WalletConnect practice, but the
exposure is real and the page is not told about it.

---

## Low

### 7. `switch()` resolves when the browser wallet did not move [ran]

**`src/core/wallet.ts:107-111`**

After the switch call resolves, the wallet's actual chain is read and stored but never compared with
the chain requested.

**Reproduction:** a provider answers `wallet_switchEthereumChain` with `null` and stays on chain 1.
`await switch(10)` resolves and `session().chain` is 1. A following request with no `chain` goes out
on chain 1.

The interface comment says the `chain` event is the signal, but a resolved promise reads as success.
`back()` (`:68`) does not check the result either.

### 8. A wallet moves the default chain of requests that name none [ran]

**`src/core/link.ts:395`** (event), `:377` (update), `:491` (default)

**Reproduction:** with `chains: [1, 10]` and both approved, the wallet sends
`wc_sessionEvent { event: { name: 'chainChanged', data: 10 } }`. The page's next
`request({ method: 'eth_sendTransaction' })` carries `eip155:10`. An update listing only chain 10
accounts does the same.

The chain is always one the page named *and* the wallet approved. I found no relay path to any other
chain. The risk is a page that computed an address or amount for chain 1, omitted `chain`, and had
the default moved underneath it. The `LinkOptions.chains` comment (`:58`) says a wallet that moves
"is not followed there", which is easy to read as covering this case too.

### 9. No size limit on wallet fields; they can fill the origin's storage [ran, quota not run]

**`src/core/link.ts:135-142`**, `:369`, `:383`, `:399`; double encoding at `src/core/wallet.ts:133`

`name`, `description`, icon count and length, and account count are limited only by the 2 MiB frame.
The link's record is JSON stored as a string inside another JSON record, so quotes are escaped twice.

**Reproduction:** a `wc_sessionSettle` whose metadata `name` is 700,000 `"` characters produced a
stored record of 2,800,641 characters. Adding a large update and a large `accountsChanged` should
approach a typical 5 M character `localStorage` quota.

**Effect:** the dapp's other `setItem` calls on that origin can fail. Once this client's own writes
fail, the older record stays, so a reload returns to stale state. The same strings are copied and
serialised on every `session()` call and every repaint.

### 10. The log limits lines, not their length

**`src/widgets/index.ts:175-180`**, `:187-193`, `:197`

Two hundred lines are kept at any length, and all of them are joined into one `pre` on every write.

**Reproduction:** a wallet repeatedly sends `accountsChanged` with about 25,000 addresses. Each makes
a line of about 1 MB, so 200 of them hold hundreds of megabytes, rejoined each time. A long
`error.message` from the wallet does the same for one line.

### 11. A failed `request()` may have been sent, and the error does not say so

**`src/core/link.ts:496-503`**

If the relay takes the publish and the connection drops before the acknowledgement, the promise
rejects with "relay connection lost" or "the relay did not answer". The library keeps the id because
it knows the message may have been sent. The caller gets a plain `Error`, the same as for a request
that never left. A later answer arrives as a `result` event.

**Reproduction:** accept `irn_publish` for an `eth_sendTransaction`, forward it, then close the
socket. The page sees a rejection while the wallet shows the prompt. A page that retries on error can
get two transactions.

### 12. A refused `irn_subscribe` strands an approved pairing

**`src/core/link.ts:337`**

In the opening sequence, a failed subscribe closes the socket so that the loop tries again (`:258`).
Here an *error answer* from the relay only becomes an `error` event. The socket stays open without
the session topic, and the wallet's response is already in `seen`, so nothing retries.

**Reproduction:** answer the session topic's `irn_subscribe` with `{ error: { message: 'x' } }`. The
wallet believes it has connected and the page waits until the pairing expires, unless the socket
happens to drop.

### 13. `hasMore` in a fetch is ignored

**`src/core/link.ts:260-261`**

As I remember the relay protocol, `irn_batchFetchMessages` returns `{ messages, hasMore }`. Only
`messages` is read and the fetch is not repeated.

**Reproduction:** return `{ messages: [...], hasMore: true }` with the answer to a pending request in
the remainder. It is not collected until some later reconnect, if then. Not checked against a live
relay.

### 14. Inherited property names pass the inbound method allowlist [ran]

**`src/core/link.ts:341`**

`INBOUND[m.method!]` is a lookup on an ordinary object, so `toString`, `constructor` and similar
names return a truthy function. The message then goes on to change `done` and `last`.

**Reproduction:** the wallet sends
`{ id: 9e15, method: 'toString', params: { event: { name: 'accountsChanged' } } }`. A later genuine
`wc_sessionUpdate` was then ignored as older, and the session kept the previous account and chain. A
repeat of the bogus message is answered with an undefined tag and lifetime.

Only the authenticated wallet can do this, to its own session. It contradicts the comment at `:110`
that anything else is ignored. `Object.hasOwn` would close it.

### 15. The duplicate filter is keyed on base64 text, which the relay can vary [ran]

**`src/core/link.ts:295`**; `src/core/envelope.ts:13`

`decode` accepts any text `atob` accepts. Whitespace near the end changes the mark but not the
decoded bytes, so one genuine envelope passes `seen` any number of times.

**Reproduction:** deliver `text.slice(0,-3) + ' ' + text.slice(-3)`. It decrypts and is processed
again.

The second layer (`done`, `last`, deleted `reqs`, `p.session`) held in every case I traced: no state
change was applied twice. What remains is that each copy costs a decryption and a published reply,
and resets the reconnect delay (`:303`). It is also what makes finding 3 practical. Keying on the
decoded tag, or rejecting non-canonical base64, removes it.

### 16. Disconnect while offline never reaches the wallet and is not reported

**`src/core/link.ts:404`**, `:514-522`

`bye` swallows every error, and `drop()` has already discarded the key, so it cannot be retried.

**Reproduction:** go offline and press Disconnect. The promise resolves, the page shows no session,
and the wallet lists the dapp as connected until the session expires, up to a week. Forgetting
locally first is reasonable; reporting full success is not accurate.

### 17. Session keys sit in plaintext storage, and a planted record is believed

**`src/core/link.ts:147-159`**, `:180-185`; `src/adapters/store/local.ts:5`

With `createLocalStore`, the session's symmetric key, the pairing's X25519 private key and the
Ed25519 relay key are plaintext in `localStorage`. The default store is memory, which avoids this.

- **Reading:** one moment of script on the origin yields a key that works elsewhere for the life of
  the session, after the injected script is gone.
- **Writing:** the shape checks are thorough, but nothing ties a record to a pairing this client
  made. **Reproduction:** store `via: 'relay'` with a settled session using an attacker's topic and
  key, an account on a page chain and a future expiry. The next load shows the attacker's account as
  connected and sends requests to the attacker.

The expiry is limited to a week from load, and displayed fields are sanitised again. Same-origin
script is already powerful; what this adds is persistence after it has gone.

Smaller gaps in the same check: `HEX.test` coerces, so a one-element array passes as a topic or key
and later fails inside `unhex`. `pending.priv` may be any string, which gives a pairing that can
never complete. `last` may hold `Number.MAX_SAFE_INTEGER`, which suppresses every later update and
event.

### 18. The relay identity is never rotated

**`src/core/link.ts:235`**; `src/core/jwt.ts:9`

`rk` survives disconnects and new pairings. With a persistent store, the relay sees one `did:key` for
this visitor on this origin indefinitely.

**Reproduction:** pair, disconnect, then pair again a month later with another wallet. The JWT `iss`
is the same. The stated need for a stable key covers reloads within a session, not after
`disconnect()`.

### 19. "Open the wallet to approve" goes to a host the wallet chose, not shown

**`src/widgets/index.ts:162`**; `src/core/link.ts:131`, `:134`, `:483`

**Reproduction:** settle with
`controller.metadata.redirect.universal = 'https://evil.example/approve'`. While a request is open,
the account element shows that link under the library's own wording, in the same tab, with no host
displayed.

`wake()` returns only a bare `scheme://` or an `https` link, so it cannot run script. The scheme
check is a deny-list, so others such as `tel://` or `ms-settings://` pass, though with nothing after
the slashes. The realistic attacker is someone who won the race in finding 6. The wallet's name link
(`:157`) has the same property, with text also chosen by the wallet, but opens a new tab with
`noopener noreferrer`.

### 20. A relay wallet's icon is a remote beacon

**`src/core/link.ts:128`**; `src/widgets/index.ts:156`

**Reproduction:** settle with `icons: ['https://evil.example/p.png?id=1']`. The browser requests it
when the account element draws. Each repaint makes a new `img`, so an uncacheable image is requested
again whenever the drawn state changes.

This reveals the visitor's IP address, user agent and timing to a host the wallet picked. The host
may also be a private address such as `https://192.168.1.1/…`. Browser wallets' icons are limited to
`data:` URIs for this reason (`wallet.ts:9`); relay wallets' are not. The referrer is withheld.

### 21. The picker contacts the relay unasked on a phone, and can replace another pairing

**`src/widgets/index.ts:109-113`**, `:121`, `:131`

On a phone with no browser wallet, the element pairs once it is on screen unless it has the `manual`
attribute. With no action from the visitor, this:

- opens a connection to the relay, revealing IP address, user agent, the project id and a stable
  relay identity;
- generates keys and writes them to the page's store;
- publishes a proposal and makes a pairing link live for five minutes.

`pairing()` is `null` until the proposal has been sent, so a pairing in flight is invisible to the
element.

**Reproduction:** the page calls `wallet.connect()` as the element scrolls into view, or the visitor
presses "Connect a wallet on a phone" while the automatic pairing is being sent. The second
`connect()` cancels the first, which rejects with "a new pairing was started".

### 22. Large invalid envelopes block the main thread [ran]

**`src/core/cipher.ts:26-34`**; `src/core/link.ts:300`

Poly1305 uses `BigInt` and runs synchronously. One invalid 2 MiB envelope took 86 ms here, and a
phone will be slower.

**Reproduction:** the relay sends a stream of distinct, maximum-size, invalid envelopes on a known
topic. Each is authenticated in full. The `bad` set stops only exact repeats. This goes beyond
refusing service: it freezes the dapp's page, not just the wallet connection. Nothing limits the
rate or hangs up after repeated failures.

### 23. Starting a relay pairing ends the browser session before checking the relay is usable

**`src/core/wallet.ts:176`**

`connect()` clears `via`, saves and emits `disconnect` before `relay.connect()` runs its `able()` check.

**Reproduction:** with an extension connected, in a browser without X25519, call `connect()`. It
rejects with "this browser cannot reach a wallet by relay", and the working session is already gone.

### 24. Removed elements stay subscribed for the wallet's lifetime

**`src/widgets/index.ts:58`**, `:98`, `:184`

An element leaves `subs` only when its `wallet` property changes. Removing it from the document does
not unsubscribe it.

**Reproduction:** a single-page app mounts and unmounts `<wc44-account>` on each navigation. Every
old instance is retained and repaints on every event. `subs.size` never reaches zero, so the
`visibilitychange` resume keeps running with nothing on screen. Log elements also keep listeners that
cannot be removed, because `Wallet.on` has no counterpart.

### 25. A provider can raise repeated switch prompts

**`src/core/wallet.ts:66-69`**

Each *distinct* chain outside the page's list triggers one `wallet_switchEthereumChain` with no user
action.

**Reproduction:** a provider emits `chainChanged` with 1001, 1002, 1003 and so on. Each gets a switch
request, a five-minute timer and an entry in `away`, with no limit. A misbehaving provider mostly
harms itself, but the set and the timers live in the page.

### 26. Wallet-driven timer growth through `wc_sessionExtend`

**`src/core/link.ts:388`**, `:408`

Timers cannot be cancelled, and each new expiry adds one.

**Reproduction:** settle with a short expiry, then send extensions each one second later than the
last. Each leaves a timer and closure until its time comes, up to about 604,800 before the one-week
limit slows it to one per second. Each also causes a save and a published reply.

---

## Info

### 27. The build checks top-level names in `npm/`, not contents

**`tools/build.ts:18`**, `:54`, `:67`

- The allowlist covers names directly inside `npm/`. The contents of `package.json` and `README.md`
  go out as they are, and a directory with an allowed name would pass. `npm/lib` is deleted first,
  so stale output there is not a route in.
- The output check accepts any `.d.ts` at any depth and any `.js` directly in `npm/lib`.
- No source maps are requested, and nothing in the script injects environment variables or absolute
  paths into the output. I saw no route for the building machine's data.
- `tsconfig.lib.json` extends `tsconfig.dom.json`, which is out of scope. An option there such as
  `declarationMap` would produce `.d.ts.map` files, and the output check would stop the build.
- Source comments survive in the declarations, including internal issue numbers.
- The `.ts` to `.js` rewrite (`:59`) matches `from "…"` only. An inferred `import("./x.ts")` type
  would be left unchanged and break consumers. This is functional, not a security matter.

### Smaller observations

- **Relay silence:** there is no heartbeat. `online()` treats `readyState === 1` as alive (`:230`),
  so after a phone suspends, `resume()` can return at once on a dead socket. Nothing notices until
  the next call times out.
- **Unused subscriptions:** `irn_unsubscribe` is never sent. Old topics stay subscribed while the
  socket is open, so the relay can link them.
- **Accounts across chains:** `session().accounts` lists the current chain's accounts first, followed
  by accounts approved only on the page's *other* chains (`:422`). A page using `accounts[1]` may
  name one not approved on `session().chain`.
- **Closed client:** `close()` stops the relay and storage writes, but a connected browser wallet
  still emits events and accepts requests (`wallet.ts:202`).
- **Ids as order:** updates are ordered by the wallet's message id. If the wallet's clock moves
  backwards, its later updates are acknowledged and ignored (`:359`).
- **Clipboard:** "Copy the pairing link" puts the key on the system clipboard, readable by other apps
  and clipboard history for its five useful minutes.

---

## Surfaces checked, and what was found there

### The cipher

It matched Node's OpenSSL `chacha20-poly1305` for every length from 0 to 699 with random inputs, and
for all-ones key, nonce and plaintext at 0, 16, 64, 65 and 4096 bytes. **[ran]** Against RFC 8439:

- The constants, rounds, clamp, final addition, padding and little-endian lengths are correct. The
  Poly1305 key is taken from block 0 and data starts at block 1.
- A zero-length message gives a 16-byte tag over the length block alone. At a multiple of 16 no
  padding is added; at a multiple of 64 no extra block is generated.
- The counter would wrap after about 256 GiB. `MAX` stops at 4 GiB, and frames stop at 2 MiB.
- The tag is checked before decryption. The comparison accumulates differences without an early exit.
  `BigInt` arithmetic is not constant-time, but I see no practical way to measure it here.
- The nonce must be unique per key. `encode` has one caller (`link.ts:276`), which passes 12 fresh
  random bytes. Both peers share one key for both directions, so uniqueness also depends on the
  wallet's randomness.

### The envelope

Type 1 is never parsed: any first byte except 0 is refused. Empty and short inputs throw. Only the
base64, the type byte and the cut points are handled before authentication, and JSON is parsed after.
The type byte is not authenticated, but a changed one is refused. The one weakness is non-canonical
base64 (finding 15).

### Key agreement and the keys' lives

- The peer's key must be 64 lowercase hex characters. Two low-order points, 0 and 1, were refused by
  Node's WebCrypto. **[ran]** The core relies on the adapter for this; a custom `Cryptography` port
  that returned an all-zero secret would be accepted, and the port's contract does not mention it.
- The X25519 private key lives in `pending` and is dropped at settle, expiry or withdrawal. The
  session key lives in `session` until it ends. Storage is covered in findings 1 and 17.

### Fields from a wallet's message

Accounts must match CAIP-10 with a 40-digit address. Expiry must be a safe integer, in the future,
and is limited to a week. `url` and `universal` must be `https` with a plain host, and `native` a bare
scheme. Error messages become text only. No field I traced reaches markup. Missing limits are in
finding 9. Request results go to the page unchanged, as they must.

### Which chain a request goes to

Over the relay, every way of setting the chain (settle, update, event, `switch`, stored record)
requires a chain the page named and the wallet approved. For a browser wallet, see findings 2 and 7.

### The session's state machine

- A second settle is ignored or only re-acknowledged. A settle after the pairing expired is refused,
  and the wallet is told.
- Requests before settle are queued, at most eight, and replayed in order.
- A message from an earlier session has no key here and is dropped. Requests on the pairing topic
  are ignored.
- A second or concurrent answer to a proposal is ignored through `taking` and `p.session`.

### Matching answers to requests

An answer needs the session's topic and an id in `st.reqs`, which is then deleted. An unasked answer
does nothing. One arriving after a reload becomes a `result` event, unless another tab overwrote the
record (finding 1). A page's own messages reflected by the relay had no effect that I found.

### The custom elements and the QR code

- `innerHTML` is used twice: with a constant icon (`widgets/index.ts:150`) and with `qrSvg(uri)`
  (`:124`). All other text uses `textContent`.
- `qrSvg` outputs only numbers it computed. Text containing `"><img onerror=1>` did not appear in the
  output. **[ran]** Input past version 13 throws, so size is bounded.
- The copy buttons write the validated account and the library's own pairing link.
- A browser wallet's icon must be a `data:image/` URI and is only used as an `img` source, where an
  SVG cannot run script.
