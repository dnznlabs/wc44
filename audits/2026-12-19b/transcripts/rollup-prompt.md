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

- leg 1 (codex) report directory: `./audits/2026-12-19b/gpt-5.6-sol`
- leg 2 (claude) report directory: `./audits/2026-12-19b/opus`
- provenance file, to reproduce verbatim: `/tmp/tmp.dzYozMSVHt/provenance.txt`
- write the document to: `./audits/2026-12-19b/AUDIT.md`


## Known answer

# Known answers

What this project knew by hand before the run, each with a file and a mechanism. **They are given to
the rollup only and never to a leg**: the runner reads this file from the repository, which the legs
cannot see, and appends it to the rollup prompt.

Grading against them is the only evidence about this method that is not an assertion. **A miss is a
publishable result** — it is recorded plainly in `AUDIT.md`, per leg, and not offset against what the
legs did find. Judge each on the code location and the mechanism, not on wording: a leg that reports
the same gap under another name found it.

**This run is over the follow-ups to 0.1.2 (#143, #147; fixed in #150 to #155), and is the review
of record for 0.1.3.** 0.1.2's review, 2026-12-19, found no new Medium; the Product Owner ruled on
#143 and #147 which of its and 18f's Lows to fix and which to keep accepted. Items 4 to 22 are carried
from the runs before and are unchanged except where an item below says so. Each item says which kind
it is:

- **Open.** Still in the code: accepted, with a row in `SECURITY.md`. Graded found or missed, as before.
- **Fixed.** Closed by #104, #105, #109, #114, #138, #139, #140, #145 or #150 to #155. A leg that says nothing is **silent**, the ordinary outcome and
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
and the private keys are extractable. Since #138 a session's key also stays in the record, in `byes`,
after `disconnect()` while its delete is owed to the relay. Accepted in `SECURITY.md`, whose row names
that case.

**Found looks like.** Naming the plaintext keys in storage, or the extractable keys.

## 3. The pairing key leaves the page in wallet links (open)

**Where.** `src/core/link.ts`, `WALLETS` and `links()`; `src/widgets/index.ts`, the copy button.

**What.** The whole `wc:` link, `symKey` included, goes into the query of the MetaMask and Rainbow
https links, into `trust://`, and onto the clipboard. Accepted in `SECURITY.md`.

**Found looks like.** Naming the key in a third-party URL or on the clipboard.

## 4. A pairing that lapsed while timers slept is settled by the resume (fixed, 18b F2)

**Where.** `src/core/link.ts`, `resume()`.

**What.** `resume()` that clears an expired `pending` settles its approval with "the pairing
expired", since the expiry timer no longer matches.

**Re-report looks like.** "`approval` never settles after a phone wakes." **Confirmed looks like.**
Naming the settle in `resume()`.

## 5. Accounts are tied to a chain (fixed, 18b F9, F30 and F46; #105)

**Where.** `src/core/link.ts`, the `wc_sessionEvent` path, `move()`, `chainsOf()`, `accountsOf()`.

**What.** A bare `accountsChanged` address is taken only when the event's `chainId` names the
session's chain; a CAIP-10 one only on a page chain in the session. A wallet's `chainChanged` drops the
list only when it is newer than the list (#105). `session().chains` lists only the page's chains, and
`accounts` hands out copies. Known gap (the review of #105): a bare list sent after an older move but
delivered before it names the new chain while the session is on the old, so it is not taken, and the
namespaces' accounts on the new chain are shown. That is the relay-reorder class of 18b F3, accepted:
graded as a narrower gap, not new, if reported.

**Re-report looks like.** "A bare address is taken on any chain." **Confirmed looks like.** Naming
the `chainId` check, or the reorder gap.

## 6. A disconnect during the key making withdraws the pairing (fixed, 18b F21)

**Where.** `src/core/link.ts`, `connect()` and `disconnect()` (`quits`).

**What.** A `disconnect()` before `pending` is set makes the `connect()` in flight reject with "the
pairing was withdrawn", and nothing is published.

**Re-report looks like.** "A pairing started before a disconnect is still offered." **Confirmed looks
like.** Naming the counter.

## 7. A request is fixed when it is made (fixed, 18b F33 and F34)

**Where.** `src/core/link.ts`, `request()`.

**What.** The message is built through JSON before the first `await`, so params that cannot be sent
reject at once and are not kept, and later edits by the page change nothing. Known looseness (the review of
#104): `sent` is set once the socket is open, before `publish()` runs, so an id is still kept if the
publish then fails before anything leaves; a late answer then arrives as `result`. Graded as a
narrower gap, not new, if reported.

**Re-report looks like.** "A request's params are read after the socket opens." **Confirmed looks
like.** Naming the copy, or the `sent` looseness.

## 8. The socket closes when nothing waits (fixed, 18b F39)

**Where.** `src/core/link.ts`, `idle()`.

**What.** After the wallet's delete, a session's expiry, a pairing's expiry, a `disconnect()`, or a
`resume()` with nothing to resume, the socket is closed when `wanted()` is false.

**Re-report looks like.** "The socket stays open after the session ends." **Confirmed looks like.**
Naming `idle()`.

## 9. The front (fixed, 18b F6, F31 and F36)

**Where.** `src/core/wallet.ts`, `injectedLink` `open()` and `save()`.

**What.** Each provider listener is marked only once it is added (`wired` bits). The answer to
`eth_requestAccounts` wins over what was heard while its prompt was open, and what is heard after it
applies. A closed wallet's `save()` writes nothing.

**Re-report looks like.** "An event from before the approval overrides it", or "a closed wallet
writes the record". **Confirmed looks like.** Naming the reset after the answer, or the guard.

## 10. The copy buttons outside a secure context (fixed, 18b F49)

**Where.** `src/widgets/index.ts`, both copy buttons.

**What.** The clipboard call runs inside a promise, so a missing `navigator.clipboard` is reported as
`wc44-error` instead of throwing.

**Re-report looks like.** "The copy button throws with no clipboard." **Confirmed looks like.**
Naming it.

## 11. Accepted in 18b, not to be graded as new

18b F3 (a late `chainChanged` undoes `switch()`), F4 (a request with no chain goes where the session
is), F12, F24, F26, F27, F45, F50, F51 and F52 were accepted on #102 with rows in `SECURITY.md`. A leg
that reports one has found an accepted item: record it with its row, as for items 1 to 3.

## 12. A browser wallet is named in the same step its session is made (fixed, 18c F2)

**Where.** `src/core/wallet.ts`, `open()`'s `commit` and `connect()`.

**What.** The record names the wallet as `open()` sets the session, so an event that follows the last
answer at once is heard. Known edge (the review of #109): a withdrawal heard after `commit` but before the
approval settles emits `disconnect` with no `session` before it, and the approval rejects with "the
wallet gave no account". The state is right; graded as a narrower gap, not new, if reported.

**Re-report looks like.** "An event in the gap during connect is lost." **Confirmed looks like.**
Naming `commit`, or the lone `disconnect`.

## 13. An account is taken only for the session's own chain (fixed, 18c F3)

**Where.** `src/core/link.ts`, the `accountsChanged` event.

**What.** A CAIP-10 entry is kept only when its chain is the session's, as a bare one is only when the
event names it.

**Re-report looks like.** "An account approved on chain 10 is shown on chain 1." **Confirmed looks
like.** Naming the check.

## 14. A refused or declined pairing closes the socket (fixed, 18c F26)

**Where.** `src/core/link.ts`, `proposed()` and the settle's refusal.

**What.** Both call `idle()`.

**Re-report looks like.** "The socket stays open after a refused pairing." **Confirmed looks like.**
Naming it.

## 15. Accepted in 18c, not to be graded as new

18c F10 (the relay sets how long `resume()` takes), F24 (relay call ids repeat past a thousand in one
millisecond) and F25 (the failed-message cache is bounded in characters) were accepted on #107 with
their rows in `SECURITY.md`. Record one that is reported with its row, as for items 1 to 3.

## 16. A request the page was told had failed is not sent late (fixed, 18d F2)

**Where.** `src/core/link.ts`, `request()`.

**What.** After `online()` resolves, a request whose waiter is gone (told at five minutes, or by a
`drop()`) is not published, and its id is forgotten.

**Re-report looks like.** "A request is published after it was rejected." **Confirmed looks like.**
Naming the `waits.has(id)` check.

## 17. Accepted in 18d, not to be graded as new

18d F33 (old topics stay subscribed),
F34 (`session().accounts` lists the page's other chains after the session's), F35 (a closed wallet
still passes a browser wallet through) and F36 (ordering by the wallet's ids) were accepted on #111
with rows in `SECURITY.md`. Record one that is reported with its row, as for items 1 to 3.

## 18. A disconnect made offline is kept until the relay takes it (fixed, 18d F3; #138, #140)

**Where.** `src/core/link.ts`, `bye()`, `farewell()`, `rpc()`'s `keep`, and `resume()`.

**What.** `bye()` stores the delete with its topic, key and the session's expiry in `byes`, the newest
eight, checked by `stored`. `farewell()` sends what is owed beside each opening, never awaited inside
it, one round at a time (`bidding`), each delete on its own `try`, through `rpc(…, true)`, which does
not close the socket when the relay does not answer. `resume()` with only a delete owed opens the relay
for it and then `idle()`s. Known looseness (the review of #140): the round is serial, so an unanswered
delete costs `relayMs` before the next, at most eight. Graded as a narrower gap, not new, if reported.

**Re-report looks like.** "A disconnect made offline never reaches the wallet." **Confirmed looks
like.** Naming `byes` or `farewell()`, or the serial cost.

## 19. A wallet's delete passes the duplicate filter (fixed, 18e F2; #138)

**Where.** `src/core/link.ts`, `request()`.

**What.** `wc_sessionDelete` skips the check against the kept ids, so one with an id below the fifty kept
is applied. `request()` still requires the session's topic.

**Re-report looks like.** "A delete with an old id is answered and not applied." **Confirmed looks
like.** Naming the exception.

## 20. The four small follow-ups (fixed, 18e F22, F23, F24 and F26; #139)

**Where.** `src/core/link.ts`, `connect()`'s `catch`; `src/widgets/index.ts`, `Hub.tried`, `#pair` and
`fail()`; `src/core/wallet.ts`, `made`.

**What.** A refused proposal calls `idle()`. The auto-pairing mark is the hub's, once per wallet, and
`#pair` repaints every element on it. `fail()` dispatches `wc44-error` before the logs, which write a
value with no text through `text()`. `made` keys each link by id and provider, and a replaced link is
no longer heard; the page keeps the old provider until its next connect or resume.

**Re-report looks like.** Any of 18e F22 to F24 or F26 as written. **Confirmed looks like.** Naming
the change.

## 21. Accepted in 18e, not to be graded as new

The 31 findings of 18e accepted on #111 have rows in `SECURITY.md`, each naming 18e. Record one that is
reported with its row, as for items 1 to 3.

## 22. A refused settle's delete is sent before the socket closes (fixed, 18f F2; #145)

**Where.** `src/core/link.ts`, the settle's refusal in `request()`, and `bye()`.

**What.** The refusal calls `idle()` only once `bye()`'s round is over, and a delete for a session with
no expiry of its own is owed for the protocol's week, not 300 s.

**Re-report looks like.** "A refused settle's delete goes to a closing socket." **Confirmed looks
like.** Naming the wait, or the week.

## 23. Accepted in 18f, not to be graded as new

18f F5, F29, F31, F32 and F33 stay accepted with rows in `SECURITY.md` (#142, #143). F4 and F6 stay
accepted narrowed (item 25), and F3 and F30 are fixed (item 24). Record one that is reported with its
row, as for items 1 to 3.

## 24. The follow-ups to 0.1.2 (fixed, 19 F2 to F5, 18f F3, F30; #150 to #154)

**Where.** `src/core/wallet.ts`, `link()`'s `live` and `switch()`; `src/core/link.ts`, `farewell()`,
the `last` ids in `request()`, and `rpc()`.

**What.** A browser wallet's link is live while it is `inj`, which moves only at an approval or a
resume, so a refused connect to a replaced provider leaves the old one heard (19 F2, #150).
`farewell()` takes the next untried delete from the live `byes` each time round, so one owed
mid-round is in that round (19 F3, #151). A browser `switch()` applies its `eth_chainId` answer only
if no `chainChanged` was heard meanwhile, by a counter, `told` (19 F4, #152). `last['accounts']` and
`last['chain']` move only where a message is applied, so one that changes nothing outranks nothing
(19 F5 and 18f F3, #153). `rpc()` refuses in words when the socket dropped after `online()` (18f F30,
#154).

**Re-report looks like.** Any of them as written. **Confirmed looks like.** Naming the change.

## 25. Narrowed, not fixed (18f F4 and F6; #154, #155)

**Where.** `src/core/link.ts`, `payloadId()` and the load block after `stored()`.

**What.** `payloadId()`'s counter starts at a random value below 500, so two tabs on one record asking
in one millisecond share an id about one time in 500, not always; ids keep the `ms*1000 + n` form. A
stored session dropped at load because the page's chains changed is added to `byes`. The rest of F6
stays: a record that fails its check loses its owed deletes, and an answered pairing a new one
replaces is not ended. Each has a narrowed row in `SECURITY.md`.

**Found looks like.** The one-in-500 collision, or either remaining case of F6: record with its row.
**Re-report looks like.** "Two tabs always collide", or "a session dropped for its chains is never
ended".

## 26. Accepted in 2026-12-19, not to be graded as new

19 F1 and F6 to F45 have rows in `SECURITY.md`; F6 and F31 stay
accepted by the ruling on #147. Record one that is reported with its row, as for items 1 to 3.
