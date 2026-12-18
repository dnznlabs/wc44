# Known answers

What this project knew by hand before the run, each with a file and a mechanism. **They are given to
the rollup only and never to a leg**: the runner reads this file from the repository, which the legs
cannot see, and appends it to the rollup prompt.

Grading against them is the only evidence about this method that is not an assertion. **A miss is a
publishable result** — it is recorded plainly in `AUDIT.md`, per leg, and not offset against what the
legs did find. Judge each on the code location and the mechanism, not on wording: a leg that reports
the same gap under another name found it.

**This run is over the fixes of the 2026-12-17c run (#74, in #77 and #78).** Its known answers are of
two kinds, and each item says which:

- **Open.** Still in the code: accepted, with a row in `SECURITY.md`. Graded found or missed, as before.
- **Fixed.** Closed by #77 and #78. A leg that says nothing is **silent**, the ordinary outcome and not
  a miss. A leg that reports it as still open has **re-reported** it: record a false positive with
  the file and line it cited. A leg that names the mechanism in its no-finding section, or reports a
  **narrower** gap left by the fix, has **confirmed** it, which is the useful outcome.

A new finding in the same file is not a re-report: it is a finding, graded on its own. The earlier
runs' grades are in their own `AUDIT.md` and are not re-graded here.

## 1. Poly1305 is computed in BigInt (open)

**Where.** `src/core/cipher.ts`, `poly1305`.

**What.** The authenticator's arithmetic is in JavaScript `BigInt`, whose running time depends on the
values. The tag comparison in `open()` folds all sixteen bytes before deciding. Accepted in
`SECURITY.md`.

**Found looks like.** Naming variable-time arithmetic in the MAC. **Found and wrong.** Calling the tag
comparison itself variable-time.

## 2. The keys are stored in the clear (open)

**Where.** `src/core/link.ts`, `State` and `save()`; `src/adapters/store/local.ts`;
`src/adapters/crypto/webcrypto.ts`.

**What.** The session's key, the pairing's keys and the relay sign-in key are JSON in `localStorage`,
and the private keys are extractable. Accepted in `SECURITY.md`.

**Found looks like.** Naming the plaintext keys in storage, or the extractable keys.

## 3. The pairing key leaves the page in wallet links (open)

**Where.** `src/core/link.ts`, `WALLETS` and `links()`; `src/widgets/index.ts`, the copy button.

**What.** The whole `wc:` link, `symKey` included, goes into the query of the MetaMask and Rainbow
https links, into `trust://`, and onto the clipboard. Accepted in `SECURITY.md`.

**Found looks like.** Naming the key in a third-party URL or on the clipboard.

## 4. What the relay held is handed over after the opening (fixed, 17c F1)

**Where.** `src/core/link.ts`, `online()`, `held`.

**What.** The fetched messages are handled only once `opening` has settled, so handling one that
publishes over a socket dropped meanwhile opens a new socket instead of waiting on itself.

**Re-report looks like.** "`online()` can await its own opening while handing over held messages."
**Confirmed looks like.** Naming the order, or something narrower.

## 5. A request whose publish failed keeps its id (fixed, 17c F2)

**Where.** `src/core/link.ts`, `request()`, `gone(e, true)`.

**What.** As at the five-minute timeout, the id stays, so the wallet's answer to a message the relay
did take arrives as `result`.

**Re-report looks like.** "A failed publish drops the id and the wallet's answer." **Confirmed looks
like.** Naming it, or that `asking()` then counts a request the wallet may never have had.

## 6. A browser wallet the record names cannot end a relay session (fixed, 17c F3)

**Where.** `src/core/wallet.ts`, `connect()`, `resume()` and `forget` in `injectedLink`.

**What.** A relay `connect()`, a `resume()` that cannot find the wallet within 500 ms, and a wallet
that withdraws every account each clear `rec.via`.

**Re-report looks like.** "A stale `via` makes every relay session end." **Confirmed looks like.**
Naming the three, or that a wallet slow to announce is forgotten for that load (a known trade).

## 7. Updates and events are ordered per kind (fixed, 17c F7)

**Where.** `src/core/link.ts`, `request()`, `last`.

**What.** The accounts (an update or `accountsChanged`) and the chain (`chainChanged`) each keep the
id of the last one applied; an older one of the same kind is answered and not applied. The wallet's
ids are milliseconds times a thousand plus a random part, so two in one millisecond are ordered by
chance.

**Re-report looks like.** "The relay picks the final state by reordering." **Confirmed looks like.**
Naming the per-kind ids, or the same-millisecond limit.

## 8. The picker pairs by itself once (fixed, 17c F19, ruled)

**Where.** `src/widgets/index.ts`, `Wc44Connect`, `#tried`.

**What.** On a phone with no browser wallet the picker starts a pairing the first time it is on screen,
and not again after a session has been on the page. The first pairing is accepted in `SECURITY.md`.

**Re-report looks like.** "The picker pairs again by itself after a disconnect." **Confirmed looks
like.** Naming it.
