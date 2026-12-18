# Audit — 2026-12-18c

## 1. Provenance

```
audit date        2026-12-18c
code commit       6d3bc4c484d6a0fdaf399068c13141829740146c  (dirty: no)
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
blind tree        ec7406d95a14fe3739a5e78f1301a3e0e520e761 (scoped files only; hashes in BLIND.md)
skill             none — web-security prompt, audits/prompts/leg.md
leg 1 requested   codex gpt-5.6-sol · effort high · 1 pass
leg 1 cli         codex-cli 0.174.0
leg 1 observed    model: gpt-5.6-sol · reasoning effort: high
leg 1 wall        463s (exit 0)
leg 1 tokens      96,319
leg 2 requested   claude opus · 1 pass
leg 2 cli         2.1.351 (Claude Code)
leg 2 observed    "model":"claude-opus-5-5"
leg 2 wall        351s (exit 0)
leg 2 tokens      "output_tokens":622
```

**Inputs read.** Leg 1 (codex, [`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)): **12 findings** (1 High, 8 Medium, 3 Low) plus notes on surfaces with no further finding. Leg 2 (claude, [`opus/`](opus/full-report.md)): **26 findings** (2 Medium, 17 Low, 7 Info) plus notes on what it checked. That is 38 findings before deduplication and **33 distinct findings** after it: 1 Medium, 22 Low, 10 Info. As in the earlier runs, a note that names a weakness is counted as that leg finding it, with no severity. Leg 2's finding 1 is two findings here (F2 and F4).

This run is over the fixes of the 2026-12-18b run (#102, in #104 and #105). "Was 18b F*n*" gives a finding's number in that run; "18" and "17c" to "17e" are the earlier ones. **Accepted** means `SECURITY.md` has a row for it. 28 of the 33 are accepted, in whole or in part. The five that are not are F2, F3, F24, F25 and F26, none above Low. **This run found no new Medium.**

## 2. Findings

Each severity is this document's. A finding one leg alone reported carries that leg's severity unless the entry says otherwise. "Reproduced" means leg 2 says it ran the case; leg 1 ran nothing. The rollup checked the cited code by reading, and ran F2, F3, F4, F10, F24, F25 and F26 itself through the memory adapters. The behaviour reported was there in all seven; where the cost was not what the leg gave it, the entry says so.

### Medium

#### F1 — A wallet chooses any https page for "Open the wallet to approve"

`src/core/link.ts:131`, `:134`, `:484`; `src/widgets/index.ts:162` · **Medium** · both (leg 1 Medium, leg 2 #11 Low) · was 18b F1, **accepted**

Adopted **Medium**, as in every run since 17c: the label is the page's, the destination is the peer's, no host is shown, and it is one click at the moment an approval is expected. Leg 2 adds that `tel://` passes as `native`.

### Low

#### F2 — A browser wallet's event in the gap before the record names it is lost

`src/core/wallet.ts:69`, `:76-77`, `:84`, `:89`, `:169` · **Low** · leg 2 only (#1 case c, Medium, reproduced; run by the rollup) · beside 18b F31's fix (known answer 9)

`open()` reads `heard` and `moved`, then sets `s`; `rec.via` is set in a later microtask. An event between the two finds `live()` false and is dropped, and nothing reads it afterwards. The rollup tried delays of 0 to 8 microtasks after the `eth_chainId` answer, and one, 2, lost the event. A move to chain 137 left the session on 1, and a withdrawal of every account left the account connected. Adopted **Low**, not Medium: the window is one microtask, so it takes a provider that emits in step with its own answer, and the wallet still prompts. F4's accepted reason, that nothing in the page can bind the provider, does not cover an event the page was given and dropped.

#### F3 — An account approved on one chain is shown as the account on another

`src/core/link.ts:400`, `:423` · **Low** · leg 2 only (#15, reproduced; run by the rollup) · what 18b F9's fix leaves (known answer 5)

A bare address now needs the event to name the session's chain, but a CAIP-10 entry needs only some page chain in the session. With the session on 1, `accountsChanged` carrying `eip155:10:0xbb…` made `accounts` `[0xbb…]` while `chain` stayed 1. The wallet had approved that address on 10 only. `Session.accounts` is a flat list, so after a settle it also holds the accounts of every page chain, the session's own chain's first.

#### F4 — A browser wallet's chain is checked against a value that may be stale

`src/core/wallet.ts:69`, `:74`, `:100-103` · **Low** · leg 2 only (#1 cases a and b, Medium, reproduced; run by the rollup) · was 18b F5, **accepted**

With a provider that has no `on`, or one whose `chainChanged` carries something unreadable (`{ chainId: '0x89' }`), a request naming chain 1 was sent while the provider was on 137. Adopted **Low**, the accepted grade: both need a provider that breaks EIP-1193, and the wallet still prompts. The unreadable event is a case the earlier runs did not name: the page is told of a change and keeps trusting the old chain.

#### F5 — Forged frames near 2 MiB occupy the main thread

`src/core/link.ts:248`, `:300`; `src/core/cipher.ts:26-34` · **Low** · both (leg 1 High, leg 2 #18 Low, reproduced) · was 18b F13, **accepted**

Leg 2 measured 77 to 93 ms for each frame, so a little over ten a second freeze the page. Adopted **Low**, the accepted grade, and not leg 1's High: only the relay or a holder of the topic can send them, nothing is accepted from one, and no key or signature is reached. Both legs make the point that this stops the page and not only the relay; the accepted row answers it.

#### F6 — A publish that is not acknowledged looks like a failed send

`src/core/link.ts:212`, `:252`, `:500` · **Low** · leg 2 only (#2 Medium, reproduced) · was 18b F8, **accepted**

A hostile relay is not needed: a phone that drops the socket as the wallet app comes forward gives "relay connection lost" at once. Adopted **Low**, the accepted grade: the late answer still arrives as `result`. Leg 2 says the client knows which case it is, from `sent`. That is only partly so, since `sent` is set before `publish()` runs (known answer 7).

#### F7 — A browser wallet's `switch()` resolves when the wallet did not move

`src/core/wallet.ts:108` · **Low** · leg 2 only (#3, reproduced) · was 18b F10, **accepted**

#### F8 — A stored record is believed on its shape

`src/core/link.ts:147-159`, `:180`, `:183` · **Low** · both (leg 1 Medium, leg 2 #24 Info, by reading) · was 18b F28 and F29, **accepted**

Leg 1 gives the whole case: a record with a chosen key and account becomes the session. Leg 2 gives three records that pass and then break the client: fifty very large `done` ids, a very large `last`, and a signing pair whose halves do not match. Adopted **Low**, the accepted grade: the writer is script on the origin, which can already read the keys and call `request()`.

#### F9 — Re-encoded base64 passes the duplicate filter

`src/core/link.ts:295`, `:303`, `:348`; `src/core/bytes.ts:9` · **Low** · both (leg 1 Medium, leg 2 #4 Low, reproduced) · was 18b F19, **accepted**

Twenty copies of one ping that differ in trailing spaces drew twenty replies, and one copy before each drop gave 36 connections in 300 s against 13. Adopted **Low**, the accepted grade: each copy costs one reply and no state changes.

#### F10 — The relay decides how long `resume()` takes

`src/core/link.ts:270`, `:445`; `src/core/wallet.ts:178` · **Low** · leg 2 only (#5, reproduced; run by the rollup) · was part of 18 F7, **accepted**

Held messages are handled in turn, and each request's reply waits up to 15 s for its acknowledgement. Leg 2 measured 386 simulated seconds for 40 copies of one message. The rollup measured 91 s and six sockets for 10. The front shares one resume, so every caller and the picker's own pairing wait too. The accepted row covers the re-encoding and does not name this wait.

#### F11 — A fetch answer over 2 MiB loops the reconnect

`src/core/link.ts:248`, `:260` · **Low** · leg 2 only (#6, reproduced) · was 18b F22, **accepted**

Leg 2 also recalls the `hasMore` flag that is not read (18b F47, **accepted**).

#### F12 — A refused subscribe to the session's topic is not recovered

`src/core/link.ts:337` · **Low** · leg 2 only (#7, reproduced) · was 18b F27, **accepted**

18b had this by reading only. Leg 2 ran it: the socket stayed open with no retry in 60 s.

#### F13 — A pairing restored after a reload has no expiry timer

`src/core/link.ts:445`, `:463` · **Low** · leg 2 only (#8, reproduced for the core) · was 18b F25, **accepted**

The widget goes on showing the dead code until some event repaints it, and the pairing's keys stay in the store until the next `resume()`.

#### F14 — Tabs overwrite each other's record

`src/core/link.ts:180`, `:187`; `src/adapters/store/local.ts:5` · **Low** · leg 2 only (#9, reproduced) · was 18b F7, **accepted**

#### F15 — What a wallet names is stored at any size

`src/core/link.ts:135-142`, `:372` · **Low** · leg 2 only (#10, reproduced) · was 18b F12, **accepted**

A name of 1,400,000 characters was accepted and stored.

#### F16 — The event log keeps 200 entries of any length

`src/widgets/index.ts:177-178`, `:189`, `:197` · **Low** · both (leg 1 Medium, leg 2 #25 Info, both by reading) · was 18b F11, **accepted**

Adopted **Low**, the accepted grade: the cost is that tab's memory. Leg 1 fills the log through the wallet's `accountsChanged`. Leg 2 fills it through the relay's error messages, so it does not take the wallet, and adds that bidirectional controls still pass.

#### F17 — The pairing key goes into third-party https URLs, an app scheme and the clipboard

`src/core/link.ts:117-118`, `:483`; `src/widgets/index.ts:125-126` · **Low** · both (leg 1 Low, leg 2 #12 Low, both by reading) · was 18b F16, **accepted** (known answer 3)

#### F18 — A relay wallet's https icon is fetched from a host it chose

`src/core/link.ts:128`; `src/widgets/index.ts:156` · **Low** · leg 2 only (#13, the fetch by reading) · was 18b F15, **accepted**

#### F19 — The picker starts a relay pairing without a gesture

`src/widgets/index.ts:109-113` · **Low** · both (leg 1 Low, leg 2 #14 Low, both by reading) · was 18b F18, **accepted**

Leg 2 adds that the sign-in key is kept, so the relay can link visits (18b F38, **accepted**).

#### F20 — A request that names no chain goes wherever the wallet last moved

`src/core/link.ts:383`, `:395`, `:492` · **Low** · leg 2 only (#16, by reading) · was 18b F4, **accepted**

#### F21 — EIP-6963 discovery can be squatted or filled

`src/adapters/wallets/eip6963.ts:17`; `src/core/wallet.ts:149`, `:181-184` · **Low** · both (leg 1 Medium, leg 2 #17 Low, both by reading) · was 18b F14, **accepted**

Adopted **Low**, the accepted grade. Leg 2 adds that a later load resumes the saved session with whoever announced the `rdns` first, without a prompt, and that the case that matters is a second extension.

#### F22 — The keys are stored in the clear

`src/core/link.ts:187`; `src/adapters/crypto/webcrypto.ts:14-15`; `src/adapters/store/local.ts:5` · **Low** · both (leg 1 key-lifetime note, no severity; leg 2 #19 Low, by reading) · was 18b F17, **accepted** (known answer 2)

Leg 2 adds that the pairing's private key is kept after the session key is made, which lasts until the settle or the pairing's end.

#### F23 — Removed elements are never released

`src/widgets/index.ts:36`, `:98`, `:112` · **Low** · leg 2 only (#22 Info, by reading) · was 18b F35, **accepted**

Adopted **Low**, 18b's grade. New here: a `<wc44-connect>` removed while its automatic pairing is still waiting on the resume starts that pairing anyway, because `:112` checks only that its wallet is the same. The accepted row does not name that.

### Info

#### F24 — Relay call ids repeat after a thousand calls in one clock reading

`src/core/link.ts:210`, `:212` · **Info** · leg 1 only (Medium, by reading; run by the rollup) · the relay's side of 17c F29, whose accepted row covers wallet requests

With the clock held still, 1,010 respaced copies of one ping made 1,017 calls in all under 1,000 ids. A waiter whose id is taken again never settles: its own timer finds the id and rejects the newer call. Adopted **Info**, 17c F29's grade: it takes a thousand calls in one clock reading, and the calls a relay can provoke are replies, which the page does not wait on. A page's own `connect()` or `disconnect()` would have to fall in the same reading to hang; a request still ends at its five minutes.

#### F25 — The failed-message cache is bounded in characters, not in entries

`src/core/link.ts:299-300` · **Info** · leg 1 only (Medium, by reading; run by the rollup)

The mechanism is right: 524,288 invalid messages of four to six characters were each delivered in a frame of its own. Adopted **Info** because of the measured cost: the heap grew by 17.5 MiB in Node 24, for half a million frames. Each frame also emits `error`, which is F5's cost.

#### F26 — The socket stays open after a refused or declined pairing

`src/core/link.ts:328`, `:368` · **Info** · leg 2 only (#21, the settle reproduced, the decline by reading; the settle run by the rollup) · what 18b F39's fix leaves (known answer 8)

Neither branch calls `idle()`. After a settle that offered only chain 137, the socket was still open 400 s later with no session and no pairing. The pairing's expiry timer does not help, because the pairing is already gone.

#### F27 — The default store does not survive a reload

`src/index.ts:11` · **Info** · leg 1 only (Medium, by reading) · was 17d F35, **accepted**

Adopted **Info**, the accepted grade: the page chooses whether to keep keys.

#### F28 — The reconnect loop runs for as long as the session

`src/core/link.ts:218-224`, `:266` · **Info** · leg 1 only (Low, by reading) · was 18b F37, **accepted**

Adopted **Info**, the accepted grade: one attempt every 30 s at most.

#### F29 — Each extend leaves a timer

`src/core/link.ts:409` · **Info** · leg 2 only (#20, reproduced) · was in 18b F42, **accepted**

#### F30 — An answer with neither a result nor an error resolves with `undefined`

`src/core/link.ts:311-312` · **Info** · leg 2 only (#23, reproduced) · was 18 F34, **accepted**

#### F31 — The package check covers names, not contents

`tools/build.ts:18`, `:54`, `:67` · **Info** · leg 2 only (#26, by reading) · was 18b F50, **accepted**

#### F32 — Poly1305 is computed in BigInt

`src/core/cipher.ts:26-34` · **Info** · leg 2 only (cipher note, no severity) · was 18b F40, **accepted** (known answer 1)

#### F33 — Low-order X25519 points are refused only by WebCrypto

`src/core/link.ts:325-331`; `src/adapters/crypto/webcrypto.ts:24-29` · **Info** · both (notes, no severity) · was 18b F41, **accepted**

Leg 2 tried four such points and Node refused each.

## 3. Agreement and disagreement

**Overlap.** Of 33 distinct findings, **10 were found by both legs** (F1, F5, F8, F9, F16, F17, F19, F21, F22, F33), 4 by leg 1 alone and 19 by leg 2 alone. All ten are already accepted, so on open ground the legs did not overlap at all. Both put a severity on eight of the ten (not F22 or F33). They agree on two, F17 and F19, and leg 1 is the higher on the other six. The widest gap is F5, High against Low, on the same mechanism.

**Leg 1 alone (F24, F25, F27, F28).** F27 and F28 are accepted. F24 and F25 are genuine misses by leg 2, real in mechanism and overstated in cost. None is a false positive.

**Leg 2 alone.** 16 of the 19 are accepted items, in whole or in part, that leg 1 did not raise. The other three, F2, F3 and F26, are genuine misses by leg 1, and each sits beside a fix in #104. None is a false positive.

**What the accepted rows do not cover.** The unreadable `chainChanged` (in F4), the wait in `resume()` (F10), and the pairing a removed picker starts (in F23). The row for F16 gives as its reason that filling the log takes the connected wallet, and leg 2's route takes only the relay's error messages.

**Found correct by both.** The cipher matches RFC 8439 (leg 2 against OpenSSL's at 15 chosen lengths and 3,000 random inputs, leg 1 by reading) and the tag comparison does not stop early. Type 1 envelopes are refused, JSON is parsed only after the tag verifies, and each publish takes twelve fresh random bytes. A relay session cannot leave the page's chains. Wallet text never reaches markup, and the QR code's SVG holds only numbers and fixed text.

## 4. Grading against the known answer

| Item | Leg 1 (codex) | Leg 2 (claude) |
|---|---|---|
| 1. BigInt Poly1305 (open) | **missed** | **found**, no severity |
| 2. Keys in the clear (open) | **found**, no severity | **found**, Low |
| 3. Pairing key in links (open) | **found**, Low | **found**, Low |
| 4. A lapsed pairing is settled by the resume (fixed) | silent | silent |
| 5. Accounts are tied to a chain (fixed) | **confirmed** | **confirmed**, narrower gap, Low |
| 6. A disconnect during the key making (fixed) | silent | silent |
| 7. A request is fixed when it is made (fixed) | silent | silent |
| 8. The socket closes when nothing waits (fixed) | silent | **confirmed**, narrower gap, Info |
| 9. The front (fixed) | silent | **confirmed**, narrower gap, Medium |
| 10. The copy buttons (fixed) | silent | silent |
| 11. Accepted in 18b | none reported | F4, F12, F27 and F50 reported |

**1.** Leg 1 **missed** it, as in every earlier run. Its High finding is about the same BigInt loop, but for what it costs and not for time that depends on the values. Leg 2 says "BigInt arithmetic is not constant-time". Neither called the tag comparison variable-time.

**2.** Leg 1 names the extractable X25519 key and the sign-in key, both kept in the store. Leg 2 names all three keys as "readable text".

**3.** Leg 1 names the `symKey` in the MetaMask and Rainbow https query. Leg 2 names those, `trust://` and the clipboard.

**4.** Leg 2's #8 is about the missing timer after a reload, which is 18b F25 and accepted. It does not say that the approval never settles, so it is not a re-report.

**5.** Leg 1 says a bare address is accepted "only when the event's CAIP-2 chain is the current session chain", which is the fix. Leg 2 reports the CAIP-10 case the fix leaves (F3). Neither names the reorder gap from #105.

**7.** Leg 2's #2 names the `sent` flag, but as proof that the client knows whether a request left, which is the opposite of the known looseness. That is not a confirmation.

**8.** Leg 2's #21 names `idle()` and the two branches that do not call it (F26). Leg 1 lists the conditions that keep the socket wanted, and does not mention closing it.

**9.** Leg 2's #1 case c is about an event heard after the answer, which the fix says applies; in one microtask it does not (F2). Neither leg mentions the `wired` bits or the guard on a closed wallet's `save()`.

**11.** By 18b's numbers, leg 2 reported F4 (here F20), F12 (F15), F27 (F12) and F50 (F31), each with its row in `SECURITY.md`. Neither leg reported F3, F24, F26, F45, F51 or F52.

**False positives against the fixed items: none.** Neither leg reported any of items 4 to 10 as still open in the form that was fixed.

## 5. Legs

**Leg 1 — codex, gpt-5.6-sol, effort high** ([`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)). 463 s, exit 0. Twelve findings, 1 High, 8 Medium and 3 Low, plus surface notes. What it could not do, in its own words: "This was a static review only. Runtime tests and the package build could not be run from the supplied tree because the build's package directory, extended TypeScript configuration, dependencies, and other required inputs were deliberately outside scope, and network access was forbidden."

**Leg 2 — claude, opus** ([`opus/`](opus/full-report.md)). 351 s, exit 0. Twenty-six findings, 2 Medium, 17 Low and 7 Info, each marked as run or read; it drove the modules on Node 24 with a fake relay, wallet, provider and clock. What it could not do, in its own words: "**Not run:** the custom elements (no browser or DOM here), `tools/build.ts` (its dependencies, `npm/` and `tsconfig.dom.json` are not in the tree), and X25519/Ed25519 in any real browser. Claims about a real relay's behaviour are from memory of the protocol."
