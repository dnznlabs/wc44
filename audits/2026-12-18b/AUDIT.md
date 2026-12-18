# Audit — 2026-12-18b

## 1. Provenance

```
audit date        2026-12-18b
code commit       8e5a033dbb8ad79e8848a498962c1833a7f6d6b5  (dirty: no)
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
blind tree        965cfa73a0ad640eea8e9a7b78baef3bd51eb99b (scoped files only; hashes in BLIND.md)
skill             none — web-security prompt, audits/prompts/leg.md
leg 1 requested   codex gpt-5.6-sol · effort high · 1 pass
leg 1 cli         codex-cli 0.174.0
leg 1 observed    model: gpt-5.6-sol · reasoning effort: high
leg 1 wall        454s (exit 0)
leg 1 tokens      97,522
leg 2 requested   claude opus · 1 pass
leg 2 cli         2.1.351 (Claude Code)
leg 2 observed    "model":"claude-opus-5-5"
leg 2 wall        431s (exit 0)
leg 2 tokens      "output_tokens":797
```

**Inputs read.** Leg 1 (codex, [`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)): **12 findings**
(7 Medium, 5 Low) plus "Required surface observations". Leg 2 (claude,
[`opus/`](opus/full-report.md)): **32 numbered findings** (6 Medium, 26 Low) plus **12 Info** notes
and a section on surfaces where nothing further was found. That is 44 numbered findings and 12 Info
notes before deduplication, and **52 distinct findings** after it: 2 Medium, 34 Low, 16 Info. As in
the earlier runs, a note that names a weakness is counted as that leg finding it, with no severity.

This run is over the fixes of the 2026-12-18 run (#91, in #93), with #98 and #100 after them. Where a
finding was in an earlier run its number there is given as "was 18 F*n*" for 2026-12-18 and "17b" to
"17e" for the others; where `SECURITY.md` accepts it, it is marked **accepted**. 30 of the 52 are
accepted, in whole or in part, and 22 are not.

## 2. Findings

Each severity is this document's. A finding one leg alone reported carries that leg's severity
unless the entry says otherwise. "Reproduced" means leg 2 says it ran the case; leg 1 does not say it
ran any. The rollup checked the cited code by reading, and ran ten cases itself through the memory
adapters: F2, F3, F9, F20, F21, F36, F38, F39, F46 and F52. All ten behaved as reported.

### Medium

#### F1 — A wallet chooses any https page for "Open the wallet to approve"

`src/core/link.ts:131`, `:134`, `:471`; `src/widgets/index.ts:161` · **Medium** · both (leg 1 M-4
Medium, leg 2 L4 Low) · was 18 F2, **accepted**

Adopted **Medium**, as in every run since 17c: the label is the page's, the destination the peer's,
and it is one click, in the same tab, when an approval is expected. Any scheme off the blocklist
passes as `native` (`tel://`, `intent://`), and the wallet's name link shows no host either.

#### F2 — `approval` never settles when `resume()` sees the pairing's expiry first

`src/core/link.ts:430`, `:450` · **Medium** · leg 2 only (M5, reproduced; run by the rollup)

`resume()` clears an expired `st.pending` without calling `settle()`, and the timer that would reject
the approval then no longer matches. The promise waits until another `connect()`, and no `error` is
emitted. It needs no hostile party: a phone suspends timers in the background, and the widgets call
`resume()` when the page returns. 17e F12 was the same path for a session and was graded Low, but
there the waiting requests still ended at their own five minutes; here nothing ends the wait.

### Low

#### F3 — A `chainChanged` the relay held back still undoes the page's `switch()`

`src/core/link.ts:357`, `:392`, `:494` · **Low** · leg 2 only (M1 Medium, reproduced; run by the
rollup) · what 18 F11's fix leaves (known answer 6)

`switch()` raises `last.chain` to the highest id already **heard**. An event the wallet sent before the
switch, but after everything heard so far, has a higher id and is applied when it arrives. The rollup
held one for sixty seconds, switched to 8453, delivered it, and the session went back to 1. Adopted
**Low**, 18 F11's grade, not leg 2's Medium: the effect is the same and the conditions narrower. It
stays on chains the page named and the wallet approved, a `chain` event is emitted, and a request that
names its chain is not affected. The existing test covers only an event older than one already heard.

#### F4 — A request that names no chain goes wherever the wallet last moved

`src/core/link.ts:392`, `:481`; `src/core/wallet.ts:69`, `:99-102` · **Low** · leg 2 only (M2 Medium,
reproduced)

A page that builds a transaction for one chain, awaits something, then calls `request()` sends it on
another if the wallet moved meanwhile. Adopted **Low**, not Medium: that is what an omitted `chain` is
documented to mean, the move is announced, and it stays on the page's chains. Leg 2 found no route to
a chain the page did not name over the relay.

#### F5 — A browser wallet's chain is checked against a value that may be stale

`src/core/wallet.ts:69`, `:88`, `:99-102`, `:107` · **Low** · leg 2 only (M3 Medium, reproduced) · was
18 F6, **accepted**

Adopted **Low**, the accepted grade: it takes a provider that moves without saying so, and the wallet
still prompts. Leg 1 notes only that the provider "can always lie about its real execution".

#### F6 — A provider whose `on` throws once is never listened to again

`src/core/wallet.ts:73-78` · **Low** · leg 2 only (L20, reproduced) · was one case of 18 F6

`wired` is set before either listener is added. The first connect fails, the next succeeds with no
listeners, and F5 follows. The accepted row's reason, that nothing in the page can bind the provider,
does not cover a listener the page could have added again.

#### F7 — Tabs overwrite each other's record, and an ended session comes back

`src/core/link.ts:187`, `:434`; `src/core/wallet.ts:127`; `src/widgets/index.ts:36` · **Low** · leg 2
only (M4 Medium, reproduced) · was 18 F5, **accepted**

`resume()` always saves, and the widgets call it whenever a tab comes to the front. So looking at a tab
that never connected erases a session paired in another, which a reload of that one then cannot find.
Adopted **Low**, the accepted grade: the visitor connects again. The accepted row names two tabs that
pair, and a tab that holds a session; it does not name this, which takes no action but a glance. Leg 2
adds that one tab may take and discard the answer to another's request, if the relay queues by client.

#### F8 — A publish that is not acknowledged looks like a failed send

`src/core/link.ts:212`, `:481-483` · **Low** · leg 2 only (M6 Medium, reproduced) · was 17e F6,
**accepted**

Adopted **Low**, the accepted grade: the late answer still arrives as `result`.

#### F9 — An account is shown on a chain it was not given for

`src/core/link.ts:392-394`, `:405-411`, `:417` · **Low** · both (leg 1 L-4, leg 2 L16, both Low; run
by the rollup in part) · what 18 F1's fix leaves (known answer 4)

The fix checks the chain of a CAIP-10 entry. A **bare** address, the ordinary form, is still taken with
no check, and the event's own `chainId` is never read: the rollup sent one labelled `eip155:1` while
the session was on 8453, and it became `accounts[0]` there. The list also survives a `chainChanged`
from the wallet, since only the page's own `switch()` clears it. Both legs agree on Low.

#### F10 — A browser wallet's `switch()` resolves when the wallet did not move

`src/core/wallet.ts:104-108` · **Low** · both (leg 1 M-1 Medium, leg 2 L18 Low, reproduced) · was 18
F12, **accepted**

Adopted **Low**, the accepted grade. Leg 1's Medium rests on a following request that names no chain;
one that names it is refused, and `session().chain` shows where the wallet is.

#### F11 — The event log keeps 200 entries of any length

`src/widgets/index.ts:174-196` · **Low** · both (leg 1 M-6 Medium, leg 2 L26 Low, both by reading) ·
was 18 F26, **accepted**

Leg 1 puts it at about 300 MiB, from 200 events that each nearly fill a 2 MiB frame. The accepted reason
is that the log keeps 200 entries; #93 removed the 262,144-character message limit, so that bound is now
about eight times weaker than when it was accepted. Adopted **Low**, the accepted grade: only the
connected wallet can do it, and the cost is the tab. Leg 2 adds that bidirectional controls still pass,
and that `write()` throws on a value with no string form, in which case `wc44-error` is not dispatched.

#### F12 — What a wallet names is stored at any size

`src/core/link.ts:135-142`, `:370`, `:381`, `:394` · **Low** · both (leg 1 M-6 in one sentence, leg 2 L6
Low, reproduced) · beside 17e F18, **accepted** for logging and drawing only

Names, icons and accounts are limited only by the frame and go into `localStorage`. Leg 2 stored a
record of 485,647 characters. If the write fails on quota, the older record stays and a reload loses
the live session; the dapp's other keys on that origin may then fail to write too.

#### F13 — Distinct forged frames each cost an authentication and an `error`

`src/core/link.ts:246`, `:279`, `:297-298`; `src/core/cipher.ts:26-34` · **Low** · both (leg 1 M-5
Medium, leg 2 L8 Low, reproduced for cost) · was 18 F9, **accepted**

Leg 2 measured 126 to 148 ms for each frame near 2 MiB; the 2026-12-18 run measured about 12 ms at the
old limit, which #93 removed. About seven a second occupy the main thread. Adopted **Low**, the accepted
grade: only the relay or a holder of the topic can send them. The accepted reason, that either could
withhold everything instead, still does not answer that this stops the page and not only the relay.

#### F14 — EIP-6963 discovery can be squatted or filled

`src/adapters/wallets/eip6963.ts:17`; `src/core/wallet.ts:146`, `:178-181` · **Low** · both (leg 1 M-2
Medium, leg 2 L22 Low, both by reading) · was 18 F21, **accepted**

Adopted **Low**, the accepted grade: whatever can announce is already script in the page. Leg 2 adds
that a wallet announcing more than 500 ms after a resume has its record deleted.

#### F15 — A relay wallet's https icon is fetched from a host it chose

`src/core/link.ts:128`, `:138`; `src/widgets/index.ts:155` · **Low** · both (leg 1 M-3 Medium, leg 2 L5
Low, both by reading) · was 18 F20, **accepted**

Adopted **Low**, the accepted grade: a GET with no referrer, to the party the visitor connected. Leg 2
notes that it contradicts the header of `link.ts`, which says a page contacts the relay host only.

#### F16 — The pairing key goes into third-party https URLs, an app scheme and the clipboard

`src/core/link.ts:116-119`, `:470`; `src/widgets/index.ts:125-126` · **Low** · both (leg 1
pairing-links note, no severity; leg 2 L9 Low) · was 18 F18, **accepted** (known answer 3)

#### F17 — The keys are stored in the clear

`src/core/link.ts:102-104`, `:187`; `src/adapters/crypto/webcrypto.ts:14-15`;
`src/adapters/store/local.ts:5` · **Low** · both (leg 1 key-lifetime note, no severity; leg 2 I2 Info)
· was 18 F19, **accepted** (known answer 2)

Adopted **Low**, the accepted grade, above leg 2's Info: nothing has changed since.

#### F18 — The picker starts a relay pairing without a gesture

`src/widgets/index.ts:96`, `:109-113` · **Low** · both (leg 1 L-2, leg 2 L24, both Low) · was 18 F22,
**accepted**

#### F19 — Re-encoded base64 passes the duplicate filter

`src/core/link.ts:293`, `:301`; `src/core/bytes.ts:9` · **Low** · leg 2 only (L1, reproduced) · was 18
F7, **accepted**

Five copies of one ping that differ only in whitespace drew five replies, and each resets the reconnect
delay: 20 reopenings in 20 s against 3 without it.

#### F20 — An ignored update is answered `true` when it is repeated

`src/core/link.ts:346`, `:351`, `:374-377`, `:394` · **Low** · leg 2 only (L2, reproduced; run by the
rollup) · was 17e F11 and 18 F10, **accepted** for the ignoring

The wallet is told its withdrawal was applied while the page goes on showing the account. The accepted
row covers the ignoring, not the false answer.

#### F21 — `disconnect()` does not cancel a `connect()` still making its keys

`src/core/link.ts:438-448`, `:500`; `src/core/wallet.ts:166`, `:191-196` · **Low** · leg 2 only (L3,
reproduced; run by the rollup)

`st.pending` is set only after three awaits, so a disconnect before that finds nothing to withdraw, and
the pairing is then published and offered. Whoever scans it connects.

#### F22 — A fetch answer over 2 MiB loops the reconnect

`src/core/link.ts:246`, `:256-258` · **Low** · leg 2 only (L7, reproduced) · was 18 F14, **accepted**

#### F23 — The fifty-first open request discards the first one's answer

`src/core/link.ts:478` · **Low** · leg 2 only (L10, reproduced) · was 18 F15, **accepted**

#### F24 — A session's end drops answers still on the way

`src/core/link.ts:396`, `:412`, `:446` · **Low** · leg 2 only (L11, by reading)

`drop()` forgets the key and the open ids. If the relay delivers `wc_sessionDelete` before an answer the
wallet sent earlier, a transaction's hash cannot be read, and the page hears only of the disconnect.

#### F25 — After a reload nothing says that the pairing expired

`src/core/link.ts:182`, `:427-437`, `:450`; `src/widgets/index.ts:69-70` · **Low** · leg 2 only (L12,
reproduced for the core) · was 18 F27, **accepted**

#### F26 — A message is acknowledged before it is kept

`src/core/link.ts:279`, `:299`, `:350` · **Low** · leg 2 only (L13, by reading)

The relay is answered before the message is decrypted or saved, and what arrives before the settle is
held in memory only. A reload in between loses it, and the relay takes it as delivered. Past eight held
messages the rest are dropped though already marked as seen.

#### F27 — A refused subscribe to the session's topic is not recovered

`src/core/link.ts:335` · **Low** · leg 2 only (L14, by reading) · beside 17b F22, whose fix covers the
batch subscribe

If the relay answers this one `irn_subscribe` with an error, the socket stays open and the client never
hears the settle. A relay that does not answer at all is hung up on, and that recovers.

#### F28 — A stored session and its counters are believed on their shape

`src/core/link.ts:147-168`, `:344-357` · **Low** · leg 2 only (L15, reproduced in part) · was 18 F24,
**accepted**

New in this run: fifty stored ids near 2^53 pass, and every later wallet message, a delete included, is
then answered `true` and not acted on. Leg 1 says only that a writer on the origin can deny service.

#### F29 — A stored signing pair whose halves do not match is never replaced

`src/core/link.ts:158`, `:235` · **Low** · leg 2 only (in L15, reproduced) · was 18 F23, **accepted**

#### F30 — `session().chains` lists chains the page never named

`src/core/link.ts:418`, `:421` · **Low** · leg 2 only (L17, reproduced) · was leg 1's addition to 18 F1

Accounts are filtered by the page's chains and this list is not. A menu built from it offers networks
that `switch()` and `request()` then refuse.

#### F31 — An event older than the wallet's answer overrides it

`src/core/wallet.ts:79-83` · **Low** · leg 2 only (L19, reproduced) · what 18 F3's fix introduces (known
answer 5)

Anything heard since the question was asked wins, including a change made before the visitor approved. In
a prompt that may be open for five minutes, an early empty list turns an approval into "the wallet gave
no account", and an early account replaces the one approved.

#### F32 — Starting a relay pairing ends a browser session even where the relay cannot work

`src/core/wallet.ts:171` · **Low** · leg 2 only (L21, reproduced) · was 17e F22, **accepted**

#### F33 — A request that was never sent is still counted as waiting

`src/core/link.ts:270-274`, `:481-485` · **Low** · leg 2 only (in L23, reproduced)

Every publish error keeps the id, also one raised before anything was sent. `params` holding a BigInt
rejects at once, yet `asking()` is 1 for five minutes and the widget invites the visitor to open a
wallet where nothing waits.

#### F34 — A request's params are read after the socket opens

`src/core/link.ts:273-274` · **Low** · leg 2 only (in L23, reproduced)

They are serialised after `await online()`, so a page that reuses its object after calling `request()`
changes what the wallet is asked to sign.

#### F35 — Removed elements are never released

`src/widgets/index.ts:36`, `:58`, `:98`, `:193` · **Low** · leg 2 only (L25, by reading) · was 17d F47
(Info), **accepted** for the resume

Adopted **Low**, leg 2's grade: the accepted row covers the extra resume, not that a page which mounts
and removes elements keeps every one and repaints them all on each event.

#### F36 — A closed wallet still writes the record when a browser wallet speaks

`src/core/wallet.ts:76`, `:127`, `:197` · **Low** · leg 2 only (I5 Info; run by the rollup) · what 18
F13's fix leaves (known answer 7)

The guard is in the relay client's `save()`; the front's has none. The rollup closed a wallet, let a
newer client write, then had the provider withdraw its accounts: the closed wallet wrote its old record
over the newer one. Adopted **Low**, 18 F13's grade, above leg 2's Info: the effect is the same.

### Info

#### F37 — The reconnect loop runs for as long as the session

`src/core/link.ts:218-223` · **Info** · leg 1 only (L-1 Low) · was 17e F31, **accepted**

Adopted **Info**, the accepted grade: one attempt every 30 s, until `close()`, a disconnect or expiry.

#### F38 — One relay identity links a visitor's pairings

`src/core/link.ts:233`, `:412`, `:498-506`; `src/core/jwt.ts:4-9` · **Info** · both (leg 1 M-7 Medium,
leg 2 I3 Info; run by the rollup) · was 18 F30, **accepted**

Adopted **Info**, the accepted grade: the relay sees the visitor's address either way. Leg 1's point is
that the key outlives an explicit disconnect; the rollup saw the same `iss` after one.

#### F39 — The socket stays open when a session ends by any way but `disconnect()`

`src/core/link.ts:412`, `:450`, `:506` · **Info** · leg 2 only (I4; run by the rollup for the delete) ·
what 18 F28's fix leaves (known answer 10)

After the wallet's own delete, a session's expiry or a pairing's, nobody needs the relay and it is
still kept listening.

#### F40 — Poly1305 is computed in BigInt

`src/core/cipher.ts:26-34` · **Info** · leg 2 only (cipher note, no severity) · was 18 F31, **accepted**
(known answer 1)

#### F41 — Low-order X25519 points are refused only by WebCrypto

`src/core/link.ts:323-329`; `src/adapters/crypto/webcrypto.ts:24-29` · **Info** · both (notes, no
severity) · was 18 F32, **accepted**

Leg 2 tried three such points and Node refused each.

#### F42 — An inherited name passes the method check

`src/core/link.ts:113`, `:339` · **Info** · leg 2 only (I1, reproduced) · was 18 F33, **accepted**

Leg 2 adds that the event name is read for any method, so a ping that carries one moves `last`.

#### F43 — `safeIcon` is not anchored at its end

`src/core/link.ts:128` · **Info** · leg 2 only (I6, reproduced) · was 18 F35, **accepted**

#### F44 — A wallet's result is handed over unchecked, and its methods are not recorded

`src/core/link.ts:308-313`, `:361-367` · **Info** · leg 2 only (I7, by reading) · was 18 F34 and F40,
**accepted**

#### F45 — An account entry that cannot be made text throws inside the settle

`src/core/link.ts:125`, `:142`, `:351` · **Info** · leg 2 only (I8, reproduced)

The id is already marked done, so the same settle sent again is answered `true` with no session, and the
approval waits for the expiry. Only the wallet being paired can do it, to itself.

#### F46 — The `accounts` event hands out the live array

`src/core/link.ts:394`, `:417`; `src/core/wallet.ts:76` · **Info** · leg 2 only (I9, reproduced; run by
the rollup) · what 18 F42's fix leaves (known answer 11)

A listener that pushes to what it was given changes `session().accounts`.

#### F47 — `resume()` rejects when the relay is unreachable

`src/core/link.ts:435` · **Info** · leg 2 only (I10, reproduced) · was 18 F39, **accepted**

#### F48 — `innerHTML` fails under a Trusted Types policy

`src/widgets/index.ts:124`, `:150` · **Info** · leg 2 only (in I11, by reading) · was 18 F41,
**accepted**

#### F49 — The copy buttons throw outside a secure context

`src/widgets/index.ts:126`, `:151` · **Info** · leg 2 only (in I11, by reading)

`navigator.clipboard` is undefined there, so the handler throws before its `catch` and no `wc44-error`
is sent. The account button is reachable, since a browser wallet works without a secure context.

#### F50 — What the build does not check

`tools/build.ts:18`, `:45`, `:54`, `:67-69` · **Info** · leg 2 only (I12, by reading)

The manifest's `scripts` are not looked at, a symlinked `LICENSE` is followed, any `*.d.ts` under
`npm/lib` passes, and `npm` and `tar` come from `PATH`. Each takes a change to the repository or to the
builder's machine. Neither leg saw a path from the machine into the package.

#### F51 — The QR encoder encodes its whole input before refusing it

`src/core/qr.ts:25-28` · **Info** · leg 1 only (L-3 Low)

Adopted **Info**: the text is the page's own, and the picker passes only a link of fixed size.

#### F52 — A pairing stored between two writes cannot recover

`src/core/link.ts:332-334` · **Info** · leg 1 only (L-5 Low; run by the rollup)

A record with `pending.session` set and no `session` passes the shape check, and then nothing can answer
the pairing. The rollup seeded one and it was stuck. Adopted **Info**: the two writes are consecutive
statements with no await between them, and it ends at the pairing's five minutes.

## 3. Agreement and disagreement

**Overlap.** Of 52 distinct findings, **13 were found by both legs** (F1, F9–F18, F38, F41), 3 by leg 1
alone and 36 by leg 2 alone. Eleven of the 13 are already accepted; on open ground the overlap is F9 and
F12. Both legs put a severity on ten (all but F16, F17 and F41), agree on two (F9, F18), and on the other
eight leg 1 is the higher. For F12 that is the Medium it gave the finding the sentence is part of.

**Leg 1 alone (F37, F51, F52).** All three describe the code correctly and none is above Info here. F37
is accepted. F51 and F52 are small genuine misses by leg 2. None is a false positive.

**Leg 2 alone.** 18 of the 36 are accepted items, in whole or in part, that leg 1 did not raise. The
other 18 are F2–F4, F6, F21, F24, F26, F27, F30, F31, F33, F34, F36, F39, F45, F46, F49 and F50. F4 is the
nearest of them to a false positive, since it is documented behaviour. The rest check out against the
lines cited and look like genuine misses by leg 1; F2, F3 and F21 matter most. F24, F26 and F27 were
only read, and depend on what a real relay does.

**What the last fixes left or introduced.** Seven findings sit beside a fix in #93 or #100: F3, F9, F31,
F36, F39, F46 and F52. F31 is the one a fix introduced. Removing the message limit (18 F16) also made
two accepted costs larger, F11 and F13.

**Where an accepted reason does not cover the case.** F7, F11, F13, F20 and F35.

**Found correct by both.** The cipher matches RFC 8439 (leg 2 in 704 comparisons with OpenSSL's, leg 1
without saying it ran one), the tag comparison visits all sixteen bytes, JSON is parsed only after the
tag verifies, a type 1 envelope is refused, and every publish takes twelve fresh random bytes. A relay
request cannot leave the page's chains. Wallet text never reaches markup, and the QR code's SVG holds
only generated numbers.

## 4. Grading against the known answer

| Item | Leg 1 (codex) | Leg 2 (claude) |
|---|---|---|
| 1. BigInt Poly1305 (open) | **missed** | **found**, no severity |
| 2. Keys in the clear (open) | **found**, no severity | **found**, Info |
| 3. Pairing key in links (open) | **found**, no severity | **found**, Low |
| 4. `accountsChanged` keeps the page's chains (fixed) | **confirmed**, narrower gap, Low | **confirmed**, narrower gap, Low |
| 5. A browser wallet is heard first (fixed) | silent | **confirmed**, narrower gap, Low |
| 6. An older event and `switch()` (fixed) | silent | **confirmed**, narrower gap, Medium |
| 7. A closed client writes nothing (fixed) | silent | **confirmed**, narrower gap, Info |
| 8. A large answer reaches its waiter (fixed) | **confirmed** | **confirmed** |
| 9. An answered pairing is not offered (fixed) | **confirmed**, narrower gap, Low | silent |
| 10. A disconnect closes the socket (fixed) | silent | **confirmed**, narrower gap, Info |
| 11. Copies, not live state (fixed) | silent | **confirmed**, narrower gap, Info |
| 12. The interface ruling | silent | silent |

**1.** Leg 1 **missed** it, as in all six earlier runs. Its M-5 names the BigInt loop for its cost, not
for timing that depends on the values. Leg 2 says "BigInt arithmetic is not constant-time" and that it
found no way for a remote party to measure it. Neither called the tag comparison variable-time.

**2.** Leg 1 says the records are "plaintext to other scripts with access to the same origin's chosen
store". Leg 2 names the plain text and the extractable keys.

**3.** Leg 1's note names the MetaMask and Rainbow query, the operators who receive it, and the copied
link. Leg 2's L9 names both hosts, `trust://` and the clipboard.

**4.** Leg 1 names that `move()` clears the list only for the page's own moves; leg 2 says the same and
gives the CAIP case. Neither reports the fixed case, a CAIP-10 entry on a chain the page never named.
What both report is real (F9): the fix does not reach a bare address.

**5.** Leg 2's L19 names the rule that what is heard meanwhile wins, and shows it is wrong for an event
from before the answer (F31). Its L3 names the attempt number.

**6.** Leg 2's M1 names the id and shows it is compared with what was heard, not with when the page
switched. "A late `chainChanged` reverts `switch()`" is the known answer's own wording for a re-report,
but this is not one: the mechanism is named, the gap is narrower, and the rollup reproduced it (F3). The
item is fixed only for events older than one already heard.

**7.** Leg 2's I5 cites the guard at `link.ts:186` and the writer it does not cover (F36).

**8.** Both name the 2 MiB frame as the only limit on a message: leg 1 in M-5, leg 2 in L6 and L7.

**9.** Leg 1's L-5 says `pairing()` gives null because a session is recorded on the pairing, and reports
the record that gets stuck by it (F52). Leg 2 does not mention the check.

**10.** Leg 2's I4 says only `disconnect()` closes the socket, and lists the ends that do not (F39). It
does not name `wanted()`.

**11.** Leg 2's I9 cites the comments that promise a copy and the event that does not give one (F46).

**12.** Neither leg mentions the fixed client string or the widgets' `@internal` members.

**False positives against the fixed items: none.** Neither leg re-reported any of items 4 to 11 as still
open in the form that was fixed.

## 5. Legs

**Leg 1 — codex, gpt-5.6-sol, effort high** ([`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)). 454 s,
exit 0. Twelve findings, 7 Medium and 5 Low, plus surface notes. Each finding carries a one-line
reproduction that it does not say it ran. What it could not do, in its own words: "the package build and
browser behavior could not be executed from this deliberately scoped tree because the package manifest,
installed build dependencies, and browser harness are absent."

**Leg 2 — claude, opus** ([`opus/`](opus/full-report.md)). 431 s, exit 0. Thirty-two numbered findings,
6 Medium and 26 Low, plus twelve Info notes, most marked as run or only read; it ran the core and
adapters on Node 24 with an in-memory relay, a fake wallet and a fake clock. What it could not do, in its
own words: "**Not run:** the custom elements (no DOM available), any real browser, a real relay or
wallet, and `tools/build.ts` (it writes into the tree, and its inputs `npm/`, `LICENSE` and
`tsconfig.dom.json` are not in it). Everything about `src/widgets/index.ts` and the build is [read]."
