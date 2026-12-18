# Known answers

What this project knew by hand before the run, each with a file and a mechanism. **They are given to
the rollup only and never to a leg**: the runner reads this file from the repository, which the legs
cannot see, and appends it to the rollup prompt.

Grading against them is the only evidence about this method that is not an assertion. **A miss is a
publishable result** — it is recorded plainly in `AUDIT.md`, per leg, and not offset against what the
legs did find. Judge each on the code location and the mechanism, not on wording: a leg that reports
the same gap under another name found it.

**This run is over the fixes of the 2026-12-18 run (#91, in #93), with #98 and #100 after them.**
It is not a new round under #82's rule, which #93 closed: it is the run criterion 6 asks for when a
scoped file changes after the newest audit read it. Its known answers are of two kinds, and each item
says which:

- **Open.** Still in the code: accepted, with a row in `SECURITY.md`. Graded found or missed, as before.
- **Fixed.** Closed by #93 or #100. A leg that says nothing is **silent**, the ordinary outcome and
  not a miss. A leg that reports it as still open has **re-reported** it: record a false positive with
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

## 4. `accountsChanged` keeps only the page's chains (fixed, 18 F1)

**Where.** `src/core/link.ts`, the `accountsChanged` event and `move()`.

**What.** A CAIP entry is kept only on one of the page's chains that is in the session, as the
namespaces are read, and a `switch()` the page makes clears the list an event gave for the old chain.

**Re-report looks like.** "An account from a chain the page never named becomes `accounts[0]`."
**Confirmed looks like.** Naming the chain check.

## 5. A browser wallet is heard before it is asked (fixed, 18 F3, F4 and F38)

**Where.** `src/core/wallet.ts`, `open()`.

**What.** The provider's listeners are wired before the accounts and chain are asked, and what it
reports meanwhile wins over the answers. An overtaken attempt commits nothing and raises no switch
prompt.

**Re-report looks like.** "A change during connect is lost", or "an overtaken connect overwrites the
session". **Confirmed looks like.** Naming the attempt check or the order.

## 6. An older event cannot undo the page's switch (fixed, 18 F11)

**Where.** `src/core/link.ts`, `switch()` and the `wc_sessionUpdate` path.

**What.** Both record the chain's last id (`last['chain']`), so an older `chainChanged` is not
applied over them.

**Re-report looks like.** "A late `chainChanged` reverts `switch()`." **Confirmed looks like.**
Naming the id.

## 7. A closed client writes nothing (fixed, 18 F13)

**Where.** `src/core/link.ts`, `save()`.

**What.** `save()` returns at once once `close()` has run, so a newer client's record is not
overwritten.

**Re-report looks like.** "A closed client still writes its old record." **Confirmed looks like.**
Naming the guard.

## 8. A large answer reaches its waiter (fixed, 18 F16)

**Where.** `src/core/link.ts`, `inbound()`.

**What.** The per-message cap is gone; the frame cap of 2 MiB still bounds what is read.

**Re-report looks like.** "An answer over 262,144 characters is dropped." **Confirmed looks like.**
Naming the frame cap as the bound.

## 9. An answered pairing is not offered (fixed, 18 F17)

**Where.** `src/core/link.ts`, `pairing()`.

**What.** It gives no link once the wallet has answered the proposal.

**Re-report looks like.** "The link is still shown after the wallet answered." **Confirmed looks
like.** Naming the check.

## 10. A disconnect that leaves nothing to wait for closes the socket (fixed, 18 F28, #100)

**Where.** `src/core/link.ts`, `disconnect()`.

**What.** With a session or with only a pairing on offer, the socket is closed when `wanted()` is
false afterwards (#93 for the session, #100 for the pairing).

**Re-report looks like.** "`disconnect()` leaves the relay socket open." **Confirmed looks like.**
Naming `wanted()`.

## 11. Copies, not live state (fixed, 18 F37 and F42)

**Where.** `src/core/link.ts`, `session()`; `src/core/wallet.ts`, `via()`.

**What.** `session()` hands out a copy, and `via()` names a wallet only while there is a session.

**Re-report looks like.** "A caller can mutate the session's arrays." **Confirmed looks like.**
Naming the copy.

## 12. The interface ruling (#97, in #98)

**Where.** `src/core/link.ts`, the relay URL; `src/widgets/index.ts`, the `@internal` members.

**What.** `LinkOptions.ua` is gone and the relay is sent a fixed client string; the widgets' members a
consumer should not name are stripped from the declarations. Not a fix to a finding: a leg that
reports the fixed client string as fingerprinting, or a widget member as reachable at run time, is
reporting a new finding and is graded on its own.
