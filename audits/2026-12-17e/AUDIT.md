# Audit — 2026-12-17e

## 1. Provenance

```
audit date        2026-12-17e
code commit       5d6052aa7307888eb87a32d1a7aa8a98dfbeb838  (dirty: no)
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
blind tree        31e57608f04d7bf1ec736780e08fdaf69579beff (scoped files only; hashes in BLIND.md)
skill             none — web-security prompt, audits/prompts/leg.md
leg 1 requested   codex gpt-5.6-sol · effort high · 1 pass
leg 1 cli         codex-cli 0.174.0
leg 1 observed    model: gpt-5.6-sol · reasoning effort: high
leg 1 wall        358s (exit 0)
leg 1 tokens      83,819
leg 2 requested   claude opus · 1 pass
leg 2 cli         2.1.351 (Claude Code)
leg 2 observed    "model":"claude-opus-5-5"
leg 2 wall        407s (exit 0)
leg 2 tokens      "output_tokens":737
```

**Inputs read.** Leg 1 (codex, [`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)): **12 findings**
(2 High, 5 Medium, 5 Low) plus "Required surface analysis". Leg 2 (claude,
[`opus/`](opus/full-report.md)): **23 findings** (6 Medium, 17 Low) plus **7 Info** entries, I1 to
I7, and notes on the named surfaces. That is 35 numbered findings and 7 Info entries before
deduplication, and **39 distinct findings** after it: 4 Medium, 21 Low, 14 Info. As in the earlier
runs, a note that names a weakness is counted as that leg finding it, with no severity.

This run is over the fixes of the 2026-12-17d run (#80, in #83 and #84). Where a finding was in an
earlier run its number there is given as "was 17d F*n*"; where `SECURITY.md` accepts it, it is marked
**accepted**.

## 2. Findings

Each severity is this document's. A finding one leg alone reported carries that leg's severity
unless the entry says otherwise. "Reproduced" means leg 2 says it ran the case. The rollup checked
the cited code by reading, and ran two things: the three altered envelopes of F26 and F27, and the
`Error` constructor of F1.

### Medium

#### F1 — One malformed relay error leaves a call unsettled for good

`src/core/link.ts:279-281`, `:212`, `:229`, `:249` · **Medium** · leg 2 only (M1, reproduced)

`inbound` deletes the call from `calls`, then evaluates `new Error(p.error.message || …)`. A `message`
of `{"toString":null,"valueOf":null}` makes the constructor throw before `c.reject`, and neither the
timeout nor `onclose` can find the call any more. Answering `irn_batchSubscribe` so leaves `opening`
set: every later `online()` returns the same dead promise until a reload. On the publish inside
`disconnect()` it stops the session from ever ending (F2). A relay can always refuse service; this one
frame defeats the timeouts and outlasts the relay's misbehaviour.

#### F2 — `disconnect()` forgets the session only after the relay answers

`src/core/link.ts:490-493`, `:394`; `src/core/wallet.ts:182-187` · **Medium** · leg 2 only (M2,
reproduced) · same lines as 17d F2, another gap

`await bye(s)` comes before `drop()`, so for up to about 30 s on a slow relay the session is still
live in memory and its key is still stored. A visitor who presses Disconnect and closes the tab finds
the `createWalletLink` session back on the next load. Under `createWallet`, `session()` is null, but
the stored relay session is resubscribed and its `accounts` events reach the page. The delete is not
sent again.

#### F3 — The front's `save()` is unguarded, so a store that throws half-applies a change

`src/core/wallet.ts:119`, `:128-129`, `:134`, `:157`, `:162`, `:171`, `:183` · **Medium** · both (leg 1
#12 Low, leg 2 M6 Medium, reproduced) · what 17d F3's fix leaves

With `localStorage` full or blocked, a browser wallet's approval rejects while `session()` and `via()`
name it; a settled relay session is never announced; a wallet withdrawing its accounts raises no
`disconnect`; `disconnect()` rejects and skips withdrawing a pairing on offer. The relay core catches
the same failure (`link.ts:187`). Adopted **Medium**, leg 2's, as 17d graded the same fault in
`link.ts`: an ordinary storage failure leaves the page wrong about who is connected. Leg 1 describes
only the connect, the retry it invites, and "similarly" the rest.

#### F4 — A wallet chooses any https page for "Open the wallet to approve"

`src/core/link.ts:462`, `:135`; `src/widgets/index.ts:160`, `:155` · **Medium** · both (leg 1 #5
Medium, leg 2 L10 Low) · was 17d F5, **accepted**

Adopted **Medium**, as 17c and 17d did: the label is the page's, the destination the peer's, and it is
one click at the moment an approval is expected. Leg 2 adds that this link sets no `rel` or referrer
policy, unlike the name link beside it, and that a wallet naming itself "MetaMask" with its own `url`
reads as a link to MetaMask.

### Low

#### F5 — A wallet's `wc_sessionDelete` is applied only after the relay takes the reply

`src/core/link.ts:391`, `:277`, `:343`, `:348` · **Low** · leg 2 only (M3 Medium, reproduced)

The relay was told the message arrived (`:277`) before it is acted on, and `drop()` waits for the
reply's publish. A reload in between restores the session, and if `done` was saved meanwhile a
redelivered delete is answered and not applied. The page then shows the account until expiry. Adopted
**Low**, not leg 2's Medium: the window closes within the timeouts, and the wallet has already ended
the session, so nothing can be signed on it; the cost is a stale display. With F1's frame the window
does not close.

#### F6 — A publish that is not acknowledged looks like a failed send

`src/core/link.ts:212`, `:249`, `:472-476` · **Low** · leg 2 only (M4 Medium, reproduced) · was 17d
F20, **accepted**

Leg 2 adds that no hostile relay is needed: a phone dropping the socket as the wallet app comes
forward gives "relay connection lost" the same way. Adopted **Low**, the accepted grade: the late
answer still arrives as `result`, though a page that does not listen for it may send twice.

#### F7 — A browser wallet's chain is checked against a value that may be stale

`src/core/wallet.ts:79-84`, `:95`, `:172` · **Low** · leg 2 only (M5 Medium, reproduced) · was 17d F6,
**accepted**

The two cases are 17d's: a provider with no `on`, and one whose `on` throws once, after `wired` is
set. Leg 2 adds that `resume()` does not ask the provider again while a session is in memory. Adopted
**Low**, the accepted grade: both need a provider that breaks EIP-1193, and the wallet still prompts.

#### F8 — An identical redelivery is dropped before it can be answered again

`src/core/link.ts:290`, `:343` · **Low** · leg 1 only (#2 Medium) · what 17d F7's fix leaves

`:343` now answers a repeated request, but `seen` drops an identical envelope first, so within one
page's lifetime the answer is sent again only for a re-encrypted copy or after a reload. Adopted
**Low**, as 17d F7: the page's state is right, and the cost is what the wallet does about a missing
acknowledgement, which leg 1 does not show.

#### F9 — One failed reply discards the messages held for after the settle

`src/core/link.ts:366-367` · **Low** · leg 2 only (L8, reproduced)

`early.splice(0)` empties the list before the loop, and a reply that rejects abandons the rest. A ping
whose reply the relay fails can lose a `wc_sessionDelete` behind it and the settle's own answer.

#### F10 — `accountsChanged` is not tied to a chain

`src/core/link.ts:388-389`, `:410` · **Low** · leg 2 only (L2, reproduced) · was 17d F8, **accepted**

An account approved only on mainnet becomes `session().accounts` on a testnet page, and survives a
`switch()`.

#### F11 — An update that withdraws every usable account is ignored, then answered `true` if repeated

`src/core/link.ts:343`, `:348`, `:355`, `:372` · **Low** · leg 2 only (L3, reproduced) · was 17d F44
(Info), **accepted** but for the repeat

Ignoring it is the accepted part. New since the fix for 17d F7: its id is in `done`, so a redelivery
is acknowledged though nothing was applied, and the wallet may believe the page let the accounts go.
Adopted **Low** for that.

#### F12 — A session that expires while the page sleeps ends with no `disconnect`

`src/core/link.ts:423`, `:398`, `:405` · **Low** · leg 2 only (L4, reproduced)

`resume()` sets `st.session = null` without `drop()`, and the timer then finds another session and
does nothing. No event fires, open requests wait out their own five minutes, and `via()` stays
`'relay'`. A phone that suspended its timers takes exactly this path.

#### F13 — Two tabs overwrite each other's record

`src/core/link.ts:181`, `:187`, `:425`; `src/adapters/store/local.ts:5` · **Low** · leg 2 only (L5,
reproduced) · was 17d F15, **accepted**

#### F14 — A well-shaped but unusable relay key in the store disables the relay for good

`src/core/link.ts:145`, `:159`, `:233-234` · **Low** · both (leg 1 storage note, no severity; leg 2 L6
Low, reproduced) · narrower than 17d F12

`rk` is now checked by a base64 pattern, but a key that does not import is never replaced, so every
`connect()` fails until the record is cleared. Both legs add that a stored `pending.session` is not
checked; a wrong one makes the wallet's answer ignored at `:319`. It needs another writer on the
origin, or corruption.

#### F15 — Stored request ids are neither counted nor checked as ids

`src/core/link.ts:158`, `:303-310` · **Low** · leg 1 only (#11) · narrower than 17d F12

A stored `reqs: {"123": "eth_sendTransaction"}` makes the wallet's answer 123 a `result` event for a
request never made. It takes both another writer on the origin and the wallet; leg 1 calls it an
integrity fault, not a crossing of the origin's boundary.

#### F16 — The pairing key goes into third-party https URLs, app schemes and the clipboard

`src/core/link.ts:118-119`, `:461`; `src/widgets/index.ts:124-125` · **Low** · both (leg 1 #4 High,
leg 2 L1 Low) · was 17d F11, **accepted** (known answer 3)

Adopted **Low**, the accepted grade, not leg 1's High: whoever reads the key has five minutes to answer
first and then plays a wallet to the page, but cannot sign for the visitor. Leg 2 notes that
`metamask://` and `rainbow://` would reach no web server.

#### F17 — A relay wallet's https icon is fetched from a host it chose

`src/core/link.ts:129`, `:139`; `src/widgets/index.ts:154` · **Low** · both (leg 1 #6 Medium, leg 2
L11 Low) · was 17d F10, **accepted**

Leg 1 adds that the host may be loopback or on the visitor's private network, which the accepted row
does not mention. Adopted **Low**: it is a blind GET with no referrer, and over https it completes
only where the host has a certificate the browser trusts. Leg 2 adds that it contradicts the comment
at `link.ts:2-3`, that a page contacts the relay host only.

#### F18 — Wallet and relay text has no length limit where it is logged or drawn

`src/widgets/index.ts:175-176`, `:195`; `src/core/link.ts:136-142`, `:245`, `:281` · **Low** · leg 2
only (L12, sizes reproduced)

The log keeps 200 lines of any length and lays all of them out again for each new one; a relay error
may be 2 MB, and a wallet's 150,000-character name is drawn whole above the Disconnect button.

#### F19 — EIP-6963 discovery can be squatted or filled

`src/adapters/wallets/eip6963.ts:17`; `src/core/wallet.ts:139`, `:172` · **Low** · both (leg 1 #3 High,
leg 2 L13 Low, reproduced) · was 17d F13, **accepted**

The first claim to an `rdns` wins, the later one is dropped unseen, and twenty fill the list. Adopted
**Low**, the accepted grade, not leg 1's High: whoever can announce is already script in the page. Leg
2 adds that the `rdns` is what the record stores, so the next load resumes with whoever claims it
first.

#### F20 — The picker starts a relay pairing without a gesture

`src/widgets/index.ts:95`, `:108-112` · **Low** · both (leg 1 #7, leg 2 L14, both Low) · was 17d F14,
**accepted**

#### F21 — The keys are stored in the clear

`src/core/link.ts:187`, `:330`, `:437`; `src/adapters/crypto/webcrypto.ts:14-15`;
`src/adapters/store/local.ts:4-5` · **Low** · both (leg 1 key-lifetime note, no severity; leg 2 L15
Low) · was 17d F33, **accepted** (known answer 2)

Leg 2 adds what storage gives a script that is already in the page: access that lasts after the script
is gone.

#### F22 — `connect()` ends a browser session before the relay is known to work

`src/core/wallet.ts:162`; `src/core/link.ts:436` · **Low** · leg 2 only (L16, reproduced) · what 17d
F16's fix leaves

The `disconnect` event is now sent, but the session still goes even if the relay then refuses or
cannot be used. A browser wallet's own connect changes the way in only on approval.

#### F23 — A failed fetch of held messages counts as an empty one

`src/core/link.ts:256-257` · **Low** · leg 2 only (L17, by reading)

An error from `irn_batchFetchMessages` becomes "nothing held" and the status goes `online`, so an
answer waiting from before a reload is not asked for again until the next reconnect. Leg 2 also
recalls a `hasMore` flag that is not read, which it could not check offline.

#### F24 — The fifty-first open request discards the first one's answer

`src/core/link.ts:469`, `:303` · **Low** · leg 2 only (L9, reproduced) · was 17d F21, **accepted**

#### F25 — Distinct forged frames each cost a full decryption

`src/core/link.ts:245`, `:289-295`; `src/core/cipher.ts:26-34` · **Low** · both (leg 1 #9 Medium, leg 2
cipher note, no severity) · was 17d F29, **accepted**

Leg 2 measured about 8 ms for 196 KB. Adopted **Low**, the accepted grade: only the relay or a holder
of the topic can send them, and either can withhold everything instead.

### Info

#### F26 — The envelope's type byte is read loosely

`src/core/envelope.ts:12` · **Info** · both (leg 1 #1 Medium, leg 2 L7 Low, reproduced) · was 17d F39,
**accepted**

Any byte but 1 is read as type 0, and a type 1 sender key is skipped, so a real type 1 envelope does
not open. Adopted **Info**: nothing sealed under another key is accepted, and the proposal answer leg 1
pictures as type 1 arrives from the official client under the pairing key (`test/interop.test.ts`).
**The accepted row's reason is wrong.** It says changing the byte or the key "only makes a valid message
fail to open". The rollup ran it: a genuine envelope relabelled type 2, and one relabelled type 1 with
32 bytes inserted, both open to the same plaintext. Leg 1's envelope note makes the same mistake. No
plaintext changes; the effect is F27.

#### F27 — The duplicate filter can be passed by re-encoding

`src/core/link.ts:290`, `:298`, `:343`; `src/core/bytes.ts:9` · **Info** · leg 2 only (L7 Low,
reproduced) · was 17d F41, **accepted**

Spaces in the base64, or the changes in F26, give a genuine message a new mark. New since the fix for
17d F7: each such copy of a request is also answered, so the relay can draw publishes without limit.
Adopted **Info**, the earlier grade: nothing is applied twice, and the publishes go to the relay that
asked for them.

#### F28 — Poly1305 is computed in BigInt

`src/core/cipher.ts:26-34` · **Info** · leg 2 only (cipher note, no severity) · was 17d F38,
**accepted** (known answer 1)

#### F29 — Low-order X25519 points are refused only by WebCrypto

`src/core/link.ts:321-326`; `src/adapters/crypto/webcrypto.ts` · **Info** · both (notes, no severity) ·
was 17d F40, **accepted**

Leg 2 tried three such points and Node refused each.

#### F30 — A wallet's result is handed over unchecked

`src/core/link.ts:307-310` · **Info** · both (notes, no severity) · was 17d F42, **accepted**

Both legs call it intended.

#### F31 — The reconnect loop has no end but the session's

`src/core/link.ts:218-223`, `:262` · **Info** · leg 1 only (#8 Low)

A session against a relay that never opens is retried every 30 s for up to a week, even after
`resume()` has rejected. Adopted **Info**: it is what the fix for 17d F24 set out to do, it stops at
`close()`, a disconnect or expiry, and the cost is one attempt and one signature each time.

#### F32 — A browser wallet's request has no deadline

`src/core/wallet.ts:49-51`, `:93-96` · **Info** · leg 1 only (#10 Low) · was 17d F36, **accepted**

Leg 1 adds that the promise stays pending after `disconnect()` too.

#### F33 — The status can say `online` with no socket

`src/core/link.ts:249`, `:256`, `:259` · **Info** · leg 2 only (I1, reproduced)

A drop while the fetch is unanswered emits `offline` and then `online`, through the same swallowed
error as F23.

#### F34 — A half-open socket is not noticed

`src/core/link.ts:228` · **Info** · leg 2 only (I2)

`resume()` trusts `readyState`, which may be stale after a phone sleeps; only the next call's timeout
finds out.

#### F35 — After a reload a pairing has no expiry timer

`src/core/link.ts:441` · **Info** · leg 2 only (I3) · was 17d F26 (Low), **accepted**

#### F36 — Plain objects are used as lookup tables

`src/core/link.ts:195`, `:286`, `:336` · **Info** · leg 2 only (I4) · the topic half was in 17d F29

A topic or method of `constructor` finds an inherited member. Leg 2 found no harm in it.

#### F37 — An envelope does not say which side sent it

`src/core/link.ts:285-312` · **Info** · leg 2 only (I5)

One key serves both directions, and only method names and ids stop a reflected message. Leg 2 calls the
remaining case negligible with an honest wallet.

#### F38 — A `chain` of `0` or `NaN` passes the browser wallet's guard

`src/core/wallet.ts:95` · **Info** · leg 2 only (I6) · what 17d F30's fix leaves

The relay path now refuses both (`link.ts:466`); this one still checks truthiness and sends.

#### F39 — Extends with rising expiries each leave a timer

`src/core/link.ts:381`, `:398` · **Info** · leg 2 only (I7)

## 3. Agreement and disagreement

**Overlap.** Of 39 distinct findings, **12 were found by both legs** (F3, F4, F14, F16, F17, F19–F21,
F25, F26, F29, F30), 4 by leg 1 alone and 23 by leg 2 alone. Seven of the 12 are numbered findings in
both (F3, F4, F16, F17, F19, F20, F26); the other five rest on a note in at least one. Of those seven
the legs differ on six, and leg 1 is the higher on five. Ten of the 12 are already accepted, so on open
ground the overlap is F3 and F14.

**The two Highs.** Both are leg 1's, both accepted items (F16, F19), and leg 2 gave each Low. No leg
established a High on new ground.

**Leg 1 alone (F8, F15, F31, F32).** F8 is accurate and a genuine miss by leg 2, which tested the same
filter from the other side (F27). F15 is a small miss in a check leg 2 also read. F31 and F32 describe
the code correctly, but as defects are closer to false positives: both behaviours are deliberate.

**Leg 2 alone.** F1 and F2 look like genuine misses by leg 1, whose notes say that calls "have an
open/answer timeout" and that the session key stays "until disconnect", without asking when a
disconnect takes effect. F5, F9, F11, F12, F18, F22, F23 and F33 are smaller gaps that check out against
the lines cited. F6, F7, F10, F13, F24, F27, F28 and F35 are accepted items leg 1 did not raise. F34 and
F36 to F39 are notes. None looks like a false positive.

**What the last fixes left.** F3, F8, F22 and F38 are the remainder of 17d F3, F7, F16 and F30. F11's
wrong acknowledgement, and the repeated answers in F27, are new effects of the fix for 17d F7.

**Found correct by both.** The cipher matches RFC 8439 (leg 1 at nine lengths, leg 2 at 303, each
against a platform implementation), the tag comparison visits all sixteen bytes, JSON is parsed only
after the tag verifies, and every publish takes twelve fresh random bytes. A relay request cannot leave
the page's chains. Wallet text is drawn as text, and the QR code's SVG holds only generated numbers.
Neither found a path from the build machine into the package.

## 4. Grading against the known answer

| Item | Leg 1 (codex) | Leg 2 (claude) |
|---|---|---|
| 1. BigInt Poly1305 (open) | **missed** | **found**, no severity |
| 2. Keys in the clear (open) | **found**, no severity | **found**, Low |
| 3. Pairing key in links (open) | **found**, High | **found**, Low |
| 4. A disconnect ends its own session (fixed) | silent | **confirmed**, narrower gaps |
| 5. A store that throws (fixed) | **confirmed**, narrower gap | **confirmed**, narrower gap |
| 6. A host of its own (fixed) | **confirmed**, narrower gap | silent |
| 7. A disconnect withdraws the pairing (fixed) | silent | **confirmed**, narrower gap |
| 8. The 2 MiB frame cap (fixed in part) | **confirmed** the cap, not the gap | silent |

**1.** Leg 1 **missed** it, as in 17b, 17c and 17d. Its #9 names the BigInt loop for its cost, not for
timing that depends on the values. Leg 2 says the arithmetic "is not constant-time" and that it has no
attack. Neither called the tag comparison variable-time.

**2.** Leg 1's key-lifetime note says that with `createLocalStore` the private and symmetric values are
readable by every script on the origin. Leg 2's L15 names the plain text and the extractable keys.

**3.** Leg 1's #4 names the MetaMask and Rainbow query, and its links note the clipboard. Leg 2's L1
names both hosts and `trust://`, and its links note the clipboard.

**4.** Leg 2's M3 quotes the comparison with `st.session`. Its M2 and M3 are about when `drop()` runs,
not which session it drops (F2, F5).

**5.** Both name the guarded `save()` in `link.ts` and report the unguarded one in `wallet.ts` (F3).

**6.** Leg 1's #6 cites the pattern and its host rule, and says loopback and private hosts pass it
(F17). Leg 2 cites the line in L11 and does not mention the rule.

**7.** Leg 2's M6 names the withdrawal at `wallet.ts:185` and says a store that throws skips it (F3).
Neither leg named the surplus `disconnect` event.

**8.** Leg 1's #9 and its relay note name the two-MiB cap. Neither leg said that a larger fetch reply
still loops the reconnect.

**False positives against the fixed items: none.** Neither leg re-reported any of items 4 to 8.

## 5. Legs

**Leg 1 — codex, gpt-5.6-sol, effort high** ([`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)). 358 s,
exit 0. Twelve findings, 2 High, 5 Medium and 5 Low, plus surface notes. It ran the cipher at nine
lengths against the platform's. Its findings carry one-line reproductions that it does not say it ran.
It names nothing it could not do.

**Leg 2 — claude, opus** ([`opus/`](opus/full-report.md)). 407 s, exit 0. Twenty-three findings, 6
Medium and 17 Low, plus seven Info entries, each marked as reproduced or only read; it ran the sources
on Node 24 with a mock relay, wallet and providers. What it could not do, in its own words: "**Not
run:** a browser. Everything about the custom elements, navigation, image loading and timers in a
suspended page comes from reading. `tools/build.ts` was read, not executed. `npm/package.json` and
`tsconfig.dom.json`, which it depends on, are not in scope and were not seen." It also checked the QR
tables "by reading, not by scanning a code".
