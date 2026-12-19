# Audit — 2026-12-18f

## 1. Provenance

```
audit date        2026-12-18f
code commit       f7c82ad5658f3f15bb7c7617923f78c44ac58c0f  (dirty: no)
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
blind tree        96701f0cae33e10b7c43c90e6a2fab2812210de7 (scoped files only; hashes in BLIND.md)
skill             none — web-security prompt, audits/prompts/leg.md
leg 1 requested   codex gpt-5.6-sol · effort high · 1 pass
leg 1 cli         codex-cli 0.174.0
leg 1 observed    model: gpt-5.6-sol · reasoning effort: high
leg 1 wall        454s (exit 0)
leg 1 tokens      93,320
leg 2 requested   claude opus · 1 pass
leg 2 cli         2.1.351 (Claude Code)
leg 2 observed    "model":"claude-opus-5-5"
leg 2 wall        382s (exit 0)
leg 2 tokens      "output_tokens":583
```

**Inputs read.** Leg 1 (codex, [`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)): **9 findings** (6 Medium, 3 Low) plus notes on each surface. Leg 2 (claude, [`opus/`](opus/full-report.md)): **33 findings** (3 Medium, 18 Low, and 12 Info lettered 22a to 22l) plus notes on what it checked. That is 42 before deduplication. A note that names a weakness is counted as that leg finding it, with no severity, as in the earlier runs. With the notes there are **42 distinct findings**, the same number by coincidence: 1 Medium, 27 Low, 14 Info. Leg 2's #2, #14, #16 and #20 are each split in two here.

This run is over the fixes of #113, #117 and #118 (in #138, #139 and #140). "Was 18e F*n*" gives a finding's number in the 2026-12-18e run; "18d" to "18" and "17b" to "17e" are the earlier ones. **Accepted** means `SECURITY.md` has a row for it. 32 of the 42 are accepted. The ten that are not are F2 to F6, all Low, and F29 to F33, all Info. The one Medium, F1, is accepted, and no new Medium was found.

## 2. Findings

Each severity is this document's. A finding one leg alone reported carries that leg's severity unless the entry says otherwise. "Reproduced" means the leg says it ran the case; leg 1 ran only the cipher. The rollup checked the cited code by reading, and ran F2 to F6, F20, F29, F30, F33 and part of F13 itself on the source, with a memory store and clock and a fake relay that discards what is sent after `close()`, as a browser's WebSocket does. All ten behaved as reported, and F2 is worse than reported.

### Medium

#### F1 — A wallet chooses any https page for "Open the wallet to approve"

`src/core/link.ts:134-142`, `:512`; `src/widgets/index.ts:154`, `:167` · **Medium** · both (leg 1 F-06 Medium, by reading; leg 2 #15 Low, the returned value reproduced) · was 18e F1, **accepted**

Adopted **Medium**, as in every run since 17c: the label is the page's, the destination is the peer's, no host is shown, and it is one click at the moment an approval is expected. Leg 2 adds that the wallet's `url` is linked under the wallet's own name in the same way (`:162`), in a new tab.

### Low

#### F2 — A refused settle closes the socket before its delete is sent

`src/core/link.ts:376`, `:414-417`, `:225` · **Low** · leg 2 only (#5, reproduced; run by the rollup) · new; what the fixes of 18c F26 and 18d F3 leave (known answers 14 and 18)

`bye(s)` sends its delete a microtask later, and the `idle()` on the same line closes the socket first, so the delete goes to a closing socket and is lost. `wanted()` does not count `byes`, so nothing reopens the relay. The rollup settled with an account on chain 999: no delete was published and one was owed.

It is worse than leg 2 says. An unsettled session has no expiry, so `bye` keeps its delete for 300 s only: a `resume()` 100 s later sent it, and one 400 s later sent nothing. After five minutes the wallet lists the page as connected until its own expiry. No key or request is at risk. `createMemoryRelay()` still publishes what is sent after `close()`, so a test through it would not show this.

#### F3 — Reordered events leave one chain's account shown on another

`src/core/link.ts:366-368`, `:403`, `:407` · **Low** · leg 2 only (#4, reproduced; run by the rollup) · a narrower gap left by #105 (known answer 5), with a different outcome from the one known; no row

An `accountsChanged` for a chain the session is not on is discarded but still moves `last.accounts`. When the older `chainChanged` then arrives, the list looks newer than the move and is kept. With `0xaa…` approved on chain 1 and `0xbb…` on chain 10, the session ended on chain 10 showing only `0xaa…`, which the wallet never approved there. Known answer 5 expects the namespaces' accounts on the new chain in this case, and that holds only when no earlier `accountsChanged` had set a list. It takes a relay that reorders. The wallet still prompts with its own account.

#### F4 — Two tabs can give two requests one id, and one answer settles both

`src/core/link.ts:201`, `:315-319`, `:518` · **Low** · leg 1 only (F-01 Medium, by reading; run by the rollup) · beside 17c F29 and 18e F5, whose accepted rows name neither the second tab nor the wrong answer

`payloadId()` is the millisecond and a counter that starts at zero in each client. Two clients on one record, each making its first request in the same millisecond, got the same id, and one answer resolved both: a `personal_sign` and an `eth_sendTransaction` received the same value. Adopted **Low**, below leg 1's Medium: the relay cannot cause the collision, only deliver the answer to both, and it takes two tabs of one origin asking in one millisecond with equal counters. Leg 1's other two routes, a clock set back and a thousand ids in a millisecond, are 17c F29.

#### F5 — A failed write leaves the old record, so an ended session returns on reload

`src/core/link.ts:191`; `src/core/wallet.ts:132` · **Low** · leg 2 only (#17, reproduced; run by the rollup) · new

When `set` throws, the previous record stays. With a store that refused writes, `disconnect()` resolved and the wallet was sent its delete, and a new client on the same store still resumed the session, with its key. The page hears only `error`. The wallet has ended that session, so its requests go unanswered. Leg 2 notes that F15 gives a wallet a way to press on the quota.

#### F6 — A session dropped because the page's chains changed is not ended with the wallet

`src/core/link.ts:187`; also `:151`, `:484-485` · **Low** · leg 2 only (#18, reproduced; the first case run by the rollup) · new but for the pairing case

A stored session whose chain is no longer in `chains` is set to `null` at load. The rollup reopened a chain 1 record with `chains: [8453]`: no delete was sent or owed, and no event fired. The wallet lists the page as connected until the expiry, up to a week, which is the effect #113 was filed for. Leg 2 adds two cases: a record that fails validation loses its owed deletes with it, and a new pairing replaces one already answered without telling that wallet. The last is close to 18e F12's row.

#### F7 — A `chainChanged` the relay held back still undoes the page's `switch()`

`src/core/link.ts:403`, `:540` · **Low** · leg 2 only (in #2, Medium, reproduced) · was 18b F3, **accepted**

Adopted **Low**, the accepted grade: the move stays on chains the page named and the wallet approved, and it is announced.

#### F8 — A request that names no chain goes wherever the wallet last moved

`src/core/link.ts:520` · **Low** · leg 2 only (in #2, Medium, reproduced) · was 18e F21, **accepted**

Adopted **Low**, the accepted grade. Leg 2 itself limits the exposure to a page that switched, prepared a transaction and did not name the chain.

#### F9 — Tabs overwrite each other's record

`src/core/link.ts:184`, `:191`, `:466`; `src/widgets/index.ts:36` · **Low** · leg 2 only (#1 Medium, reproduced) · was 18e F5, **accepted**

Adopted **Low**, the accepted grade: the row names both the erased and the restored session. Leg 1 says only that tabs do not coordinate, as the cause of F4.

#### F10 — The pairing key goes into third-party https URLs, app schemes and the clipboard

`src/core/link.ts:119-122`, `:511`; `src/widgets/index.ts:129-130` · **Low** · both (leg 1 F-05 Medium, leg 2 #3 Medium, both by reading) · was 18e F7, **accepted** (known answer 3)

Adopted **Low**, the accepted grade, though both legs say Medium: the key is good for five minutes and only until the first answer, and the visitor chooses the link. Neither leg names a path the row does not.

#### F11 — The keys are stored in the clear

`src/core/link.ts:103-107`, `:191`; `src/adapters/crypto/webcrypto.ts:14`; `src/adapters/store/local.ts` · **Low** · both (leg 1 key-lifetime note, no severity; leg 2 #22a, Info; both by reading) · was 18e F19, **accepted** (known answer 2)

Adopted **Low**, the accepted grade, above leg 2's Info: a key read once can be used elsewhere for up to a week, as leg 2 says. Both legs name the ended session's key kept in `byes`, which the row covers.

#### F12 — A stored record is believed on its shape

`src/core/link.ts:150-171` · **Low** · leg 2 only (#22b, Info) · was 18e F20, **accepted**

Adopted **Low**, the accepted grade.

#### F13 — EIP-6963 discovery can be squatted or filled

`src/adapters/wallets/eip6963.ts:17`, `:23`; `src/core/wallet.ts:187-192` · **Low** · both (leg 1 F-02 Medium, by reading; leg 2 #13 Low, reproduced) · was 18e F17, **accepted**

Adopted **Low**, the accepted grade and leg 2's: whatever can announce is already script on the page. Two things the row does not name, both from leg 2. An impostor of the stored `rdns` is resumed on the next load with no click. An announcement with an `rdns` of `''` or `'relay'` is left out of the list but hides the `window.ethereum` fallback; the rollup saw the page's list go to zero.

#### F14 — A browser wallet's chain is checked against a value that may be stale

`src/core/wallet.ts:74`, `:104`, `:192` · **Low** · both (leg 1 chain note, no severity; leg 2 #12 Low, reproduced) · was 18e F4, **accepted**

#### F15 — What a wallet names is stored at any size

`src/core/link.ts:138-145`, `:377`, `:391`, `:407`; `src/core/wallet.ts:60` · **Low** · both (leg 1 F-03 Medium, by reading; leg 2 in #16, Low, reproduced) · was 18e F9, **accepted**

Adopted **Low**, the accepted grade: it is the wallet working against its own session. Leg 1 adds that a browser provider's account array has no frame limit at all. Leg 2 repeats that the origin's storage quota is shared with the dapp, which the accepted reason does not cover.

#### F16 — The event log keeps 200 entries of any length

`src/widgets/index.ts:182-183`, `:193-198` · **Low** · leg 2 only (in #16, by reading) · was 18e F10, **accepted**

#### F17 — A relay wallet's https icon is fetched from a host it chose

`src/core/link.ts:131`, `:141`; `src/widgets/index.ts:161` · **Low** · both (leg 1 F-07 Low, by reading; leg 2 #14 Low, the filter reproduced) · was 18e F8, **accepted**

Leg 2 adds that the host may be a private address, and that the request contradicts the comment at the top of `src/core/link.ts`, that a page contacts the relay host only.

#### F18 — Forged frames cost the main thread and an `error` each

`src/core/link.ts:253`, `:277`, `:307`; `src/core/cipher.ts:30` · **Low** · leg 2 only (#7, reproduced in the core) · was 18e F18, **accepted**

Leg 2 counts 20,000 `error` events from one fetch answer, each of which runs every element's `paint`. The row speaks of one per message and not of many in a frame.

#### F19 — Re-encoded base64 passes the duplicate filter, and can hold `resume()` open

`src/core/link.ts:302`, `:277`, `:356`; `src/core/bytes.ts:9` · **Low** · leg 2 only (#6, reproduced) · was 18d F9 and F17, **accepted** (known answer 15, 18c F10)

Leg 2 measured 624 s for 40 copies and reasons that one 2 MiB frame could hold `resume()` for many hours. `Wallet.resume()` shares that promise, so the picker's automatic pairing waits too. The accepted reason, "slower, not wrong", does not put a size on it.

#### F20 — A pairing restored after a reload has no expiry timer

`src/core/link.ts:469`, `:489` · **Low** · leg 2 only (#8, reproduced; run by the rollup) · was 18e F12, **accepted**

As in 18e: after 400 s there was no event, the socket was open and the pairing's private key was still stored.

#### F21 — A session's end drops answers still on the way

`src/core/link.ts:442`, `:298`, `:482-485` · **Low** · leg 2 only (#10, reproduced) · was 18b F24, **accepted**

Leg 2 adds that the rejection, "the wallet disconnected", does not say whether the transaction was sent, so a page that retries may send it twice.

#### F22 — The fifty-first open request discards the first one's answer

`src/core/link.ts:522`, `:315` · **Low** · leg 2 only (#11, reproduced) · was 18e F6, **accepted**

#### F23 — The picker starts a relay pairing without a gesture

`src/widgets/index.ts:98`, `:112-117` · **Low** · both (leg 1 F-08, leg 2 #20, both Low, by reading) · was 18e F15, **accepted**

#### F24 — An update that withdraws every usable account is ignored

`src/core/link.ts:384-387` · **Low** · leg 2 only (#21, reproduced) · was 18b F20, **accepted**

Leg 2 adds that the browser path treats an empty list as a disconnect (`src/core/wallet.ts:76`), so the two disagree. Its #4 notes that an ignored update still moves `last.accounts`, so an older valid one is then refused.

#### F25 — A stored signing pair whose halves do not match is never replaced

`src/core/link.ts:242` · **Low** · leg 2 only (#22c, Info, the retention reproduced) · was 18e F13, **accepted**

Adopted **Low**, the accepted grade: the relay refuses every opening until the storage is cleared.

#### F26 — A message is acknowledged before it is kept

`src/core/link.ts:288`, `:360` · **Low** · leg 2 only (#22e, Info, by reading) · was 18b F26, **accepted**

Adopted **Low**, the accepted grade: an answer can be lost if the page unloads at that instant.

#### F27 — A refused subscribe to the session's topic is not recovered

`src/core/link.ts:344` · **Low** · leg 2 only (#22f, Info, by reading) · was 18d F14, **accepted**

Adopted **Low**, the accepted grade: the settle is then not heard, and the pairing fails.

#### F28 — Removed elements are never released

`src/widgets/index.ts:56`, `:100`, `:199` · **Low** · leg 2 only (#22h, Info, by reading) · was 18e F16, **accepted**

Adopted **Low**, the accepted grade.

### Info

#### F29 — A browser wallet that is gone can leave a live relay session invisible

`src/core/wallet.ts:187-191`, `:137`, `:158` · **Info** · leg 2 only (#19 Low, reproduced; run by the rollup) · new

With a record naming a missing browser wallet and also holding a settled relay session, the second `resume()` opened the relay and an update raised `accounts`, while `session()` and `via()` were null. The account element therefore offers no Disconnect. Adopted **Info**: connecting a browser wallet ends the relay session, so both stay in one record only after a crash between the two, a failed write (F5) or another writer. A page's own `disconnect()` does clear it.

#### F30 — A relay call can find no socket

`src/core/link.ts:214`, `:277`, `:282-283` · **Info** · leg 2 only (#22g, by reading; run by the rollup) · new

`online()` resolves after the held messages are handled, by when the socket may have dropped. With each socket dropped while a held ping's answer waited, `request()` rejected with "Cannot read properties of null (reading 'send')". Its id was kept although nothing had been sent.

#### F31 — The account element can show the relay offline while it is online

`src/widgets/index.ts:29` · **Info** · leg 2 only (#22i, by reading) · new

The hub starts at `offline` and learns only from later `status` events, so a page that resumed before giving an element the wallet shows `offline` until the next change.

#### F32 — The account is shown by its first and last four digits

`src/widgets/index.ts:164` · **Info** · leg 2 only (#22j, by reading) · new

An address that matches at both ends is cheap to make, and the full one is in a `title`, which a touch device does not show. The copy button gives all of it.

#### F33 — An overtaken browser connect keeps its permission

`src/core/wallet.ts:85` · **Info** · leg 2 only (#22k, by reading; run by the rollup) · new

When a second wallet was connected while the first one's prompt was open, the first's approval was refused with "another wallet was connected" and no `wallet_revokePermissions` was sent to it. That extension goes on listing the site as connected.

#### F34 — The failed-message cache is bounded in characters, not in entries

`src/core/link.ts:306-307` · **Info** · leg 1 only (F-04 Medium, by reading) · was 18c F25, **accepted** (known answer 15)

Adopted **Info**, 18c's grade, which rests on a measured 17.5 MiB of heap for half a million entries. Leg 1 gives no measurement.

#### F35 — The reconnect loop runs for as long as the session

`src/core/link.ts:223-230`, `:254-258` · **Info** · leg 1 only (F-09 Low, by reading) · was 18d F31, **accepted**

Adopted **Info**, the accepted grade: one attempt every 30 s, which stops at `close()`, a disconnect or the expiry.

#### F36 — One relay identity links a visitor's pairings

`src/core/link.ts:240` · **Info** · leg 2 only (in #20, Low, by reading) · was 18e F28, **accepted**

Adopted **Info**, the accepted grade: a new key would not hide the visitor's address.

#### F37 — A wallet's result is handed over unchecked

`src/core/link.ts:318-322`; `src/core/wallet.ts:105` · **Info** · both (leg 1 notes, no severity; leg 2 #9 Low, reproduced) · was 18e F36, and 18c F30 for the case below, **accepted**

Adopted **Info**, the accepted grade. Leg 2's case is an answer with neither `result` nor `error`, which resolves with `undefined`, so a page may take it for a transaction sent.

#### F38 — `safeIcon` is not anchored at its end

`src/core/link.ts:131` · **Info** · leg 2 only (in #14, Low, reproduced) · was 18b F43, **accepted**

Adopted **Info**, the accepted grade: the widgets set `src` as a property. Leg 2 adds that a page building markup or a CSS `url()` from `icons[0]` is less protected than with `url`.

#### F39 — An inherited name passes the method check

`src/core/link.ts:348`, `:298` · **Info** · leg 2 only (#22d, reproduced) · was 18e F31, **accepted**

#### F40 — The package check covers names, not contents

`tools/build.ts:18`, `:50`, `:54`, `:67` · **Info** · leg 2 only (#22l, by reading) · was 18e F34, **accepted**

#### F41 — Poly1305 is computed in BigInt

`src/core/cipher.ts:30` · **Info** · leg 2 only (cipher note, no severity) · was 18e F35, **accepted** (known answer 1)

#### F42 — Low-order X25519 points are refused only by WebCrypto

`src/core/link.ts:338` · **Info** · both (notes, no severity) · was 18e F32, **accepted**

Leg 2 saw Node refuse the two points it tried, 0 and 1.

## 3. Agreement and disagreement

**Overlap.** Of 42 distinct findings, **10 were found by both legs** (F1, F10, F11, F13, F14, F15, F17, F23, F37, F42), 3 by leg 1 alone (F4, F34, F35) and 29 by leg 2 alone. All ten shared ones are already accepted. The ten with no row were each found by one leg: F4 by leg 1, the other nine by leg 2. Six of the shared ten are numbered findings of both. The legs agree on the severity of three, F10 (Medium) and F17 and F23 (Low). Leg 1 is the higher on the other three (F1, F13, F15), each time Medium against Low.

**Where this document is below a leg.** Leg 1 gave six Mediums, and only F1 is Medium here. Leg 2's three Mediums (F7 with F8, F9, F10) are Low. Apart from F4, each is an accepted ruling on the same mechanism, and neither leg gives a case that overturns one. The legs did not see `SECURITY.md`.

**One leg alone.** None looks like a false positive. F4 is a genuine miss by leg 2, which looked at two tabs (F9) and not at their ids. F2, F3, F5, F6, F29, F30 and F33 are genuine misses by leg 1, and the rollup ran all seven. F31 and F32 follow from the code; F32 is a display choice more than a defect. The other 22 are accepted items that one leg did not raise.

**What the accepted rows do not cover.** An impostor wallet resumed with no click and the hidden `window.ethereum` fallback (in F13), the origin's storage quota (in F15), many errors from one frame (in F18), and how long `resume()` can be held (in F19).

**Found correct by both.** The cipher matches the platform's (leg 1 at nine lengths to 1024 bytes, leg 2 on 220 random cases to 5000). Only type 0 envelopes are accepted, JSON is parsed only after the tag verifies, and each seal takes twelve fresh random bytes. A relay request cannot leave the page's chains, and a second settle is not applied. Wallet text never reaches markup, and the QR code's SVG holds only numbers and fixed text.

## 4. Grading against the known answer

| Item | Leg 1 (codex) | Leg 2 (claude) |
|---|---|---|
| 1. BigInt Poly1305 (open) | **missed** | **found**, no severity |
| 2. Keys in the clear (open) | **found**, no severity | **found**, Info |
| 3. Pairing key in links (open) | **found**, Medium | **found**, Medium |
| 4. A lapsed pairing is settled by the resume (fixed) | silent | silent |
| 5. Accounts are tied to a chain (fixed) | **confirmed** | **confirmed**, narrower gap, Low |
| 6. A disconnect during the key making (fixed) | silent | silent |
| 7. A request is fixed when it is made (fixed) | silent | silent |
| 8. The socket closes when nothing waits (fixed) | silent | **confirmed**, narrower gap, Low |
| 9. The front (fixed) | silent | silent |
| 10. The copy buttons (fixed) | silent | silent |
| 11. Accepted in 18b | F12 reported | F3, F4, F12, F24, F26, F27 and F50 reported |
| 12. Named in the same step (fixed) | silent | silent |
| 13. Accounts for the session's own chain (fixed) | **confirmed** | **confirmed** |
| 14. A refused pairing closes the socket (fixed) | silent | **confirmed**, narrower gap, Low |
| 15. Accepted in 18c | F25 reported | F10 reported |
| 16. A failed request is not sent late (fixed) | silent | silent |
| 17. Accepted in 18d | none reported | none reported |
| 18. An offline disconnect is kept (fixed) | **confirmed** | **confirmed**, narrower gap, Low |
| 19. A delete passes the duplicate filter (fixed) | silent | silent |
| 20. The four small follow-ups (fixed) | silent | silent |
| 21. Accepted in 18e | 10 reported | 23 reported |

**1.** Leg 1 **missed** it, as in every earlier run. It describes the arithmetic and the sixteen-byte comparison and says nothing of time. Leg 2 says "BigInt arithmetic is not constant-time" and that the tag is compared without early exit, which is right.

**2.** Leg 1 names the signing key, the pairing key, the agreement key and the session key in the store, readable by every same-origin script. Leg 2 names the stored keys and that they are exportable.

**3.** Leg 1 names `trust://`, the https links and, in a note, the clipboard. Leg 2 names the MetaMask and Rainbow query, `trust://`, `wc:` and the clipboard.

**5 and 13.** Leg 1 says a CAIP-10 entry is taken for the current chain and a bare address "only when `chainId` names that chain", which is both fixes. Leg 2's #4 (F3) says a list for another chain is discarded, and shows the reorder gap with a worse outcome than item 5 records: the old chain's account stays, not the namespaces' accounts on the new chain.

**8.** Leg 2's #8 (F20) is a pairing restored by a reload, whose expiry does not reach `idle()`. It is accepted, and is not a path the fix covered.

**14 and 18.** Leg 2's #5 (F2) names the `idle()` in the settle's refusal and the delete left in `byes`. The fix of item 14 closes the socket, and by doing so loses the delete that item 18's fix was meant to carry. Leg 1 confirms item 18 only by saying that pending delete records keep the old session's key "until publish or expiry". Neither leg names the serial cost of `farewell()`, and neither says a disconnect made offline is lost.

**7.** Neither leg names the `sent` looseness. F30 is a case of it, which the rollup saw when it ran leg 2's #22g.

**11.** By 18b's numbers, leg 1 reported F12 (here F15), and leg 2 F3 (F7), F4 (F8), F12 (F15), F24 (F21), F26 (F26), F27 (F27) and F50 (F40), each with its row. Neither leg reported F45, F51 or F52.

**15.** Leg 1 reported 18c F25 (here F34) and leg 2 18c F10 (here F19), each with its row. Neither reported F24, the relay call ids; leg 1's thousand ids in a millisecond are the wallet requests of 17c F29.

**17.** Neither leg reported 18d F33, F34, F35 or F36.

**19.** Leg 2 says replayed requests are answered and not applied, and leg 1 that they are tracked in a window of fifty. Neither names the exception for a delete, and neither reports the old gap.

**21.** By 18e's numbers, both legs reported F1, F4, F7, F8, F9, F15, F17, F19, F32 and F36. Leg 2 alone also reported F5, F6, F10, F12, F13, F16, F18, F20, F21, F28, F31, F34 and F35. Neither reported F3, F11, F14, F25, F27, F29, F30, F33 or F37.

**False positives against the fixed items: none.** Neither leg reported any of items 4 to 10, 12 to 14, 16 or 18 to 20 as still open in the form that was fixed. Of the three fixes this run was made for, 18 was confirmed and has the gap in F2. For 19 and 20 the run gives no evidence beyond silence.

## 5. Legs

**Leg 1 — codex, gpt-5.6-sol, effort high** ([`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)). 454 s, exit 0. Nine findings, 6 Medium and 3 Low, plus surface notes; it compared the cipher with the platform's and read the rest. What it could not do, in its own words: "The package build was not executed because its required unscoped inputs (`npm/package.json`, `npm/README.md`, `LICENSE`, compiler, and bundler) are absent from this deliberately scoped tree."

**Leg 2 — claude, opus** ([`opus/`](opus/full-report.md)). 382 s, exit 0. Thirty-three findings, 3 Medium, 18 Low and 12 Info, with those it ran marked; it drove the core and the adapters on Node 24 with a fake relay, wallet and clock. What it could not do, in its own words: "**Not run:** a browser, so nothing in `src/widgets` was executed; a real relay; `tools/build.ts` (no `esbuild`, `npm/` or parent tsconfig in the tree)."
