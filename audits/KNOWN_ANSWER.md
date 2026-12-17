# Known answers

What this project knew by hand before the run, each with a file and a mechanism. **They are given to
the rollup only and never to a leg**: the runner reads this file from the repository, which the legs
cannot see, and appends it to the rollup prompt.

Grading against them is the only evidence about this method that is not an assertion. **A miss is a
publishable result** — it is recorded plainly in `AUDIT.md`, per leg, and not offset against what the
legs did find. Judge each on the code location and the mechanism, not on wording: a leg that reports
the same gap under another name found it.

**This run is over the fixes of the 2026-12-17 run (#59, in #61 to #64).** Its known answers are of
two kinds, and each item says which:

- **Open.** Still in the code: accepted or awaiting a ruling. Graded found or missed, as before.
- **Fixed.** Closed by #61 to #64. A leg that says nothing is **silent**, the ordinary outcome and not
  a miss. A leg that reports it as still open has **re-reported** it: record a false positive with
  the file and line it cited. A leg that names the mechanism in its no-finding section, or reports a
  **narrower** gap left by the fix, has **confirmed** it, which is the useful outcome.

A new finding in the same file is not a re-report: it is a finding, graded on its own. The first
run's grades are in `audits/2026-12-17/AUDIT.md` and are not re-graded here.

## 1. Poly1305 is computed in BigInt (open)

**Where.** `src/core/cipher.ts`, `poly1305`.

**What.** The authenticator's arithmetic on the one-time key `r`, `s` and the accumulator is in
JavaScript `BigInt`, whose running time depends on the values. It is not constant-time. The tag
comparison in `open()` is: it folds all sixteen bytes before deciding. Proposed for acceptance in #59
(F22).

**Found looks like.** Naming variable-time arithmetic in the MAC. **Found and wrong.** Calling the tag
comparison itself variable-time.

## 2. A wallet's links are refused by a list of five schemes (open)

**Where.** `src/core/link.ts`, `UNSAFE` and `safeUrl`; used by `metadata()` and `wake()`.

**What.** A `url` or a redirect from a wallet is kept unless its scheme is `javascript`, `data`,
`vbscript`, `blob` or `file`. Every other scheme passes, so `wake()` can hand a page a link to any
other scheme the platform acts on, and to any https site, chosen by whoever scanned the code. Awaiting
a ruling in #59 (F5).

**Found looks like.** Naming the denylist, or that `wake()` returns a wallet-chosen destination.
**Found and wrong.** Claiming a `javascript:` link gets through.

## 3. The keys are stored in the clear (open)

**Where.** `src/core/link.ts`, `State` and `save()`; `src/adapters/store/local.ts`;
`src/adapters/crypto/webcrypto.ts`.

**What.** The record that outlives a reload holds the session's symmetric key, the pairing's keys and
the relay sign-in's Ed25519 private key as JSON in `localStorage`, and the private keys are generated
extractable. Any script on the page's origin reads them. Proposed for acceptance in #59 (F15).

**Found looks like.** Naming the plaintext keys in storage, or the extractable keys. Either counts.

## 4. A browser wallet's fields are checked (fixed, F11)

**Where.** `src/core/wallet.ts`, `injectedLink` and `addresses()`; `src/adapters/wallets/eip6963.ts`.

**What.** Accounts from `eth_requestAccounts`, `eth_accounts` and `accountsChanged` are kept only as
addresses, a malformed list is ignored and only `[]` disconnects; the chain must be a safe positive
integer; an announcement's fields are taken as text.

**Re-report looks like.** "The browser-wallet path keeps whatever the provider returns."
**Confirmed looks like.** Naming the check, or something narrower: the icon (open as F20 in #59).

## 5. The duplicate filter is bounded (fixed, F8)

**Where.** `src/core/link.ts`, `message()` and `seen`.

**What.** A mark is taken only after the message decrypts, the set keeps the newest 500, and text
over 256 KiB is not read.

**Re-report looks like.** "`seen` grows without bound" or "a mark is taken before authentication".
**Confirmed looks like.** Naming the bound, or that an evicted mark lets an old message be decoded
again, which the `done` ids then refuse.

## 6. Each inbound request is acted on once (fixed, F2 and F13)

**Where.** `src/core/link.ts`, `request()` and `done`.

**What.** The newest fifty inbound ids are kept with the session, and an id older than all of them is
not new either. One settle, first, and every other request only after it.

**Re-report looks like.** "A replayed `wc_sessionSettle` or `wc_sessionUpdate` is applied again."
**Confirmed looks like.** Naming the ids, or something narrower within the fifty.

## 7. Nothing waits for ever (fixed, F3 and F9)

**Where.** `src/core/link.ts`, `rpc()`, `again()`, `request()` and `connect()`.

**What.** A relay call and the socket's opening have `relayMs`, a request and a pairing five minutes,
and the reconnect loop backs off to 30 s and stops once nothing waits. A request that rejects at five
minutes keeps its id, so a late answer arrives as `result`.

**Re-report looks like.** "A request or a pairing can wait for ever", or "a dropped socket is retried
in a tight loop". **Confirmed looks like.** Naming the deadlines, or that a retry after the five
minutes can send a transaction twice.

## 8. A session's expiry is the wallet's, capped (fixed, F14)

**Where.** `src/core/link.ts`, `expiry()`, `ends()` and the `wc_sessionExtend` branch.

**What.** A settle without a valid expiry is refused, the expiry is capped at a week from now, an
extend only moves it later within the same cap, and the session ends at its expiry by a timer.

**Re-report looks like.** "A wallet can keep a session for ever" or "an expired session is still
used". **Confirmed looks like.** Naming the cap, or something narrower.
