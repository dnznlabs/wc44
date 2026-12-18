# Wallet-connection library: security review, leg "opus"

## What was and was not run

- All 22 scoped files were read in full. No subagents, no network.
- Findings marked **reproduced** were run on Node 24 against the unmodified sources, with a mock relay, a mock wallet and mock EIP-1193 providers. The scripts lived in a scratch directory outside the tree. Nothing was written to the tree.
- **Not run:** a browser. Everything about the custom elements, navigation, image loading and timers in a suspended page comes from reading. `tools/build.ts` was read, not executed. `npm/package.json` and `tsconfig.dom.json`, which it depends on, are not in scope and were not seen.
- Findings marked **by reading** were not executed.

## Severity scale

- **Critical**: keys or signatures obtained, or a request silently redirected, with no unusual precondition.
- **High**: an untrusted party gets a request signed for something or somewhere the page did not intend, or runs script in the page.
- **Medium**: an untrusted party, or an ordinary failure, leaves security-relevant state wrong (a session that cannot be ended, an outcome misreported so that a transaction may be repeated, a chain shown that is not the one used), or disables the client until a reload.
- **Low**: limited effect, an unusual precondition, privacy, or a robustness fault an untrusted party can trigger.
- **Info**: worth knowing, with no concrete harm shown.

No Critical or High finding was established.

## Index

| # | Severity | Where | Claim |
|---|---|---|---|
| M1 | Medium | `src/core/link.ts:281` | One malformed relay error leaves a promise unsettled for good and wedges the client |
| M2 | Medium | `src/core/link.ts:491` | `disconnect()` forgets the session only after the relay cooperates |
| M3 | Medium | `src/core/link.ts:391` | A wallet's `wc_sessionDelete` applies only after the relay takes the reply, and can be lost for good |
| M4 | Medium | `src/core/link.ts:474` | A withheld publish ack makes a live transaction request look failed |
| M5 | Medium | `src/core/wallet.ts:172` | A browser wallet's cached chain goes stale, so a request naming chain 1 is sent while the wallet is on 137 |
| M6 | Medium | `src/core/wallet.ts:119` | A store that cannot be written suppresses `session` and `disconnect` and half-applies a connect |
| L1 | Low | `src/core/link.ts:461` | The pairing key is put in https URLs of third-party hosts |
| L2 | Low | `src/core/link.ts:389` | `accountsChanged` can show an account approved only on a chain the page did not name |
| L3 | Low | `src/core/link.ts:372` | An update that withdraws every usable account is ignored, then acknowledged if repeated |
| L4 | Low | `src/core/link.ts:423` | A session that expires while the page sleeps ends with no `disconnect` |
| L5 | Low | `src/core/link.ts:187` | Two tabs overwrite each other's record; a disconnected session comes back |
| L6 | Low | `src/core/link.ts:159` | A well-shaped but invalid relay key in the store disables the relay path for good |
| L7 | Low | `src/core/envelope.ts:12`, `src/core/link.ts:290` | Envelope text is malleable, so the replay filter is bypassed |
| L8 | Low | `src/core/link.ts:366` | One failed reply discards the messages held for after settle, and the settle reply |
| L9 | Low | `src/core/link.ts:469` | The 51st request orphans the oldest waiter, whose answer is dropped silently |
| L10 | Low | `src/widgets/index.ts:160`, `src/core/link.ts:462` | "Open the wallet to approve" can lead to any https page the wallet chose |
| L11 | Low | `src/widgets/index.ts:154` | A relay wallet's icon is fetched from a host it chose |
| L12 | Low | `src/widgets/index.ts:175`, `src/core/link.ts:245`, `:281` | No length limit on text kept in the log or drawn |
| L13 | Low | `src/adapters/wallets/eip6963.ts:17` | The first announcer owns an rdns, and twenty announcements shut everyone else out |
| L14 | Low | `src/widgets/index.ts:108` | Auto-pairing contacts a third party with no action by the visitor |
| L15 | Low | `src/core/link.ts:187`, `src/adapters/crypto/webcrypto.ts:14` | Session keys are kept in plain text in page storage |
| L16 | Low | `src/core/wallet.ts:162` | `connect()` drops a browser session before knowing whether the relay can be used |
| L17 | Low | `src/core/link.ts:256` | A failed or partial fetch of held messages is treated as complete |
| I1–I7 | Info | various | See the end |

---

## Medium

### M1. One malformed relay error leaves a promise unsettled for good and wedges the client (reproduced)

`src/core/link.ts:280-281`; consequences at `:212`, `:229`, `:249`, and `src/core/wallet.ts:166`.

`inbound` deletes the call from `calls` and then evaluates `new Error(p.error.message || 'relay error')`. `message` is not checked to be a string. If it is an object that cannot be converted to a primitive, the `Error` constructor throws before `c.reject` runs. The outer `try` at `:245` turns that into an `error` event. The call is already gone from `calls`, so neither the timeout at `:212` nor the socket's `onclose` at `:249` can reject it.

**Reproduction:** the relay answers any call with
`{"id":"<call id>","error":{"message":{"toString":null,"valueOf":null}}}`

Observed, by the call answered that way:

- **`irn_subscribe` during `connect()`**: `connect()` never settles, not even when the pairing expires.
- **`irn_batchSubscribe` while reopening**: `opening` never clears. Once that socket closes, every later `online()` returns the same dead promise at `:229`. No further socket was opened although the relay behaved correctly from then on, `resume()` hung, and a new request was never published. `composeWallet` shares `resuming`, so every later `resume()` hangs too. Only a reload recovers.
- **`irn_publish` during `disconnect()`**: see M2.
- **`irn_publish` of the reply to a `wc_sessionDelete`**: see M3.

A relay refusing service is known. This is different: one frame outlasts the relay's misbehaviour and defeats the code's own timeouts.

### M2. `disconnect()` forgets the session only after the relay cooperates (reproduced)

`src/core/link.ts:491-493`, `:394`; `src/core/wallet.ts:182-187`.

`disconnect()` awaits `bye(s)`, which opens a socket if needed and waits for the relay to acknowledge, before it calls `drop()`. Until then the session is live in memory and its key is in the store.

**Reproduction:** connect, have the relay withhold the reply to `irn_publish`, call `disconnect()`, then reload before the timeout. Alternatively send the M1 frame, and the wait never ends.

- **`createWalletLink`**: `session()` still returns the session after `disconnect()`, requests are still accepted, and after a reload `resume()` returned the session the visitor had ended. With the M1 frame it never ended at all.
- **`createWallet`**: `via` is cleared at once, so `session()` is null, but the record still held the live relay session and key. No `disconnect` event reached the page while the wait lasted. After a reload, `resume()` returned null yet resubscribed to the session, and an `accountsChanged` from the wallet reached the page as an `accounts` event while `session()` was null. The delete is not retried.
- **By reading:** the same remnant is left when a browser wallet is approved over a relay session (`wallet.ts:157`) and the page reloads before the delete is taken. `resume()` then goes down the browser path and never looks at the stored relay session.

With a merely slow relay the window is up to about 15 s to open a socket plus 15 s for the ack. Closing the tab just after pressing Disconnect is ordinary behaviour.

### M3. A wallet's `wc_sessionDelete` applies only after the relay takes the reply, and can be lost for good (reproduced)

`src/core/link.ts:391`, with `:277`, `:343` and `:348`.

The branch is `await reply().catch(() => {}); if (st.session === s) drop();`. The relay was already told the message was delivered (`:277`), and the message's id is already in `s.done` (`:348`).

**Reproduction:** the wallet sends `{"id":N,"method":"wc_sessionDelete","params":{}}` and the relay withholds the ack of the page's reply.

1. `session()` still returns the session.
2. Anything that calls `save()`, such as `resume()` when the page becomes visible, persists `done` with `N` in it.
3. The page reloads. The session is restored as live.
4. If the relay delivers the same delete again, `:343` answers it and does not act on it. Observed: the session was still live.

The page then shows an account as connected, until expiry, for a session the wallet ended. With the M1 frame in place of a withheld ack, no reload is needed: the delete never applies. A phone reloading the page while the visitor is in the wallet ending the session is the case this library is designed around.

### M4. A withheld publish ack makes a live transaction request look failed (reproduced)

`src/core/link.ts:212`, `:249`, `:472-476`.

A request's promise rejects when its `irn_publish` is not acknowledged within `relayMs`, or when the socket drops first. The comment at `:473` says the relay may have taken the message, and the id is kept, but the caller gets a plain `Error('the relay did not answer')` or `Error('relay connection lost')` with nothing to mark the outcome as unknown.

**Reproduction:** `request({method:'eth_sendTransaction',…})`; the relay forwards the publish to the wallet and never answers the call. Observed: the promise rejected, `asking()` was still 1, and the wallet's later answer `0xhash` arrived only as a `result` event.

A page that treats the rejection as a failure invites the visitor to try again while the first prompt is still open, so the transaction may be sent twice. `wallet.ts:49-51` avoids this for browser wallets, for this exact reason. It does not take a hostile relay: a phone dropping the socket as the wallet app comes forward gives the same rejection.

### M5. A browser wallet's cached chain goes stale, so a request is sent on a chain other than the one it names (reproduced)

`src/core/wallet.ts:172`, `:79-84`, `:93-96`.

The guard at `:95` compares the request's `chain` with `s.chain`, a cached value that changes only through `chainChanged` or the library's own `switch()`. `resume()` uses `l.session() || await l.open(true)`, so with a session in memory the provider is not asked again. Nothing reads `eth_chainId` before a transaction.

**Reproduction 1, a provider with no `on`** (it is optional in `ports.ts:55`): connect on `0x1`, let the wallet move to `0x89`, then call `resume()`. `session().chain` was 1. `request({method:'eth_sendTransaction', chain:1})` passed the guard and was forwarded with the wallet on 137.

**Reproduction 2, a provider whose `on` throws once:** `wired` is set at `:80` before `provider.on` is called. The first connect rejects. The second succeeds with no handlers attached, then or later, so neither a chain move nor an account withdrawal is ever heard.

The page therefore shows one chain and sends on another. A lying provider can always do this. These cases need only an incomplete or briefly failing one, and the comment at `:91-92` says a request naming a chain is refused unless the wallet is on it. The same cache keeps a withdrawn account on show.

### M6. A store that cannot be written suppresses `session` and `disconnect` and half-applies a connect (reproduced)

`src/core/wallet.ts:119`, unguarded at `:128`, `:129`, `:134`, `:157`, `:162`, `:171` and `:183`. Compare `src/core/link.ts:179-180` and `:187`, where a failed write is caught and "every change is told whatever the store does".

**Reproduction:** a `store` whose `set` throws, as `localStorage` does when its quota is full or the browser blocks storage.

- **Browser wallet connect:** `approval` rejected with the storage error, yet `session()` returned a live session and `via()` named the wallet. No `session` event was sent. The throw comes before `relay.disconnect()` on the same line, so (by reading) a relay session or offered pairing is not ended.
- **Relay pairing settles:** `session()` is live, but the page's `session` event never fires, because `save()` throws first in the listener at `:128`.
- **The wallet withdraws its accounts** (`accountsChanged` with `[]`): `forget()` throws, so `disconnect` is never emitted.
- **`disconnect()`** rejects. By reading, it also skips the withdrawal of a pairing still on offer at `:185`, so that link can still be answered.

---

## Low

### L1. The pairing key is put in https URLs of third-party hosts (by reading)

`src/core/link.ts:118-119`, `:461`; drawn at `src/widgets/index.ts:124`.

`links()` gives `https://metamask.app.link/wc?uri=<wc:…symKey=…>` and `https://rnbwapp.com/wc?uri=…`. If the operating system does not hand the link to an installed app, the browser requests the page and the key reaches that host's servers in the query string. It also stays in browser history. `trust://` and `wc:` can be claimed by any app on the phone.

Whoever reads the key within five minutes, and can use the relay, can answer the proposal first. The first answer stands (`:319`), so they become "the wallet". They cannot sign for the visitor. They can give the page an address of their own as the visitor's, and return invented transaction hashes.

**Reproduction:** tap "MetaMask" in the picker on a phone without it installed; the GET to `metamask.app.link` carries `symKey`.

This is the ecosystem's usual link form. The scheme forms `metamask://` and `rainbow://` would not reach a web server.

### L2. `accountsChanged` can show an account approved only on a chain the page did not name (reproduced)

`src/core/link.ts:388-389`, `:410-411`.

CAIP-10 entries are checked against `chainsOf(s)`, which includes chains the wallet added that the page never named. `accountsOf` does filter by the page's chains, but `s.accounts` bypasses that filter. `params.chainId` on the event is never read, and a bare address is accepted whether or not it was ever approved.

**Reproduction:** page chains `[11155111, 10]`; settle with `eip155:11155111:A`, `eip155:10:A` and `eip155:1:B`; then send `wc_sessionEvent` `{"chainId":"eip155:1","event":{"name":"accountsChanged","data":["eip155:1:B"]}}`. `session().accounts` became `[B]` with `chain` 11155111. After `switch(10)` it was still `[B]`, although B was approved only on mainnet.

A hostile wallet could claim any address anyway. The harm is with an honest wallet on several chains: the page shows and uses an account the wallet will not sign with there. `Session.chains` also lists chains the page did not name.

### L3. An update that withdraws every usable account is ignored, then acknowledged if repeated (reproduced)

`src/core/link.ts:348`, `:355`, `:369-372`.

**Reproduction:** `wc_sessionUpdate` with `namespaces:{"eip155":{"accounts":[]}}`. `session().accounts` still showed the old account, and there was no reply. Sent again with the same id, it was answered `true` by `:343`, though never applied.

Ignoring the update means a wallet's withdrawal of consent is not shown to the visitor, whereas the browser path treats an empty list as a disconnect (`wallet.ts:81-82`). The ignored message also advances `last.accounts`, so (by reading) a valid update with a lower id that arrives later is dropped and acknowledged.

### L4. A session that expires while the page sleeps ends with no `disconnect` (reproduced)

`src/core/link.ts:423-424`, against `drop()` at `:405`.

**Reproduction:** settle with a near `expiry`, make a request, move the clock past the expiry with timers not yet fired, then call `resume()`. It returned null, and no `disconnect` event came then or afterwards: the timer finds `st.session !== s` and does nothing. The open request was not rejected; by reading, it waits for its own five-minute timer. Under `createWallet`, `via()` stayed `'relay'` with no session.

A phone suspending timers and `resume()` on `visibilitychange` is exactly this sequence. A page that follows events keeps showing a connected account.

### L5. Two tabs overwrite each other's record; a disconnected session comes back (reproduced)

`src/core/link.ts:181`, `:187`, `:425`; `src/adapters/store/local.ts:5`.

State is read once at creation, and the whole of it is written on every save. Nothing re-reads the record or listens for changes.

**Reproduction:** tabs 1 and 2 resume the same session. Tab 1 disconnects and the record is empty. Tab 2 becomes visible, and `resume()` saves its own copy. The store held the ended session and its key again, and tab 2 showed it as live. The relay does not hand a client its own messages (`jwt.ts:5`), and both tabs share one relay key, so tab 2 is not told.

The reverse also follows by reading: a pairing started in a tab opened earlier erases the session another tab has stored.

### L6. A well-shaped but invalid relay key in the store disables the relay path for good (reproduced)

`src/core/link.ts:145`, `:159`, `:233-234`.

`rk` is checked by a base64 pattern only. `online()` makes a key only when there is none, and never replaces one that fails to import.

**Reproduction:** store `{"rk":{"pub":"A…(44)","priv":"A…(64)"},"pending":null,"session":null,"reqs":{}}`. Every `connect()` rejected with `Invalid keyData` and the record kept the bad key, so a reload does not help. By reading, a valid `priv` with a `pub` that does not match has the same lasting effect, through the relay refusing the sign-in.

Nearby, also by reading: `v.pending.session` is not checked. A pending record with `"session":1` ignores the wallet's answer at `:319` until it expires.

### L7. Envelope text is malleable, so the replay filter is bypassed (reproduced)

`src/core/envelope.ts:12`, `src/core/bytes.ts:9`, `src/core/link.ts:290`, `:298`, `:343`.

Three things can change without failing authentication:

- `atob` ignores ASCII whitespace.
- Any type byte other than 1 is read as type 0.
- A type-0 envelope becomes a valid type-1 by inserting any 32 bytes, because the sender's public key is parsed and never used or checked.

The duplicate filter compares the last 24 characters of the text, so whitespace near the end gives a new mark for the same message.

**Reproduction:** deliver a genuine `wc_sessionPing` again with a few spaces inserted in its last 24 characters. An identical copy was filtered. Altered copies were each decrypted and answered again, so the relay can make the page publish without limit and can keep resetting the reconnect backoff (`delay = 0`).

The persisted `done` ids stop any of these being acted on twice, which is why this is Low. No way to change the plaintext was found.

### L8. One failed reply discards the messages held for after settle, and the settle reply (reproduced)

`src/core/link.ts:366-367`.

`early.splice(0)` empties the list before the loop. If `reply()` rejects for one entry, the loop and the rest of the branch are abandoned.

**Reproduction:** the relay delivers `wc_sessionPing` and then `wc_sessionDelete` before `wc_sessionSettle`, and answers the ping reply's `irn_publish` with an error. Observed: the session was live, the delete was never applied, and no settle reply was ever sent. All of them had been acknowledged to the relay. A reload while messages are in `early` loses them too, since it lives only in memory.

### L9. The 51st request orphans the oldest waiter, whose answer is dropped silently (reproduced)

`src/core/link.ts:469`, `:303`.

The oldest id is deleted from `st.reqs`, but its entry in `waits` stays.

**Reproduction:** 51 requests, then the wallet answers the first with `{"id":…,"result":"0xfirst"}`. The promise stayed pending and no `result` event was sent. At five minutes the caller is told "the wallet did not answer" about something the wallet did do. It takes more than fifty ids kept at once. Unanswered ids count, but the oldest go first, so in practice only a burst by the page loses a live one.

### L10. "Open the wallet to approve" can lead to any https page the wallet chose (by reading; the value returned by `wake()` reproduced)

`src/core/link.ts:462`, `:135`; `src/widgets/index.ts:160` and `:155`.

**Reproduction:** settle with `controller.metadata.redirect = {"universal":"https://evil.example/approve"}`. `wake()` returned that URL. While a request is open, the account element draws it under the library's own words.

The link has no `target`, so it takes the dapp's own tab there at the moment the visitor expects an approval. It also sets no `rel` or referrer policy, unlike the name link beside it. The wallet's name is likewise a link to a URL the wallet chose, so `name: "MetaMask"` with `url: "https://evil.example/"` reads as a link to MetaMask. The host is not shown in either place.

The wallet chose every part of this. `javascript:`, `data:` and similar schemes are correctly refused.

### L11. A relay wallet's icon is fetched from a host it chose (by reading; the icon surviving validation reproduced)

`src/widgets/index.ts:154`; `src/core/link.ts:129`, `:139`.

**Reproduction:** `controller.metadata.icons = ["https://track.example/p.png"]`. The account element sets it as `src`.

Each time the element is drawn, the visitor's browser may contact that host, giving it an IP address and times of use. A stored session repeats this on later loads. `referrerPolicy` hides the page's address, not the visitor's. It contradicts `link.ts:2-3`, which says a page using the client "contacts the relay host only". Browser wallets' icons are already limited to `data:` for this reason (`wallet.ts:9-10`).

### L12. No length limit on text kept in the log or drawn (by reading; input sizes and event counts reproduced)

`src/widgets/index.ts:175-176`, `:195`; `src/core/link.ts:136-142`, `:245`, `:281`.

The log keeps 200 lines of any length and rewrites all of them on every line.

- **Relay:** answer `irn_subscribe` with `{"error":{"message":"E…(2,000,000)"}}`. The error reached the caller whole, at 2,000,000 characters. The element that started the pairing passes it to the log.
- **Relay:** 5,000 frames of the text `null` produced 5,000 `error` events. Each is a log line and a check for repainting in every element.
- **Wallet:** repeated `accountsChanged` events with lists near the 262,144-character message limit. At 200 lines that is tens of megabytes joined and laid out per event.
- **Wallet:** a 150,000-character `name` was accepted. The account element draws it in full, above the account and the Disconnect button.

### L13. The first announcer owns an rdns, and twenty announcements shut everyone else out (reproduced)

`src/adapters/wallets/eip6963.ts:17`; used again at `src/core/wallet.ts:139` and `:172`.

**Reproduction:** one script announces `rdns:"io.metamask", name:"Fake"` and then nineteen others. The genuine `io.metamask` and one more wallet announced afterwards. The list held 20, its first entry was "Fake", and neither real wallet was in it.

Two announcements with the same rdns are not shown as a conflict; the later one is dropped. The rdns is also what is stored, so on the next load the session resumes with whichever provider announces that name first. It takes another extension, or a script already in the page, and EIP-6963 does not authenticate names. The silent choice and the lockout are this library's own.

### L14. Auto-pairing contacts a third party with no action by the visitor (by reading)

`src/widgets/index.ts:95`, `:108-112`.

On a phone with no browser wallet, a picker merely scrolling into view starts a pairing. For the visitor that costs:

- A WebSocket to the relay, disclosing their IP address, the page's origin and the project id.
- A sign-in with an Ed25519 key. With `createLocalStore` the key persists (`link.ts:233`), so the relay can recognise the visitor on later loads, whether or not they ever connect.
- A live pairing link on screen for five minutes that anyone who sees it can answer, with reconnect attempts while it lasts.
- The dapp's relay quota, spent per view.

**Reproduction:** open a page with `<wc44-connect>` and no `manual` attribute on a phone, and touch nothing. A new element after the pairing expires does it again, since `#tried` is per element.

### L15. Session keys are kept in plain text in page storage (by reading; the stored key was seen in M2)

`src/core/link.ts:187`, `:330`, `:437`; `src/adapters/crypto/webcrypto.ts:14-15`; `src/adapters/store/local.ts:4-5`.

With `createLocalStore`, the record under `wc44` holds the session's symmetric key, the pairing's key and X25519 private key while it is pending, and the relay signing key. Keys are generated extractable so that they can be stored.

**Reproduction:** `JSON.parse(JSON.parse(localStorage.wc44).wc).session.key`.

A script that runs once on the origin can take the key away and send the wallet requests as the dapp from elsewhere, for up to a week, after the script is gone. It can also plant a record: a `settled` session with a topic and key of its choosing passes `stored()`, and the next load shows that party's account. Such a script can already act in the page; what storage adds is that the access lasts. The default store is memory, which does not have this.

### L16. `connect()` drops a browser session before knowing whether the relay can be used (reproduced)

`src/core/wallet.ts:162`.

**Reproduction:** connected to a browser wallet, call `connect()` with a relay that refuses the subscription. It rejected with the relay's error, and `session()` was already null. By reading, the same happens where `capabilities().relay` is false. A browser wallet's own attempt is handled the other way, since only an approval changes the way in (`:153`). In the relay client, a live relay session is likewise ended at `link.ts:436` before the new pairing has been offered.

### L17. A failed or partial fetch of held messages is treated as complete (by reading)

`src/core/link.ts:256-257`.

An error from `irn_batchFetchMessages` becomes "nothing held", the status goes `online`, and it is not tried again until the next reconnect. The reply's `hasMore` flag, as I recall the relay protocol, is not read either, so a second page of held messages would not be fetched. I could not check that flag offline.

**Reproduction:** after a reload, answer the fetch with `{"error":{"message":"busy"}}`. An answer held from before the reload is not delivered, and `resume()` resolves as though the page had caught up.

---

## Info

- **I1. Status can say `online` when the socket is gone (reproduced).** `src/core/link.ts:249`, `:256`, `:259`. Drop the socket while `irn_batchFetchMessages` is unanswered: `offline` is emitted, then `online`, because the fetch failure is swallowed. It stays wrong until the next reconnect.
- **I2. A half-open socket is not noticed (by reading).** `src/core/link.ts:228`. `resume()` trusts `readyState === 1`. After a phone sleeps, that can be true of a dead connection, and nothing probes it until the next call times out.
- **I3. An expired code can stay on screen after a reload (by reading).** `src/core/link.ts:441`. The five-minute timer is set only by `connect()`. A pairing restored from the store expires with no event, so the picker keeps drawing its code until something else repaints it.
- **I4. Objects used as lookup tables (by reading).** `src/core/link.ts:195`, `:286`, `:336`. `keys()['constructor']` and `INBOUND['constructor']` find inherited members. A relay topic of `constructor` ends in a caught error. A wallet method of `constructor` gets past the `INBOUND` check, records its id and matches no branch. No harmful path found.
- **I5. No separation of direction under the session key (by reading).** Both sides use one key, and nothing in an envelope says who sent it. A relay that reflects the page's own messages is stopped by method names and ids. A reflected `{id, result:true}` reply could answer a page request only if the wallet's id equalled one of the page's open ids. I regard that as negligible with an honest wallet.
- **I6. `chain: 0` and `chain: NaN` mean different things on the two paths (by reading).** `src/core/wallet.ts:95` treats them as "no chain named" and sends; `src/core/link.ts:466` refuses them. A page computing `Number(undefined)` loses the guard for browser wallets only.
- **I7. Extends with rising expiries each leave a timer (by reading).** `src/core/link.ts:381`, `:398`. The `timed` guard matches only the same expiry, so a wallet sending many `wc_sessionExtend` messages accumulates timers lasting up to a week.

---

## The named surfaces

**Cipher (`src/core/cipher.ts`).** No defect found.

- *Tested:* `seal` and `open` matched Node's OpenSSL ChaCha20-Poly1305 with empty associated data at every length from 0 to 299 bytes, and at 1000, 4096 and 65537. That covers zero length and both sides of the 16- and 64-byte boundaries.
- *Read against RFC 8439:* block function, data counter from 1, Poly1305 key from block 0, `r` clamp, padding, and the length block.
- *Counter:* the length limit of 2^32−1 bytes allows about 2^26 blocks, so the 32-bit counter cannot wrap.
- *Comparison:* it accumulates differences over all 16 bytes with no early exit. The BigInt arithmetic before it is not constant-time. I have no attack that uses this.
- *Nonce:* it must never repeat under a key. The only caller, `link.ts:272`, uses 12 fresh random bytes each time, which is sound at these volumes. A replaced `random` port carries the whole burden.
- *Cost:* about 8 ms per 196 KB here, so a flood of large forged messages is a CPU cost the relay can impose.

**Envelope.** Type 1 is recognised by the first byte being 1 and is cut at 33 instead of 1; everything else is type 0. Empty, short and non-base64 input throws inside the `try` at `link.ts:295`. Only the base64, the type byte and the offsets are parsed before authentication; JSON is parsed after. See L7.

**Key agreement.**

- The pairing key is 32 random bytes. The session key is X25519 then HKDF-SHA256 with no salt or info, and the topic is its SHA-256.
- The peer's key is checked as 64 lowercase hex digits. The low-order check is left to WebCrypto: Node refused all three low-order points I tried with an `OperationError`. A custom `crypto` port gets no such check from the core.
- The X25519 private key stays in the record until settle, refusal or withdrawal. See L15.

**Fields from a wallet's message.** Accounts, chains, expiry, `url`, `icons`, `redirect` and error codes are checked before they are stored or emitted, and checked again when read back. Exceptions: L2, L3, L10, L11 and L12. `result` is passed to the page as sent, which the interface implies.

**Which chain.** Over the relay I found no way for the wallet or the relay to send a request to a chain the page did not name. Settle, update, `chainChanged`, `switch`, a request's own `chain` and the stored record are all held to the page's chains. A wallet can move the default between chains the page did name, which moves requests that name none; a `chain` event says so. For a browser wallet, see M5.

**State machine.** A second settle is ignored. A message from an earlier session fails for want of its key. A wallet request on the pairing topic is ignored. Ids are recorded with the session, so a repeat is not acted on again, with the costs described in M3 and L3. A settle after expiry or withdrawal is refused and the wallet is told.

**Matching answers.** An answer must name an id this client recorded and arrive on the session's topic; anything else is dropped. After a reload it becomes a `result` event. See M4 and L9.

**Relay as adversary.** See M1 to M4, L7, L8, L12, L17 and I1. The reconnect loop backs off to 30 s, with the reset described in L7.

**Storage.** See M6, L5, L6 and L15. A record on a chain the page no longer names is discarded, and expiry is capped at a week from load.

**Browser provider.** Accounts and chains are type-checked, and synchronous throws are caught except from `provider.on`. See M5 and L13.

**Links and the way back.** See L1 and L10. The key appears in the QR code, the links, the clipboard when asked, `pairing()`, and the store. It is not in the relay URL.

**Custom elements.** `innerHTML` is set in two places: a constant (`index.ts:149`) and `qrSvg(uri)` (`:123`). Every wallet or provider string goes in through `textContent` or a property. No markup injection was found. The copy buttons write the pairing link, or the first account, which has passed the address pattern. For the element that pairs unasked, see L14.

**QR code.** The text only decides which modules are dark. The SVG is built from numbers and constants, so input cannot add markup; a test string containing tags produced none. Text over 425 bytes throws before any drawing. I checked the tables and placement by reading, not by scanning a code.

**Build.** Reading `tools/build.ts`, I found nothing that puts machine-specific content in the package. No source maps are requested, `npm/lib` is deleted first, and `npm/` must hold only four names. After the compiler runs, anything in `npm/lib` other than declarations, bundles and themes stops the build. Beyond the modules and stylesheets, the package gets declaration files, `LICENSE`, `README.md` and `package.json`. Three limits:

- The check looks at names, not contents.
- The `.ts` rewrite at `:59` covers `from "…"` and not inline `import("…")` types, which would break a consumer's compile rather than leak anything.
- The result also depends on `npm/package.json`, `tsconfig.dom.json` and the installed `esbuild`, `typescript` and `npm`, none of which I could see.
