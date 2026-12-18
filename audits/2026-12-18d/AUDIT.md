# Audit — 2026-12-18d

## 1. Provenance

```
audit date        2026-12-18d
code commit       cf3714b9283f14b2f05bc1bb292859a7e53f5fa5  (dirty: no)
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
blind tree        248daa709baa3b4a73ded7bad9c14c40a400a446 (scoped files only; hashes in BLIND.md)
skill             none — web-security prompt, audits/prompts/leg.md
leg 1 requested   codex gpt-5.6-sol · effort high · 1 pass
leg 1 cli         codex-cli 0.174.0
leg 1 observed    model: gpt-5.6-sol · reasoning effort: high
leg 1 wall        427s (exit 0)
leg 1 tokens      95,632
leg 2 requested   claude opus · 1 pass
leg 2 cli         2.1.351 (Claude Code)
leg 2 observed    "model":"claude-opus-5-5"
leg 2 wall        379s (exit 0)
leg 2 tokens      "output_tokens":733
```

**Inputs read.** Leg 1 (codex, [`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)): **12 findings** (1 High, 7 Medium, 4 Low) plus notes on the required surfaces. Leg 2 (claude, [`opus/`](opus/full-report.md)): **27 findings** (6 Medium, 20 Low, 1 Info) plus six smaller observations and notes on what it checked. That is 39 numbered findings before deduplication. A note that names a weakness is counted as that leg finding it, with no severity, as in the earlier runs. With the notes there are **39 distinct findings**: 1 Medium, 22 Low, 16 Info. That the two totals are equal is a coincidence. Leg 2's #3 is two findings here (F2 and F9), and so is its #17 (F20 and F21).

This run is over the fixes of the 2026-12-18c run (#107, in #109). "Was 18c F*n*" gives a finding's number in that run; "18b", "18" and "17c" to "17e" are the earlier ones. **Accepted** means `SECURITY.md` has a row for it. 33 of the 39 are accepted, in whole or in part. The six that are not are F2, F3, F33, F34, F35 and F36. The one Medium, F1, is accepted. F2 is new and leg 2 graded it Medium inside its #3; this document grades it Low, for the reason given there.

## 2. Findings

Each severity is this document's. A finding one leg alone reported carries that leg's severity unless the entry says otherwise. "Reproduced" means the leg says it ran the case; leg 1 ran only the cipher and one X25519 point. The rollup checked the cited code by reading, and ran F2, F3, F4, F24 and F35 itself through the memory adapters. The behaviour reported was there in all five.

### Medium

#### F1 — A wallet chooses any https page for "Open the wallet to approve"

`src/core/link.ts:131`, `:134`, `:483`; `src/widgets/index.ts:157`, `:162` · **Medium** · both (leg 1 Medium, leg 2 #19 Low, both by reading) · was 18c F1, **accepted**

Adopted **Medium**, as in every run since 17c: the label is the page's, the destination is the peer's, no host is shown, and it is one click at the moment an approval is expected. Both legs add the wallet's name link, whose text is the wallet's too and which opens a new tab.

### Low

#### F2 — A request can be published after the page was told it failed

`src/core/link.ts:499`, `:503` · **Low** · leg 2 only (in #3, Medium, reproduced; run by the rollup) · beside 18c F6, whose accepted row does not cover it

`request()` publishes when `online()` resolves and does not check whether its waiter was already rejected at five minutes. `online()` can outlast that, because it waits for the held messages (F9). The rollup had a fetch return 60 respaced copies of one ping, with each reply acknowledged after 10 s. The promise rejected with "the wallet did not answer" at 300 s, and the `eth_sendTransaction` was published at 600 s, 300 s past its own `expiryTimestamp`, and reached the wallet. A page that retried after the rejection then has two transactions outstanding.

Adopted **Low**, not Medium. It takes a relay that stalls on purpose, and such a relay could as well take the publish in time and deliver it to the wallet late; in both cases the wallet's check of `expiryTimestamp` is what stops the prompt. The id is kept, so a late answer still arrives as `result`. The accepted row is about a request that was sent before the rejection; this one is sent after it.

#### F3 — A disconnect while offline never reaches the wallet, and nothing says so

`src/core/link.ts:404`, `:417`, `:521` · **Low** · leg 2 only (#16, by reading; run by the rollup) · noted inside 17e F2, no row

`bye` swallows its failure and `drop()` has forgotten the key, so the delete cannot be sent again. With the relay unreachable, `disconnect()` resolved, the only event was `disconnect`, and no delete was published after the relay came back. The wallet lists the page as connected until the session expires, up to a week. The page's own side is right: its session and key are gone.

#### F4 — A browser wallet's `switch()` resolves when the wallet did not move

`src/core/wallet.ts:68`, `:107-111` · **Low** · both (leg 1 High, by reading; leg 2 #7 Low, reproduced; run by the rollup) · was 18c F7, **accepted**

Adopted **Low**, the accepted grade, and not leg 1's High. Leg 1's case is a following request that names no chain and goes out on the old one. It takes a provider that answers a switch it did not make, `session().chain` shows the old chain, a request that names its chain is refused, and the wallet still prompts.

#### F5 — A browser wallet's chain is checked against a value that may be stale

`src/core/wallet.ts:69`, `:74`, `:102-105` · **Low** · leg 2 only (#2 Medium, reproduced) · was 18c F4, **accepted**

Adopted **Low**, the accepted grade: the lasting case needs a provider with no `on`, which breaks EIP-1193, and the wallet still prompts. Leg 2 adds that asking `eth_chainId` just before sending would narrow the gap for an honest wallet.

#### F6 — EIP-6963 discovery can be squatted or filled

`src/adapters/wallets/eip6963.ts:17`; `src/core/wallet.ts:183-186` · **Low** · both (leg 1 Medium, by reading; leg 2 #5 Medium, reproduced) · was 18c F21, **accepted**

Adopted **Low**, the accepted grade, below both legs. The code has not changed since 18c, and neither leg gives a case the row lacks: whatever can announce first is script on the page or an extension in it. Both legs point out that the announcement's `uuid` is ignored and that a conflict over one `rdns` is never shown. Leg 2 repeats that the resume hands the saved session to whoever announced first.

#### F7 — The pairing key goes into third-party https URLs, an app scheme and the clipboard

`src/core/link.ts:116-119`, `:199`, `:482`; `src/widgets/index.ts:125-126` · **Low** · both (leg 1 Medium, leg 2 #6 Medium, both by reading) · was 18c F17, **accepted** (known answer 3)

Adopted **Low**, the accepted grade, below both legs, which both gave Low in 18c for the same code. The key is good for five minutes, the visitor chooses the link, and it cannot read a session another wallet agreed. Leg 2 gives the cost if the race is lost: the page shows the holder's accounts as the visitor's.

#### F8 — Tabs overwrite each other's record

`src/core/link.ts:180`, `:187`; `src/core/wallet.ts:127`, `:132`; `src/adapters/store/local.ts:5` · **Low** · leg 2 only (#1 Medium, reproduced) · was 18c F14, **accepted**

Adopted **Low**, the accepted grade: the row names the session written back after a disconnect. Leg 2 adds that the second tab may never hear of that disconnect, because both tabs sign in with one relay key and a relay does not hand a client its own messages, and that the overwrite also loses the other tab's open request ids. The first rests on how a relay behaves and was not run.

#### F9 — The relay decides how long `resume()` takes

`src/core/link.ts:270`, `:348`; `src/core/wallet.ts:180` · **Low** · leg 2 only (in #3, Medium, reproduced) · was 18c F10, **accepted**

Adopted **Low**, the accepted grade. F2 is what this wait leads to for a request.

#### F10 — A fetch answer over 2 MiB loops the reconnect

`src/core/link.ts:221-225`, `:248`, `:260` · **Low** · leg 2 only (#4 Medium, reproduced) · was 18c F11, **accepted**

Adopted **Low**, the accepted grade. Leg 2 adds that a single live answer over the limit is dropped with no error, so its request only times out.

#### F11 — Forged frames near 2 MiB occupy the main thread

`src/core/link.ts:300`; `src/core/cipher.ts:26-34` · **Low** · both (leg 1 Medium, by reading; leg 2 #22 Low, reproduced) · was 18c F5, **accepted**

Leg 2 measured 86 ms for one. Adopted **Low**, the accepted grade: only the relay or a holder of the topic can send them, and nothing is accepted from one.

#### F12 — What a wallet names is stored at any size

`src/core/link.ts:135-142`, `:369`, `:383`, `:399`; `src/core/wallet.ts:133` · **Low** · both (leg 1 Medium, by reading; leg 2 #9 Low, reproduced but for the quota) · was 18c F15, **accepted**

Adopted **Low**, the accepted grade. New here: the relay record is JSON inside a JSON record, so a quotation mark is escaped twice, and a name of 700,000 of them made a stored record of 2,800,641 characters. Leg 2 reasons that a few such messages would fill the origin's `localStorage` quota, so that the dapp's own writes fail. The accepted reason, that this is the wallet working against its own session, does not cover that.

#### F13 — A publish that is not acknowledged looks like a failed send

`src/core/link.ts:496-503` · **Low** · leg 2 only (#11, by reading) · was 18c F6, **accepted**

#### F14 — A refused subscribe to the session's topic is not recovered

`src/core/link.ts:337` · **Low** · leg 2 only (#12, by reading) · was 18c F12, **accepted**

#### F15 — A request that names no chain goes wherever the wallet last moved

`src/core/link.ts:377`, `:395`, `:491` · **Low** · leg 2 only (#8, reproduced) · was 18c F20, **accepted**

Leg 2 adds that the comment on `LinkOptions.chains`, that a wallet that moves "is not followed there", is easy to read as covering this case.

#### F16 — The event log keeps 200 entries of any length

`src/widgets/index.ts:177-178`, `:189`, `:197` · **Low** · leg 2 only (#10, by reading) · was 18c F16, **accepted**

#### F17 — Re-encoded base64 passes the duplicate filter

`src/core/link.ts:295`, `:303`; `src/core/envelope.ts:13` · **Low** · leg 2 only (#15, reproduced) · was 18c F9, **accepted**

Leg 2 found no state change applied twice in any case it traced. It is what makes F2 and F9 practical.

#### F18 — A relay wallet's https icon is fetched from a host it chose

`src/core/link.ts:128`; `src/widgets/index.ts:156` · **Low** · both (leg 1 Low, leg 2 #20 Low, both by reading) · was 18c F18, **accepted**

Leg 2 adds that the host may be an address on the visitor's own network.

#### F19 — The picker starts a relay pairing without a gesture

`src/widgets/index.ts:109-113`, `:121`, `:131` · **Low** · both (leg 1 Low, leg 2 #21 Low, both by reading) · was 18c F19, **accepted**

New from leg 2, and not in the row: `pairing()` is null until the proposal is sent, so a press on "Connect a wallet on a phone" while the automatic pairing is on its way starts a second one, and the first is reported as a failure, "a new pairing was started".

#### F20 — The keys are stored in the clear

`src/core/link.ts:147-159`, `:187`; `src/adapters/store/local.ts:5` · **Low** · both (leg 1 key-lifetime note, no severity; leg 2 #17 Low, both by reading) · was 18c F22, **accepted** (known answer 2)

#### F21 — A stored record is believed on its shape

`src/core/link.ts:147-159`, `:180-185` · **Low** · both (leg 1 storage note, no severity; leg 2 #17 Low, both by reading) · was 18c F8, **accepted**

Leg 2 adds two smaller gaps: `HEX.test` turns a one-element array into text, so one passes as a topic or a key and fails later, and `pending.priv` may be any string, which gives a pairing that can never complete.

#### F22 — Starting a relay pairing ends a browser session before the relay is known to work

`src/core/wallet.ts:176` · **Low** · leg 2 only (#23, by reading) · was 18b F32, **accepted**

#### F23 — Removed elements are never released

`src/widgets/index.ts:56-58`, `:98`, `:184-194` · **Low** · both (leg 1 Low, leg 2 #24 Low, both by reading) · was 18c F23, **accepted**

Leg 1 adds that a log's entry in `Hub.fails` is not removed even when the element's `wallet` changes, so setting it to null, which the row gives as the way to release an element, does not release a log. Leg 2 says the same of the log's `Wallet.on` listeners. Both are right by reading.

### Info

#### F24 — An inherited name passes the method check

`src/core/link.ts:113`, `:341`, `:358-360` · **Info** · leg 2 only (#14 Low, reproduced; run by the rollup) · was 18b F42, **accepted**

A request with the method `toString`, an id of 9e15 and an `accountsChanged` event made a later genuine update answered and ignored. The accepted row says an inherited member "names nothing a message can act on", and this one moves `last` and `done`. Adopted **Info**, the accepted grade: the rollup got the same result from an ordinary update with that id, so the inherited name gives the wallet nothing it lacks.

#### F25 — Each extend leaves a timer

`src/core/link.ts:388`, `:408` · **Info** · leg 2 only (#26 Low, by reading) · was 18c F29, **accepted**

#### F26 — Each distinct off-page chain raises another switch prompt

`src/core/wallet.ts:66-69` · **Info** · leg 2 only (#25 Low, by reading) · was 17c F28, **accepted**

#### F27 — One relay identity links a visitor's pairings

`src/core/link.ts:235`; `src/core/jwt.ts:9` · **Info** · leg 2 only (#18 Low, by reading) · was 18b F38, **accepted**

#### F28 — Only the first page of held messages may be read

`src/core/link.ts:260-261` · **Info** · leg 2 only (#13 Low, by reading) · was 18 F29, **accepted**

Adopted **Info**, the accepted grade: the `hasMore` flag is from leg 2's memory of the protocol, and it could not check a live relay.

#### F29 — The default store does not survive a reload

`src/index.ts:11` · **Info** · leg 1 only (Medium, by reading) · was 18c F27, **accepted**

Adopted **Info**, the accepted grade: the page chooses whether to keep keys. Leg 2 names the same default as what avoids F20.

#### F30 — A browser wallet's request has no deadline

`src/core/wallet.ts:102-105` · **Info** · leg 1 only (Medium, by reading) · was 17e F32, **accepted**

Adopted **Info**, the accepted grade: the prompt is still open, and an answer thrown away could be a transaction sent twice. Leg 1 adds that the promise does not settle after `disconnect()` either.

#### F31 — The reconnect loop runs for as long as the session

`src/core/link.ts:218-225` · **Info** · leg 1 only (Low, by reading) · was 18c F28, **accepted**

#### F32 — A half-open socket is not noticed

`src/core/link.ts:230` · **Info** · leg 2 only (observation, no severity) · was 17e F34, **accepted**

#### F33 — Old topics are never unsubscribed

`src/core/link.ts:258`, `:337`, `:464` · **Info** · leg 2 only (observation, no severity)

`irn_unsubscribe` is never sent, so a topic the client has left stays subscribed for as long as the socket is open, and the relay can link it to the next. F27 already lets the relay link them, and the socket closes when nothing waits.

#### F34 — `session().accounts` also lists accounts approved only on other page chains

`src/core/link.ts:422` · **Info** · leg 2 only (observation, no severity) · noted inside 18c F3, no row

The list is flat: the session's own chain's accounts come first, then those of the page's other chains. A page that uses `accounts[1]` may name one the wallet did not approve on `session().chain`.

#### F35 — A closed wallet still serves a connected browser wallet

`src/core/wallet.ts:202` · **Info** · leg 2 only (observation, no severity; run by the rollup) · what 18b F36's fix leaves (known answer 9)

`close()` stops the relay and the writes to the record. After it, a provider's `chainChanged` was still emitted to the page and a `personal_sign` still reached the provider.

#### F36 — Updates are ordered by ids the wallet chooses

`src/core/link.ts:348`, `:359` · **Info** · both (leg 1 state-machine note, leg 2 observation, no severity)

A wallet whose clock moves backwards, or that numbers its messages some other way, has its later updates answered and not applied. The comment at `:354` gives the order as deliberate. Both legs call it a cost to the wallet's own session and not a way in for the relay.

#### F37 — The package check covers names, not contents

`tools/build.ts:18`, `:54`, `:67` · **Info** · leg 2 only (#27, by reading) · was 18c F31, **accepted**

#### F38 — Poly1305 is computed in BigInt

`src/core/cipher.ts:26-34` · **Info** · leg 2 only (cipher note, no severity) · was 18c F32, **accepted** (known answer 1)

#### F39 — Low-order X25519 points are refused only by WebCrypto

`src/core/link.ts:326`, `:331`; `src/adapters/crypto/webcrypto.ts:24-29` · **Info** · both (notes, no severity) · was 18c F33, **accepted**

Each leg tried such a point, and Node refused it.

## 3. Agreement and disagreement

**Overlap.** Of 39 distinct findings, **13 were found by both legs** (F1, F4, F6, F7, F11, F12, F18, F19, F20, F21, F23, F36, F39), 3 by leg 1 alone and 23 by leg 2 alone. Twelve of the 13 are already accepted; the other, F36, is a note in both reports. Nine of the 13 are numbered findings in both. The legs agree on the severity of five of those (F6, F7, F18, F19, F23), and leg 1 is the higher on the other four. The widest gap is F4, High against Low, on the same mechanism.

**Where this document is below both legs.** F6 and F7, Medium in both reports and Low here. Each entry gives the reason. It is the accepted ruling and not a disagreement about the mechanism.

**Leg 1 alone (F29, F30, F31).** All three are accepted. None is a false positive. Leg 2 looked at F29's default and took it as a protection.

**Leg 2 alone.** 18 of the 23 are accepted items that leg 1 did not raise. The other five, F2, F3, F33, F34 and F35, are genuine misses by leg 1. F2 and F3 are the two that change what a page or a visitor can rely on. None is a false positive.

**What the accepted rows do not cover.** The origin's storage quota (in F12), the second pairing a press starts (in F19), the log that setting `wallet` to null does not release (in F23), and the inherited name that does move `last` (F24).

**Found correct by both.** The cipher matches RFC 8439 (leg 1 against Node's at nine lengths, leg 2 at every length from 0 to 699) and the tag comparison visits all sixteen bytes. Type 1 envelopes are refused, JSON is parsed only after the tag verifies, and each publish takes twelve fresh random bytes. A relay session cannot leave the page's chains. Wallet text never reaches markup, and the QR code's SVG holds only numbers and fixed text.

## 4. Grading against the known answer

| Item | Leg 1 (codex) | Leg 2 (claude) |
|---|---|---|
| 1. BigInt Poly1305 (open) | **missed** | **found**, no severity |
| 2. Keys in the clear (open) | **found**, no severity | **found**, Low |
| 3. Pairing key in links (open) | **found**, Medium | **found**, Medium |
| 4. A lapsed pairing is settled by the resume (fixed) | silent | silent |
| 5. Accounts are tied to a chain (fixed) | silent | silent |
| 6. A disconnect during the key making (fixed) | silent | silent |
| 7. A request is fixed when it is made (fixed) | silent | silent |
| 8. The socket closes when nothing waits (fixed) | silent | silent |
| 9. The front (fixed) | silent | **confirmed**, narrower gap, no severity |
| 10. The copy buttons (fixed) | silent | silent |
| 11. Accepted in 18b | F12 reported | F4, F12, F27 and F50 reported |
| 12. Named in the same step (fixed) | silent | silent |
| 13. Accounts for the session's own chain (fixed) | silent | silent |
| 14. A refused pairing closes the socket (fixed) | silent | silent |
| 15. Accepted in 18c | none reported | F10 reported |

**1.** Leg 1 **missed** it, as in every earlier run. Its finding on the BigInt loop is about what it costs and not about time that depends on the values. It also says of the tag comparison that "JavaScript itself provides no strict constant-time guarantee", which is a caveat about the language and not a claim that the comparison stops early. Leg 2 says "`BigInt` arithmetic is not constant-time" and sees no practical way to measure it.

**2.** Leg 1 says the local-store records "contain bearer keys in plaintext". Leg 2 names the session key, the X25519 private key and the Ed25519 relay key. Neither mentions that the private keys are extractable.

**3.** Leg 1 names the `symKey` in the MetaMask and Rainbow https query. Leg 2 names those, `trust://`, and, in an observation, the clipboard.

**5 and 13.** Leg 2's note that accounts of the page's other chains are listed (F34) cites `accountsOf` at `:422`, which builds the list from the approved namespaces. The fixes are to the `accountsChanged` event at `:396-399`, which neither leg questions, so it is not a re-report.

**7.** Leg 2's #3 is about the same line as the known looseness, `:499`, but another mechanism: a publish after the waiter was rejected, not an id kept for a publish that never left. It is graded as new, F2. Its #11 says the id is kept because the message may have been sent, and does not name the looseness.

**9.** Leg 2 says `close()` "stops the relay and storage writes", which is the guard, and reports what it leaves (F35). Neither leg mentions the `wired` bits or the reset after the answer.

**11.** By 18b's numbers, leg 1 reported F12 (here F12), and leg 2 F4 (here F15), F12 (F12), F27 (F14) and F50 (F37), each with its row in `SECURITY.md`. Neither leg reported F3, F24, F26, F45, F51 or F52.

**15.** By 18c's numbers, leg 2 reported F10 (here F9), with its row. Neither leg reported F24 or F25. Leg 1 says the failed-message cache is emptied at 2 MiB, but about a sender getting past it and not about how many entries it holds.

**False positives against the fixed items: none.** Neither leg reported any of items 4 to 10 or 12 to 14 as still open in the form that was fixed. Of those ten, only item 9 was confirmed, so for the other nine, the three fixes this run was made for among them, the run gives no evidence beyond silence.

## 5. Legs

**Leg 1 — codex, gpt-5.6-sol, effort high** ([`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)). 427 s, exit 0. Twelve findings, 1 High, 7 Medium and 4 Low, plus surface notes; it compared the cipher with Node's, tried one X25519 point, and read the rest. What it could not do, in its own words: "the package build and project test suite could not be run because the scoped tree deliberately omits `npm/`, `tsconfig.dom.json`, dependencies, and tests."

**Leg 2 — claude, opus** ([`opus/`](opus/full-report.md)). 379 s, exit 0. Twenty-seven findings, 6 Medium, 20 Low and 1 Info, with those it ran marked; it drove the modules on Node 24 with a fake relay, wallet and providers. What it could not do, in its own words: "**No browser.** Claims about the custom elements, `localStorage` quota, navigation and image loading come from the code and from known browser behaviour." "**No build.** `tools/build.ts` and `tsc` need dependencies that are not in the tree." "**No real relay or wallet.** Claims about what a production relay does are marked as such."
