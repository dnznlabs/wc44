# Audit — 2026-12-19

## 1. Provenance

```
audit date        2026-12-19
code commit       7001e8d0682ab6c88d69b2858c3bb5eba0321934  (dirty: no)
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
blind tree        2306523738bc2b6a2567bf126e14c6e627fb5076 (scoped files only; hashes in BLIND.md)
skill             none — web-security prompt, audits/prompts/leg.md
leg 1 requested   codex gpt-5.6-sol · effort high · 1 pass
leg 1 cli         codex-cli 0.174.0
leg 1 observed    model: gpt-5.6-sol · reasoning effort: high
leg 1 wall        500s (exit 0)
leg 1 tokens      103,509
leg 2 requested   claude opus · 1 pass
leg 2 cli         2.1.351 (Claude Code)
leg 2 observed    "model":"claude-opus-5-5"
leg 2 wall        349s (exit 0)
leg 2 tokens      "output_tokens":711
```

**Inputs read.** Leg 1 (codex, [`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)): **11 findings** (1 High, 7 Medium, 3 Low) plus notes on what it reviewed. Leg 2 (claude, [`opus/`](opus/full-report.md)): **33 findings** (4 Medium, 19 Low, and the 10 Info bullets of its #24, lettered 24a to 24j here in their order) plus notes on each surface. That is 44 before deduplication. A note that names a weakness is counted as that leg finding it, with no severity, as in the earlier runs. After splitting and merging, and with the notes, there are **45 distinct findings**: 1 Medium, 29 Low, 15 Info.

This run is over the fix of 18f F2 (in #145). "Was 18f F*n*" gives a finding's number in the 2026-12-18f run; "18e" to "18" and "17c" to "17e" are the earlier ones. **Accepted** means `SECURITY.md` has a row for it. 39 of the 45 are accepted. The six that are not are F2 to F6, all Low, and F31, Info. The one Medium, F1, is accepted. **No new finding is Medium here, but leg 2 graded F2 Medium**, and leg 1 graded F6 Medium; the reasons for Low are in those entries.

## 2. Findings

Each severity is this document's. A finding one leg alone reported carries that leg's severity unless the entry says otherwise. "Reproduced" means the leg says it ran the case; leg 1 marks none of its findings as run. The rollup checked the cited code by reading, and ran F2 to F6, the empty list of F22, and F32 on the source, with a memory store and clock and a fake relay that discards what is sent after `close()`. All behaved as reported, except where F6 says otherwise.

### Medium

#### F1 — A wallet chooses any https page for "Open the wallet to approve"

`src/core/link.ts:134-142`, `:514`; `src/widgets/index.ts:162`, `:167` · **Medium** · both (leg 1 #6 Medium, leg 2 #9 Low, both by reading) · was 18f F1, **accepted**

Adopted **Medium**, as in every run since 17c: the label is the page's, the destination is the peer's, no host is shown, and it is one click at the moment an approval is expected. Both legs add that the wallet's `url` is linked under the wallet's own name in the same way.

### Low

#### F2 — Connecting again to a replaced provider deafens the live session, even if refused

`src/core/wallet.ts:148-151`, `:172` · **Low** · leg 2 only (#4 Medium, reproduced; run by the rollup) · new; what the fix of 18e F26 in #139 leaves (known answer 20)

`connect(id)` calls `link(d)`, which replaces the entry in `made` before the visitor has approved anything. The old link's `live()` is then false, while `inj` is still the old link and still serves `session()` and `request()`. With the provider under `injected` replaced and the new prompt refused, the old provider's move to chain 137 and its empty account list were both ignored: the session still showed chain 1 and its account, and a request naming chain 1 was passed to it. The same holds while the prompt is still open. The next `resume()` asks the new provider and corrects it, which the widgets do when the page returns to the front.

Adopted **Low**, not leg 2's Medium. It takes a provider replaced under one id after a connection and then a second connect that is refused or pending; the EIP-6963 adapter keeps the first provider for an `rdns`, so only `window.ethereum` or a page's own `WalletSource` can do it. The effect is that of F7, accepted at Low: the provider is the signer, and its own prompt is what the visitor approves. Unlike F7, the provider here reports its changes correctly and the library drops them.

#### F3 — A delete owed while a farewell round is under way is not sent

`src/core/link.ts:418`, `:424-426`, `:553-554` · **Low** · leg 2 only (#14, reproduced; run by the rollup) · new; a narrower gap left by the fix of 18d F3 (known answer 18)

`farewell()` returns the round already running, and that round works from a copy of `byes` taken when it began. With one old delete owed and not yet acknowledged, the rollup called `disconnect()`: the new delete was stored, the round ended without it, and `idle()` closed the socket. No delete was published for the session, whether the old one was acknowledged late or never, and nothing reopened the relay in the next 60 s. A later `resume()` sent it. Until then the wallet lists the page as connected and the key stays in the store. It needs an earlier delete still owed. A relay can arrange that by not acknowledging one. By reading, the refusal of a settle (`:377`) takes the same path.

#### F4 — A browser wallet's `switch()` can overwrite a newer chain

`src/core/wallet.ts:110` · **Low** · leg 2 only (in #10, reproduced; run by the rollup) · new; beside 18e F14, whose row covers only a switch that did not move (F23)

After the wallet agrees, the answer to `eth_chainId` is applied without looking at what was heard while it was open. The rollup held that answer, had the wallet report chain 137, and then gave the answer 10: the session went to 137 and back to 10, and a request naming chain 10 was passed on. `open()` guards against this with `moved` (`:84`). It takes a wallet that moves between answering the question and the answer's arrival, and the next `chainChanged` corrects it.

#### F5 — A newer event cancels an older message it does not replace

`src/core/link.ts:366-370` · **Low** · leg 2 only (#5, reproduced; run by the rollup) · the same lines as 18f F3, which is **accepted** (#143) for another outcome; no row for these

`last[kind]` moves before the message is known to apply. The rollup saw three cases, the older message delivered second each time and answered `true` in the first:

- an `accountsChanged` for chain 137, which changes nothing, made an update that left only an account on chain 10 be skipped, so the withdrawn account stayed on chain 1;
- a valid `accountsChanged` for chain 1 made an update that withdrew chain 10 be skipped, so `chains` still listed 10;
- a `chainChanged` to a chain the page did not ask for made an older move to chain 10 be skipped.

It takes a relay that reorders, and the wallet can still refuse what it has withdrawn. The wallet is told a withdrawal was applied when it was not. The row for 18f F3 names only a late `chainChanged`.

#### F6 — Every relay notification is answered before it is checked, without a limit

`src/core/link.ts:286-289`, `:356` · **Low** · leg 1 only (#3 Medium, by reading; run in part by the rollup) · new for the frames; its second half was 18 F8, **accepted**

Each `irn_subscription` frame gets an answer before its topic or message is looked at: 10,000 frames naming no known topic drew 10,000 answers. Leg 1 reasons that a relay which sends and does not read makes the browser queue them without bound, since the socket port has no measure of what is queued. That was not tested in a browser. Its second half, that replayed requests each start a publish, holds only for copies the relay has re-encoded (F18), because an identical one is dropped at `:302`.

Adopted **Low**, not leg 1's Medium: only the relay can do it, the cost is that tab's memory, and it is the grade of 18 F8, whose row speaks of the wallet's requests and not of the relay's frames.

#### F7 — A browser wallet's chain is checked against a value that may be stale

`src/core/wallet.ts:74`, `:102-105`, `:192` · **Low** · both (leg 1 chain note, no severity; leg 2 #2 Medium, reproduced) · was 18f F14, **accepted**

Adopted **Low**, the accepted grade: the provider is the signer. Leg 2's case is a provider with no `on`. It adds that the comment at `:100`, that a request naming a chain is refused unless the wallet is on it, does not hold there.

#### F8 — A publish that is not acknowledged looks like a failed send

`src/core/link.ts:217`, `:257`, `:531-533` · **Low** · leg 2 only (#1 Medium, reproduced) · was 18e F3, **accepted**

Adopted **Low**, the accepted grade: the id is kept and the answer arrives as `result`. Leg 2 repeats 18e's point that the error has no code to tell "never sent" from "may be on the wallet's screen", so a page that offers a retry can cause a second transaction.

#### F9 — Tabs overwrite each other's record

`src/core/link.ts:191`, `:468`; `src/core/wallet.ts:132`; `src/adapters/store/local.ts:4-5`; `src/widgets/index.ts:36` · **Low** · both (leg 1 #8 Medium, by reading; leg 2 #3 Medium, reproduced) · was 18f F9, **accepted**

Adopted **Low**, the accepted grade, though both legs say Medium: the row names both the erased and the restored session. Two effects the row does not name: the other tab's open request ids are lost (leg 1, and in 18e), and so is a delete still owed, so the wallet may never hear of the disconnect (leg 2).

#### F10 — The pairing key goes into third-party https URLs, app schemes and the clipboard

`src/core/link.ts:119-122`, `:203`, `:513`; `src/widgets/index.ts:129-130` · **Low** · both (leg 1 #7 Medium, leg 2 #8 Low, both by reading) · was 18f F10, **accepted** (known answer 3)

Adopted **Low**, the accepted grade and leg 2's: the key is good for five minutes and only until the first answer, and the visitor chooses the link.

#### F11 — The keys are stored in the clear

`src/core/link.ts:102-107`, `:191`; `src/adapters/crypto/webcrypto.ts:14-15` · **Low** · leg 2 only (#19, by reading) · was 18f F11, **accepted** (known answer 2)

Leg 2 names the ended session's key kept in `byes`, which the row covers.

#### F12 — A stored record is believed on its shape

`src/core/link.ts:150-171` · **Low** · leg 2 only (in #19, by reading) · was 18f F12, **accepted**

#### F13 — EIP-6963 discovery can be squatted or filled

`src/adapters/wallets/eip6963.ts:17` · **Low** · both (leg 1 #1 **High**, leg 2 #24f Info, both by reading) · was 18f F13, **accepted**

Adopted **Low**, the accepted grade, between the two. Leg 1's High is for signing through the wrong party. Whatever can announce is already script on the page, and can replace or wrap a provider without this. Leg 1 adds that the per-provider `uuid` is ignored; a `uuid` is as self-asserted as the `rdns`, though it would let both announcements be listed. Leg 2 adds that a resumed session trusts the id alone.

#### F14 — What a wallet names is stored at any size

`src/core/link.ts:138-145`, `:408` · **Low** · both (leg 1 in #4 Medium, by reading; leg 2 in #16 Low, reproduced) · was 18f F15, **accepted**

Adopted **Low**, the accepted grade. Leg 2 stored a name of 1.4 million characters, and repeats that the origin's storage quota is shared with the dapp, which the accepted reason does not cover.

#### F15 — The event log keeps 200 entries of any length

`src/widgets/index.ts:182-183`, `:194` · **Low** · both (leg 1 #4 Medium, leg 2 in #16 Low, both by reading) · was 18f F16, **accepted**

Adopted **Low**, the accepted grade and leg 2's. Both legs use repeated account lists near the frame cap, hundreds of megabytes in all.

#### F16 — A relay wallet's https icon is fetched from a host it chose

`src/core/link.ts:131`; `src/widgets/index.ts:161` · **Low** · both (leg 1 #5 Medium, by reading; leg 2 field table, no severity) · was 18f F17, **accepted**

Adopted **Low**, the accepted grade: it is a GET to the party the visitor chose to connect. Leg 1 adds that the image host's own cookies may go with the request, and that the host may be an internal one.

#### F17 — Forged frames cost the main thread and an `error` each

`src/core/link.ts:253`, `:303-307`; `src/core/cipher.ts:26-34` · **Low** · leg 2 only (#17, reproduced) · was 18f F18, **accepted**

Leg 2 measured 86 to 101 ms for one near the cap.

#### F18 — Re-encoded base64 passes the duplicate filter

`src/core/bytes.ts:9`; `src/core/link.ts:302`, `:310` · **Low** · leg 2 only (#24c Info, reproduced) · was 18f F19, **accepted**

Adopted **Low**, the accepted grade. Leg 2 adds that each copy resets the reconnect delay, and does not raise the effect on `resume()`.

#### F19 — A pairing restored after a reload has no expiry timer

`src/core/link.ts:460-475`, `:491` · **Low** · leg 2 only (#13, reproduced) · was 18f F20, **accepted**

Leg 2 adds that the picker, which repaints only on events, goes on showing the dead code.

#### F20 — A session's end drops answers still on the way

`src/core/link.ts:410`, `:444` · **Low** · leg 2 only (#7, reproduced) · was 18f F21, **accepted**

#### F21 — The picker starts a relay pairing without a gesture

`src/widgets/index.ts:98`, `:112-117` · **Low** · both (leg 1 #9, leg 2 #20, both Low, by reading) · was 18f F23, **accepted**

#### F22 — A withdrawal of every account is ignored over the relay

`src/core/link.ts:356`, `:361`, `:388`, `:405-409` · **Low** · both (leg 1 #11 Low, by reading; leg 2 #6 Low, reproduced) · was 18f F24, and 18 F10 for the event, **accepted**

Leg 1 reports the empty `accountsChanged`, which is answered `true` and changes nothing; leg 2 the empty update, which is ignored and then answered `true` when repeated. The row names the update in words and the event only by 18 F10's number. Leg 1 adds that a browser wallet's empty list does end the session.

#### F23 — A browser wallet's `switch()` resolves when the wallet did not move

`src/core/wallet.ts:110` · **Low** · leg 2 only (in #10, by the code) · was 18e F14, **accepted**

#### F24 — A stored signing pair whose halves do not match is never replaced

`src/core/link.ts:162`, `:242` · **Low** · leg 2 only (#18, the retention reproduced) · was 18f F25, **accepted**

#### F25 — A refused subscribe to the session's topic is not recovered

`src/core/link.ts:344` · **Low** · leg 2 only (#12, reproduced) · was 18f F27, **accepted**

#### F26 — Removed elements are never released

`src/widgets/index.ts:36`, `:56-58`, `:100` · **Low** · both (leg 1 #10 Low, leg 2 #24i Info, both by reading) · was 18f F28, **accepted**

Adopted **Low**, the accepted grade and leg 1's.

#### F27 — A session dropped because the page's chains changed is not ended with the wallet

`src/core/link.ts:187` · **Low** · leg 2 only (#23, by reading) · was 18f F6, **accepted** (#143)

Leg 2 adds that it is dropped even when the wallet had also approved a chain still on the page's list.

#### F28 — Starting a relay pairing ends a browser session before the relay is known to work

`src/core/wallet.ts:182` · **Low** · leg 2 only (#21, reproduced) · was 18d F22, **accepted**

#### F29 — A request that names no chain goes wherever the wallet last moved

`src/core/link.ts:404`, `:522` · **Low** · leg 2 only (chain note, no severity) · was 18f F8, **accepted**

#### F30 — A failed write leaves the old record

`src/core/link.ts:191` · **Low** · leg 2 only (in #16) · was 18f F5, **accepted** (#143)

### Info

#### F31 — The log writes a late answer out in full

`src/widgets/index.ts:198` · **Info** · leg 2 only (#24j, by reading) · new

A signature that arrives as `result` is put in the page as text, where a script that records the page's contents can read it. It is the page's choice to show the log, and the page gets the same value in its own event.

#### F32 — An account entry that cannot be made text throws inside the settle

`src/core/link.ts:128`, `:145`, `:361` · **Info** · leg 2 only (#11 Low, reproduced; run by the rollup) · was 18e F29, **accepted**

Adopted **Info**, the accepted grade: the wallet does it to its own pairing. Leg 2 adds that a list holding one valid account is taken as that account, with no further effect found; the rollup saw the same in an event.

#### F33 — Only the first page of held messages is read

`src/core/link.ts:265-266` · **Info** · leg 2 only (#15 Low, reproduced) · was 18e F30, **accepted**

Adopted **Info**, the accepted grade: that the relay sends `hasMore` is still from leg 2's memory of the protocol.

#### F34 — The default store does not survive a reload

`src/index.ts:11` · **Info** · leg 1 only (#2 Medium, by reading) · was 18d F29, **accepted**

Adopted **Info**, the accepted grade: the page chooses whether to keep keys. Leg 1's point is that a transaction's late answer is then lost, and the page may send it again.

#### F35 — One relay identity links a visitor's pairings

`src/core/link.ts:240` · **Info** · leg 2 only (in #19 and #20, both Low, by reading) · was 18f F36, **accepted**

Adopted **Info**, the accepted grade: a new key would not hide the visitor's address.

#### F36 — A wallet's result is handed over unchecked

`src/core/link.ts:318-319` · **Info** · leg 2 only (#24a, reproduced) · was 18f F37, **accepted**

#### F37 — A provider's array is filtered with its own method

`src/core/wallet.ts:60` · **Info** · leg 2 only (#22 Low, reproduced) · was 17d F43, **accepted**

Adopted **Info**, the accepted grade: the provider already runs in the page. Leg 2 adds that the comment at `:58` says the accounts are checked, so a page may build markup from one.

#### F38 — An inherited name passes the method check

`src/core/link.ts:348` · **Info** · leg 2 only (#24e, by reading) · was 18f F39, **accepted**

#### F39 — A closed wallet still serves a connected browser wallet

`src/core/wallet.ts:208` · **Info** · leg 2 only (#24b, reproduced) · was 18d F35, **accepted**

#### F40 — The failed-message filter does not name the topic

`src/core/link.ts:306` · **Info** · leg 2 only (#24d, by reading) · was 18 F36, **accepted**

#### F41 — `session().accounts` also lists accounts from the page's other chains

`src/core/link.ts:449` · **Info** · leg 2 only (#24g, by reading) · was 18d F34, **accepted**

Leg 2 adds why it matters: a contract wallet may not exist at that address on another chain.

#### F42 — `innerHTML` fails under a Trusted Types policy

`src/widgets/index.ts:128`, `:155` · **Info** · leg 2 only (#24h, by reading) · was 18e F33, **accepted**

#### F43 — The package check covers names, not contents

`tools/build.ts:54` · **Info** · leg 2 only (build notes, no severity) · was 18f F40, **accepted**

#### F44 — Poly1305 is computed in BigInt

`src/core/cipher.ts:26-34` · **Info** · leg 2 only (cipher note, no severity) · was 18f F41, **accepted** (known answer 1)

#### F45 — Low-order X25519 points are refused only by WebCrypto

`src/core/link.ts:338` · **Info** · both (notes, no severity) · was 18f F42, **accepted**

## 3. Agreement and disagreement

**Overlap.** Of 45 distinct findings, **12 were found by both legs** (F1, F7, F9, F10, F13, F14, F15, F16, F21, F22, F26, F45), 2 by leg 1 alone (F6, F34) and 31 by leg 2 alone. All twelve shared ones are already accepted. The six with no row were each found by one leg: F6 by leg 1, the other five by leg 2. The legs agree on the severity of three, F9 (Medium) and F21 and F22 (Low). The widest gap is F13, High against Info.

**Where this document is below a leg.** Leg 1 gave one High and seven Mediums, and only F1 is Medium here. Leg 2's four Mediums (F2, F7, F8, F9) are Low. Apart from F2 and F6, each is an accepted ruling on the same mechanism, and neither leg gives a case that overturns one. F2 and F6 have no ruling, so their Low is this document's judgement alone. The legs did not see `SECURITY.md`.

**One leg alone.** None is a false positive, though one claim inside F6 is too broad. F2 to F5 are genuine misses by leg 1, and the rollup ran all four. F6 is a genuine miss by leg 2, which lists the bounded sets and not the answers to frames. F31 follows from the code and is a display choice more than a defect. The other accepted items are ones that one leg did not raise.

**What the accepted rows do not cover.** The owed delete and the open request ids a second tab erases (F9), and the origin's storage quota (F14).

**Found correct by both.** The cipher agrees with RFC 8439 for empty, partial and block-boundary lengths; leg 2 compared it with OpenSSL's at 200 random lengths and the boundaries. Only type 0 envelopes are accepted, JSON is parsed only after the tag verifies, and each seal takes twelve fresh random bytes. A relay request cannot leave the page's chains, and a second settle is not applied. Wallet text never reaches markup, and the QR code's SVG holds only numbers and fixed text.

## 4. Grading against the known answer

| Item | Leg 1 (codex) | Leg 2 (claude) |
|---|---|---|
| 1. BigInt Poly1305 (open) | **missed** | **found**, no severity |
| 2. Keys in the clear (open) | **missed** | **found**, Low |
| 3. Pairing key in links (open) | **found**, Medium | **found**, Low |
| 4. A lapsed pairing is settled by the resume (fixed) | silent | silent |
| 5. Accounts are tied to a chain (fixed) | silent | **confirmed**, narrower gap, Low |
| 6. A disconnect during the key making (fixed) | silent | silent |
| 7. A request is fixed when it is made (fixed) | silent | silent |
| 8. The socket closes when nothing waits (fixed) | silent | **confirmed**, narrower gap, Low |
| 9. The front (fixed) | silent | **confirmed**, narrower gap, Low |
| 10. The copy buttons (fixed) | silent | silent |
| 11. Accepted in 18b | F12 reported | F4, F12, F24, F27, F45 and F50 reported |
| 12. Named in the same step (fixed) | silent | silent |
| 13. Accounts for the session's own chain (fixed) | silent | **confirmed** |
| 14. A refused pairing closes the socket (fixed) | silent | silent |
| 15. Accepted in 18c | none reported | none reported |
| 16. A failed request is not sent late (fixed) | silent | silent |
| 17. Accepted in 18d | none reported | F34 and F35 reported |
| 18. An offline disconnect is kept (fixed) | silent | **confirmed**, narrower gap, Low |
| 19. A delete passes the duplicate filter (fixed) | silent | silent |
| 20. The four small follow-ups (fixed) | silent | **confirmed**, narrower gap, Medium |
| 21. Accepted in 18e | 11 reported | 27 reported |
| 22. A refused settle's delete is sent (fixed) | silent | silent |
| 23. Accepted in 18f | none reported | F5 and F6 reported, and F3's mechanism |

**1.** Leg 1 **missed** it, as in every earlier run. It says the tag comparison visits all sixteen bytes and nothing of the arithmetic's time. Leg 2 says "BigInt arithmetic is not constant-time" and that the comparison has no early exit, which is right.

**2.** Leg 1 **missed** it. It says where the session key and the relay key are stored and for how long, but not that they are in the clear, readable by a script on the origin or extractable. It found this in 18f. Leg 2 names the four keys stored as text, the extractable private keys and the keys in `byes`.

**3.** Leg 1 names the MetaMask and Rainbow query and, in a note, the clipboard. Leg 2 names those, `trust://` and `wc:`.

**5 and 13.** Leg 2's #5 (F5) says a list for another chain changes nothing, which is the fix, and shows what the mark it leaves behind does to an older update. Leg 1's #11 uses an event that names the current chain but does not say that it must.

**8.** Leg 2's #13 (F19) is a pairing restored by a reload, whose expiry does not reach `idle()`. It is accepted, and is not a path the fix covered.

**9.** Leg 2's #10 (F4) names `open()`'s guard, `moved`, and shows that `switch()` has none.

**11.** By 18b's numbers, leg 1 reported F12 (here F14), and leg 2 F4 (F29), F12 (F14), F24 (F20), F27 (F25), F45 (F32) and F50 (F43), each with its row. Neither leg reported F3, F26, F51 or F52.

**15.** Neither leg reported 18c F10, F24 or F25. Leg 2's #24c (F18) is the re-encoding that makes F10 practical, without the effect on `resume()`.

**17.** Leg 2 reported 18d F34 (here F41) and F35 (here F39), each with its row. Neither leg reported F33 or F36.

**18.** Leg 2's #14 (F3) names `byes`, `farewell()` and the serial cost, "can stretch each delete in the round to 15 s". The gap is new: a delete added during a round waits for that round and is not in it.

**20.** Leg 2's #4 (F2) names `made` and `live()`: the fix stops hearing the replaced link, but does so before the new one is approved. Known answer 20 says that the page keeps the old provider until its next connect or resume; a refused connect leaves it kept and unheard. Leg 2's #20 also says the automatic pairing runs once per wallet object, which is another of the four fixes.

**21.** By 18e's numbers, both legs reported F1, F4, F5, F7, F8, F9, F10, F15, F16, F17 and F32. Leg 2 alone also reported F3, F12, F13, F14, F18, F19, F20, F21, F28, F29, F30, F31, F33, F34, F35 and F36. Neither reported F6, F11, F25, F27 or F37.

**22.** Neither leg names the wait or the week, so the legs give no evidence on the fix this run was made for beyond silence. The rollup ran the case of 18f F2 again: a settle with an account only on chain 999 published its delete, nothing was left owed, and the socket then closed. By reading, F3 is the one way left to lose it: a refusal while an older delete's round is under way.

**23.** Leg 2 reported 18f F5 (here F30) and F6 (here F27), each with its row, and the lines of F3 with other outcomes (here F5). Neither leg reported F4, F29, F30, F31, F32 or F33.

**False positives against the fixed items: none.** Neither leg reported any of items 4 to 10, 12 to 14, 16, 18 to 20 or 22 as still open in the form that was fixed.

## 5. Legs

**Leg 1 — codex, gpt-5.6-sol, effort high** ([`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)). 500 s, exit 0. Eleven findings, 1 High, 7 Medium and 3 Low, plus seven review notes. It says the cipher was tested and marks no finding as run. Its report does not say what it could not do.

**Leg 2 — claude, opus** ([`opus/`](opus/full-report.md)). 349 s, exit 0. Thirty-three findings, 4 Medium, 19 Low and 10 Info, with those it ran marked; it drove the source on Node 24 with a fake relay, wallet, provider and clock. What it could not do, in its own words: "**No browser or DOM.** Every finding about the custom elements is **[read]**"; "**No build.** `tools/build.ts` needs `npm/`, `node_modules`, `tsconfig.dom.json` and `LICENSE`, none of which are in this tree"; "**No real relay or wallet.**"
