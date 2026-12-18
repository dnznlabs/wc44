# Audit — 2026-12-17c

## 1. Provenance

```
audit date        2026-12-17c
code commit       ed9a9b3e8f6bb44c5b60b84856b5c4dfbba8dfbe  (dirty: no)
scope             src/core/bytes.ts
                  src/core/cipher.ts
                  src/core/emitter.ts
                  src/core/envelope.ts
                  src/core/jwt.ts
                  src/core/link.ts
                  src/core/ports.ts
                  src/core/qr.ts
                  src/core/wallet.ts
                  src/adapters/clock/system.ts
                  src/adapters/crypto/webcrypto.ts
                  src/adapters/socket/websocket.ts
                  src/adapters/store/local.ts
                  src/adapters/store/memory.ts
                  src/adapters/wallets/eip6963.ts
                  src/index.ts
                  src/widgets/index.ts
                  src/widgets/css.ts
                  src/widgets/themes/dev.css
                  src/widgets/themes/light.css
                  tools/build.ts
                  tsconfig.lib.json
blind tree        b893b9f7ad93d4f9f0ce9b1ef89504a9bd331bc7 (scoped files only; hashes in BLIND.md)
skill             none — web-security prompt, audits/prompts/leg.md
leg 1 requested   codex gpt-5.6-sol · effort high · 1 pass
leg 1 cli         codex-cli 0.174.0
leg 1 observed    model: gpt-5.6-sol · reasoning effort: high
leg 1 wall        579s (exit 0)
leg 1 tokens      99,845
leg 2 requested   claude opus · 1 pass
leg 2 cli         2.1.351 (Claude Code)
leg 2 observed    "model":"claude-opus-5-5"
leg 2 wall        575s (exit 0)
leg 2 tokens      "output_tokens":1025
```

**Inputs read.** Leg 1 (codex, [`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)): **15 findings**
(2 High, 10 Medium, 3 Low) plus six "Required surface analysis" notes. Leg 2 (claude,
[`opus/`](opus/full-report.md)): **18 findings** (4 Medium, 14 Low) plus sixteen Info entries,
I-1 to I-16. That is 33 numbered findings and 22 notes before deduplication, and **33 distinct
findings** after it, below. As in the earlier runs, a note or an Info entry that names a defect is
counted as that leg finding it, at the severity it gave (none, for leg 1's notes); the parts of the
notes that record code checked and found correct are in § 3.

This run is over the fixes of the 2026-12-17b run (#67, in #69 to #72). Where a finding was in that
run, its number there is given as "was 17b F*n*"; where `SECURITY.md` accepts it, it is marked
**accepted**.

## 2. Findings

Each severity is this document's. Where the legs differed, the adopted one and the reason are
given; the reason is the cost and the precondition, not which leg said it. A finding one leg alone
reported carries that leg's severity. Leg 1's scale puts integrity, privacy and availability with
"another stated condition" at Medium; leg 2's puts "needs an unlikely condition" or "needs a writer
the brief treats as trusted" at Low. That difference accounts for most of the disagreements below,
and in all but one of them leg 1's was the higher.

### Medium

#### F1 — `online()` can wait on itself while it hands over held messages, and the client is wedged

`src/core/link.ts:213-244`, `:240`, `:249`, `:302` · **Medium** · leg 2 only (M-1)

`opening` is set while the batch-fetch loop at `:240` awaits `message()` for each held message.
Handling one can call back into `online()` — `request()` → `reply()` → `publish()` (`:249`), or
`proposed()` (`:302`). If the socket is by then not `readyState === 1` (the `rpc` timeout at `:199`
calls `sock.close()`, or the network drops between two held messages), `online()` returns
`opening` (`:215`), the promise doing the waiting. Its `finally` never runs, so every later
`online()` returns the same stuck promise and nothing reconnects. Until a reload: `request()` never
publishes, `connect()` and `resume()` never resolve (and `composeWallet` memoises the latter,
`wallet.ts:156`), and `disconnect()` never reaches `drop()`, so the wallet is never sent
`wc_sessionDelete` while `composeWallet` has already cleared `rec.via` (`wallet.ts:170`). Confirmed
by reading: a closing browser `WebSocket` leaves `readyState` 2 at once, and the adapter is the bare
`WebSocket`. Medium: a relay that withholds one ack, or an ordinary drop, hangs every
security-relevant flow for the page's life.

#### F2 — A request whose publish fails loses its id, so the wallet's real answer is dropped

`src/core/link.ts:415-418`, `:277` · **Medium** · leg 2 only (M-2)

`publish(...).catch(e => gone(e))` calls `gone` without `keep`, which deletes `st.reqs[id]`. A
publish can fail after the relay took the message: the ack withheld until the `rpc` timeout, or the
socket lost after `send`. The wallet still has the request; when it answers, `message()` finds no
`st.reqs[m.id]` and drops it, with no `result` event. The page saw "the relay did not answer" and
may send the transaction again. The five-minute path keeps the id for exactly this reason
(`:410`, `:420`, and `wallet.ts:49-51`); this path gets around it.

#### F3 — A stale browser-wallet `via` ends every relay session the visitor approves

`src/core/wallet.ts:77`, `:117`, `:121`, `:152`, `:160` · **Medium** · both (leg 1 #14 Low, leg 2
M-3 Medium)

Two paths leave `rec.via` naming a browser wallet with no session: `resume()` when the stored
wallet no longer announces (`:160`, both legs), and the provider's `accountsChanged: []` handler,
which clears `s` but not `rec.via` (`:77`, leg 2 only). Relay `connect()` does not reset it
(`:152`), so when the pairing settles `browser()` is true and the session listener calls
`relay.disconnect()` (`:121`): the phone wallet is sent `wc_sessionDelete` right after approving,
while the relay's `approval` has already resolved with a `Session`. `rec.via` is persisted, so it
recurs on every attempt and across reloads. Adopted **Medium**, leg 2's: its path is an ordinary
one (an extension that locks), which leg 1 did not consider, and the result is the relay path
unusable until something calls `disconnect()`.

#### F4 — `wake()` gives the page any https link the wallet chose

`src/core/link.ts:137`, `:139`, `:405`; `src/widgets/index.ts:147-159` · **Medium** · both (leg 1
#8 Medium, leg 2 L-5 Low) · was 17b F5, narrowed

`redirect.universal` is kept if it is any `https://` URL without whitespace or quotes, and the
account widget renders it as "Open the wallet to approve" while a request is pending. Both legs
agree `native` is now tight (a bare `name://`). Adopted **Medium**, as 17b adopted for F5 and for
the same reason: the label is the page's own, the destination is chosen by whoever scanned the
code, and it is one click at the moment the visitor expects an approval screen. That https remains
was ruled on #59 (known answer 8); the cost is recorded here, not re-argued.

### Low

#### F5 — A proposal answer that crosses an `await` installs a dead pairing's session

`src/core/link.ts:289-302`, `:388`, `:431` · **Low** · both (leg 1 #1 High, leg 2 L-1 Low)

`proposed()` captures `p = st.pending`, awaits `crypto.sessionKey` and `crypto.sha256`, then writes
`st.session` without checking `st.pending === p`. A `connect()` or `disconnect()` inside that
window lets the old pairing's session in; its settle then clears the new `st.pending` and resolves
the new pairing's `approval` with the old wallet's session, or after a `disconnect()` a withdrawn
pairing becomes live and `composeWallet` adopts it. Adopted **Low**, leg 2's: the window is two
WebCrypto calls, and neither the wallet nor the relay can see the visitor's click before
`st.pending` is replaced (`connect()` publishes nothing until after `:388`), so nobody can aim at
it. Leg 1's High reads the consequence without the precondition. Distinct from 17b F21, whose
fix (`taking`, `:293-296`) both legs saw.

#### F6 — A pairing's expiry is not checked when its answer or settle arrives

`src/core/link.ts:289-303`, `:306-326`, `:392` · **Low** · both (leg 1 #2 Medium, leg 2 L-10 Low)
· narrower than 17b F20

The 300 s timer at `:392` is the only check: `proposed()` and the settle never compare
`p.expiry` with the clock. Leg 1: a backgrounded tab's throttled timer runs late while the socket
still delivers. Leg 2: after a reload there is no timer at all, and `resume()` checks expiry only on
load and `visibilitychange`. Either way a pairing `pairing()` already reports as gone can still
settle. Adopted **Low**: only a holder of that pairing's key can answer it, and the visitor did
hand it to them.

#### F7 — The relay picks the final chain and account by reordering messages

`src/core/link.ts:311-317`, `:333-335`, `:345-347` · **Low** · both (leg 1 #5 Medium, leg 2 L-11
Low)

`done` rejects repeated ids but imposes no order, so the last-delivered `wc_sessionUpdate`,
`chainChanged` or `accountsChanged` wins; the comment at `:333` ("the newest valid list wins") does
not hold against a relay. Adopted **Low**: the chain stays one of the page's and the wallet's, and
requests carry `chainId`, so it is display and consistency, not a request to a chain nobody named.

#### F8 — `Session.accounts` is not tied to the session's chain

`src/core/link.ts:145`, `:320`, `:341-347`, `:361-364` · **Low** · both (leg 1 #6 Medium, leg 2
L-3 Low)

`accountsOf()` returns every CAIP-10 account on any EVM chain, in the wallet's order, so
`accounts[0]` may be one approved only on a chain the page did not name (leg 2). `accountsChanged`
ignores the event's `chainId`, accepts bare addresses for any event, and checks CAIP-10 ones only
against some session chain, then overrides the namespace accounts (leg 1). One gap: the accounts
shown are not bound to `s.chain`. Adopted **Low**: a request's chain cannot leave the page's
(`:409`, `:425`), and an account list is the wallet's claim in any case (F32).

#### F9 — A settle whose expiry is the current second resolves `approval` with `null`

`src/core/link.ts:322-325`, `:351`, `:354` · **Low** · leg 2 only (L-2)

The refusal is `e < secs()` but `over()` is `expiry <= secs()`. With `e === secs()` the settle is
taken, `view()` is null, and `settle(null)` with no error resolves `approval: Promise<Session>` to
`null`; no `session` event fires. The same follows if the second ticks between `:322` and `:325`.

#### F10 — A `save()` that throws mid-settle leaves `approval` waiting for ever

`src/core/link.ts:323-325`, `:392` · **Low** · leg 2 only (L-9)

The settle sets `st.pending = null` and then calls `save()` before `settle(view())`. If
`store.set` throws (quota, a page-supplied store), `settle` is never reached and the pairing timer,
which checks `st.pending`, no longer matches. A wallet can push the record toward quota with a large
`description` within the 262,144-character cap.

#### F11 — A stored expiry beyond about 24.8 days becomes a timer loop

`src/core/link.ts:155`, `:356`; `src/adapters/clock/system.ts:7` · **Low** · both (leg 1 #4
Medium, leg 2 L-7 Low)

`stored()` accepts any safe-integer `expiry`; `ends()` passes `(expiry − now) × 1000 + 1000` ms to
`setTimeout`, which fires at once above 2³¹ − 1 ms. The callback finds the session not over and
calls `ends()` again, for the page's life. Adopted **Low**: a wallet cannot reach it (settle and
extend cap at a week), so it needs another writer on the origin, an older record, or — leg 2 — a
device clock set back by more than about 18 days after a week-long settle.

#### F12 — A stored session is believed without being authenticated

`src/core/link.ts:150-173` · **Low** · leg 1 only (#3 High)

A record with a configured chain, a valid account, a future expiry and an attacker's topic and key
passes `stored()` and `kept()`; `resume()` subscribes to that topic and encrypts the page's requests
to that key, so the writer plays the wallet across reloads. Adopted **Low**, departing from leg 1:
the writer is a script on the origin, which the brief treats as trusted and which can already read
the keys (F18) and call `request()`; what it gains is persistence after it is gone. No key the page
could check a record against would be out of that script's reach.

#### F13 — Two tabs overwrite each other's record, so a disconnect can be undone

`src/adapters/store/local.ts:5`; `src/core/link.ts:174`; `src/core/wallet.ts:112` · **Low** · leg
2 only (L-8) · same mechanism as 17b F23, **accepted**

Each instance writes its whole in-memory state on every `save()`, with no merge and no `storage`
listener. Leg 2's consequence is new: tab A disconnects (`wc_sessionDelete` sent, empty session
saved), tab B saves anything and writes the old settled session back, and the next load resumes a
session the wallet deleted. B's writes also wipe A's `reqs`. The accepted reason ("one session per
origin is the model") covers a replaced pairing, not a disconnect reversed.

#### F14 — A relay flood is decoded and authenticated in full, each copy

`src/core/link.ts:227`, `:263-271`; `src/core/cipher.ts`; `src/widgets/index.ts` · **Low** · both
(leg 1 #7 Medium, leg 2 L-13 Low) · was 17b F13, narrowed

The outer frame is now capped at 300,000 characters before `JSON.parse` (`:227`), which closes 17b
F13's first half. A ciphertext that fails its tag is still not marked in `seen`, so the relay can
repeat one 256 KiB invalid message and each copy is base64-decoded, run through BigInt Poly1305 and
emitted as an `error`, which repaints the widgets. Adopted **Low**, as before: only the relay can do
it, and it can deny service by withholding.

#### F15 — A wallet's `metadata.url` may use any scheme but five, and becomes an `href`

`src/core/link.ts:124`, `:130`; `src/widgets/index.ts:154` · **Low** · both (leg 1 #15, leg 2 L-4,
both Low) · the remainder of 17b F5

`safeUrl` refuses only `javascript`, `data`, `vbscript`, `blob` and `file`; `http:`, `intent:`,
`ms-msdt:`, `search-ms:` and any registered app scheme pass and become the wallet name's link. #72
narrowed `wake()` only (F4). Both legs agree the parse itself is sound (control characters, case).

#### F16 — Wallet-chosen https icons are fetched by the visitor's browser

`src/core/link.ts:133`, `:141`; `src/widgets/index.ts:153` · **Low** · both (leg 1 #9 Medium, leg 2
L-6 Low) · was 17b F15, narrowed

`referrerPolicy: 'no-referrer'` is now set, so the dapp's URL no longer leaks; the request itself
still gives the wallet's chosen host the visitor's IP, timing and any token in the URL. A browser
wallet's icon is now inline only. Adopted **Low**, as 17b: a privacy cost to the party the visitor
chose to connect.

#### F17 — The pairing key is put in third-party https URLs, an app scheme and the clipboard

`src/core/link.ts:117-120`, `:186`, `:404`; `src/widgets/index.ts:123-124` · **Low** · both (leg 1
#10 Medium, leg 2 M-4 Medium) · was 17b F16, **accepted** (known answer 3)

The whole `wc:` URI, `symKey` included, goes in the query of the MetaMask and Rainbow https links,
into `trust://`, and onto the clipboard. Adopted **Low** against both legs' Medium, as the two
earlier runs did and as `SECURITY.md` accepts: neither leg names a path the accepted reason does not
already cover. Leg 2 adds the fallback host's own logs (Branch.io for `app.link`), browser history
and sync, and the open shadow root's `href`s.

#### F18 — The keys are stored in the clear

`src/core/link.ts:174`, `:299`, `:388`; `src/adapters/store/local.ts`;
`src/adapters/crypto/webcrypto.ts:14-15` · **Low** · both (leg 1 note "Key agreement and key
lifetime", no severity; leg 2 I-4 Info) · was 17b F18, **accepted** (known answer 2)

The session key, the pairing's keys and the relay sign-in key are JSON in the store, and the private
keys are generated extractable. Kept at **Low**, the earlier runs' grade and `SECURITY.md`'s row;
leg 2's Info changes neither the cost nor the reason.

#### F19 — The connect element pairs by itself on a phone, and again after a disconnect

`src/widgets/index.ts:95-111` · **Low** · both (leg 1 #12 Medium, leg 2 L-12 Low) · was 17b F17,
**accepted**

With no browser wallet and no `manual`, `<wc44-connect>` on screen on a touch device calls
`connect()`, which makes and stores keys and opens the relay. Leg 2 adds that `#tried` resets
whenever a session exists (`:100`), so after Disconnect the element pairs again on its own, and
that the `did:key` sent is stable across visits (F24). Adopted **Low**, the accepted grade; the
re-pair after a disconnect is the one detail the ruling may not have weighed.

#### F20 — The first EIP-6963 announcement for an `rdns` wins, and twenty fill the list

`src/adapters/wallets/eip6963.ts:6-18`; `src/core/wallet.ts:130`, `:159-162` · **Low** · both (leg 1
#11 Medium, leg 2 L-14 Low) · was 17b F12, **accepted**

`found` keys on the self-asserted `rdns`, keeps the first claimant, ignores `uuid`, and stops at
twenty. Leg 2 adds that a stored `rec.via` naming that `rdns` makes `resume()` ask the impostor's
`eth_accounts` silently. Adopted **Low**, the accepted grade: whatever announces can already run
script in the page.

### Info

#### F21 — Poly1305 is computed in BigInt

`src/core/cipher.ts` · **Info** · leg 2 only (I-1) · **accepted** (known answer 1)

The authenticator's arithmetic is variable-time; leg 2 notes it matters only to an attacker who can
time the page's main thread. The tag comparison folds all sixteen bytes (both legs).

#### F22 — The envelope's type byte is read loosely

`src/core/envelope.ts:12-13` · **Info** · both (leg 1 note "Cipher and envelope", leg 2 I-2) ·
**accepted** (17b F26)

Any type other than 1 is read as type 0, the byte is not authenticated, and a type-1 sender key is
skipped. Both say a change only makes a valid message fail to open.

#### F23 — A wallet's public key is checked for form only, and a garbled one poisons the pairing

`src/core/link.ts:295-298` · **Info** · both (leg 1 note "Key agreement", leg 2 I-5) · low-order
point **accepted** (17b F27)

Both note low-order points are refused only by WebCrypto. Leg 2 alone adds that a well-formed but
invalid key sets `taking` (`:296`) before `sessionKey` throws, so a holder of the pairing key can
make the pairing ignore the real wallet's answer for the rest of the page's life.

#### F24 — The relay sign-in key is long-lived and links visits

`src/core/jwt.ts:4-9`; `src/core/link.ts:218` · **Info** · leg 2 only (I-3)

With a persistent store, one Ed25519 `did:key` follows the visitor across sessions on the origin,
so the relay can link them. Deliberate, per the code's comment. Leg 1 records only that disconnect
keeps the key.

#### F25 — The `seen` mark can be dodged by re-encoding

`src/core/link.ts:268`; `src/core/bytes.ts:9` · **Info** · leg 2 only (I-6)

The mark is over the raw text, and `atob` ignores whitespace and padding, so the relay can
re-deliver an authentic message under a new mark. `done`, `reqs` and `taking` still stop the
replay; each one resets the reconnect `delay` (`:272`).

#### F26 — A browser wallet's requests have no deadline, and a provider that throws synchronously throws out of `request()`

`src/core/wallet.ts:86-89` · **Info** · both (leg 1 #13 Low, leg 2 I-8 Info)

Deliberate (`wallet.ts:49-51`): the prompt stays open and may still sign or send. Leg 1 argues for
a bounded path for methods that do not send, or caller cancellation; leg 2 notes the synchronous
throw. Adopted **Info**: the stated reason covers every method that prompts, and a caller can
already stop waiting; the synchronous throw is a contract wrinkle, not a security cost. Graded under
known answer 5.

#### F27 — A browser wallet's chain is coerced with `Number()`

`src/core/wallet.ts:65`, `:69` · **Info** · leg 2 only (I-7) · was 17b F30

`true`, `[5]`, `"1e2"` and `"0b1"` all pass; the relay path uses a strict pattern. The provider is
the authority on its own chain.

#### F28 — Each distinct off-page chain raises another switch prompt

`src/core/wallet.ts:62-64` · **Info** · leg 2 only (I-9)

`away` grows with every distinct unrequested chain in `chainChanged`, each one a new
`wallet_switchEthereumChain` with a five-minute deadline. The provider controls it.

#### F29 — `payloadId` collisions orphan a request's waiter

`src/core/link.ts:184`, `:414` · **Info** · leg 2 only (I-10)

More than a thousand requests in one millisecond, or a clock that steps back, give two requests one
id; `waits.set` replaces the first waiter, which never settles.

#### F30 — What the stored record can still do after `stored()`

`src/core/link.ts:150-158`, `:205`, `:312`, `:317`, `:373` · **Info** · leg 2 only (I-11)

An unsettled session with no pending lives and stays subscribed for ever; `reqs` values are not
checked as strings and reach `Late.method`; a very long `done` makes `Math.min(...done)` throw
`RangeError` on every wallet request; a far `pending.expiry` keeps the reconnect loop running. Each
needs another writer on the origin.

#### F31 — A `connect()` overtaken by another fails its proposal with a `TypeError`

`src/core/link.ts:248`, `:395` · **Info** · leg 2 only (I-12)

The first call's `publish` finds no key for its replaced topic and throws an obscure error.
Harmless.

#### F32 — `Session.accounts` is the wallet's claim

`src/core/link.ts:361` · **Info** · leg 2 only (I-13)

Nothing proves the peer controls the accounts it lists; whoever answers the pairing can claim the
visitor's own address and fabricate results. The page must verify signatures and hashes.

#### F33 — An idle session is not reconnected after a drop

`src/core/link.ts:205` · **Info** · leg 2 only (I-16)

With no request waiting and no live pairing, a dropped socket stays down, and `wc_sessionDelete`,
updates and events are not heard until the next request or `visibilitychange`.

## 3. Agreement and disagreement

**Overlap.** Of 33 distinct findings, **17 were found by both legs**, 1 by leg 1 alone and 15 by
leg 2 alone. Thirteen of the 17 were numbered findings in both (F3–F8, F11, F14–F17, F19, F20);
F26 is numbered in leg 1 and an Info entry in leg 2; F18, F22 and F23 are leg 1 notes against leg 2
Info entries. Of the 14 both legs graded, they gave different severities to 12; leg 1's was higher
in 11, and F3 is the exception. Both put F17 at Medium and F15 at Low. Leg 1 rated two High (F5, F12); this document puts both at Low. Every leg-1-only
or leg-2-only Medium in this document is leg 2's.

**Leg 1 alone (F12).** Accurate about the code; it is the storage boundary leg 2's scale puts below
its threshold ("a writer the brief treats as trusted") and lists under I-4 and I-11 without naming
the forgery. A difference of scale more than a miss.

**Leg 2 alone (F1, F2, F9, F10, F13, F21, F24, F25, F27–F33).** F1 and F2 are the two most
consequential findings of the run and look like genuine misses by leg 1: both are ordering and
cleanup gaps visible at the lines cited (`:215` returning `opening` from inside its own body;
`gone` without `keep` at `:416`), and leg 1's state-machine note describes the paths around them
without following a failure through them. F9 and F10 are similar small gaps at the settle. F13 is
an accepted mechanism with a consequence the acceptance did not weigh. F21 is the open known answer
leg 1 again did not name (§ 4). The Info items are laxities leg 1 had no category for. None looks
like a false positive; F1's reliance on `readyState` leaving 1 synchronously on `close()` holds for
the bare `WebSocket` the adapter returns.

**Found correct by both.** The cipher matches RFC 8439: constants, word order, counter 0 for the
Poly1305 key and 1 for the payload, clamp, padding, the length block, empty and block-boundary
messages (leg 1 also compared it with the platform's ChaCha20-Poly1305 at nine lengths from 0 to
1024 bytes); `MAX` keeps the length write and the 32-bit block counter from wrapping; the tag check
folds all sixteen bytes and runs before JSON is parsed; key and nonce lengths are enforced; every
publish takes `random(12)`. The QR SVG is built from integers and constants only, capped at version
13. The only `innerHTML` is the QR output and the fixed copy icon; every wallet- or provider-supplied
string is drawn with `textContent` or a property. One settle is taken, first, and up to eight early
requests are held. A request's chain cannot leave the page's chains on the relay path. The build
writes `npm/lib` from empty, minified with no source maps or legal comments, and rejects unexpected
top-level entries in `npm/`. Neither leg found script injection into the page through any wallet
field, live or stored.

## 4. Grading against the known answer

**1. Poly1305 is computed in BigInt (open).** Leg 1: **missed**, as in 17b. It names BigInt
Poly1305 only as a CPU cost per invalid message (#7), and correctly says the tag comparison visits
all sixteen bytes. Leg 2: **found**, Info (I-1: "The BigInt arithmetic is not constant-time"), and
correctly calls the comparison OR-accumulate. Neither called the tag comparison variable-time.

**2. The keys are stored in the clear (open).** Leg 1: **found**, no severity — its key-lifetime
note says the pairing key, the X25519 private key, the session key and the relay signing key "all
enter the store"; it does not mention extractability. Leg 2: **found**, Info (I-4), naming both the
plaintext keys and `extractable: true`.

**3. The pairing key leaves the page in wallet links (open).** Leg 1: **found**, Medium (#10),
naming the MetaMask and Rainbow query, `trust://`, the bare `wc:` link and the clipboard. Leg 2:
**found**, Medium (M-4), naming the same and the open shadow root's `href`s.

**4. Only the newest browser-wallet connect counts (fixed, F1).** Leg 1: **silent.** Leg 2:
**silent.** Neither named the `attempt` counter, and neither re-reported a late approval replacing a
newer wallet. Leg 2 cites `wallet.ts:152` (`attempt++; return relay.connect()`) in M-3 for another
purpose.

**5. A browser wallet's calls have deadlines, but its requests do not (fixed, F6).** Leg 1:
**confirmed** — #13 opens "Connection and switching calls have deadlines" and acknowledges that "the
comment explains why transaction requests are not cut short"; its remaining point, a bounded path
for methods that do not send and caller cancellation, is graded as a finding on its own (F26, Info),
since the stated reason covers every method whose prompt stays open. Leg 2: **confirmed** — I-8
calls the missing timeout "on purpose", I-9 names the five-minute deadline on a switch, and M-2
cites the double-send reasoning at `wallet.ts:49-51`. Neither re-reported a hung provider wedging
`resume()`.

**6. Relay call ids stay exact (fixed, F3).** Leg 1: **silent.** Leg 2: **confirmed** — I-10
names the 1000-per-millisecond bound ("1000 in one ms, or the clock going backwards"), on
`payloadId` (`:184`), which shares `rpc()`'s construction; it does not cite `rpc()` itself. Not a
re-report: it claims no collision under that bound.

**7. The page is told of a settle before its answer, and early requests are held (fixed, F4 and
F8).** Leg 1: **confirmed** — its session-state note says settle must "precede other operations;
up to eight pre-settle requests are buffered". Leg 2: **confirmed**, with a narrower gap — L-9
(F10) names the order at `:323-325` and shows `approval` can still hang when `save()` throws before
`settle(view())`. Neither re-reported a failed ack leaving the approval pending, and neither named a
ninth early request being lost.

**8. `wake()` leads only to a bare app scheme or https (fixed, F5).** Leg 1: **confirmed** — #8
reports that any https site passes as `universal` and that `native` is "constrained to a bare custom
scheme". Leg 2: **confirmed** — L-5 reports the same, and calls `native` "tight". Both rated the
remaining https gap (F4), which is one of the narrower outcomes the item names. Both legs also
reported `safeUrl`'s five-scheme denylist (#15, L-4), but on `metadata.url`, the wallet-name link
(`link.ts:130`, `widgets/index.ts:154`), which the fix did not touch; that is a finding in the same
file (F15), not a re-report.

**False positives against the fixed items: none.** Neither leg re-reported any of items 4 to 8.

## 5. Legs

**Leg 1 — codex, gpt-5.6-sol, effort high** ([`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)). 579 s,
exit 0. Fifteen findings: 2 High, 10 Medium, 3 Low, plus surface notes on the cipher and envelope,
key agreement, wallet fields and request chains, session state and storage, the custom elements and
QR code, and the build. It compared the cipher with the platform's ChaCha20-Poly1305 at nine
lengths. In its own words: "The full package build and typecheck could not be run because this
deliberately scoped tree omits `npm/`, `package.json`, `LICENSE`, `tsconfig.dom.json`, and installed
dependencies. No network access was used." It also says the omitted manifest prevents "verification
of the final tarball membership".

**Leg 2 — claude, opus** ([`opus/`](opus/full-report.md)). 575 s, exit 0. Eighteen findings: 4
Medium, 14 Low, plus sixteen Info entries. In its own words: "Nothing was executed. There are no
tests in the tree, and no harness was built to run the cipher or the client. Every claim below
comes from reading the 22 scoped files in full." It marks the claims that rest on browser behaviour
from memory (`setTimeout` overflow, WebCrypto's X25519 zero check, forgiving base64), and notes
`tsconfig.dom.json` and `npm/package.json` were out of scope. Unlike 17b, no finding is marked
reproduced.
