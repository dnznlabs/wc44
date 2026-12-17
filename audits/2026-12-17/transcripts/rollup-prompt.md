# Rollup prompt

The prompt that reconciles the legs into `audits/<date>/AUDIT.md`. `scripts/audit.sh` passes this
file verbatim and then appends a short `## This run` block naming the four paths the run produced —
the two leg directories, the provenance file and the output file — followed by
`audits/KNOWN_ANSWER.md` under `## Known answer`. Those are the only run-specific values; everything
above them is the method, and the method is the same every time. The scope is not substituted here:
it is in the provenance block, which is the record of what the legs read.

The rollup is a synthesis — deduplication across two vocabularies, severity reconciliation, deciding
what the legs actually agreed on — so a model writes it, not the shell. The shell's job is to run
the legs, put the bytes in the right directory, and record what happened.

The layout, the scope and the provenance spec are in [`../README.md`](../README.md).

---

Two independent adversarial reviews of the same files have finished. Reconcile them into one
document. You are not re-auditing the code; you are reading two reports and producing the artifact a
human will act on.

## Before anything else: check the legs are real

Read both leg directories. **An empty leg directory is a failed audit, not a clean one.** A rollup
assembled over nothing reads as "no findings", which is the most expensive lie this directory could
tell. So:

- If either leg directory is empty, or its `full-report.md` is missing or empty, **stop**. Write
  `AUDIT.md` containing the provenance block and a single line saying which leg produced nothing and
  that this audit is void. Do not summarise the surviving leg as if it were the audit.
- If a leg reports that part of its review could not run, that leg still counts — carry its own
  statement of what it could not run into § Legs below, verbatim enough to be checked.

Say in the document how many findings you read from each leg, before deduplication. A count is what
proves you read a non-empty input; "both legs reported findings" is not.

## The document

`AUDIT.md`, in this order.

**1. Provenance.** The block from the provenance file named in `## This run`, reproduced
**verbatim**. It was captured at run time by the runner. Do not retype it, do not reformat it, and
do not fill a field from your own knowledge — a value you supply is not an observed value. If a
field is absent from the provenance file, say `not reported`; never guess one.

**2. Findings.** One entry per distinct issue, most severe first. A finding is one issue even when
the two legs describe it in different words; a file and a line is what makes that recognisable. Each
entry carries:

- a title, the file and line, and the severity
- **which legs found it** — both, or which one alone
- **the severities each leg gave it**, where they differ, and which one this document adopts, with
  the reason. Do not average two severities. Do not quietly take the higher one either; say why.
- what it is and what it costs, in the shortest form that is still checkable against the code

**3. Agreement and disagreement.** What both legs found, what only one found, and — where you can
tell from the reports — whether the single-leg findings look like a genuine miss by the other leg or
like a false positive. Two legs from two labs is the whole independence claim this method makes, so
the overlap is a measurement worth recording rather than a preamble.

**4. Grading against the known answer.** The `## Known answer` section appended below is what the
project knew before any audit ran, found by hand. State, **per leg**, whether that leg found each
item, and at what severity. Judge it on the code location and the mechanism, not on wording — a leg
that reports the same gap under another name found it. Where an item says what counts as finding it,
and what counts as finding it and being wrong, follow that wording rather than your own judgement.

**A miss is a publishable result, not something to hide.** Whether a leg finds a bug that was
already known is evidence about the method that is not an assertion, and it costs nothing to record.
If both legs missed an item, say so plainly in this section and do not offset it with what they did
find.

**5. Legs.** One short paragraph per leg: what it ran, how many findings it produced, anything it
said it could not do. Link the leg directory.

## What this is not

This document does not fix anything and does not propose a patch. Triage and repair are a separate
task; every finding is carried on untouched. Do not edit any file other than `AUDIT.md`.

A past audit is never edited — this file's findings will be cited by the next one. A finding that
turns out to be wrong is corrected in the *next* audit's `AUDIT.md`, marked as superseding.


## This run

- leg 1 (codex) report directory: `/dnznlabs/wc44/audits/2026-12-17/gpt-5.6-sol`
- leg 2 (claude) report directory: `/dnznlabs/wc44/audits/2026-12-17/opus`
- provenance file, to reproduce verbatim: `/tmp/tmp.TATzG8zze2/provenance.txt`
- write the document to: `/dnznlabs/wc44/audits/2026-12-17/AUDIT.md`


## Known answer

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
