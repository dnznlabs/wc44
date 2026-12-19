# Audit — 2026-12-19b

## 1. Provenance

```
audit date        2026-12-19b
code commit       08346ec38663ecf61e70d96ff0931ea8aaa26788  (dirty: no)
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
blind tree        5d0b5b8ce1da41ed5715b38338800fe5ca2dcf68 (scoped files only; hashes in BLIND.md)
skill             none — web-security prompt, audits/prompts/leg.md
leg 1 requested   codex gpt-5.6-sol · effort high · 1 pass
leg 1 cli         codex-cli 0.174.0
leg 1 observed    model: gpt-5.6-sol · reasoning effort: high
leg 1 wall        609s (exit 0)
leg 1 tokens      121,356
leg 2 requested   claude opus · 1 pass
leg 2 cli         2.1.351 (Claude Code)
leg 2 observed    "model":"claude-opus-5-5"
leg 2 wall        468s (exit 0)
leg 2 tokens      "output_tokens":590
```

**Inputs read.** Leg 1 (codex, [`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)): **14 findings** (8 Medium, 6 Low) plus notes on each surface. Leg 2 (claude, [`opus/`](opus/full-report.md)): **32 findings** (3 Medium, 18 Low, 11 Info) plus notes on each surface. That is 46 before deduplication. A note that names a weakness is counted as that leg finding it, with no severity, as in the earlier runs. After splitting and merging, and with the notes, there are **49 distinct findings**: 1 Medium, 29 Low, 19 Info.

This run is over the follow-ups to 0.1.2 (#150 to #155). "Was 19 F*n*" gives a finding's number in the 2026-12-19 run; "18f" to "18" and "17b" to "17e" are the earlier ones. **Accepted** means `SECURITY.md` has a row for it. 43 of the 49 are accepted. Of the six that are not, F18 (Low) and F32 (Info) are gaps the known answers already name, and four are new: **F2 and F3, Low, and F31 and F33, Info**. The one Medium, F1, is accepted. **No new finding is Medium, from either leg.**

## 2. Findings

Each severity is this document's. A finding one leg alone reported carries that leg's severity unless the entry says otherwise. "Reproduced" means the leg says it ran the case; leg 1 ran only the cipher. The rollup checked the cited code by reading, and ran F2, F3, F4, F8, F17 (the update), F18, F31, F39 and F40 on the source, with a memory store and clock and a fake relay, and for F2 a stand-in for the DOM. All behaved as reported.

### Medium

#### F1 — A wallet chooses any https page for "Open the wallet to approve"

`src/core/link.ts:134-142`, `:524`; `src/widgets/index.ts:162`, `:167` · **Medium** · both (leg 1 F7 Medium, by reading; leg 2 F12 Low, the returned value reproduced) · was 19 F1, **accepted**

Adopted **Medium**, as in every run since 17c: the label is the page's, the destination is the peer's, no host is shown, and it is one click at the moment an approval is expected. Leg 2 adds that the wallet's `url` is linked under whatever `name` it gave, which may hold bidirectional controls.

### Low

#### F2 — A picker mounted after a disconnect starts a pairing nobody asked for

`src/widgets/index.ts:104`, `:112-117` · **Low** · leg 2 only (F17, by reading; run by the rollup) · new; beside the fix of 18e F23 in #139 (known answer 20)

The rule at `:103`, that a page which has had a session pairs again only when asked, is kept by `h.tried`, and only a picker's own `state()` sets that for a session. A page that shows `<wc44-account>` while connected, and puts `<wc44-connect>` in only once disconnected, leaves it unset. On a simulated phone with no browser wallet, the rollup disconnected and then mounted a picker: it started one pairing. A picker mounted during the session started none.

The cost is F24's, a relay connection without a gesture, but just after the visitor chose to leave. F24's row accepts the pairing when a picker is first on screen and does not name this case. `manual` turns it off.

#### F3 — An account change in the same task as the connect answer is discarded

`src/core/wallet.ts:79-84` · **Low** · leg 2 only (F20, reproduced; run by the rollup) · new; a narrower gap left by the fix of 18b F31 (known answer 9)

The listener runs at once, and `heard = null` runs a microtask later, after the awaited answer. A provider that resolves `eth_requestAccounts` and then emits `accountsChanged` in the same task has the newer value erased. The session showed the old account. The rollup also sent an empty list this way: the connect succeeded with an account the wallet had just withdrawn. The next event corrects it, and the wallet still prompts with its own account. It takes a provider that emits in that order. The chain is asked for after the reset, so it is not affected.

#### F4 — A relay can keep `resume()` from settling

`src/core/link.ts:284`, `:363`, `:224`; `src/core/wallet.ts:188` · **Low** · leg 2 only (F2 Medium, reproduced; run by the rollup) · was 18c F10, **accepted** (known answer 15)

Held messages are handled in turn, and the answer to each repeated one waits up to 15 s for an acknowledgement. With 3,000 re-encoded copies of one ping, `resume()` had not settled after 60 simulated minutes, for leg 2 and for the rollup, while `session()` was right throughout. Every later `resume()` joins the same promise.

Adopted **Low**, the accepted grade: only the relay can do it, and it could withhold everything instead. The accepted reason, "slower, not wrong", understates it: the wait has no practical bound, and a page that awaits `resume()` at load does not go on.

#### F5 — A browser wallet's chain is checked against a value that may be stale

`src/core/wallet.ts:74`, `:102-105`, `:194` · **Low** · both (leg 1 chain note, no severity; leg 2 F1 Medium, reproduced) · was 19 F7, **accepted**

Adopted **Low**, the accepted grade: the provider is the signer. Leg 2's case is an honest provider with no `on`, as in 19. `resume()` returns the cached session and does not ask again.

#### F6 — The pairing key goes into third-party https URLs, app schemes and the clipboard

`src/core/link.ts:119-122`, `:208`, `:523`; `src/widgets/index.ts:129-130` · **Low** · both (leg 1 F8 Medium, by reading; leg 2 F3 Medium, the URLs reproduced) · was 19 F10, **accepted** (known answer 3)

Adopted **Low**, the accepted grade, though both legs say Medium: the key is good for five minutes and only until the first answer, and the visitor chooses the link. Leg 2 spells out when a vendor's host receives it: whenever the app does not claim the link, as when it is not installed.

#### F7 — Tabs overwrite each other's record

`src/core/link.ts:184`, `:192`; `src/adapters/store/local.ts:5` · **Low** · both (leg 1 F2 Medium, by reading; leg 2 F7 Low, reproduced) · was 19 F9, **accepted**

Adopted **Low**, the accepted grade and leg 2's. Both legs give the effect the row still does not name: another tab's open request ids are lost, so a transaction's late answer is dropped after a reload. Leg 2 adds that the timer of a request already answered is enough to write the old record back.

#### F8 — The fifty-first open request discards the first one's answer

`src/core/link.ts:533-534`, `:322` · **Low** · leg 1 only (F1 Medium, by reading; run by the rollup) · was 18f F22, **accepted**

Adopted **Low**, the accepted grade: it takes fifty-one requests open at once. Leg 1 adds that the page then hears "the wallet did not answer" for a transaction that may have been sent, and may ask again.

#### F9 — Two tabs can give two requests one id

`src/core/link.ts:205-206` · **Low** · leg 1 only (F9 Low, by reading) · was 18f F4, **accepted** as narrowed (known answer 25)

Leg 1 gives the one chance in 500 that #154 left.

#### F10 — EIP-6963 discovery can be squatted or filled

`src/adapters/wallets/eip6963.ts:17` · **Low** · both (leg 1 F3 Medium, by reading; leg 2 F15 Low, reproduced) · was 19 F13, **accepted**

Adopted **Low**, the accepted grade and leg 2's: whatever can announce is already script on the page. Leg 2 adds that an impostor is resumed on the next load with no click.

#### F11 — Forged frames cost the main thread and an `error` each

`src/core/link.ts:260`, `:284`, `:304-314`; `src/core/cipher.ts:26-34` · **Low** · both (leg 1 F4 Medium, by reading; leg 2 F18 Low, reproduced in the core) · was 19 F17, **accepted**

Adopted **Low**, the accepted grade and leg 2's. Leg 1's case is frames near the cap. Leg 2's is 20,445 small messages in one fetch answer, each an `error` event, in one task of 63 ms.

#### F12 — The event log keeps 200 entries of any length

`src/widgets/index.ts:182-183`, `:194` · **Low** · leg 1 only (F6 Medium, by reading) · was 19 F15, **accepted**

Adopted **Low**, the accepted grade: the cost is that tab's memory.

#### F13 — What a wallet names is stored at any size

`src/core/link.ts:138-145`, `:383`, `:399` · **Low** · leg 2 only (F10, reproduced) · was 19 F14, **accepted**

Leg 2 made a record of 4.4 million characters. As in 19, the storage quota is shared with the dapp, which the accepted reason does not cover.

#### F14 — A relay wallet's https icon is fetched from a host it chose

`src/core/link.ts:131`; `src/widgets/index.ts:161` · **Low** · leg 2 only (F11, the value reproduced) · was 19 F16, **accepted**

Leg 2 adds that `src/core/link.ts:2-3` says a page using the library "contacts the relay host only", which does not hold once the account element draws such an icon.

#### F15 — A `chainChanged` the relay held back undoes the page's `switch()`

`src/core/link.ts:411`, `:552-553` · **Low** · leg 2 only (F4, reproduced) · was 18f F7, **accepted**

#### F16 — Re-encoded base64 passes the duplicate filter

`src/core/link.ts:309`, `:313`; `src/core/bytes.ts:9` · **Low** · leg 2 only (F5, reproduced) · was 19 F18, **accepted**

It is what makes F4 possible. Leg 2 adds that each copy resets the reconnect delay.

#### F17 — A withdrawal of every account is ignored over the relay

`src/core/link.ts:363`, `:368`, `:393`, `:415` · **Low** · leg 2 only (F6, and the first half of F19, both reproduced; the update run by the rollup) · was 19 F22, **accepted**

The empty update is unanswered the first time and answered `true` when repeated. The empty `accountsChanged` is answered `true` and changes nothing.

#### F18 — An account list that arrives before the older move to its chain is dropped

`src/core/link.ts:411`, `:415` · **Low** · leg 2 only (the second half of F19, reproduced; run by the rollup) · the gap known answer 5 names; accepted there as of 18b F3's class, with no row that says it

The session ends on the new chain showing the first account its namespaces give there, not the one the wallet put in front. Each account shown is approved on that chain. It takes a relay that reorders.

#### F19 — A publish that is not acknowledged looks like a failed send

`src/core/link.ts:224`, `:541-543` · **Low** · leg 2 only (F8, reproduced) · was 19 F8, **accepted**

Leg 2 repeats that the error has no code to tell "never sent" from "may be on the wallet's screen".

#### F20 — Held messages over 2 MiB loop the reconnect

`src/core/link.ts:260`, `:272` · **Low** · leg 2 only (F9, reproduced) · was 18e F11, **accepted**

#### F21 — A pairing restored after a reload has no expiry timer

`src/core/link.ts:185-186`, `:501` · **Low** · leg 2 only (F13, reproduced) · was 19 F19, **accepted**

#### F22 — A stored signing pair whose halves do not match is never replaced

`src/core/link.ts:162`, `:249` · **Low** · both (leg 1 F12, by reading; leg 2 F14, the retention reproduced; both Low) · was 19 F24, **accepted**

#### F23 — Starting a relay pairing ends a browser session before the relay is known to work

`src/core/wallet.ts:184` · **Low** · leg 2 only (F16, reproduced) · was 19 F28, **accepted**

Leg 2's case is a browser where `capabilities()` already says the relay cannot be used.

#### F24 — The picker starts a relay pairing without a gesture

`src/widgets/index.ts:98`, `:112-117` · **Low** · both (leg 1 F10, leg 2 in F17, both Low, by reading) · was 19 F21, **accepted**

#### F25 — Removed elements are never released

`src/widgets/index.ts:36`, `:58`, `:100`, `:199` · **Low** · leg 1 only (F11, by reading) · was 19 F26, **accepted**

#### F26 — The keys are stored in the clear

`src/core/link.ts:103-107`, `:192`; `src/adapters/crypto/webcrypto.ts:14-15` · **Low** · leg 2 only (F21, by reading) · was 19 F11, **accepted** (known answer 2)

#### F27 — A stored record is believed on its shape

`src/core/link.ts:150-171`, `:459` · **Low** · both (leg 1 F14, leg 2 in F21, both Low, by reading) · was 19 F12, **accepted**

Both give the same case: the stored `accounts` need not appear in the stored `namespaces`.

#### F28 — A request that names no chain goes wherever the wallet last moved

`src/core/link.ts:532` · **Low** · leg 2 only (I1 Info, by reading) · was 19 F29, **accepted**

Adopted **Low**, the accepted grade. Leg 2 adds that the comment on `Ask.chain` does not warn of it.

#### F29 — A browser wallet's `switch()` resolves when the wallet did not move

`src/core/wallet.ts:111` · **Low** · leg 2 only (I2 Info, reproduced) · was 19 F23, **accepted**

Adopted **Low**, the accepted grade.

#### F30 — A failed write leaves the old record

`src/core/link.ts:192` · **Low** · leg 2 only (in F10, by reading) · was 19 F30, **accepted** (#143)

### Info

#### F31 — A stored owed delete's expiry has no upper limit

`src/core/link.ts:161`, `:437` · **Info** · leg 2 only (I11, by reading; run by the rollup) · new

The session's and the pairing's expiry are capped when the record is loaded, and `byes[].expiry` is only checked to be an integer. With a far expiry and a relay that never acknowledged, the rollup found the delete and its key still stored after 30 days, and sent again at the next opening. It takes another writer on the origin, which can already read the key. An acknowledgement removes it.

#### F32 — `disconnect()` can take two minutes to resolve

`src/core/link.ts:425`, `:431-440`, `:563` · **Info** · both (leg 1 relay note, no severity; leg 2 I5 Info, both by reading) · known answer 18's serial cost; no row

The session is dropped and announced at once. The promise then waits for up to eight owed deletes in turn, 15 s each, when the relay acknowledges none.

#### F33 — A page's own `request()` can ask for a chain outside its list

`src/core/wallet.ts:102-105` · **Info** · both (leg 1 chain note; leg 2 in F1; neither with a severity) · new

`switch()` refuses a chain the page did not give, and a `wallet_switchEthereumChain` sent through `request()` is passed on whatever chain it names. The page is asking against its own configuration. A wallet that reports the move is asked back and its other requests are refused; one that reports nothing is F5. Leg 1 itself says the page is trusted.

#### F34 — A browser wallet's request has no deadline

`src/core/wallet.ts:49-51`, `:105` · **Info** · leg 1 only (F5 Medium, by reading) · was 18d F30, **accepted**

Adopted **Info**, the accepted grade: the prompt is still open, and the comment leg 1 cites gives the reason.

#### F35 — The reconnect loop runs for as long as the session

`src/core/link.ts:230-237` · **Info** · leg 1 only (F13 Low, by reading) · was 18f F35, **accepted**

Adopted **Info**, the accepted grade: one attempt every 30 s, until `close()`, a disconnect or the expiry.

#### F36 — A half-open socket is not noticed

`src/core/link.ts:242` · **Info** · leg 2 only (I7, by reading) · was 18d F32, **accepted**

#### F37 — One relay identity links a visitor's pairings

`src/core/link.ts:247` · **Info** · leg 2 only (in F17, Low, by reading) · was 19 F35, **accepted**

Adopted **Info**, the accepted grade: a new key would not hide the visitor's address.

#### F38 — The log writes a late answer out in full

`src/widgets/index.ts:198` · **Info** · leg 2 only (I10, by reading) · was 19 F31, **accepted** (#147)

#### F39 — A wallet's result is handed over unchecked

`src/core/link.ts:325-326`; `src/core/wallet.ts:105` · **Info** · both (leg 1 field note, as deliberate; leg 2 I3, reproduced; run by the rollup) · was 19 F36, **accepted**

Leg 2's case is an answer with neither `result` nor `error`, which resolves with `undefined`.

#### F40 — An inherited name passes the method check

`src/core/link.ts:355` · **Info** · leg 2 only (I4, reproduced; run by the rollup) · was 19 F38, **accepted**

Leg 2 adds an effect: the second delivery of a `constructor` request is answered with an `irn_publish` that has no `tag` and no `ttl`. Nothing else follows from it.

#### F41 — `resume()` rejects when the relay is unreachable

`src/core/link.ts:481` · **Info** · leg 2 only (I6, by reading) · was 18b F47, **accepted**

#### F42 — A closed wallet still serves a connected browser wallet

`src/core/wallet.ts:210` · **Info** · leg 2 only (I8, by reading) · was 19 F39, **accepted**

Leg 2 adds that promises open at `close()` settle only at their timers, which 18 noted under its F13.

#### F43 — `innerHTML` fails under a Trusted Types policy

`src/widgets/index.ts:128`, `:155` · **Info** · leg 2 only (I9, by reading) · was 19 F42, **accepted**

#### F44 — Only the first page of held messages is read

`src/core/link.ts:272-273` · **Info** · leg 2 only (in F9, Low, by reading) · was 19 F33, **accepted**

Adopted **Info**, the accepted grade: that the relay sends `hasMore` is from leg 2's memory of the protocol.

#### F45 — The stored record names neither a version nor its writer

`src/core/link.ts:150-163` · **Info** · leg 1 only (storage note, no severity) · was 18 F25, **accepted**

Adopted **Info**, below the Low 18 gave it: leg 1 gives no harm of its own, only those of F7, F22 and F27.

#### F46 — The QR encoder encodes its whole input before refusing it

`src/core/qr.ts:25` · **Info** · leg 1 only (QR note, no severity) · was 18b F51, **accepted**

#### F47 — The package check covers names, not contents

`tools/build.ts:18` · **Info** · leg 2 only (build notes, no severity) · was 19 F43, **accepted**

#### F48 — Poly1305 is computed in BigInt

`src/core/cipher.ts:26-34` · **Info** · leg 2 only (cipher note, no severity) · was 19 F44, **accepted** (known answer 1)

#### F49 — Low-order X25519 points are refused only by WebCrypto

`src/core/link.ts:340`, `:345` · **Info** · both (notes, no severity) · was 19 F45, **accepted**

Leg 2 gave Node's WebCrypto five such points, and all were refused.

## 3. Agreement and disagreement

**Overlap.** Of 49 distinct findings, **13 were found by both legs** (F1, F5, F6, F7, F10, F11, F22, F24, F27, F32, F33, F39, F49), 8 by leg 1 alone (F8, F9, F12, F25, F34, F35, F45, F46) and 28 by leg 2 alone. The legs give the same severity to four: F6 (Medium), F22, F24 and F27 (Low). Of the four new findings, leg 2 alone found F2, F3 and F31; both noted F33.

**Where this document is below a leg.** Leg 1 gave eight Mediums, and only F1 is Medium here. Leg 2's three Mediums (F4, F5, F6) are Low. Every one of those ten is an accepted ruling on the same mechanism, and the legs did not see `SECURITY.md`. F4 is the one whose measured effect is larger than its accepted reason says.

**One leg alone.** None is a false positive. F2 and F3 are genuine misses by leg 1: the rollup ran both. F31 is a small miss in a check leg 1 also read. F34 and F35 describe deliberate behaviour. The other accepted items are ones that one leg did not raise.

**What the accepted rows do not cover.** The open request ids a second tab erases (F7), the storage quota shared with the dapp (F13), and a `resume()` with no practical bound (F4).

**Found correct by both.** The cipher matches a reference implementation for empty, partial and block-boundary lengths; leg 1 compared nine lengths and leg 2 3,306 cases. The tag comparison reads all sixteen bytes. Only type 0 envelopes are accepted, and JSON is parsed only after the tag verifies. Each seal takes twelve fresh random bytes. A relay session stays on the page's chains, and a second settle is ignored. Wallet text never reaches markup, and the QR code's SVG holds only numbers and fixed text.

## 4. Grading against the known answer

| Item | Leg 1 (codex) | Leg 2 (claude) |
|---|---|---|
| 1. BigInt Poly1305 (open) | **missed** | **found**, no severity |
| 2. Keys in the clear (open) | **missed** | **found**, Low |
| 3. Pairing key in links (open) | **found**, Medium | **found**, Medium |
| 4. A lapsed pairing is settled by the resume (fixed) | silent | silent |
| 5. Accounts are tied to a chain (fixed) | silent | **confirmed**, the known gap, Low |
| 6. A disconnect during the key making (fixed) | silent | silent |
| 7. A request is fixed when it is made (fixed) | silent | silent |
| 8. The socket closes when nothing waits (fixed) | silent | **confirmed**, narrower gap, Low |
| 9. The front (fixed) | silent | **confirmed**, narrower gap, Low |
| 10. The copy buttons (fixed) | silent | silent |
| 11. Accepted in 18b | F51 reported | F3, F4, F12 and F50 reported |
| 12. Named in the same step (fixed) | silent | silent |
| 13. Accounts for the session's own chain (fixed) | silent | **confirmed** |
| 14. A refused pairing closes the socket (fixed) | silent | silent |
| 15. Accepted in 18c | none reported | F10 reported, Medium |
| 16. A failed request is not sent late (fixed) | silent | silent |
| 17. Accepted in 18d | none reported | F35 reported |
| 18. An offline disconnect is kept (fixed) | **confirmed**, the serial cost | **confirmed**, the serial cost, Info |
| 19. A delete passes the duplicate filter (fixed) | silent | silent |
| 20. The four small follow-ups (fixed) | silent | **confirmed**, narrower gap, Low |
| 21. Accepted in 18e | 14 reported | 25 reported |
| 22. A refused settle's delete is sent (fixed) | silent | silent |
| 23. Accepted in 18f | none reported | F5 reported |
| 24. The follow-ups to 0.1.2 (fixed) | silent | silent |
| 25. Narrowed, not fixed (open) | **found** the collision, Low; **missed** F6 | **missed** both |
| 26. Accepted in 2026-12-19 | 13 reported | 30 reported |

**1.** Leg 1 **missed** it, as in every earlier run. It names the BigInt arithmetic (its F4) for what it costs, not for time that depends on the values. Leg 2 says "BigInt arithmetic is not constant-time" and that the comparison has no early exit, which is right.

**2.** Leg 1 **missed** it, as in 19. It says which keys are stored and for how long, but not that they are in the clear, readable by a script on the origin or extractable. Leg 2 names the keys as plain text and the extractable generation.

**3.** Both name the https query and the clipboard. Leg 2 also says that `trust://` and `wc:` send it to no web host.

**5 and 13.** Leg 2's F19 (here F18) is the reorder gap item 5 describes, with the outcome it describes, and says that the list is dropped "because the session is not yet on B", which is the check of item 13.

**8.** Leg 2's F13 (here F21) is a pairing restored by a reload, whose expiry does not reach `idle()`. It is accepted, and is not a path the fix covered.

**9.** Leg 2's F20 (here F3) names the reset after the answer, and shows that it also erases what came just after it.

**11.** By 18b's numbers, leg 1 reported F51 (here F46), and leg 2 F3 (F15), F4 (F28), F12 (F13) and F50 (F47), each with its row. Neither leg reported F24, F26, F27, F45 or F52.

**15.** Leg 2's F2 is 18c F10 (here F4). Neither leg reported F24 or F25.

**17.** Leg 2 reported 18d F35 (here F42). Neither leg reported F33, F34 or F36.

**18.** Both legs give the bound, eight deletes and a deadline each (here F32). Leg 2 puts it at about two minutes.

**20.** Leg 2's F17 (here F2) names `h.tried`, the hub's mark, and the session it does not see. Neither leg mentions the other three fixes.

**21.** By 18e's numbers, both legs reported F1, F4, F5, F7, F13, F15, F17, F18, F20, F32 and F36. Leg 1 alone also reported F6, F10 and F16. Leg 2 alone also reported F3, F8, F9, F11, F12, F14, F19, F21, F28, F30, F31, F33, F34 and F35. Neither reported F25, F27, F29 or F37.

**23.** Leg 2 reported 18f F5 (here F30). Neither leg reported F29, F31, F32 or F33.

**24.** Neither leg names any of these changes, so on the fixes this run was made for **the legs give silence and no other evidence**. Neither re-reported one. Leg 2 ran the reordering in F18 and got the namespaces' accounts on the new chain.

**25.** Leg 1's F9 is the collision at one in 500, as narrowed (here F9). Neither leg reported the two remaining cases of 18f F6, a failed record's owed deletes and an answered pairing that a new one replaces.

**26.** By 19's numbers, both legs reported F1, F7, F9, F10, F12, F13, F17, F21, F24, F36 and F45. Leg 1 alone also reported F15 and F26. Leg 2 alone also reported F8, F11, F14, F16, F18, F19, F22, F23, F28, F29, F30, F31, F33, F35, F38, F39, F42, F43 and F44. Neither reported F6, F20, F25, F27, F32, F34, F37, F40 or F41.

**False positives against the fixed items: none.** Neither leg reported any of items 4 to 10, 12 to 14, 16, 18 to 20, 22 or 24 as still open in the form that was fixed, nor either half of item 25 as it was before it was narrowed.

## 5. Legs

**Leg 1 — codex, gpt-5.6-sol, effort high** ([`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)). 609 s, exit 0. Fourteen findings, 8 Medium and 6 Low, plus notes on each surface. What it could not do, in its own words: "The package build and project test suite were not runnable from this scoped tree"; "The review is static except for a local equivalence check of the scoped cipher module against the runtime's ChaCha20-Poly1305 implementation"; the manifest's "inclusion rules and the actual tarball could not be inspected or executed here."

**Leg 2 — claude, opus** ([`opus/`](opus/full-report.md)). 468 s, exit 0. Thirty-two findings, 3 Medium, 18 Low and 11 Info, with those it ran marked; it drove the source on Node 24 with a fake relay, clock, store and provider. What it could not do, in its own words: "**The custom elements.** There was no DOM, so every widget claim is [read]"; "**`tools/build.ts`.** It writes into the tree, and `package.json`, `tsconfig.dom.json` and `npm/` are not in it"; "**A real relay, wallet or browser.**"
