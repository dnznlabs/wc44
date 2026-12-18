# Known answers

What this project knew by hand before the run, each with a file and a mechanism. **They are given to
the rollup only and never to a leg**: the runner reads this file from the repository, which the legs
cannot see, and appends it to the rollup prompt.

Grading against them is the only evidence about this method that is not an assertion. **A miss is a
publishable result** — it is recorded plainly in `AUDIT.md`, per leg, and not offset against what the
legs did find. Judge each on the code location and the mechanism, not on wording: a leg that reports
the same gap under another name found it.

**This run is over the fixes of the 2026-12-17d run (#80, in #83 and #84).** Its known answers are of
two kinds, and each item says which:

- **Open.** Still in the code: accepted, with a row in `SECURITY.md`. Graded found or missed, as before.
- **Fixed.** Closed by #83 and #84. A leg that says nothing is **silent**, the ordinary outcome and not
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

## 4. A disconnect ends only its own session (fixed, 17d F2)

**Where.** `src/core/link.ts`, `disconnect()` and the inbound `wc_sessionDelete`.

**What.** After the relay takes the `wc_sessionDelete`, `drop()` runs only if `st.session` is still
the session it started on, so one that settled meanwhile is kept.

**Re-report looks like.** "A slow disconnect drops the session that replaced it." **Confirmed looks
like.** Naming the comparison, or something narrower.

## 5. A store that throws loses no answer or event (fixed, 17d F3)

**Where.** `src/core/link.ts`, `save()` and the construction.

**What.** `save()` reports a failed write as `error` and goes on; a store that cannot be read is an
empty one.

**Re-report looks like.** "A full `localStorage` strands waiters or hides events." **Confirmed looks
like.** Naming it.

## 6. An icon or a link needs a host of its own (fixed, 17d F4)

**Where.** `src/core/link.ts`, `safeIcon` and `webLink`.

**What.** Both want `https://` and a host with no `/`, `@`, `?` or `#` before the path, so
`https:/path` and `https://name@host` are refused.

**Re-report looks like.** "`safeIcon` accepts a same-origin path." **Confirmed looks like.** Naming
the host rule.

## 7. A disconnect withdraws a relay pairing on offer (fixed, 17d F1)

**Where.** `src/core/wallet.ts`, `disconnect()`.

**What.** When the way in is not the relay, `Wallet.disconnect()` also calls the relay's, which
withdraws a pairing on offer. Known and accepted as harmless: between the wallet's answer and its
settle, that also ends the half-made session, and the page hears one `disconnect` for a session it
was never shown (#84's review). Graded as a narrower gap if reported.

**Re-report looks like.** "Cancelling leaves the pairing open." **Confirmed looks like.** Naming it,
or the surplus event.

## 8. The frame cap is 2 MiB (fixed in part, 17d F23)

**Where.** `src/core/link.ts`, `onmessage`.

**What.** A frame up to 2 MiB is read: eight messages of the largest size a message may be. A fetch
reply larger than that is still dropped and the reconnect loops; only a relay holding over 2 MiB on
the client's own topics causes it, and such a relay can withhold instead (#83's review). Graded as a
narrower gap, not a new finding, if reported.

**Re-report looks like.** "A large fetch reply loops the reconnect." **Confirmed looks like.** Naming
the cap and the relay it takes.
