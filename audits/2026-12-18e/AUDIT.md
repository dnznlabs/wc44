# Audit — 2026-12-18e

## 1. Provenance

```
audit date        2026-12-18e
code commit       fe84c45a0d3d25ba992b1aeb086ceaf133233284  (dirty: no)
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
blind tree        c2d81441f1a4177185e929d397d66455529c1d7b (scoped files only; hashes in BLIND.md)
skill             none — web-security prompt, audits/prompts/leg.md
leg 1 requested   codex gpt-5.6-sol · effort high · 1 pass
leg 1 cli         codex-cli 0.174.0
leg 1 observed    model: gpt-5.6-sol · reasoning effort: high
leg 1 wall        476s (exit 0)
leg 1 tokens      96,900
leg 2 requested   claude opus · 1 pass
leg 2 cli         2.1.351 (Claude Code)
leg 2 observed    "model":"claude-opus-5-5"
leg 2 wall        371s (exit 0)
leg 2 tokens      "output_tokens":666
```

**Inputs read.** Leg 1 (codex, [`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)): **7 findings** (5 Medium, 2 Low) plus notes on each surface. Leg 2 (claude, [`opus/`](opus/full-report.md)): **25 findings** (3 Medium, 15 Low, 7 Info) plus notes on what it checked. That is 32 numbered findings before deduplication. A note that names a weakness is counted as that leg finding it, with no severity, as in the earlier runs. With the notes there are **37 distinct findings**: 1 Medium, 20 Low, 16 Info. Some numbered findings are more than one here: leg 1's #2 is F9 and F10 and its #3 is F15 and F28, and leg 2's #8, #10, #12, #15, #17 and #20 are split the same way.

This run is over the fix of the 2026-12-18d run (#111, in #114). "Was 18d F*n*" gives a finding's number in that run; "18c", "18b", "18" and "17c" to "17e" are the earlier ones. **Accepted** means `SECURITY.md` has a row for it. 31 of the 37 are accepted. The six that are not are F2, F22, F23, F24, F25 and F26: one Low and five Info. The one Medium, F1, is accepted, and no new Medium was found.

## 2. Findings

Each severity is this document's. A finding one leg alone reported carries that leg's severity unless the entry says otherwise. "Reproduced" means the leg says it ran the case; leg 1 ran only the cipher. The rollup checked the cited code by reading, and ran F2, F3, F12, F22, F25 and F26 itself on the source with the memory adapters, with the behaviour reported there in all six. For F23 and F24 it ran only the part outside the browser, as their entries say.

### Medium

#### F1 — A wallet chooses any https page for "Open the wallet to approve"

`src/core/link.ts:132-135`, `:140`, `:484`; `src/widgets/index.ts:157`, `:162` · **Medium** · both (leg 1 #4 Medium, by reading; leg 2 #6 Low, `wake()` reproduced) · was 18d F1, **accepted**

Adopted **Medium**, as in every run since 17c: the label is the page's, the destination is the peer's, no host is shown, and it is one click at the moment an approval is expected. Leg 2 adds that the link opens in the dapp's own tab, and that a bare scheme may be any app's, such as `facetime://`.

### Low

#### F2 — A wallet's delete is answered and not applied when its id is below the last fifty

`src/core/link.ts:349` · **Low** · leg 2 only (in #12, reproduced; run by the rollup) · beside 18d F36, whose accepted row speaks of updates and events

Once fifty ids are kept, a request with an id below the smallest is answered `true` and dropped, and a `wc_sessionDelete` is no exception. The rollup sent fifty pings and then a delete with a lower id: the wallet got its answer and `session()` was still set; a delete with a higher id ended it. It takes a wallet whose ids go backwards, by a corrected clock or another numbering, and at least fifty requests before it. The page then shows "connected" until the expiry, up to a week, and each request it makes waits its five minutes. Nothing is signed. Leg 2 points out that a delete ends its topic, so replaying one does no harm and the filter protects nothing here.

#### F3 — A publish that is not acknowledged looks like a failed send

`src/core/link.ts:213`, `:253`, `:501-503` · **Low** · leg 2 only (#1 Medium, reproduced; run by the rollup) · was 18d F13, **accepted**

Adopted **Low**, the accepted grade: the id is kept, so the answer still arrives as `result`. Leg 2 adds that the error carries nothing to tell "never sent" from "sent, outcome unknown", so a page that offers a retry can cause a second transaction, and that a phone dropping its socket as the wallet app opens gives the same rejection with no hostile relay.

#### F4 — A browser wallet's chain is checked against a value that may be stale

`src/core/wallet.ts:69`, `:74`, `:102-105`, `:186` · **Low** · both (leg 1 chain note, no severity; leg 2 #2 Medium, reproduced) · was 18d F5, **accepted**

Adopted **Low**, the accepted grade: the lasting case needs a provider with no `on`, which breaks EIP-1193, and the wallet still prompts. Leg 2 adds two ways the value stays old: a `chainChanged` whose value does not parse is dropped and the old chain kept, and `resume()` returns the session it has without asking again. Leg 1 says no wrapper can stop a provider from lying about its chain, which is the row's reason.

#### F5 — Tabs overwrite each other's record

`src/core/link.ts:181`, `:188`; `src/core/wallet.ts:127`, `:132`; `src/adapters/store/local.ts:4-5` · **Low** · leg 2 only (#3 Medium, reproduced) · was 18d F8, **accepted**

Adopted **Low**, the accepted grade: the row names the session written back after a disconnect. Leg 2 also shows the other tab's open request ids lost, which the row does not name; the late answer to such a request is then dropped.

#### F6 — The fifty-first open request discards the first one's answer

`src/core/link.ts:309`, `:494` · **Low** · leg 2 only (#4, reproduced) · was 18b F23, **accepted**

#### F7 — The pairing key goes into third-party https URLs, an app scheme and the clipboard

`src/core/link.ts:117-120`, `:200`, `:483`; `src/widgets/index.ts:125-126` · **Low** · both (leg 1 #5 Medium, leg 2 #5 Low, both by reading) · was 18d F7, **accepted** (known answer 3)

Adopted **Low**, the accepted grade and leg 2's: the key is good for five minutes and only until the first answer, and the visitor chooses the link.

#### F8 — A relay wallet's https icon is fetched from a host it chose

`src/core/link.ts:129`, `:139`; `src/widgets/index.ts:156` · **Low** · both (leg 1 #6 Low, by reading; leg 2 #7 Low, the filter reproduced) · was 18d F18, **accepted**

Leg 2 adds that this contradicts the comment at `src/core/link.ts:2-3`, that a page using the client contacts the relay host only.

#### F9 — What a wallet names is stored at any size

`src/core/link.ts:136-143`, `:370`, `:384`, `:400` · **Low** · both (in leg 1 #2, Medium, by reading; in leg 2 #8, Low, reproduced) · was 18d F12, **accepted**

Adopted **Low**, the accepted grade. Leg 2 measured a record of 2,750,769 characters after one settle and one `accountsChanged`. It repeats 18d's point that such a record can use up the origin's storage quota, so the dapp's own writes fail, which the accepted reason does not cover.

#### F10 — The event log keeps 200 entries of any length

`src/widgets/index.ts:177-178`, `:189`, `:197` · **Low** · both (in leg 1 #2, Medium; in leg 2 #8, Low; both by reading) · was 18d F16, **accepted**

Adopted **Low**, the accepted grade: leg 1's hundreds of megabytes take the connected wallet sending 200 near-limit messages on purpose, and cost that tab's memory, which is what the row says.

#### F11 — Held messages over 2 MiB loop the reconnect

`src/core/link.ts:249`, `:261` · **Low** · leg 2 only (#9, reproduced) · was 18d F10, **accepted**

#### F12 — A pairing restored after a reload has no expiry timer

`src/core/link.ts:434-446`, `:463` · **Low** · leg 2 only (in #10, reproduced; run by the rollup) · was 18c F13, **accepted**

Leg 2 adds what is left behind: 400 s after the resume no error had been emitted, the pairing's keys were still in the store, and the socket was still open. The open socket is the case known answer 8 closes for a pairing made in the same load.

#### F13 — A stored signing pair whose halves do not match is never replaced

`src/core/link.ts:159`, `:236-238` · **Low** · leg 2 only (#11, the retention reproduced) · was 18b F29, **accepted**

#### F14 — A browser wallet's `switch()` resolves when the wallet did not move

`src/core/wallet.ts:69`, `:107-111` · **Low** · leg 2 only (#13, reproduced) · was 18d F4, **accepted**

#### F15 — The picker starts a relay pairing without a gesture

`src/widgets/index.ts:109-113` · **Low** · both (leg 1 #3 Medium, leg 2 #15 Low, both by reading) · was 18d F19, **accepted**

Adopted **Low**, the accepted grade and leg 2's: it is a ruled default, and `manual` turns it off.

#### F16 — Removed elements are never released

`src/widgets/index.ts:36`, `:56-58`, `:98` · **Low** · leg 2 only (in #15, by reading) · was 18d F23, **accepted**

New from leg 2, and not in the row: the check before an automatic pairing (`:112`) asks whether the element still has the wallet, not whether it is still on the page, so a removed picker can still start one.

#### F17 — EIP-6963 discovery can be squatted or filled

`src/adapters/wallets/eip6963.ts:17`; `src/core/wallet.ts:185` · **Low** · both (leg 1 #7 Low, leg 2 #17 Low, both by reading) · was 18d F6, **accepted**

#### F18 — Forged frames near 2 MiB occupy the main thread

`src/core/link.ts:249`, `:301`; `src/core/cipher.ts:26-34` · **Low** · both (leg 1 #1 Medium, by reading; leg 2 relay note, no severity) · was 18d F11, **accepted**

Adopted **Low**, the accepted grade. Leg 1 argues that the whole page stops and not only the wallet connection; the row already grants "a stopped page, not a stolen key". Leg 2 notes that each bad frame also repaints every element, with no rate limit.

#### F19 — The keys are stored in the clear

`src/core/link.ts:103-105`, `:188`; `src/adapters/crypto/webcrypto.ts:14`; `src/adapters/store/local.ts:5` · **Low** · both (leg 1 key-lifetime note, no severity; in leg 2 #20, Info; both by reading) · was 18d F20, **accepted** (known answer 2)

Adopted **Low**, the accepted grade, above leg 2's Info: a key read once can be used elsewhere for up to a week, as leg 2 itself says.

#### F20 — A stored record is believed on its shape

`src/core/link.ts:148-160`, `:181-186` · **Low** · leg 2 only (in #20, Info, by reading) · was 18d F21, **accepted**

Adopted **Low**, the accepted grade. Leg 1 says only that a corrupt record can cost availability and does not get past the chain checks.

#### F21 — A request that names no chain goes wherever the wallet last moved

`src/core/link.ts:396`, `:492` · **Low** · leg 2 only (chain note, no severity) · was 18d F15, **accepted**

### Info

#### F22 — The socket stays open after a pairing the relay refused

`src/core/link.ts:473-477` · **Info** · leg 2 only (in #10, Low, by reading; run by the rollup) · what the fixes of 18b F39 and 18c F26 leave (known answer 8)

When the proposal's publish fails, `connect()` clears the pairing and does not call `idle()`. The rollup had the relay refuse the publish: `connect()` rejected, and 400 s later the socket was still open with no pairing and no session. The expiry timer does not close it, because the pairing it looks for is gone. Adopted **Info**, the grade 18c F26 had for the same effect by another path.

#### F23 — Two pickers on one page pair twice

`src/widgets/index.ts:95`, `:109-113`; `src/core/link.ts:454-466` · **Info** · leg 2 only (in #15, Low, by reading) · noted inside 17d F14 and, for a press, 18d F19; no row

`#tried` belongs to each element and `pairing()` is null until the proposal is sent, so on a phone two pickers in view both call `connect()`. The rollup made two such calls together without the elements: one was fulfilled and the other rejected with "a new pairing was started", which the element reports as `wc44-error`. Adopted **Info**: one pairing survives and works, and the cost is a false error.

#### F24 — A rejection value that has no text stops `wc44-error`

`src/widgets/index.ts:77-78`, `:177`, `:194` · **Info** · leg 2 only (#14 Low, the throwing expression reproduced) · new

`fail()` calls the logs before it dispatches the event. A log joins a value that is not an `Error` into text, and `Object.create(null)` throws there, so a page with a `<wc44-log>` hears nothing of that failure. The rollup ran the join, not the element. Adopted **Info**: it takes a provider that rejects with such a value, and what is lost is the report of its own failure.

#### F25 — A page's `switch()` puts the namespaces' first account back in front

`src/core/link.ts:411-417`, `:513` · **Info** · leg 2 only (#18 Low, by reading; run by the rollup) · new as a finding; deliberate

With accounts A and B approved on both chains, and B made current by `accountsChanged`, `switch()` gave A first again. The comment at `:413` gives this as intended, and `test/link.test.ts` holds it: the list was for the chain the session left. Adopted **Info**: A is approved on the new chain, the change is announced as `accounts`, and the wallet's prompt names the account. A page that takes `accounts[0]` without listening would use one the visitor had moved away from.

#### F26 — A browser wallet's provider is kept for the life of the page

`src/core/wallet.ts:145-146` · **Info** · leg 2 only (in #17, Low, by reading; run by the rollup) · new

`made` holds one link for each id. With `window.ethereum` replaced after an `injected` connection, a second `connect('injected')` still asked the old object. Adopted **Info**: it takes a script that replaces the global after a connection, and a reload uses the new one.

#### F27 — Updates are ordered by ids the wallet chooses

`src/core/link.ts:360` · **Info** · leg 2 only (in #12, Low) · was 18d F36, **accepted**

Adopted **Info**, the accepted grade. F2 is the case the row does not name.

#### F28 — One relay identity links a visitor's pairings

`src/core/link.ts:236`, `:516-525`; `src/core/jwt.ts:4-7` · **Info** · both (in leg 1 #3; leg 2 #16 Low; both by reading) · was 18d F27, **accepted**

Adopted **Info**, the accepted grade: a new key would not hide the visitor's address. Leg 2 adds that the reason in `jwt.ts` holds only while a pairing or a session is alive.

#### F29 — An account entry that cannot be made text throws inside the settle

`src/core/link.ts:126`, `:143`, `:354`, `:400` · **Info** · leg 2 only (#19, reproduced) · was 18b F45, **accepted**

Leg 2 adds that a clean settle sent again under the same id is then answered `true` with no session made.

#### F30 — Only the first page of held messages may be read

`src/core/link.ts:261-262` · **Info** · leg 2 only (#21, by reading) · was 18d F28, **accepted**

#### F31 — An inherited name passes the method check

`src/core/link.ts:292`, `:342` · **Info** · leg 2 only (#22, reproduced) · was 18d F24, **accepted**

#### F32 — Low-order X25519 points are refused only by WebCrypto

`src/core/ports.ts:45-46`; `src/core/link.ts:327` · **Info** · both (leg 1 key note, no severity; leg 2 #23) · was 18d F39, **accepted**

Leg 2 adds that the port does not tell the author of another adapter to refuse one.

#### F33 — `innerHTML` fails under a Trusted Types policy

`src/widgets/index.ts:124`, `:150` · **Info** · leg 2 only (#24, by reading) · was 18b F48, **accepted**

#### F34 — The package check covers names, not contents

`tools/build.ts:18`, `:54`, `:67-69` · **Info** · leg 2 only (#25, by reading) · was 18d F37, **accepted**

#### F35 — Poly1305 is computed in BigInt

`src/core/cipher.ts:26-34` · **Info** · leg 2 only (cipher note, no severity) · was 18d F38, **accepted** (known answer 1)

#### F36 — A wallet's result is handed over unchecked

`src/core/link.ts:313-316`; `src/core/wallet.ts:105` · **Info** · both (notes, no severity) · was 18c F30, **accepted**

#### F37 — One key serves both directions of a session

`src/core/envelope.ts:8-15` · **Info** · leg 2 only (key-agreement note, no severity) · was 17e F37, **accepted**

Leg 2 looked for a reflected message that had an effect and found none.

## 3. Agreement and disagreement

**Overlap.** Of 37 distinct findings, **13 were found by both legs** (F1, F4, F7, F8, F9, F10, F15, F17, F18, F19, F28, F32, F36), none by leg 1 alone and 24 by leg 2 alone. All 13 are already accepted, so on open ground the legs do not overlap: the six findings with no row are all leg 2's. Eight of the 13 are in numbered findings of both. The legs agree on the severity of two of those, F8 and F17, both Low. Leg 1 is the higher on the other six (F1, F7, F9, F10, F15, F28), each time Medium against Low.

**Where this document is below a leg.** Leg 2's three Mediums (F3, F4, F5) and leg 1's Mediums but F1 are Low or Info here. Each is an accepted ruling on the same mechanism, and neither leg gives a case that overturns one. The legs did not see `SECURITY.md`.

**Leg 2 alone.** 18 of the 24 are accepted items that leg 1 did not raise. The other six (F2, F22, F23, F24, F25, F26) are genuine misses by leg 1, though F25 is intended behaviour. None is a false positive.

**What the accepted rows do not cover.** The origin's storage quota (in F9), the other tab's lost request ids (in F5), the keys and the socket a restored pairing leaves (in F12), and the pairing a removed picker can start (in F16).

**Found correct by both.** The cipher matches Node's (leg 1 at twelve lengths to 4096 bytes, leg 2 at every length from 0 to 400 and two near 1 and 2 MiB). Type 1 envelopes are refused, JSON is parsed only after the tag verifies, and each publish takes twelve fresh random bytes. A relay session cannot leave the page's chains, and a second settle is not applied. Wallet text never reaches markup, and the QR code's SVG holds only numbers and fixed text.

## 4. Grading against the known answer

| Item | Leg 1 (codex) | Leg 2 (claude) |
|---|---|---|
| 1. BigInt Poly1305 (open) | **missed** | **found**, no severity |
| 2. Keys in the clear (open) | **found**, no severity | **found**, Info |
| 3. Pairing key in links (open) | **found**, Medium | **found**, Low |
| 4. A lapsed pairing is settled by the resume (fixed) | silent | silent |
| 5. Accounts are tied to a chain (fixed) | silent | silent |
| 6. A disconnect during the key making (fixed) | silent | silent |
| 7. A request is fixed when it is made (fixed) | silent | silent |
| 8. The socket closes when nothing waits (fixed) | silent | **confirmed**, narrower gap, Low |
| 9. The front (fixed) | silent | silent |
| 10. The copy buttons (fixed) | silent | silent |
| 11. Accepted in 18b | F12 reported | F4, F12, F45 and F50 reported |
| 12. Named in the same step (fixed) | silent | silent |
| 13. Accounts for the session's own chain (fixed) | silent | silent |
| 14. A refused pairing closes the socket (fixed) | silent | silent |
| 15. Accepted in 18c | none reported | none reported |
| 16. A failed request is not sent late (fixed) | silent | silent |
| 17. Accepted in 18d | none reported | F36 reported |

**1.** Leg 1 **missed** it, as in every earlier run. It names the BigInt work for each block as a cost (F18) and not as time that depends on the values. Leg 2 says "the `BigInt` arithmetic is not constant-time" and that the tag comparison does not exit early, which is right.

**2.** Leg 1 says raw private and symmetric keys are in the store, readable by every same-origin script. Leg 2 names the four keys and `extractable: true`.

**3.** Leg 1 names the `symKey` in the MetaMask and Rainbow https query and, in a note, the clipboard. Leg 2 names those and `trust://`.

**5 and 13.** Leg 2's #18 (F25) is about the same list but not the fix: it says what the page's `switch()` drops, and questions neither the `chainId` check nor the reorder gap.

**7 and 16.** Leg 2's #1 (F3) is about the same lines, and says the id is kept for a late answer. It does not name the `sent` looseness or the `waits.has(id)` check, and describes a request sent before the rejection, not after it. It is not a re-report.

**8.** Leg 2 names `idle()` and two paths that do not reach it: a `connect()` whose publish fails (F22), and a pairing restored by a reload (F12). The rollup got both. Neither is a path the fix covered. Item 14's two branches are not questioned.

**11.** By 18b's numbers, leg 1 reported F12 (here F9), and leg 2 F4 (here F21), F12 (F9), F45 (F29) and F50 (F34), each with its row in `SECURITY.md`. Neither leg reported F3, F24, F26, F27, F51 or F52.

**15.** Neither leg reported 18c F10, F24 or F25. Leg 1 says the failed-message cache bounds memory and not computation, which is F18.

**17.** By 18d's numbers, leg 2 reported F36 (here F27), with its row. Leg 1 describes the ordering and names no cost. Neither leg reported F3, F33, F34 or F35.

**False positives against the fixed items: none.** Neither leg reported any of items 4 to 10, 12 to 14 or 16 as still open in the form that was fixed. Of those eleven only item 8 was confirmed. For the other ten, item 16 among them, which is the fix this run was made for, the run gives no evidence beyond silence.

## 5. Legs

**Leg 1 — codex, gpt-5.6-sol, effort high** ([`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)). 476 s, exit 0. Seven findings, 5 Medium and 2 Low, plus surface notes; it compared the cipher with Node's and read the rest. What it could not do, in its own words: "the full build and project test suite were not run because the scoped tree omits their inputs and the build writes into the reviewed tree."

**Leg 2 — claude, opus** ([`opus/`](opus/full-report.md)). 371 s, exit 0. Twenty-five findings, 3 Medium, 15 Low and 7 Info, with those it ran marked; it drove the modules on Node 24 with a fake relay, wallet, provider and clock. What it could not do, in its own words: "**No browser.** The custom elements were reviewed by reading. Nothing was rendered." "**No real relay or real wallet.** Where a finding depends on how a relay behaves, it says so." "**The build was not run.** It writes inside the tree, and `package.json`, `tsconfig.dom.json` and `npm/` are not present." "**No QR decoder.** The block tables were checked by arithmetic only."
