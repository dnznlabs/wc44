# Full report: leg "opus"

## What was run and what was not

- All 22 scoped files were read in full. Nothing outside the tree was read.
- Findings marked **[ran]** were reproduced under Node 24.22.2. A harness passed on stdin imported the
  scoped `.ts` files unmodified and supplied a fake relay, a fake wallet and a fake clock. No file was written to the tree.
- **Not run:** a real browser, a real relay, a real wallet, the widgets (no DOM here) and `tools/build.ts`
  (its dependencies are not in the tree). Findings marked **[read]** come from the source only.
- `tsconfig.dom.json` and `npm/package.json` decide part of what the build ships. They are out of scope and were not seen.

## Severity scale

- **High**: an untrusted party (wallet, relay, provider) gets a signature or transaction the page did not ask for, runs script, or reads session keys, without unusual preconditions.
- **Medium**: the page acts on a wrong account, chain or session, or an ended session or its key comes back, in a realistic situation.
- **Low**: bounded denial of service, misleading state, privacy loss, or a defect that needs an unusual precondition.
- **Info**: hardening, a departure from the documented behaviour, or an assumption worth recording.

No High finding was made.

| # | Sev. | Where | Finding |
|---|---|---|---|
| 1 | Medium | `src/core/link.ts:187`, `:480-482` | Two tabs share one record; an ended session and its key are written back |
| 2 | Medium | `src/core/link.ts:392`, `:413` | `accountsChanged` shows accounts from a chain the page never named, and one list is used for every chain |
| 3 | Medium | `src/core/wallet.ts:69`, `:79-84`, `:95` | The browser-wallet chain guard trusts a cached chain; a request naming chain 1 goes out on another |
| 4 | Low | `src/core/link.ts:293`, `:346`, `:268` | Base64 malleability defeats the duplicate filter: unlimited signed-in publishes, and `resume()` held open |
| 5 | Low | `src/core/link.ts:390`, `:476` | The wallet can move the default chain back after the page's own `switch()` |
| 6 | Low | `src/core/wallet.ts:98-102` | `switch()` resolves when the browser wallet did not switch |
| 7 | Low | `src/core/wallet.ts:71-84` | An account change during connect is lost; the page shows the old account |
| 8 | Low | `src/core/link.ts:490`, `:429`, `:482`; `src/widgets/index.ts:35`, `:97` | A closed client still writes its old state to the store, and the widgets trigger it |
| 9 | Low | `src/core/link.ts:246`, `:258` | Held messages over 2 MiB in all cause a permanent reconnect loop |
| 10 | Low | `src/core/link.ts:259` | Only the first page of held messages is read |
| 11 | Low | `src/core/link.ts:473`, `:306` | The 51st open request discards the first one's answer, then reports "did not answer" |
| 12 | Low | `src/core/link.ts:292` | An answer over 262,144 characters is acknowledged to the relay and silently dropped |
| 13 | Low | `src/core/link.ts:375`, `:392`, `:357-358` | A wallet's withdrawal of access is ignored, and the ignored message still blocks older valid ones |
| 14 | Low | `src/core/link.ts:117-120`, `:465`; `src/widgets/index.ts:124-125` | The pairing key goes to third-party web servers, to any app claiming `trust://`, and to the clipboard |
| 15 | Low | `src/core/link.ts:199`, `:322` | An answered pairing is still offered; a link holder can occupy it for five minutes |
| 16 | Low | `src/core/link.ts:132-135`, `:466`; `src/widgets/index.ts:160` | `wake()` can send the visitor to any https page the wallet chose, in the same tab |
| 17 | Low | `src/core/link.ts:129`, `:139`; `src/widgets/index.ts:154` | Remote icons let the wallet's peer track the visitor and probe internal hosts |
| 18 | Low | `src/core/link.ts:233`, `src/core/jwt.ts:4-9` | One permanent relay identity links all of a visitor's pairings |
| 19 | Low | `src/widgets/index.ts:108-112` | The automatic pairing contacts the relay with no gesture |
| 20 | Low | `src/core/link.ts:159`, `:235` | A stored signing pair whose halves do not match is never replaced |
| 21 | Low | `src/core/link.ts:277-298`, `src/core/cipher.ts:26-34` | Unauthenticated frames cost main-thread time and one `error` event each |
| 22 | Low | `src/widgets/index.ts:173-191` | The log bounds the number of lines but not their length, and bidi controls pass |
| 23 | Low | `src/adapters/wallets/eip6963.ts:17` | First announcement wins and 20 fill the list: an id can be taken, real wallets shut out |
| 24 | Low | `src/core/link.ts:183`, `:422-431` | After a reload nothing announces that the pairing expired |
| 25 | Info | several | Smaller departures and hardening notes |

---

## Medium

### 1. Two tabs share one record; an ended session and its key are written back [ran]

**`src/core/link.ts:187`** (`save`), **`:480-482`** (the five-minute timer), `src/core/wallet.ts:121`, `src/adapters/store/local.ts:5`

`createLocalStore()` is one key for the whole origin. Each client reads it once, at construction
(`link.ts:181`, `wallet.ts:118`), then overwrites the **whole** record from memory on every `save()`. There is no
`storage` listener, no re-read and no version. Two tabs of one dapp are therefore two writers of one
session.

The write does not need the visitor to do anything. `request()` sets a timer that calls `gone(...)`, and so
`save()`, 300 s later, even if the request was answered long before.

**Reproduction:** tab 1 has a session and calls `request()`. Tab 2 loads and calls `disconnect()`, and the stored session is
`null`. When tab 1's timer fires, the store holds the session again with its symmetric key, and a
fresh load resumes it as connected. With `createWallet`, `via` goes back to `relay` as well.

**Effects**
- The visitor pressed Disconnect, yet the next page load says "connected" to a session the wallet was told is over. The session key is back in `localStorage`.
- Tab 1 may never hear of the end. The delete was published by tab 2 under the same relay key, and `jwt.ts:4-6` says the relay never hands a client its own messages back.
- If tab 2 pairs with a *different* wallet, tab 1's next save replaces the new session with the old one.
- The tabs overwrite each other's `chain`, `reqs`, `done` and `last`. `done` is the persisted replay protection.

**The same root gives a duplicate answer [ran].** A tab loaded while a request is open reads that request's id from the
record. When the answer is delivered to both tabs, the asking tab's promise resolves and the other
tab emits `result` as a late answer. A dapp that acts on `result` acts twice. This needs the relay to deliver to
both sockets; the fake relay did, and a real one was not tested.

### 2. `accountsChanged` shows accounts from a chain the page never named, and one list is used for every chain [ran]

**`src/core/link.ts:392`**, `:413`

An entry in CAIP-10 form is accepted when its chain is in `chainsOf(s)`, which is *every chain the wallet put in the session*, not
only the page's. `accountsOf` filters by `asked()` for namespace accounts, but returns `s.accounts`
without any filter once it is set. The comment at `:388` says MetaMask adds its own network to every session, so a
session with an extra chain is the normal case.

**Reproduction A:** the page asks for `[1]` and the wallet settles `eip155:1:0xaaa…` and `eip155:11155111:0xbbb…`. The page correctly shows
`0xaaa…`. The wallet then sends `wc_sessionEvent {event:{name:'accountsChanged', data:['eip155:11155111:0xbbb…']}}`.
`session()` becomes `{accounts:['0xbbb…'], chain:1}`: an account approved only on Sepolia, shown as the account on mainnet.

**Reproduction B:** the wallet approves `eip155:1:A` and `eip155:10:B`, then sends `accountsChanged ['eip155:1:A']`. After the page's
`switch(10)`, `session()` shows chain 10 with account A, though only B was approved there. The chain
in the entry is checked and then thrown away.

`params.chainId`, which says which chain the event is about, is never read (`:387-392`).

This matters most for contract accounts, whose address on one chain may belong to nobody, or to someone else, on another. A dapp
that uses `accounts[0]` as a recipient or deposit address sends funds there.

### 3. The browser-wallet chain guard trusts a cached chain [ran]

**`src/core/wallet.ts:95`** (guard), `:69` (the only update), `:79-84` (listener setup)

A browser wallet's request cannot carry a chain, so the guard compares `chain` with `s.chain`. That value
changes only through `chainChanged`, or after the library's own `switch()`. `eth_chainId` is not asked again before a request.
Three ways it goes stale:

- **The provider has no `on`.** The type makes it optional (`ports.ts:55`) and the comment at `:97` says such wallets are supported.
  **Reproduction:** connect on `0x1`, change the wallet to `0x89`, then call
  `request({method:'eth_sendTransaction', chain:1})`. It is forwarded while the wallet is on 137 and the page still shows 1.
- **`on` throws once.** `wired = true` is set at `:80`, *before* `provider.on` is called. The first connect rejects; the second succeeds
  with no listeners and no warning, and every later change is missed. The "second connect succeeds" step was run.
- **The provider says nothing, or says it late.** The request is checked against the last thing it said.

The chain shown and the chain signed for then differ, and naming `chain` does not protect the page although
`:91-92` promises that it does. A malicious provider can always lie about `eth_chainId` too; the finding is about
honest but incomplete ones. Asking `eth_chainId` just before a signing request narrows this to a race.

---

## Low

### 4. Base64 malleability defeats the duplicate filter [ran]

**`src/core/link.ts:293`** (`mark`), `:346` (answer again), `:268` (held messages one at a time), `src/core/bytes.ts:9`

The filter identifies a message by the last 24 characters of its *text*. `atob` ignores ASCII whitespace, so the relay can insert
spaces and tabs near the end and get a new text for the same authenticated bytes, without any key. The persisted `done` list still stops the message
being *acted on* twice, but `:346` **answers** it every time.

- **Publishes.** One genuine `wc_sessionPing`, re-delivered in 2,000 whitespace variants, produced 2,000 encrypted `irn_publish` calls. Exact
  copies produced none.
- **Hang.** Held messages are handled one at a time (`:268`), and each answer waits for the relay's acknowledgement. With 500 variants in one
  `irn_batchFetchMessages` answer and publishes never acknowledged, `resume()` was still unsettled after 10 simulated
  minutes. It had opened 40 sockets, one for each 15 s timeout.
- **Backoff.** Each variant also reaches `delay = 0` (`:301`), so a relay that replays one and drops the socket
  keeps reconnection at the fastest rate.

Marking by decoded bytes, or refusing text that is not canonical base64, closes all three.

### 5. The wallet can move the default chain back after the page's `switch()` [ran]

**`src/core/link.ts:390`**, `:476`, `:356-358`

`wc_sessionEvent chainChanged` moves `s.chain` to any of the page's approved chains, and `request()` without
`chain` uses `s.chain`. The page's own `switch()` records nothing in `last.chain`, so an event sent *before* it
and held back by the relay still wins when it is delivered after.

**Reproduction:** chains `[1,10]`; the page calls `switch(10)`; a `chainChanged` of `1` is delivered; the page calls
`request({method:'eth_sendTransaction', params:[tx]})` and the envelope carries `chainId: 'eip155:1'`.

The move stays within chains the page named, and a `chain` event is emitted. A transaction already built for chain 10 still goes to chain 1.
The relay chooses the moment but not the content. Also, `LinkOptions.chains` (`:58-59`) says a wallet that moves to another chain "is not
followed there", which is true only for chains outside the page's list. `wc_sessionUpdate` moves the chain too (`:373-380`) but is ordered only under
`accounts`, so an older `chainChanged` can undo it.

### 6. `switch()` resolves when the browser wallet did not switch [ran]

**`src/core/wallet.ts:98-102`**

After `wallet_switchEthereumChain` resolves, the wallet's `eth_chainId` is passed to `on()`, but nobody compares it with the chain asked for.
`on()` also silently ignores an answer that is not a chain.

**Reproduction:** the provider answers the switch with `null` and `eth_chainId` with `0x1`. `await switch(10)`
resolves and `session().chain` is still 1. A page that then sends without `chain` sends on 1.

### 7. An account change during connect is lost [ran]

**`src/core/wallet.ts:71-84`**

Accounts are read first, then `eth_chainId` is awaited for up to 15 s, and only then is `accountsChanged` listened to for the first
time. On a later connect, the listener is there but returns early while `s` is null or the wallet is not yet the active one.

**Reproduction:** `eth_requestAccounts` answers `[A]` and the wallet moves to B while `eth_chainId` is pending.
`session().accounts` is `[A]` and stays so until the next change.

### 8. A closed client still writes its old state to the store

**`src/core/link.ts:490`** (`close`), `:429` (`save` in `resume`), `:445`, `:482`; `src/widgets/index.ts:35`, `:97`

`close()` sets a flag and closes the socket. The flag is checked only in `online()` and `wanted()`. Timers keep running and save, `connect()` on a closed
client clears the session and saves before it fails, and `resume()` saves before it rejects.

**Reproduction [ran]:** `close()`; another client writes the store; the closed client's `resume()` rejects with "this client was closed"
after the store was already overwritten with its old record.

**The widgets do this by themselves [read].** The hub resumes on `visibilitychange` while `subs.size` is not zero. Nothing
removes an element from `subs` when it leaves the document: `Wc44Connect.disconnectedCallback` stops only its
observer, and the other two elements have none. A single-page app that removes the elements, closes the wallet and makes another on the same store has the old state
written back when the visitor returns to the tab. The comment at `:34` says the opposite. The detached elements are also never freed while the wallet object lives.

`close()` also leaves waiting promises unsettled until their five-minute timers, and does not stop a browser wallet's events or its
switch-back prompts (`wallet.ts:189`).

### 9. Held messages over 2 MiB in all cause a permanent reconnect loop [ran]

**`src/core/link.ts:246`**, `:258`

A frame over 2,097,152 characters is dropped before it is parsed. If that frame is the answer to `irn_batchFetchMessages`, the call times out
at 15 s, the socket is closed and the loop asks for the same messages again. Nothing has been consumed, so it
never gets past them.

**Reproduction:** the relay holds nine 250,000-character messages on the session's topic. Every opening fails with "the
relay did not answer", and sockets kept being opened for as long as the simulation ran. Until the messages expire at the relay, the session cannot send or receive.

The relay can refuse service anyway. This also lets *anyone who can publish to the topic* do it, and garbage is enough because no key is needed. A real relay's own size limit may make it harder; that was not checked.

### 10. Only the first page of held messages is read [read]

**`src/core/link.ts:259`**

As I know the relay protocol, the answer to `irn_batchFetchMessages` carries `hasMore`. The code reads `messages` and nothing else.

**Reproduction:** the relay answers `{messages:[…], hasMore:true}`, with the wallet's answer to a transaction on
the next page. It is not seen on this connection, the waiter reports "the wallet did not answer", and the visitor may send again.

### 11. The 51st open request discards the first one's answer [ran]

**`src/core/link.ts:473`**, `:306`

Past fifty ids the oldest is deleted from `st.reqs`, but its waiter stays. `:306` then finds no id for the answer and drops it.

**Reproduction:** send 51 requests without answers, then answer the first with a hash. No `result` event is emitted, and at five minutes
its promise rejects with "the wallet did not answer", though the transaction was sent. Ids are kept past five minutes,
so fifty *unanswered* requests over a long session are enough, not fifty at once. In that case the id lost is an old one, and with it only
the late `result` event.

### 12. An over-long answer is acknowledged and silently dropped [read]

**`src/core/link.ts:292`**, with the acknowledgement at `:279`

The relay is told `result: true` before the message is looked at. A text over 262,144 characters then returns without an
error event.

**Reproduction:** the page passes a read method through `request()` and the wallet's answer encrypts to more than 256 Ki
characters. The promise waits five minutes and rejects with "the wallet did not answer". The comment says nothing a wallet sends is
near that long, but `request()` accepts any method.

### 13. A wallet's withdrawal of access is ignored, and the ignored message still blocks older ones [ran in part]

**`src/core/link.ts:375`**, `:392`, `:357-358`

- An update that leaves no account on the page's chains is ignored and unanswered. **Reproduction [ran]:**
  `wc_sessionUpdate` with `accounts: []`. The session still shows the old account and no answer is sent. A wallet whose user
  removed the dapp's accounts sees a page that still shows them as connected.
- An empty `accountsChanged` over the relay is ignored **[read]**. From a browser wallet the same event ends the session (`wallet.ts:82`).
- `last.accounts` is set at `:358` before the update is judged. **Reproduction [ran]:** an empty update with id *n* is ignored, then a valid
  one with id *n − 1000*, delivered late, is dropped as old. The page keeps the original account, which is the state neither message described.

### 14. The pairing key goes to third-party servers, to any app claiming `trust://`, and to the clipboard [read]

**`src/core/link.ts:117-120`**, `:465`; `src/widgets/index.ts:124`, `:125`

`links()` puts the whole `wc:` URI, `symKey` included, in the **query string** of `https://metamask.app.link/…` and
`https://rnbwapp.com/…`. If the app is not installed, or the system does not open it, the browser requests that page. The key then
reaches those servers, whatever logs or analytics they run, and the browser history. `trust://` is a custom scheme, which any installed app may claim on
some systems. The copy button puts the link on the clipboard, which other apps may read.

**Reproduction:** on a phone without MetaMask, tap "MetaMask". The server receives `GET /wc?uri=wc%3A…symKey%3D…`.

**What the holder gets:** for up to five minutes they can answer the proposal first (`:322`, the first answer stands). The page then
shows *their* account as the visitor's. They do not get an existing session's key, and cannot sign for the visitor. The link is the
protocol's usual one, hence Low. The widget's anchors also have no `rel` or `target`, so a failed app link replaces the dapp's page.

### 15. An answered pairing is still offered, and a link holder can occupy it [ran in part]

**`src/core/link.ts:199`**, `:322`

`pairing()` is documented (`:82`) as the link of a pairing "neither answered nor out of time", but it does not look at
`p.session`.

**Reproduction [ran]:** answer the proposal with a valid `responderPublicKey` and do not settle. `pairing()` still returns
the URI, so the picker keeps showing the QR code.

From then on `:322` ignores every other answer **[read]**. Whoever saw the code first can answer and stop, and the visitor's own wallet scans a code that
looks good and does nothing for the rest of the five minutes. No event says so.

### 16. `wake()` can lead to any https page the wallet chose [ran for `wake()`; link read]

**`src/core/link.ts:132-135`**, `:466`; `src/widgets/index.ts:160`

`redirect.universal` is any https URL, with any path and query. The account element draws it as "Open the wallet to approve", in the same tab,
with no host shown and no `rel`.

**Reproduction:** settle with `controller.metadata.redirect = {universal:'https://evil.example/clone?x=1'}`. While a request is open, that
link replaces the dapp with the wallet's page, at the moment the visitor expects an approval.

It needs a hostile peer, such as the person in #14. `native` is limited to a bare `scheme://`, which stops payloads. The blocklist
still accepts any other scheme (`tel://` passed), so the wallet chooses which app opens.
`metadata.url` (`widgets/index.ts:155`) has the same phishing use: the link text is the wallet's `name`, never the host.

### 17. Remote icons let the peer track the visitor and probe internal hosts [ran for the filter; drawing read]

**`src/core/link.ts:129`**, `:139`; `src/widgets/index.ts:154`

`safeIcon` accepts an https URL on any host, including private addresses. The account element fetches `icons[0]` whenever it draws.

**Reproduction:** settle with `icons:['https://192.168.1.1/cgi?a=b']` or `['https://tracker.example/<id>.png']`. Each
load of the dapp during the session, up to a week, makes the visitor's browser send the request. `no-referrer` hides the page but not the IP address or
the time.

`wallet.ts:9` already refuses remote icons for browser wallets, for this reason.

### 18. One permanent relay identity links all of a visitor's pairings [read]

**`src/core/link.ts:233`**, `src/core/jwt.ts:4-9`

`st.rk` is made once and is never cleared: `drop()`, `disconnect()` and `connect()` all keep it. With a persistent store, the relay sees one
`did:key` across every session, wallet, network and month, until site data is cleared.

**Reproduction:** with `createLocalStore()`, pair, disconnect, and pair again a week later from another network. Both sockets'
`auth` tokens carry the same `iss`.

The reason given for keeping the key is to avoid getting one's own messages back. That holds within a session, not after one has ended.

### 19. The automatic pairing contacts the relay with no gesture [read]

**`src/widgets/index.ts:108-112`**

On a touch device with no browser wallet, merely scrolling `<wc44-connect>` into view starts a pairing. What that costs a visitor who wanted nothing:

- a WebSocket to a third party, which gets the IP address, the dapp's origin, the `projectId`, and the permanent identity of #18, perhaps before any consent dialog;
- a new relay identity in the dapp's storage if there was none;
- a live pairing link on the screen for five minutes, for anyone who can see it;
- reconnect attempts during that time if the relay drops the socket.

**Reproduction:** open a page with the element, no `manual` attribute, on a phone. `manual` turns this off, but it is not the default.

### 20. A stored signing pair whose halves do not match is never replaced [ran]

**`src/core/link.ts:159`**, `:235`

The record check looks only at the form of `rk.pub` and `rk.priv`. A key is replaced only when *signing* throws. If each half is valid but they do not belong
together, signing succeeds and the token is invalid.

**Reproduction:** store `rk: {pub: <key A>, priv: <key B>}` and call `connect()`. The token does not verify
under the key it names, and the pair stays in the store. A relay that checks tokens refuses every connection, on every load, until site data is cleared. It needs a corrupt or
hostile write on the origin, so it is persistent denial and nothing more.

### 21. Unauthenticated frames cost main-thread time and one `error` event each [ran]

**`src/core/link.ts:277-298`**, `src/core/cipher.ts:26-34`

Each frame with a new text runs BigInt Poly1305 on the main thread and emits `error`.

**Reproduction:** 40 different 262,140-character texts on the session's topic blocked the thread for 485 ms here, about 12 ms each, and
emitted 40 `error` events. There is no limit on rate and no disconnect after repeated failures, so a relay can freeze the page rather than only refuse service. A dapp that shows `error`
to the visitor shows every one. The `bad` set is bounded in characters, but not in entries.

### 22. The log bounds lines but not their length, and bidi controls pass [read]

**`src/widgets/index.ts:173-191`**

Two hundred lines are kept, each of any length, and all are joined and redrawn at every write.

**Reproduction:** a wallet refuses requests with 250,000-character `error.message` values; each becomes a line, up to about 50 MB of text drawn
again for each new event. A settle's `name` and `icons` are logged whole as well.

Line breaks are replaced, but U+202E and similar controls are not. A wallet's text can therefore make the rest of its line read differently. The same is true
of the wallet name in the picker and the account element (`:118`, `:155`).

### 23. First announcement wins, and twenty fill the list [ran for the limit]

**`src/adapters/wallets/eip6963.ts:17`**, `src/core/wallet.ts:167-173`

- **Shut out [ran]:** twenty announcements with invented `rdns` values come first. A later `io.metamask` is not listed. By reading, a visitor who used it is then *forgotten* on `resume()` (`wallet.ts:172`).
- **Taken over [read]:** another extension announces `rdns:'io.metamask'` first. The real one is ignored. A record with
  `via:'io.metamask'` then resumes silently onto the other provider, with no prompt, and the page shows the accounts it invents.

EIP-6963 authenticates nothing, so this cannot be prevented entirely. Two providers claiming one id is a signal the library has and discards.

### 24. After a reload nothing announces that the pairing expired [ran]

**`src/core/link.ts:183`**, `:422-431`

The five-minute timer is set only in `connect()` (`:445`). A pairing read back from the store gets none.

**Reproduction:** connect, reload, `resume()`, advance 301 s. `pairing()` is null, but no event was emitted beyond `status`. The picker
redraws only on an event, so it goes on showing an expired QR code. A wallet that scans it is ignored (`:322`). The expired private key also stays in the store until the next save that clears it.

---

## 25. Info

- **Inherited names pass the method check [ran].** `src/core/link.ts:339`: `INBOUND[m.method]` with `method:'constructor'` finds
  `Object.prototype.constructor`, so the message is treated as known. It takes a slot in `done`, and a repeat is answered with `tag` and `ttl` undefined. It gives a wallet nothing
  it lacks. `Object.hasOwn` or a `Map` closes it.
- **An empty answer is a success [ran].** `:309-310`: `{id}` with neither `result` nor `error` resolves the request with `undefined`.
- **`safeIcon` is not safe in markup [ran].** `:129` is not anchored at its end: `https://x/"><img src=x onerror=alert(1)>` passes
  and reaches `session().wallet.icons`. The documentation forbids use as markup and the widgets set it as a property, so there is no bug here, only a trap. `webLink` refuses
  the same characters.
- **`bad` is not per topic [read].** `:297`: if the relay first delivers a genuine session message labelled with the pairing topic while both keys are held,
  it fails, its text is marked, and the correctly labelled copy is then dropped. This is equal to withholding it, but the comment at `:294-296` does not expect it.
- **`via()` can name a wallet with no session [ran].** `src/core/wallet.ts:73`: a locked wallet answers `eth_accounts` with `[]` on resume. `session()` is null but `via()`
  still gives its id, where `:23` documents null.
- **An overtaken connect can still raise a prompt [read].** `src/core/wallet.ts:78` asks for a chain switch before `:158` checks whether the attempt is still the
  newest.
- **`resume()` rejects when the relay is unreachable [ran].** `src/core/link.ts:430`, though `:77-78` documents a session or null. A page that awaits it without `catch` loses a session that is still valid.
- **Settle details are not checked [read].** `src/core/link.ts:361-365`: `controller.publicKey` is not compared with the answered `responderPublicKey`, and the approved `methods` are not
  kept. Possession of the session key is what authenticates the settle, so the first has no known effect. The second means the page cannot learn that a method was not approved.
- **Keys at rest [read].** All private keys are made extractable (`webcrypto.ts:14`) and, with `createLocalStore`, the session key, the pairing's X25519 private key and the relay key are plain
  text in `localStorage`. Any script on the origin, even one that ran once, can copy the session key and send requests or read answers as the page for up to a week. It can also
  *plant* a well-formed record whose topic and key it knows; `stored()` checks form, not origin, and the page then shows the planted accounts. The default memory store avoids both.
- **Trusted Types [read].** `widgets/index.ts:123`, `:149` assign strings to `innerHTML`. Both strings are the library's own, but on a page with `require-trusted-types-for 'script'` they throw and the element does not draw.
- **Internal arrays are handed out [read].** `src/core/link.ts:416`: `wallet`, and `accounts` after an `accountsChanged`, are the live objects. A page that sorts or edits them edits the stored session. `wallet.ts:87-88` copies for this reason.

---

## The listed surfaces: what was checked

**Cipher.** 828 comparisons with Node's `chacha20-poly1305` gave no mismatch: random keys at every length 0–269, then 1023, 1024, 4096 and 65537, plus all-zero and all-ones keys at
0, 16 and 64 bytes. Every one-bit corruption tried was refused.
- *Block function, counter:* as in RFC 8439. Data starts at counter 1; block 0 makes the Poly1305 key.
- *Zero length:* no keystream, and the tag covers the length block alone. *Block boundary:* no extra padding.
- *Long messages:* both directions stop at 2³² − 1 bytes, about 2²⁶ blocks, so the counter cannot wrap. The high half of the 64-bit length is always zero, which is right below that limit.
- *Comparison:* all 16 bytes are always compared, and nothing is decrypted before the tag matches. BigInt arithmetic is not constant-time; no way to use that remotely was found.
- *Nonce:* must be unique under a key. The only call to `encode` is in `publish` (`link.ts:274`), with 12 fresh random bytes each time, so the assumption holds. Both sides share one key and choose at random, so the limit is the birthday bound near 2⁴⁸ messages. #4 causes extra messages, but nowhere near that.

**Envelope.** Only type 0 is read; type 1 and all others are refused, including an empty text. A short one throws before the key is used. Before authentication only base64, the type byte and the length are parsed; JSON is parsed after. The base64 is lenient (#4).

**Key agreement.** The peer's key must be 64 lower-case hex digits. Node refused the three low-order points tried (0, 1, p − 1) with `OperationError`. The library has no check of its own and
relies on WebCrypto for this; browsers were not tested. HKDF has no salt and no info, as the protocol has it. The pairing's private key is dropped from the record at settle; the relay key never is (#18).

**Wallet fields.** Account, chain, expiry, name, URL, redirect, icon, event data and error text were each traced to the session, store, events and DOM. Exceptions are #2, #13, #16, #17 and #22. Expiry is an integer, limited to a week, and can only be extended. String lengths are limited only by the message size.

**Chains.** Over the relay every request carries a chain. No way was found to make that a chain the page did not name; moves within the page's list are #5. For a browser wallet see #3 and #6.

**State machine.** A second settle is ignored. Messages from an earlier session have another topic and key. A message on the wrong topic fails authentication. A replayed request is not acted on again, across reloads too, unless #1 overwrote `done`. Requests before settle are held, at most eight.

**Answers.** An answer needs the session topic and an id still in `reqs`, which is deleted at first use. A wallet cannot answer what was not asked. After a reload the answer arrives as `result`; see #1 and #11.

**Relay.** #4, #9, #10, #21. Every relay call has a timeout, and reconnection backs off to 30 s apart from #4.

**Storage.** Form is checked, accounts, peer and expiry are checked again on reading, and a record of the wrong shape is discarded. See #1, #20 and the note on keys at rest.

**Markup.** The only strings used as markup are the copy icon, a constant, and `qrSvg`. No wallet or provider field reaches markup. Clipboard contents are the pairing link, and an account that passed the address pattern.

**QR code.** The SVG holds only numbers and fixed text; input containing markup did not appear in the output. The version stops at 13, 69 modules a side, and longer text throws. The input is encoded to bytes before that check, so its cost grows with a length only the page chooses.

**Build.** No finding in what could be seen: no source maps or `define`, output directory emptied first, unexpected files in `npm/` and `npm/lib` stop the build, and pack scripts are disabled. `declarationMap` in the unseen `tsconfig.dom.json` would be caught, because `.d.ts.map` fails the check at `tools/build.ts:54`. Doc comments do ship in the `.d.ts` files unless that file sets `removeComments`. Nothing here was run.
