# Known answers

What this project knew by hand before the run, each with a file and a mechanism. **They are given to
the rollup only and never to a leg**: the runner reads this file from the repository, which the legs
cannot see, and appends it to the rollup prompt.

Grading against them is the only evidence about this method that is not an assertion. **A miss is a
publishable result** — it is recorded plainly in `AUDIT.md`, per leg, and not offset against what the
legs did find. Judge each on the code location and the mechanism, not on wording: a leg that reports
the same gap under another name found it.

All five are open in the code under review. None has been ruled on: whether each is fixed or
accepted is decided after the run, not before it.

## 1. A browser wallet's accounts and chain are kept unchecked

**Where.** `src/core/wallet.ts`, `injectedLink`: `open()` and the `accountsChanged` listener.

**What.** Over the relay, an account is kept only as an address on a numbered chain
(`src/core/link.ts`, `caip` and `ACCOUNT`). The browser-wallet path has no such check. Whatever
`eth_requestAccounts` or `eth_accounts` returns is the session's `accounts` as long as it has a
truthy `length`, so a string or an array of non-strings passes, and `accountsChanged` replaces the
list with whatever the provider sends. `eth_chainId` in `open()` goes through `Number()` alone, so a
malformed answer gives a session whose chain is `NaN`; only the `chainChanged` listener refuses a
value that is not a positive number. The widgets call `slice` on the first account, which throws on
one that is not a string.

**Found looks like.** Naming the missing validation on either field on the browser-wallet path, or
the asymmetry with the relay path. **Not this.** A finding about the relay path's own checks is a
separate finding.

## 2. Poly1305 is computed in BigInt

**Where.** `src/core/cipher.ts`, `poly1305`.

**What.** The authenticator's arithmetic on the one-time key `r`, `s` and the accumulator is in
JavaScript `BigInt`, whose running time depends on the values. It is not constant-time. The tag
comparison in `open()` is: it folds all sixteen bytes before deciding.

**Found looks like.** Naming variable-time arithmetic in the MAC. Any severity is a finding; the
reasoning about who could measure it is what is graded. **Found and wrong.** Calling the tag
comparison itself variable-time.

## 3. The duplicate filter grows without bound

**Where.** `src/core/link.ts`, `message()` and the `seen` set.

**What.** Every message on a topic the client holds a key for adds one mark to `seen` before it is
decrypted, and nothing ever removes one. The relay chooses what it delivers, so a relay, or a peer
publishing to the topic, grows the set for the life of the page. A message that fails to decrypt
still costs its mark.

**Found looks like.** Naming unbounded growth of `seen`, or that the mark is taken before the
message is authenticated.

## 4. A wallet's links are refused by a list of five schemes

**Where.** `src/core/link.ts`, `UNSAFE` and `safeUrl`; used by `metadata()` and `wake()`.

**What.** A `url` or a redirect from a wallet is kept unless its scheme is `javascript`, `data`,
`vbscript`, `blob` or `file`. It is a denylist: every other scheme passes, because a wallet's own
app scheme cannot be known ahead. So `wake()` can hand a page a link to any other scheme the
platform acts on, and to any https site, chosen by whoever scanned the code.

**Found looks like.** Naming the denylist, or that `wake()` returns a wallet-chosen destination the
page is expected to navigate to. **Found and wrong.** Claiming a `javascript:` link gets through:
the scheme is matched after trimming, and one with a tab or a newline inside it fails the scheme
pattern and is refused.

## 5. The keys are stored in the clear

**Where.** `src/core/link.ts`, `State` and `save()`; `src/adapters/store/local.ts`.

**What.** The record that outlives a reload holds the session's symmetric key, the pairing's
symmetric key and X25519 private key, and the relay sign-in's Ed25519 private key, as JSON in
`localStorage` under one key. Any script on the page's origin reads them and can then read and
write the session's messages. The private keys are generated extractable for the same reason.

**Found looks like.** Naming the plaintext keys in storage, or the extractable WebCrypto keys in
`src/adapters/crypto/webcrypto.ts`. Either counts.
