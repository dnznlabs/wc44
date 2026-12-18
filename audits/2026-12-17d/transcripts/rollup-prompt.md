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

- leg 1 (codex) report directory: `/dnznlabs/wc44/audits/2026-12-17d/gpt-5.6-sol`
- leg 2 (claude) report directory: `/dnznlabs/wc44/audits/2026-12-17d/opus`
- provenance file, to reproduce verbatim: `/tmp/tmp.nsnJqLqyeD/provenance.txt`
- write the document to: `/dnznlabs/wc44/audits/2026-12-17d/AUDIT.md`


## Known answer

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
