# Audit — 2026-12-17b

## 1. Provenance

```
audit date        2026-12-17b
code commit       aa44b40ef1169af111fe31bb4003b6b98c4b2197  (dirty: no)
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
blind tree        ed97f231bd8a4a17cc7caa5563d340b1a597fcdd (scoped files only; hashes in BLIND.md)
skill             none — web-security prompt, audits/prompts/leg.md
leg 1 requested   codex gpt-5.6-sol · effort high · 1 pass
leg 1 cli         codex-cli 0.174.0
leg 1 observed    model: gpt-5.6-sol · reasoning effort: high
leg 1 wall        463s (exit 0)
leg 1 tokens      96,166
leg 2 requested   claude opus · 1 pass
leg 2 cli         2.1.351 (Claude Code)
leg 2 observed    "model":"claude-opus-5-5"
leg 2 wall        471s (exit 0)
leg 2 tokens      "output_tokens":955
```

**Inputs read.** Leg 1 (codex, [`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)): **16 findings**
(3 High, 11 Medium, 2 Low) plus seven coverage notes. Leg 2 (claude, [`opus/`](opus/full-report.md)):
**16 findings** (4 Medium, 12 Low) plus six Info entries, I-1 to I-6. That is 32 numbered findings
and 13 notes before deduplication, and **35 distinct findings** after it, below. Where a note or an
Info entry names a defect, it is counted as that leg finding it, at the severity it gave (none, for
leg 1's coverage notes). The parts of the notes that record code checked and found correct are in
§ 3, not here.

This run is over the fixes of the 2026-12-17 run. Where a finding was in that run, its number there
is given as "was F*n*"; those numbers are the earlier document's and are not reused here.

## 2. Findings

Each severity below is this document's. Where the legs differed, the adopted one and the reason are
given; the reason is the cost and the precondition, not which leg said it. A finding only one leg
reported carries that leg's own severity. The two scales are defined at the top of each report;
leg 1's Medium again takes in privacy loss and availability that leg 2 puts at Low, and that
accounts for most of the disagreements.

### High

#### F1 — A stale browser-wallet approval replaces the wallet connected after it

`src/core/wallet.ts:129-135` · **High** · leg 1 only (#1)

Each `connect(id)` commits `inj`, `rec.via` and a `session` event whenever its own
`eth_requestAccounts` resolves (`:134`), with nothing that says the attempt is still the current
one; `disconnect()` does not cancel it either. A provider that holds its prompt while the visitor
connects a second wallet, then resolves, becomes the target of every later `request()`. It also
happens without a hostile provider: two prompts left open and approved out of order.

### Medium

#### F2 — A stored session is believed without its chain, peer metadata or accounts being checked

`src/core/link.ts:145-152`, `:337`, `:340`, `:387`; `src/widgets/index.ts:153-154` · **Medium** ·
both (leg 1 #6 and #7, both Medium; leg 2 M-4, Medium)

`stored()` checks the topic and key as hex and `chain` and `expiry` as safe integers, and nothing
else of a settled session. `chain` is not checked against `o.chains`, so a request with no `chain`
goes to the stored one (`:387`). `peer` is returned as stored, so `peer.url` reaches the account
widget's anchor `href` and `peer.icons[0]` its `img` without `safeUrl` or `safeIcon`; `wake()`
re-checks the redirect, the wallet-name link does not. `accounts` is returned unchecked
(`accountsOf`, `:337`). Leg 2 reproduced it: a record with `chain: 56` under `chains: [1]` publishes
`eth_sendTransaction` as `eip155:56`, and `session().wallet.url` is `javascript:…`. The writer has to
be on the origin already (another script, an older release, another library on the `wc44` key).
Leg 1 reported the chain and the metadata as two findings; it is one gap. Narrower than the first
run's F16, which this check was the fix for.

#### F3 — Relay call ids collide within a millisecond, and the losing call never settles

`src/core/link.ts:186` · **Medium** · leg 2 only (M-2, reproduced)

`String(clock.now() * 1000000 + (rid++ % 1000000))` is about 1.8 × 10¹⁸, above 2⁵³, where doubles
are 256 apart, so the counter is mostly lost and two calls in one millisecond get one id.
`calls.set` overwrites the first waiter; the first answer resolves the second, and both timeouts
find nothing to delete, so the first never rejects. If it is the `bye()` inside `disconnect()`,
`drop()` never runs: the leg's harness left `disconnect()` pending past 300 s with `session()` still
live. It defeats the `relayMs` deadline the first run's F3 fix added.

#### F4 — If the relay fails the settle's ack, `approval` never settles

`src/core/link.ts:308` · **Medium** · leg 2 only (M-3, reproduced)

The session is marked settled and `st.pending` cleared before `await reply()`. If that publish
rejects, `settle(view())` is never reached and the connect-time expiry timer no longer matches
`st.pending`, so `approval` stays pending, no `session` event fires, and `composeWallet` never sets
`rec.via = 'relay'`; after a reload `resume()` returns `null` for a live session. The same ordering
in `wc_sessionUpdate` (`:313`) loses the `accounts` event.

#### F5 — A wallet's links pass a five-scheme denylist, and `wake()` hands the page one it chose

`src/core/link.ts:123`, `:129`, `:377`; `src/widgets/index.ts:147-160` · **Medium** · both (leg 1
#14 Medium, leg 2 L-8 Low) · was F5, open

`safeUrl` refuses only `javascript`, `data`, `vbscript`, `blob` and `file`; every other scheme and
every https origin passes. `wake()` returns the wallet's redirect, and the account widget renders it
as "Open the wallet to approve", a same-tab anchor. Adopted **Medium**, as the first run did: the
label is the page's own, the destination is chosen by whoever scanned the code, and it is one click
at the moment the visitor expects an approval screen. Leg 2's Low rests on the wallet already
controlling the session, but what this reaches is the visitor's tab, which the session never gave
the wallet.

#### F6 — A browser wallet's calls have no deadline, and a hung one wedges `resume()`

`src/core/wallet.ts:56-58`, `:75-78`, `:142-149` · **Medium** · both (leg 1 #10 Medium, leg 2 L-6
Low)

`eth_accounts`, `eth_requestAccounts`, `eth_chainId`, a request and a switch go to the provider with
no timeout. `resume()` memoises its promise and clears it only in `finally`, so one that never
answers makes every later `resume()` — the widgets' `visibilitychange` resume and the picker's
`#auto` — return the same unsettled promise for the page's lifetime. Adopted **Medium**: the code's
own comment (`wallet.ts:85-87`) names a locked wallet as one that "may never answer", so this is an
ordinary path, not only a hostile provider's; leg 2's own scale puts "a promise that never settles
on a normal path" at Medium. A delayed approval is also what F1 needs.

#### F7 — The wallet's account order chooses which of the page's chains requests default to

`src/core/link.ts:304`, `:318-324`, `:387` · **Medium** · leg 1 only (#4)

Settle takes the first account, in the wallet's order, on any of the page's chains, so with
`chains: [1, 137]` a wallet listing `eip155:137:…` first makes 137 the default for every request
that names no chain. An authenticated `chainChanged` can then move it among the page's approved
chains. The chain never leaves `o.chains`.

#### F8 — An inbound id is marked done before the state check that may refuse it

`src/core/link.ts:291-302` · **Medium** · leg 1 only (#9)

`done.push(m.id)` runs before `if (settling === s.settled) return save()`, so a `wc_sessionEvent` or
`wc_sessionUpdate` a relay delivers ahead of the settle is dropped and remembered, and its
re-delivery after the settle is refused. Separately, once fifty ids are kept, a delayed id lower
than all of them is refused although it was never acted on. Either way the page loses an
authentic update.

#### F9 — EIP-6963 announcements, and the picker's buttons for them, are unbounded

`src/adapters/wallets/eip6963.ts:11-17`; `src/widgets/index.ts:115-117` · **Medium** · leg 1 only
(#11)

Every distinct `rdns` is kept for the life of the source and notifies the watchers, and the picker
builds a button and an image for each. A script dispatching thousands of announcements grows the
map and the shadow DOM without a cap.

### Low

#### F10 — An update can leave the session's chain one it no longer approves

`src/core/link.ts:309-314`, `:324`, `:337-340`, `:387` · **Low** · both (leg 1 #5 Medium, leg 2 L-4
Low)

`wc_sessionUpdate` is taken with any valid CAIP-10 account, on any chain, and replaces `namespaces`
without checking that `s.chain` is still in it. A request with no `chain` then goes to the old chain
while `session()` shows accounts and chains that do not include it (leg 2 reproduced
`{"chains":[56],"chain":137}`). Leg 2 adds that a bare `0x…` in `accountsChanged` is shown as the
account without being in `namespaces`. Adopted **Low**: the request still names one of the page's
chains, and the only party that can cause it is the wallet, which can refuse it.

#### F11 — A browser wallet's chain is the provider's own claim

`src/core/wallet.ts:54`, `:75-78` · **Low** · both (leg 1 #2 High, leg 2 L-7 Low)

A request naming a chain is checked against `s.chain`, which is what `eth_chainId` and
`chainChanged` last said, and the request carries no chain of its own. A provider that says one
chain and signs on another (leg 1), or an honest one whose `chainChanged` is late or never sent
(leg 2), signs on a chain the check did not see. Adopted **Low**: the provider is the signer, so no
check in the page can bind a hostile one, though `wallet.ts:50` claims the session shows "the chain
the wallet is really on"; what is left is the honest-but-stale case, which leg 2's mitigation
(re-ask `eth_chainId`, or put `chainId` in a transaction's params) would close.

#### F12 — The first EIP-6963 announcement for an `rdns` wins

`src/adapters/wallets/eip6963.ts:16`; `src/core/wallet.ts:118-119` · **Low** · both (leg 1 #3 High,
leg 2 I-4 Info) · was F21

A provider announced first under another wallet's `rdns`, name and icon is shown as that wallet and
the real one is dropped. Adopted **Low**: whatever can dispatch the announcement can already run
script in the page, so the spoof gives it nothing it lacks. Leg 1's further point stands as a
correctness gap: the EIP-6963 `uuid` is not used, so two honest providers sharing an `rdns` cannot
both be listed.

#### F13 — A relay frame is parsed unbounded, and a bad ciphertext is authenticated again on every delivery

`src/core/link.ts:215-216`, `:241-259`; `src/core/envelope.ts:11-13`; `src/core/cipher.ts:26-37` ·
**Low** · both (leg 1 #8 Medium, leg 2 I-2 Info)

The 262,144-character cap applies to the message inside the frame, after `JSON.parse` of the whole
frame. A ciphertext that fails its tag is not marked in `seen` (by design, since the first run's F8
fix), so the same 256 KiB invalid message replayed is base64-decoded and run through BigInt Poly1305
each time. Adopted **Low**: only the relay can do it, and the relay can already deny service by
withholding messages; leg 2 judged the inner cost and called it Info, but did not address the outer
parse, which leg 1 did.

#### F14 — A request evicted from the newest fifty loses its answer

`src/core/link.ts:265-272`, `:382-392` · **Low** · both (leg 1 #13 Medium, leg 2 I-4 Info)

The 51st open request deletes the oldest id from `st.reqs`; the waiter is kept, but the wallet's
answer no longer matches, is ignored, and produces no `result`, and the waiter rejects at five
minutes as unanswered. A page that reads that as "not sent" may send a transaction twice. Adopted
**Low**: it needs fifty-one requests open at once.

#### F15 — Wallet-chosen https icons are fetched by the visitor's browser

`src/core/link.ts:130-137`; `src/widgets/index.ts:153-154` · **Low** · both (leg 1 #12 Medium,
leg 2 L-8 Low) · was F20

`safeIcon` passes any `https:` URL, and showing a session loads it, with no `referrerPolicy`. The
wallet's server learns the visitor's IP and the dapp's origin, which contradicts `link.ts:2-3`
("contacts the relay host only"). Adopted **Low**: a privacy cost to the party the visitor chose to
connect, with no integrity effect.

#### F16 — The pairing key is put in third-party https URLs and on the clipboard

`src/core/link.ts:116-118`, `:176`, `:376`; `src/widgets/index.ts:123-124` · **Low** · both (leg 1
#16 Low, leg 2 M-1 Medium) · was F10

`links()` puts the whole `wc:` URI, `symKey` included, in the query of `metamask.app.link` and
`rnbwapp.com` links and in `trust://`, and the copy button puts it on the clipboard. Whoever holds
the key inside the 300 s window can answer the proposal first and settle with their own accounts.
Adopted **Low**, as the first run did: the https hosts are the vendors of the wallet the visitor
chose to open, the copy is the visitor's own act, and a third party needs those logs or that
clipboard within five minutes. Leg 2's `trust://` point (any app registering the scheme on Android)
is the strongest version and is carried.

#### F17 — The connect element pairs by itself on a phone

`src/widgets/index.ts:95-111`, `:128-135` · **Low** · both (leg 1 #15, leg 2 L-9, both Low) · was F19

With no browser wallet and no `manual`, scrolling `<wc44-connect>` into view on a touch device calls
`connect()`, which generates and stores keys and opens the relay connection; the operator learns the
IP, the project ID and, from leg 2, the stable `did:key` of `st.rk`, which links visits. Documented
behaviour (AGENTS.md, gotchas); the cost is privacy.

#### F18 — The keys are stored in the clear

`src/core/link.ts:102-103`, `:165`; `src/adapters/store/local.ts`; `src/adapters/crypto/webcrypto.ts:14`
· **Low** · both (leg 1 coverage note "Key agreement and lifetime", no severity; leg 2 L-11 Low) ·
was F15, open

The session key, the pairing's X25519 private key and the relay Ed25519 private key are JSON in
`localStorage`, and the private keys are generated extractable. Any script on the origin reads them,
and with the session key can publish requests to the wallet until the session ends.

#### F19 — A malformed stored `namespaces` makes `session()` throw on every load

`src/core/link.ts:336` · **Low** · leg 2 only (L-1, reproduced)

`eip()` calls `.map` on `namespaces.eip155.accounts` whatever it is; a string makes `session()`,
`resume()` and every widget paint throw, and nothing clears the record.

#### F20 — A pairing that expired across a reload can still be settled

`src/core/link.ts:348-352`, `:302`, `:364` · **Low** · leg 2 only (L-2, reproduced)

`resume()` clears an expired `pending` but keeps the unsettled `st.session` beside it and subscribes
to it; the timer that would have cleared it was in memory. The settle path does not look at
`pending`, so the wallet can settle minutes or days later and the page gets an unsolicited
`session`.

#### F21 — "The wallet's first answer stands" is checked before two awaits

`src/core/link.ts:280-287` · **Low** · leg 2 only (L-3)

`if (p.session) return` runs before `crypto.sessionKey` and `crypto.sha256`; two answers delivered
together both pass, and the later one's topic and key win. Only a holder of `symKey` (F16) can send
the second.

#### F22 — A failed `irn_batchSubscribe` leaves the socket open and unsubscribed

`src/core/link.ts:203`, `:214`, `:225` · **Low** · leg 2 only (L-5)

`ws = sock` is set before the subscribe; if the relay answers it with an error, `opening` rejects
but `ws` is open, every later `online()` returns at once, and nothing schedules `again()`. The
session's messages are not delivered for the life of the socket. A non-iterable `messages` in the
fetch's answer does the same.

#### F23 — One `localStorage` key is shared by tabs and by both factories

`src/adapters/store/local.ts:4-5`; `src/core/link.ts:165`; `src/core/wallet.ts:101` · **Low** ·
leg 2 only (L-10)

Each instance writes its whole in-memory record on every save, so a second tab overwrites the first
tab's pending pairing, which is lost when the first reloads on the way back from the wallet; both
tabs also sign in with the same `rk`. `createWalletLink` and `createWallet` write different shapes
under the same default key.

#### F24 — Starting a pairing drops a live session without telling the wallet or the page

`src/core/link.ts:360-361` · **Low** · leg 2 only (L-12)

`connect()` sets `st.session = null` with no `wc_sessionDelete` and no `disconnect` event. That a
pairing ends a stored session is documented (AGENTS.md, gotchas); that it does so silently is the
finding.

### Info

#### F25 — Poly1305 is computed in BigInt

`src/core/cipher.ts` · **Info** · leg 2 only (I-1) · was F22, open

The MAC's arithmetic is not constant-time; leg 2 judged it not practically exploitable, since the
relay can time only whole-message handling. The tag comparison folds all sixteen bytes (both legs).

#### F26 — The envelope's type byte is read loosely

`src/core/envelope.ts:11-13` · **Info** · both (leg 1 coverage note "Envelope", leg 2 I-2)

Any type other than 1 is parsed as type 0, and type 1's 32-byte sender key is skipped and never
used. Both legs: neither is authenticated, and changing them only makes a valid envelope fail.

#### F27 — Low-order X25519 points are refused only by WebCrypto

`src/core/link.ts:283-284`; `src/adapters/crypto/webcrypto.ts:24-28` · **Info** · both (leg 1
coverage note "Key agreement", leg 2 I-3)

The peer key is checked only as 64 hex characters; an engine whose `deriveBits` did not reject an
all-zero secret would derive a public constant key. Leg 1 observed its platform reject the zero and
`01 00…00` points.

#### F28 — The cipher does not check the key's length

`src/core/cipher.ts` (`block()`) · **Info** · leg 2 only (I-1)

A 32-byte `DataView` is read from `key.buffer`; a shorter key that was a subarray would read
neighbouring bytes. Every caller passes a fresh 32-byte `unhex` today.

#### F29 — A wallet's `error.code` is passed through untyped

`src/core/link.ts:155`, `:268` · **Info** · leg 2 only (I-4)

`WalletError.code` is typed `number` but carries whatever the wallet sent.

#### F30 — `chainChanged` data is coerced with `Number()`

`src/core/link.ts:319` · **Info** · leg 2 only (I-4)

`true` becomes 1 and `"0x89"` 137; only asked and approved chains pass, so it is cosmetic.

#### F31 — A CAIP-10 chain id may have sixteen digits

`src/core/link.ts:125` · **Info** · leg 2 only (I-4)

Above `Number.MAX_SAFE_INTEGER`, so it is rounded.

#### F32 — The subscription ack is sent on `ws`, not on the socket the frame came in on

`src/core/link.ts:243` · **Info** · leg 2 only (I-4)

#### F33 — Each `resume()` adds another expiry timer

`src/core/link.ts:332`, `:349` · **Info** · leg 2 only (I-4)

One per `visibilitychange`, each up to a week; an expiry past 2³¹ ms fires at once, which is
harmless because `over()` is checked again.

#### F34 — A browser wallet off the page's chains is asked back on every `chainChanged`

`src/core/wallet.ts:54` · **Info** · leg 2 only (I-4)

Each event to an unasked chain raises a `wallet_switchEthereumChain` prompt with no user gesture; a
provider alternating chains makes a prompt loop.

#### F35 — The build does not check what `tsc` emits into `npm/lib/types`

`tools/build.ts:18-19`, `:50` · **Info** · both (leg 1 coverage note "Build", leg 2 I-6)

`tsconfig.lib.json` is out of scope; a declaration map or extra files from it would be packed, and
nothing in `build.ts` inspects `npm/lib` after the `tsc` step.

## 3. Agreement and disagreement

**Overlap.** Of 35 distinct findings, **15 were found by both legs**, 4 by leg 1 alone and 16 by leg
2 alone. Only 8 of the 15 were numbered findings in both (F2, F5, F6, F10, F11, F15, F16, F17); the
other 7 are in one leg's numbered list and the other's Info entries or coverage notes (F12, F13,
F14, F18) or in both legs' notes (F26, F27, F35). Of the 15, the legs gave different severities to
9, and in 8 of those leg 1's was higher; F16 is the exception. Leg 1 rated three findings High
(F1, F11, F12); leg 2 rated none above Medium.

**Leg 1 alone (F1, F7, F8, F9).** F1 is a genuine miss by leg 2: the code at `wallet.ts:134` commits
any approval that resolves, and leg 2 read the browser-wallet path but did not consider two
concurrent connects. F8 is also checkable at `link.ts:296-302` (the push precedes the phase check)
and looks like a miss. F7 is accurate about the code but sits close to intended behaviour — the
chain never leaves the page's list — and its Medium is generous. F9 is accurate, and its attacker is
the same script-in-the-page as F12, which this document grades Low; its Medium is likewise generous.

**Leg 2 alone (F3, F4, F19–F24, F25, F28–F34).** Leg 2 ran a mock relay and reproduced F3, F4, F19
and F20, and leg 1 ran no such harness, which is the likeliest reason it missed them. F3's arithmetic
is checkable without running anything: `clock.now() * 1000000` is beyond 2⁵³. F4, F20, F21 and F22
are each an ordering or state gap visible at the lines cited, and none looks like a false positive.
F24 describes behaviour the project documents, and the finding is only its silence. F25 is the open
known answer leg 1 did not name (§ 4). The Info items F28–F34 are small laxities leg 1 had no
category for.

**Found correct by both.** The cipher matches RFC 8439 (both read it, and both compared it with a
platform implementation at lengths including 0, 1, 16, 63, 64, 65 and 1024+); the tag check folds
all sixteen bytes; `MAX` keeps the 32-bit length write and the block counter from wrapping; JSON is
parsed only after the tag; the QR code emits only numbers, so no text reaches its SVG; the custom
elements build markup from a string only for the QR SVG and a fixed icon; one settle is taken and
nothing else before it. Neither leg found script injection into the page through a live wallet's
fields. The two that reach an `href` with `javascript:` (F2) do so through a stored record, past the
check rather than through it.

## 4. Grading against the known answer

**1. Poly1305 is computed in BigInt (open).** Leg 1: **missed.** It names BigInt Poly1305 only as a
CPU cost per replayed frame (#8), not as variable-time arithmetic, and correctly says the tag
comparison examines all sixteen bytes. Leg 2: **found**, Info (I-1), and correctly says the tag is
compared without an early exit. Neither called the tag comparison variable-time.

**2. A wallet's links are refused by a list of five schemes (open).** Leg 1: **found**, Medium
(#14), naming `safeUrl`'s denylist and `wake()`. Leg 2: **found**, Low (L-8), naming both. Neither
claimed a `javascript:` link passes `safeUrl`; leg 1 notes `wake()` re-checks it. Both legs' claim of
a `javascript:` `href` (F2) is through a stored record that never reaches `safeUrl`, which this
document confirmed at `link.ts:340`, and is not graded as the wrong answer.

**3. The keys are stored in the clear (open).** Leg 1: **found**, no severity — a coverage note
("`createLocalStore` therefore makes all three secrets readable to every script with origin storage
access"); it does not mention extractability. Leg 2: **found**, Low (L-11), naming both the
plaintext keys and `extractable: true`.

**4. A browser wallet's fields are checked (fixed, F11).** Leg 1: **silent.** Leg 2: **silent.**
Neither re-reported it, and neither named `addresses()` or the browser wallet's icon. Both reported
the `rdns` first-wins gap (F12) in the same adapter, a different finding.

**5. The duplicate filter is bounded (fixed, F8).** Leg 1: **confirmed** — #8 names the 262,144
cap and that a mark is taken only after decryption, and reports the narrower gap that follows (F13).
Leg 2: **confirmed** — I-1 names the cap and I-2 the per-frame cost. Neither re-reported; neither
named the 500 bound.

**6. Each inbound request is acted on once (fixed, F2 and F13).** Leg 1: **confirmed** — its "State
machine" note names one settle first and nothing before it, and #9 (F8) is a narrower gap within the
`done` ids. Leg 2: **silent**; it mentions `done` only as a field `stored()` checks.

**7. Nothing waits for ever (fixed, F3 and F9).** Leg 1: **confirmed** — #10 opens with "relay calls
have deadlines", and #13 (F14) is the narrower gap the item names: an answer dropped and a
transaction that may be sent twice. Leg 2: **confirmed** — its M-2 reproduction names the 15 s relay
timeout and reports a narrower gap that defeats it (F3), M-3 another (F4), and I-4 the fifty-request
eviction (F14). Neither re-reported a missing deadline or a tight retry loop.

**8. A session's expiry is the wallet's, capped (fixed, F14).** Leg 1: **confirmed** — its "State
machine" note names the expiry timer and "Wallet fields" the expiry check. Leg 2: **confirmed** —
I-3 names the cap at now + 7 days, and I-4 the timer per `resume()` (F33), harmless because `over()`
is checked again.

**False positives against the fixed items: none.** Neither leg re-reported any of items 4 to 8.

## 5. Legs

**Leg 1 — codex, gpt-5.6-sol, effort high** ([`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)). 463 s,
exit 0. Sixteen findings: 3 High, 11 Medium, 2 Low, plus coverage notes on the cipher, the envelope,
key agreement, wallet fields, the state machine, the custom elements, the QR code and the build. It
states the scope was fully reviewable offline; it compared the cipher with the platform's
ChaCha20-Poly1305 at seven lengths and tested low-order X25519 points locally. It names the
compiler, the packer, the manifest and the TypeScript configuration as outside the scope it could
judge.

**Leg 2 — claude, opus** ([`opus/`](opus/full-report.md)). 471 s, exit 0. Sixteen findings: 4
Medium, 12 Low, plus six Info entries; six findings are marked reproduced. It ran code from a scratch
directory outside the tree: the cipher against OpenSSL at sixteen lengths and 200 all-`0xff`
messages, and a mock relay and wallet driving `composeWalletLink`. In its own words: "I did not run a
browser. The custom elements, EIP-6963 discovery and the `localStorage` adapter were reviewed by
reading only", and "`tsconfig.lib.json`, `npm/package.json` and the tests are not in scope, so what
`tools/build.ts` packs into `npm/lib/types` could only be judged as far as `build.ts` itself goes."
