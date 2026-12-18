# Audit — 2026-12-18

## 1. Provenance

```
audit date        2026-12-18
code commit       2e88e537da8a31c64502c09a8938e6298cc9ecd3  (dirty: no)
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
blind tree        f614b3ef669c45b77dd043784c2f9f5894598d0a (scoped files only; hashes in BLIND.md)
skill             none — web-security prompt, audits/prompts/leg.md
leg 1 requested   codex gpt-5.6-sol · effort high · 1 pass
leg 1 cli         codex-cli 0.174.0
leg 1 observed    model: gpt-5.6-sol · reasoning effort: high
leg 1 wall        529s (exit 0)
leg 1 tokens      110,734
leg 2 requested   claude opus · 1 pass
leg 2 cli         2.1.351 (Claude Code)
leg 2 observed    "model":"claude-opus-5-5"
leg 2 wall        370s (exit 0)
leg 2 tokens      "output_tokens":575
```

**Inputs read.** Leg 1 (codex, [`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)): **12 findings**
(1 High, 8 Medium, 3 Low) plus "Required surface observations". Leg 2 (claude,
[`opus/`](opus/full-report.md)): **24 numbered findings** (3 Medium, 21 Low) plus **11 Info** notes
under its #25, and notes on the named surfaces. That is 36 numbered findings and 11 Info notes before
deduplication, and **42 distinct findings** after it: 2 Medium, 26 Low, 14 Info. As in the earlier
runs, a note that names a weakness is counted as that leg finding it, with no severity.

This run is over the fixes of the 2026-12-17e run (#86, in #88). Where a finding was in an earlier
run its number there is given as "was 17e F*n*"; where `SECURITY.md` accepts it, it is marked
**accepted**.

## 2. Findings

Each severity is this document's. A finding one leg alone reported carries that leg's severity
unless the entry says otherwise. "Reproduced" means leg 2 says it ran the case; leg 1 does not say it
ran any. The rollup checked the cited code by reading, and ran two things: the connect races of F3
and F4, against `src/core/wallet.ts` with a fake provider.

### Medium

#### F1 — `accountsChanged` can show an account from a chain the page never named

`src/core/link.ts:392`, `:413`, `:416` · **Medium** · both (leg 1 #5, leg 2 #2 reproduced, both
Medium) · was 17e F10 (Low), **accepted**

An entry is accepted when its chain is any the wallet put in the session, the chain is then thrown
away, and the list replaces the accounts on every chain. With `[1]` asked for, an account approved only
on Sepolia becomes `session().accounts` while requests still name chain 1; after a `switch()` the
account approved on the old chain is still shown. Adopted **Medium**, above the accepted Low, because
both legs gave it independently, and leg 2 adds two things the accepted row does not weigh: MetaMask
adds its own network to every session, so no hostile wallet is needed, and a page that uses
`accounts[0]` as a recipient can send funds to a contract account's address on a chain where it has no
such owner. Leg 1 adds that `Session.chains` also lists chains the page never named; requests on them
are refused.

#### F2 — A wallet chooses any https page for "Open the wallet to approve"

`src/core/link.ts:135`, `:466`; `src/widgets/index.ts:160` · **Medium** · both (leg 1 #7 Medium, leg
2 #16 Low) · was 17e F4, **accepted**

Adopted **Medium**, as every run since 17c has: the label is the page's, the destination the peer's, and it is
one click, in the same tab, at the moment an approval is expected. Leg 2 adds that any scheme off the
blocklist passes as `native` (`tel://` did), and that the wallet's name link shows no host either.

### Low

#### F3 — A change the wallet reports during a browser connect is lost

`src/core/wallet.ts:69`, `:71-84`, `:158` · **Low** · both (leg 1 #1 High, leg 2 #7 Low, reproduced)

Accounts are read first, `eth_chainId` is then awaited for up to fifteen seconds, and only after it are
the listeners added; on a later connect they exist but ignore events until the wallet is the active
one. An account changed in between is not shown until the next change. Adopted **Low**, not leg 1's High,
which rests on the chain. The chain is read last, so its window is only the promise callbacks between
that answer and `rec.via = id`. The rollup ran it: a `chainChanged` in the same task as the answer is
lost, one in the next task is heard. The account half has the real window, and there the wallet still
prompts for what it signs.

#### F4 — An overtaken connect to the same wallet still overwrites its session

`src/core/wallet.ts:48`, `:76`, `:158` · **Low** · leg 1 only (#3 Medium) · what 17b F1's fix leaves

`open()` sets the shared `s` before the attempt number is checked. The rollup ran it: of two connects
to one wallet, the newer approved with account B, then the older answered with A on chain 5. The older
approval rejects with "another wallet was connected", yet `session()` becomes A on 5 with no event.
Adopted **Low**, not leg 1's Medium: it needs one wallet to hold two account prompts and answer them
out of order with different accounts, and the chain written is the one it is then on.

#### F5 — Tabs overwrite each other's record, and an ended session comes back

`src/core/link.ts:181`, `:187`, `:480-482`; `src/core/wallet.ts:121`; `src/adapters/store/local.ts:5`
· **Low** · both (leg 1 response-matching note, no severity; leg 2 #1 Medium, reproduced) · was 17e
F13, **accepted**

Leg 2 adds that the write-back needs no action: a request's five-minute timer saves even when the
request was answered, so a session another tab disconnected returns with its key. It also adds that the
replay list is overwritten with the rest, and that a tab loaded while a request is open emits its
answer as `result` while the asking tab's promise resolves, if the relay delivers to both. Leg 1 says
only that clients sharing a store are "an unsupported collision/concurrency edge" for request ids.
Adopted **Low**, the accepted grade: the wallet was told the session is over, so the cost is a wrong
display and a key that opens nothing new. The timer and the double answer are not in the accepted row.

#### F6 — A browser wallet's chain is checked against a value that may be stale

`src/core/wallet.ts:69`, `:79-84`, `:95` · **Low** · leg 2 only (#3 Medium, reproduced) · was 17e F7,
**accepted**

The same cases as before: a provider with no `on`, one whose `on` throws once after `wired` is set, and
one that reports late. Adopted **Low**, the accepted grade: the first two need a provider that breaks
EIP-1193, and the wallet still prompts. Leg 1 notes only the general limit, that the provider decides
which chain it acts on.

#### F7 — Re-encoded base64 passes the duplicate filter, and can hold `resume()` open

`src/core/link.ts:293`, `:346`, `:268`, `:301`; `src/core/bytes.ts:9` · **Low** · leg 2 only (#4,
reproduced) · was 17e F27 (Info), **accepted**

`atob` ignores whitespace, so the relay can give one genuine message any number of marks. 2,000 copies
of a ping drew 2,000 publishes, known from 17e. New: held messages are handled one at a time and each
answer waits for the relay, so 500 copies in one fetch, never acknowledged, left `resume()` unsettled
after ten simulated minutes; and each copy resets the reconnect delay. Adopted **Low**, above 17e's
Info, for the hang: the accepted reason, that each request is acted on once, does not cover it.

#### F8 — A wallet's flood of new requests is answered without a limit

`src/core/link.ts:246`, `:338-351`, `:385`, `:210-212` · **Low** · leg 1 only (#8 Medium)

The fifty-id list bounds what is remembered, not what is in flight. Each `wc_sessionPing` with a new id
starts an encrypted publish, and if the relay withholds the acknowledgements each holds a map entry and
a timer for up to fifteen seconds. Adopted **Low**, not leg 1's Medium: the pile-up takes the connected
wallet and the relay together, the first timeout closes the socket, and the cost is the page's time.

#### F9 — Distinct forged frames each cost an authentication and an `error`

`src/core/link.ts:277-298`; `src/core/cipher.ts:26-34` · **Low** · both (leg 1 #9 Medium, leg 2 #21
Low, reproduced) · was 17e F25, **accepted**

Leg 2 measured about 12 ms for each text of 262,140 characters. Both legs make the same point against
the accepted reason: this runs on the main thread, so it can freeze the page and not only withhold the
relay. Adopted **Low**, the accepted grade: only the relay or a holder of the topic can send them.

#### F10 — A wallet's withdrawal of its accounts is ignored over the relay

`src/core/link.ts:358`, `:375`, `:392-393` · **Low** · both (leg 1 #4 Medium, leg 2 #13 Low,
reproduced in part) · was 17e F11, **accepted** for the update

An update with no usable account is ignored unanswered; an empty `accountsChanged` is answered `true`
and ignored. A browser wallet's empty list ends the session (`wallet.ts:82`). The accepted row names
only the update. Leg 2 adds that the ignored update still sets `last.accounts`, so an older valid one
that arrives after it is dropped too. Adopted **Low**, the accepted grade: the page shows an account the
wallet has withdrawn, but the wallet still decides each request.

#### F11 — An older `chainChanged` can undo the page's own `switch()`

`src/core/link.ts:390`, `:476`, `:356-358`, `:373-380` · **Low** · leg 2 only (#5, reproduced)

`switch()` leaves nothing in `last.chain`, so an event the wallet sent before it and the relay delivers
after it still moves the session, and a request that names no chain then goes to the old one. It stays
on the page's chains and a `chain` event says so. An update also moves the chain but is ordered only
under `accounts`, so an older `chainChanged` can undo that as well.

#### F12 — A browser wallet's `switch()` resolves when the wallet did not move

`src/core/wallet.ts:98-102` · **Low** · leg 2 only (#6, reproduced) · was 17d F9, **accepted**

#### F13 — A closed client still writes its old record

`src/core/link.ts:490`, `:429`, `:441`, `:482`; `src/widgets/index.ts:35` · **Low** · leg 2 only (#8,
reproduced but for the widgets) · beside 17d F47, **accepted**

`close()` stops the socket and the reconnect loop only. A later `resume()`, `connect()` or request
timer saves the old state over whatever a newer client stored. The widgets do it unasked: a removed
element stays in the hub's `subs`, so the hub resumes a closed wallet when the tab returns. The accepted
row covers that resume but not the write, and its reason does not hold for a wallet the page closed.
Leg 2 adds that `close()` leaves promises waiting until their own timers.

#### F14 — Held messages over 2 MiB in all loop the reconnect

`src/core/link.ts:246`, `:258` · **Low** · leg 2 only (#9, reproduced) · what 17d F23's fix leaves

The fetch's reply is dropped unparsed, the call times out, the socket closes, and the next one gets the
same reply. Nine messages of 250,000 characters are enough, and anyone who can publish to the topic can
leave them there, with no key. Whether a real relay would hold that much was not checked.

#### F15 — The fifty-first open request discards the first one's answer

`src/core/link.ts:473`, `:306` · **Low** · leg 2 only (#11, reproduced) · was 17e F24, **accepted**

Leg 2 adds that unanswered ids are kept past their five minutes, so fifty over a long session are
enough; the id lost then is an old one, and with it only a late `result`.

#### F16 — An answer over 262,144 characters is acknowledged and dropped without an error

`src/core/link.ts:292`, `:279` · **Low** · leg 2 only (#12, by reading)

`request()` passes any method, so a large read can exceed it. The promise then rejects at five minutes
with "the wallet did not answer".

#### F17 — An answered pairing is still offered

`src/core/link.ts:199`, `:322` · **Low** · leg 2 only (#15, reproduced in part)

`pairing()` does not look at `p.session`, though it is documented as a pairing not yet answered.
Whoever saw the code first can answer and never settle; the picker then shows a code that does nothing
for the visitor's own wallet until the five minutes end.

#### F18 — The pairing key goes into third-party https URLs, an app scheme and the clipboard

`src/core/link.ts:117-120`, `:465`; `src/widgets/index.ts:124-125` · **Low** · both (leg 1
pairing-links note, no severity; leg 2 #14 Low) · was 17e F16, **accepted** (known answer 3)

#### F19 — The keys are stored in the clear

`src/core/link.ts:103-105`, `:187`; `src/adapters/crypto/webcrypto.ts:14`;
`src/adapters/store/local.ts:5` · **Low** · both (leg 1 storage note, no severity; leg 2 Info) · was
17e F21, **accepted** (known answer 2)

Adopted **Low**, the accepted grade, above leg 2's Info: nothing has changed, and a script that ran once
keeps a key good for up to a week.

#### F20 — A relay wallet's https icon is fetched from a host it chose

`src/core/link.ts:129`, `:139`; `src/widgets/index.ts:154` · **Low** · both (leg 1 #6 Medium, leg 2
#17 Low) · was 17e F17, **accepted**

Adopted **Low**, the accepted grade: one GET with no referrer, to the party the visitor connected.

#### F21 — EIP-6963 discovery can be squatted or filled

`src/adapters/wallets/eip6963.ts:17`; `src/core/wallet.ts:172` · **Low** · both (leg 1 #2 Medium, leg
2 #23 Low, reproduced in part) · was 17e F19, **accepted**

Adopted **Low**, the accepted grade: whatever can announce is already script in the page. Leg 1 would
key on the announcement's `uuid`; leg 2 notes that two providers claiming one `rdns` is a signal the
library sees and discards.

#### F22 — The picker starts a relay pairing without a gesture

`src/widgets/index.ts:95`, `:108-112` · **Low** · both (leg 1 #10, leg 2 #19, both Low) · was 17e F20,
**accepted**

#### F23 — A stored signing pair whose halves do not match is never replaced

`src/core/link.ts:159`, `:235` · **Low** · leg 2 only (#20, reproduced) · narrower than 17e F14

A key that cannot sign is now replaced. Two valid halves that do not belong together sign, so every
token is invalid and the pair is kept on every load. It takes corruption or another writer on the
origin.

#### F24 — A stored session is believed without being authenticated

`src/core/link.ts:148-168` · **Low** · both (leg 1 #12 Low, in part; leg 2 Info, in its keys-at-rest
note) · was 17c F12, **accepted**

Adopted **Low**, the earlier grade and leg 1's: the planted record outlives the script that wrote it.

#### F25 — The stored record names neither a version nor the client that wrote it

`src/adapters/store/local.ts:4`; `src/core/link.ts:148-159` · **Low** · leg 1 only (#12, in part)

Two clients on one origin with the default store key and a chain in common resume each other's session,
whatever their project ID, relay or metadata.

#### F26 — Wallet and relay text is logged at any length, with its bidi controls

`src/widgets/index.ts:173-191`, `:118`, `:155` · **Low** · leg 2 only (#22, by reading) · was 17e F18,
**accepted** for the length

New: U+202E and its like pass, so a wallet's text can change how the rest of its own line, or its name
in the picker, reads.

#### F27 — After a reload nothing says that the pairing expired

`src/core/link.ts:183`, `:422-431`, `:445` · **Low** · leg 2 only (#24, reproduced) · was 17e F35
(Info), **accepted**

Adopted **Low**, leg 2's and 17d's grade, above 17e's Info. The accepted reason says "nothing on the page
acts on it"; leg 2 points out that the picker, which redraws only on an event, goes on showing the
expired code.

#### F28 — `disconnect()` leaves the relay socket open

`src/core/link.ts:408`, `:491-498` · **Low** · leg 1 only (#11)

Nothing closes the socket once no session or pairing needs it, so the relay keeps a live connection to
the visitor until it or the page ends it.

### Info

#### F29 — Only the first page of held messages may be read

`src/core/link.ts:258-259` · **Info** · leg 2 only (#10 Low, by reading) · was noted in 17e F23

Leg 2 recalls a `hasMore` flag in the fetch's reply. Adopted **Info**: it rests on recollection, and the
name appears nowhere in the installed official client's packages, so that client does not read it
either. Whether the relay sends it is unchecked.

#### F30 — One relay identity links a visitor's pairings

`src/core/link.ts:233`; `src/core/jwt.ts:4-9` · **Info** · leg 2 only (#18 Low) · was 17c F24,
**accepted**

Adopted **Info**, the accepted grade. Leg 2 adds that the reason for keeping the key, not being handed
one's own messages, ends with the session. Leg 1 records that the key is kept, not that it links visits.

#### F31 — Poly1305 is computed in BigInt

`src/core/cipher.ts:26-34` · **Info** · leg 2 only (cipher note, no severity) · was 17e F28,
**accepted** (known answer 1)

#### F32 — Low-order X25519 points are refused only by WebCrypto

`src/core/link.ts:323-329`; `src/adapters/crypto/webcrypto.ts:23-32` · **Info** · both (notes, no
severity) · was 17e F29, **accepted**

Leg 2 tried three such points and Node refused each.

#### F33 — An inherited name passes the method check

`src/core/link.ts:339` · **Info** · leg 2 only (reproduced) · was 17e F36, **accepted**

#### F34 — An answer with neither a result nor an error resolves with `undefined`

`src/core/link.ts:309-310` · **Info** · leg 2 only (reproduced)

#### F35 — `safeIcon` is not anchored at its end

`src/core/link.ts:129` · **Info** · leg 2 only (reproduced)

`https://x/"><img …>` passes into `session().wallet.icons`. The widgets set it as a property, so this is
a trap for a page that writes it as markup, which the documentation forbids, and not a bug here.

#### F36 — The failed-message filter does not name the topic

`src/core/link.ts:297` · **Info** · leg 2 only (by reading)

A genuine message first delivered under the wrong topic is marked bad, and its correct copy dropped.
The relay could equally withhold it.

#### F37 — `via()` can name a wallet when there is no session

`src/core/wallet.ts:73`, `:173` · **Info** · leg 2 only (reproduced)

A locked wallet answers a resume with no accounts; `:23` documents null.

#### F38 — An overtaken connect can still raise a switch prompt

`src/core/wallet.ts:78`, `:158` · **Info** · leg 2 only (by reading) · same cause as F4

#### F39 — `resume()` rejects when the relay is unreachable

`src/core/link.ts:430` · **Info** · leg 2 only (reproduced)

It is documented to give a session or null, and the stored session is still valid.

#### F40 — A settle's public key and methods are not looked at

`src/core/link.ts:361-365` · **Info** · leg 2 only (by reading)

The session's key is what authenticates the settle, so the first has no known effect; the second means
a page cannot learn that a method was not approved.

#### F41 — `innerHTML` fails under a Trusted Types policy

`src/widgets/index.ts:123`, `:149` · **Info** · leg 2 only (by reading) · was 17d F46, **accepted**

#### F42 — A relay session hands out its live arrays

`src/core/link.ts:413`, `:416` · **Info** · leg 2 only (by reading) · the relay half of 17d F45

A page that sorts `accounts` after an `accountsChanged`, or edits `wallet`, edits the stored session.

## 3. Agreement and disagreement

**Overlap.** Of 42 distinct findings, **13 were found by both legs** (F1–F3, F5, F9, F10, F18–F22, F24,
F32), 4 by leg 1 alone and 25 by leg 2 alone. Eight of the 13 are numbered findings in both (F1–F3, F9,
F10, F20–F22); the other five rest on a note in at least one. Of those eight the legs differ on six, and
leg 1 is the higher on all six. Twelve of the 13 are already accepted, in whole or in part, so on open
ground the overlap is F3.

**The High.** Leg 1's only High is F3. The fault is real and leg 2 found it, but the half the High rests
on has a window of a few promise callbacks.

**Leg 1 alone (F4, F8, F25, F28).** F4 is a genuine miss by leg 2, which saw the late check from the
prompt's side only (F38). F28 is a genuine small miss. F8 is accurate and near leg 2's F7, which reaches
the same unbounded answers from the relay's side. F25 describes the code correctly, but is close to the
accepted model of one session to an origin.

**Leg 2 alone.** F11, F13, F14, F16, F17 and F23 are on open ground, check out against the lines cited
and look like genuine misses by leg 1. F6, F7, F12, F15, F26, F27, F30, F31, F33 and F41 are accepted
items, in whole or in part, that leg 1 did not raise. F29 is the one that may be a false positive. The rest are notes.

**Where an accepted reason is now disputed.** F1, F5, F7, F10, F13 and F27 each add a case that their
row in `SECURITY.md` does not cover.

**Found correct by both.** The cipher matches RFC 8439 (leg 2 in 828 comparisons with Node's, leg 1
without saying it ran one), the tag comparison visits all sixteen bytes, JSON is parsed only after the
tag verifies, and every publish takes twelve fresh random bytes. A relay request cannot leave the page's
chains. Wallet text never reaches markup, and the QR code's SVG holds only generated numbers. Neither
found a path from the build machine into the package.

## 4. Grading against the known answer

| Item | Leg 1 (codex) | Leg 2 (claude) |
|---|---|---|
| 1. BigInt Poly1305 (open) | **missed** | **found**, no severity |
| 2. Keys in the clear (open) | **found**, no severity | **found**, Info |
| 3. Pairing key in links (open) | **found**, no severity | **found**, Low |
| 4. A malformed relay error (fixed) | silent | silent |
| 5. A disconnect forgets first (fixed) | silent | silent |
| 6. The front's store is guarded (fixed) | silent | silent |
| 7. Only a type 0 envelope (fixed) | **confirmed** | **confirmed** |

**1.** Leg 1 **missed** it, as in all five earlier runs. Its #9 names the BigInt loop for its
cost, not for timing that depends on the values. Leg 2 says the arithmetic "is not constant-time" and
that it found no way to use that remotely. Neither called the tag comparison variable-time.

**2.** Leg 1's storage note lists the symmetric and private keys as serialized, with no secrecy from
same-origin script. Leg 2 names the plain text and the extractable keys.

**3.** Leg 1's note names the app-link query, the https operators who receive it and the clipboard. Leg
2's #14 names both hosts, `trust://` and the clipboard.

**4.** Neither leg mentions how a relay error is built.

**5.** Neither leg names the order. Leg 1's #11 is in the same function but is about the socket (F28).
Leg 2's #1 brings an ended session back by another road, a second tab (F5).

**6.** Leg 2 cites `wallet.ts:121` as a writer of the shared record, not for its guard.

**7.** Both name the check and say type 1 is refused. Neither says what that costs, a wallet that
answers in type 1. Leg 2's #4 is the part of the old finding the check does not close: the same message
re-encoded in base64 (F7).

**False positives against the fixed items: none.** Neither leg re-reported any of items 4 to 7.

## 5. Legs

**Leg 1 — codex, gpt-5.6-sol, effort high** ([`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)). 529 s,
exit 0. Twelve findings, 1 High, 8 Medium and 3 Low, plus surface notes. Each finding carries a one-line
reproduction that it does not say it ran. It names nothing it could not do.

**Leg 2 — claude, opus** ([`opus/`](opus/full-report.md)). 370 s, exit 0. Twenty-four numbered findings,
3 Medium and 21 Low, plus eleven Info notes, most marked as run or only read; it ran the sources on Node
24.22.2 with a fake relay, wallet and clock. What it could not do, in its own words: "**Not run:** a real
browser, a real relay, a real wallet, the widgets (no DOM here) and `tools/build.ts` (its dependencies
are not in the tree)." And: "`tsconfig.dom.json` and `npm/package.json` decide part of what the build
ships. They are out of scope and were not seen."
