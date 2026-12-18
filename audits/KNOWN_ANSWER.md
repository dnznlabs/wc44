# Known answers

What this project knew by hand before the run, each with a file and a mechanism. **They are given to
the rollup only and never to a leg**: the runner reads this file from the repository, which the legs
cannot see, and appends it to the rollup prompt.

Grading against them is the only evidence about this method that is not an assertion. **A miss is a
publishable result** — it is recorded plainly in `AUDIT.md`, per leg, and not offset against what the
legs did find. Judge each on the code location and the mechanism, not on wording: a leg that reports
the same gap under another name found it.

**This run is over the fixes of the 2026-12-17e run (#86, in #88).** Its known answers are of
two kinds, and each item says which:

- **Open.** Still in the code: accepted, with a row in `SECURITY.md`. Graded found or missed, as before.
- **Fixed.** Closed by #88. A leg that says nothing is **silent**, the ordinary outcome and not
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

## 4. A relay error cannot leave a call unsettled (fixed, 17e F1)

**Where.** `src/core/link.ts`, `inbound()`.

**What.** A relay error is built with `fail()`, from text only, so an error object shaped to throw
when made a string still rejects its call.

**Re-report looks like.** "One malformed error wedges `opening`." **Confirmed looks like.** Naming it.

## 5. A disconnect forgets the session first (fixed, 17e F2 and F5)

**Where.** `src/core/link.ts`, `disconnect()` and the inbound `wc_sessionDelete`.

**What.** `drop()` runs before the publish is awaited; `publish()` reads the key before its first
`await`, so the delete and the answer still go out.

**Re-report looks like.** "The session outlives a disconnect until the relay acknowledges it."
**Confirmed looks like.** Naming the order.

## 6. The front's store is guarded (fixed, 17e F3)

**Where.** `src/core/wallet.ts`, `save()`.

**What.** A failed write is emitted as `error` and the change goes on, as in `link.ts`.

**Re-report looks like.** "A throwing store half-applies a connect." **Confirmed looks like.** Naming
it.

## 7. Only a type 0 envelope is read (fixed, 17e F26, ruled)

**Where.** `src/core/envelope.ts`, `decode()`.

**What.** Any first byte but 0 is refused. Known trade (#88's review): a wallet that answers in a
type 1 envelope now fails to open; the official JS client sends type 0, and a native SDK is to be
measured at M03 criterion 12. Graded as a narrower gap, not new, if reported.

**Re-report looks like.** "A relabelled envelope opens." **Confirmed looks like.** Naming the check,
or the type 1 trade.
