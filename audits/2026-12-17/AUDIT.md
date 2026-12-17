# Audit — 2026-12-17

## 1. Provenance

```
audit date        2026-12-17
code commit       1b6d8d0b15a1ee1e8d6a8748d67ef31708610394  (dirty: no)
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
blind tree        d3a89965fbef57dc050aab8c2bfde1ac8bfcba0a (scoped files only; hashes in BLIND.md)
skill             none — web-security prompt, audits/prompts/leg.md
leg 1 requested   codex gpt-5.6-sol · effort high · 1 pass
leg 1 cli         codex-cli 0.174.0
leg 1 observed    model: gpt-5.6-sol · reasoning effort: high
leg 1 wall        397s (exit 0)
leg 1 tokens      89,359
leg 2 requested   claude opus · 1 pass
leg 2 cli         2.1.351 (Claude Code)
leg 2 observed    "model":"claude-opus-5-5"
leg 2 wall        386s (exit 0)
leg 2 tokens      "output_tokens":1178
```

**Inputs read.** Leg 1 (codex, [`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)): **15 findings**
(1 High, 10 Medium, 4 Low) plus unnumbered surface notes. Leg 2 (claude,
[`opus/`](opus/full-report.md)): **25 entries** — 18 findings (4 Medium, 14 Low) and 7 Info.
That is 40 entries before deduplication, and **26 distinct findings** after it, below. Leg 2's
Info entries I1, I2, I3 and I6 record code it checked and found correct; they are carried in § 3,
not as findings.

## 2. Findings

Each severity below is this document's. Where the legs differed, the adopted one and the reason
are given; the reason is the cost and the precondition, not which leg said it. Leg 1 and leg 2
used different scales (each defined at the top of its report), and leg 1's Medium is broader: it
includes "persistent or targeted denial of service" and "privacy loss", which leg 2 puts at Low.
That accounts for most of the disagreements.

### Medium

#### F1 — A relay session takes over a page connected to a browser wallet

`src/core/wallet.ts:94`, `:97`, `:98`, `:115` · **Medium** · leg 2 only (M1)

`composeWallet` forwards the relay client's `status`, `accounts`, `chain`, `asking`, `result` and
`error` to the page whatever `rec.via` is (`:94`), and a relay `session` sets `rec.via = 'relay'`
unconditionally (`:97`). `connect(id)` for a browser wallet never cancels a relay pairing still in
flight. So whoever holds a pairing URI that was shown and then abandoned for an extension can settle
it, and from then on `active()` (`:103`) routes the page's `request()` — including
`eth_sendTransaction` — to that party's wallet. Without an attacker, relay `chainChanged` and
`accountsChanged` events still reach a page whose session is the extension's. Separately, each
`connect(id)` builds a new `injectedLink` (`:115`) that calls `provider.on` again with no way to
remove the old handlers, so stale handlers keep emitting and each can call `move()`, one
`wallet_switchEthereumChain` prompt per earlier connect.

#### F2 — An authenticated message replayed after a reload is applied as new

`src/core/link.ts:153`, `:217-222`, `:249-271` · **Medium** · both (leg 1 M-01 Medium, leg 2 M3
Medium)

The only duplicate check is the in-memory `seen` set, which a reload empties, and every reload or
`resume()` fetches whatever the relay chooses to return. Nothing ties an inbound request to a fresh
id, a session phase or an ordering. A relay holding an earlier genuine `wc_sessionSettle`,
`wc_sessionUpdate` or `wc_sessionEvent` delivers it again after a reload, and the page's accounts,
chain, namespaces, peer metadata or expiry go back to the older values. The relay needs no key: it
reuses the authentic ciphertext.

#### F3 — No timeouts: the relay or the wallet can leave promises, or the whole client, pending for good

`src/core/link.ts:161-169`, `:175-199`, `:298-299`, `:315-320`, `:331`; `src/core/wallet.ts:67-69`
· **Medium** · both (leg 1 M-03 Medium, leg 2 M4 Medium; leg 2 L12 folded in)

`rpc()`, the wallet's answer to `request()`, and the browser provider's `request()` have no
deadline. `asking()` stops counting a request after 300 s but never deletes it from `st.reqs` or
rejects its waiter, so an answer arriving long after its own `expiryTimestamp` still resolves it,
and unanswered entries stay in the stored record (leg 2 L12). Leg 2 adds: a relay that accepts the
socket and never answers the subscribe leaves `online()`'s shared `opening` promise unsettled, and
every later `connect()`, `request()`, `resume()` and `disconnect()` waits on it — so `disconnect()`
never reaches `drop()`; the pairing `approval` is never rejected at its 300 s expiry; and
`connect()` replaces `st.reqs` and `approval` without rejecting the waiters it orphans.

#### F4 — `Ask.chain` is silently dropped for a browser wallet

`src/core/wallet.ts:67-69` · **Medium** · leg 2 only (M2)

The `Ask` the page passes carries a `chain`; the relay path puts it in `chainId`, the injected path
destructures only `{ method, params }` and sends on whatever chain the extension is on. A page with
`chains: [1, 137]` that asks for `eth_sendTransaction` on 137 while the extension is on 1 sends it
on 1, with no error. That a browser wallet's request cannot name a chain is a documented constraint
(`wallet.ts:46-48`); the defect is that the request is sent instead of refused. Medium on leg 2's
own scale ("a structural flaw that sends a request somewhere the page did not ask"), and the cost is
value on the wrong chain.

#### F5 — A wallet's links pass a five-scheme denylist, and `wake()` hands the page one it chose

`src/core/link.ts:119`, `:125`, `:313`; `src/widgets/index.ts:146-159` · **Medium** · both (leg 1
M-07 Medium, leg 2 L3 Low)

`safeUrl` refuses only `javascript`, `data`, `vbscript`, `blob` and `file`; every other scheme and
every https origin passes, into `metadata().url` and both redirects. `wake()` returns the wallet's
redirect, and the account widget renders it as "Open the wallet to approve", an anchor with no
`target`, so one tap replaces the dapp's own tab with a page the wallet chose, or invokes an OS
protocol handler (`intent:`, `search-ms:` and similar). Both legs confirm that a `javascript:` link
with a tab or newline in the scheme is refused. **Adopted Medium**: the peer is hostile by this
project's own rule, the destination is unconstrained, and it is presented under the dapp's own
label at the moment the user expects to act. Leg 2's reason for Low — that an allow-list cannot be
"https only" because a wallet's app scheme must pass — is a constraint on the fix, not on the cost.

### Low

#### F6 — The build runs `npx tsc`, which can fetch a registry package

`tools/build.ts:43` · **Low** · both (leg 1 H-01 High, leg 2 L14 Low)

With no local `tsc`, `npx` resolves the name on the registry — where `tsc` is an unrelated package
(leg 2) — and may install and run it. **Adopted Low**: the script imports `esbuild` at `:10`, so it
cannot start without installed dependencies, and `typescript` is a pinned dev dependency installed
by the same `npm ci`. The precondition is a selectively broken install, which leg 1's own
reproduction states. The consequence, code execution on the build host, is real; the path to it is
not ordinary.

#### F7 — The package is packed from a directory the build does not clean

`tools/build.ts:15`, `:39`, `:56` · **Low** · both (leg 1 M-10 Medium, leg 2 L14 Low)

Only `npm/lib` is removed before `npm pack ./npm`, so anything else in `npm/` that the manifest
allows is packed, and an `.npmrc` or lifecycle script there takes effect. **Adopted Low**: the
manifest that decides what is packed, `npm/package.json`, was out of scope for both legs, and at
the review commit it lists `"files": ["lib"]`, which `:15` empties; what remains is npm's
always-included files and the configuration in that directory.

#### F8 — The duplicate filter grows without bound and is marked before authentication

`src/core/link.ts:153`, `:217-221`; `src/core/envelope.ts:11-13` · **Low** · both (leg 1 M-02
Medium, leg 2 L11 Low)

Every frame on a topic with a key adds a mark to `seen` before `decode()`, including frames that
fail to authenticate, and nothing removes one. Leg 1 adds that the frame goes to `atob` with no
length limit first. **Adopted Low**: the growth is in memory and gone on reload, and the party who
can cause it, the relay, can already deny service by withholding every message.

#### F9 — Reconnection stops after one failed attempt, or loops with no backoff

`src/core/link.ts:175-190` · **Low** · both (leg 1 M-04 Medium, leg 2 L1 Low)

A socket that fails before `onopen` never installs the close handler that schedules the next
attempt, and the scheduled call swallows the rejection, so retries stop. The reconnect condition
checks `waits.size || st.pending` and not `st.reqs` or a live session (leg 1). Conversely a relay
that accepts and closes every socket gets a reconnect, a new JWT and a resubscribe every `retryMs`
with no backoff, kept alive by an expired `st.pending` that only `resume()` clears; and a stale
socket closing rejects every pending `calls` (leg 2). **Adopted Low**: the hang it leads to is
counted in F3; what remains is retry policy, recovered by the next `resume()`.

#### F10 — The pairing key is put in third-party https URLs and on the clipboard

`src/core/link.ts:113-116`, `:312`; `src/widgets/index.ts:120-124` · **Low** · both (leg 1 M-08
Medium, leg 2 L2 Low)

The MetaMask and Rainbow links embed the whole `wc:` URI, `symKey` included, in an https query
string. Where the app does not take the universal link, the browser requests that URL, and the
receiving service can answer the proposal before the user's wallet does. The copy button puts the
same URI on the clipboard. **Adopted Low**, with leg 2's reason: the recipients are the two
vendors whose links the user chose. With F1, though, a leaked key is also a route to taking over a
browser-wallet page.

#### F11 — A browser wallet's accounts and chain are kept unchecked

`src/core/wallet.ts:50-61`; `src/widgets/index.ts:144-156` · **Low** · both (leg 1 M-09 Medium,
leg 2 L4 Low)

`eth_requestAccounts`/`eth_accounts` is cast to `string[]` and kept if it has a truthy `length`;
`accountsChanged` replaces the list with whatever arrives and dereferences `a.length` on `null`;
`eth_chainId` in `open()` goes through `Number()` alone, so a session can have chain `NaN` (leg 1).
The relay path checks every account against `ACCOUNT`; this one does not. The account widget's
`a.slice()` throws on a non-string. **Adopted Low**: the provider is script already running in the
page's own context, so a hostile one has more direct means than this; what it costs is a widget
that stops drawing and a `Session` that breaks its type.

#### F12 — An answer under a prototype-property id fakes a `result`

`src/core/link.ts:101`, `:223-231` · **Low** · both (leg 1 M-05 Medium, leg 2 L5 Low)

`st.reqs` is a plain object indexed by an unchecked `m.id`, so `"constructor"`, `"toString"` or
`"__proto__"` finds an inherited value and emits a `result` for a request never made, with a
function as its `method`. A real numeric id sent as a string matches `st.reqs` but misses `waits`,
stranding the real promise (leg 1). **Adopted Low**: only the authenticated wallet can send it,
and that wallet already chooses the answer to every real request; the added power is a
`result` event with an odd shape.

#### F13 — A settle is accepted at any phase and any number of times

`src/core/link.ts:249-273` · **Low** · both (leg 1 M-06 Medium, leg 2 L7 Low)

Inbound requests are gated on topic and method only. Each `wc_sessionSettle` overwrites peer,
namespaces and expiry, clears the pairing and emits `session` again; updates and events are taken
before settlement; a settle with no valid account still resolves the connection. **Adopted Low**:
the sender is the authenticated wallet overwriting its own session, and the harmful case — an old
settle replayed by the relay — is F2.

#### F14 — A wallet can give a session no effective expiry

`src/core/link.ts:137`, `:252-262`, `:286-290` · **Low** · both (leg 1 L-03 Low, leg 2 L7 Low)

`expiry()` returns `undefined` for a missing or non-integer value and `Object.assign` writes it
over the stored one; `0` is accepted too. `resume()` checks `st.session.expiry &&`, so such a
session, and its stored key, never expire. `wc_sessionExtend` takes any safe integer, past or far
future, and expiry is checked only in `resume()`.

#### F15 — The keys are stored in the clear

`src/core/link.ts` `State` and `save()`; `src/adapters/store/local.ts:3-5`;
`src/adapters/crypto/webcrypto.ts:14` · **Low** · leg 2 only (L8); leg 1 describes the stored keys
in its surface notes and raises no finding

The record under one `localStorage` key holds the session key, the pairing key and X25519 private
key, and the Ed25519 relay key, as JSON; the private keys are generated extractable so they can be.
Any script that runs once on the origin can copy the record and drive the session from elsewhere
until it expires — which, with F14, may be never.

#### F16 — The stored record is believed field by field

`src/core/link.ts:148-156`, `:276-292`; `src/core/wallet.ts:90` · **Low** · both (leg 1 L-02 Low,
leg 2 L8 Low)

Both records are `Object.assign`ed over defaults from `JSON.parse` with no shape check.
`{"reqs":null}` makes `asking()` throw, so `request()` throws synchronously; an older record with no
`chain` sends `eip155:undefined`; a non-hex key becomes zero bytes through `unhex`; an overlong
`pending.topic` makes `qr()` throw on every repaint (leg 2). A corrupt record has to be cleared by
hand.

#### F17 — A relay session's chains and accounts are not tied to the proposal or to each other

`src/core/link.ts:136`, `:254`, `:268`, `:269`, `:278` · **Low** · leg 2 (L6); leg 1 describes
parts in its surface notes and in M-06 without a finding

A settle may approve none of the page's chains and `s.chain` still becomes `o.chains[0]`, so
requests name a chain the wallet never approved. `chainChanged` checks the page's chains but not
the session's, and takes `[137]` or `true` through `Number()`. `accountsChanged` keeps whatever
follows the last `:`, on any chain, and shadows the namespaces until the next update.

#### F18 — A relay request may name a chain outside the page's chains

`src/core/link.ts:315-320` · **Low** · leg 1 only (L-01)

`request()` puts `Ask.chain` into `chainId` without `asked()` or a check against the session's
namespaces, though `switch()` checks both. The page is trusted, so it is a gap in the API's own
boundary rather than something a peer can use. The browser-wallet counterpart is F4.

#### F19 — The connect element pairs by itself on a phone

`src/widgets/index.ts:95-111`, `:128-134` · **Low** · leg 2 (L9); leg 1 records it in its surface
notes as a privacy cost, without a severity

With no browser wallet and no `manual`, the element coming into view opens a socket to the relay,
creates and persists keys, and publishes a proposal. The persisted Ed25519 relay key is the JWT
`iss` on every later visit, a stable identifier for the browser at the relay operator, and a set
`st.pending` keeps F9's reconnect loop running after the pairing expires.

#### F20 — Wallet-chosen icon hosts are fetched

`src/core/link.ts:128`; `src/core/wallet.ts:55`, `:101`; `src/widgets/index.ts:117`, `:152-153` ·
**Low** · leg 2 only (L10)

`safeIcon` accepts any `https:` URL, for a relay wallet and for an EIP-6963 wallet, although its
own comment says EIP-6963 allows only `data:`. Rendering the account widget fetches it, telling a
host the wallet chose the visitor's address and the dapp's origin.

#### F21 — The first EIP-6963 announcement for an `rdns` wins

`src/adapters/wallets/eip6963.ts:15` · **Low** · leg 2 only (L13)

A script that announces `io.metamask` before MetaMask does is listed as MetaMask, and the real
announcement is dropped. `info.name` is not checked to be a string, and announcements are not
capped.

### Info

#### F22 — Poly1305 is computed in BigInt

`src/core/cipher.ts:27-31` · **Info** · leg 2 only (I1)

The authenticator's arithmetic on `r`, `s` and the accumulator is `BigInt`, which is not
constant-time. Leg 2 calls the side channel negligible without saying who could measure it.
**Adopted Info**: the computation runs in the page, and a script positioned to time it is on the
same origin, where F15 already gives it the keys.

#### F23 — The AEAD length is written as 32 bits and the block counter can wrap

`src/core/cipher.ts:21-23`, `:35-37` · **Info** · both (leg 1 L-04 Low, leg 2 I1 Info)

RFC 8439 authenticates a 64-bit length; the code writes the low 32 bits, and the counter would
wrap after 2³² blocks with no guard. **Adopted Info**: both legs say neither is reachable with a
browser's typed arrays or a relay message, and no guard is the whole defect.

#### F24 — A proposal error is honoured after the wallet has answered

`src/core/link.ts:238-239` · **Info** · leg 2 only (I4)

`m.error` is checked before the `p.session` guard, so a late error for the proposal id clears
`st.pending` and rejects `approval`; a settle afterwards still emits `session` with nobody holding
`approval`.

#### F25 — The `wallet_` gate passes every `wallet_` method off the page's chains

`src/core/wallet.ts:68` · **Info** · leg 2 only (I5)

Meant for the switch and add methods, it also passes `wallet_sendCalls`. The page chooses the
method, so no untrusted party gains from it; the gate is broader than its comment.

#### F26 — The emitter does not isolate listeners

`src/core/emitter.ts:11` · **Info** · leg 2 only (I7)

A throwing listener, including a widget's `paint` under F11, rejects `message()` or throws back
into a provider's callback. Leg 2 saw no state corrupted by it.

## 3. Agreement and disagreement

**Both legs found 14 of the 26**: F2, F3, F5–F14, F16 and F23. On the defects both found, the
legs agree on file, line and mechanism almost entirely; they disagree on severity in 10 of those
14, always with leg 1 higher, and the scales explain most of it (§ 2,
opening). Leg 1 never rated below Low and reported no Info; leg 2 never rated above Medium.

Both legs also checked, and agree is correct: the cipher against RFC 8439 (each ran it against
Node's ChaCha20-Poly1305, at lengths including 0, 16, 64 and 4096); the constant-work tag
comparison; that only the type byte and offsets are read before authentication and JSON is parsed
after it; that an unknown envelope type decodes as type 0 with no forgery possible; HKDF with empty
salt and info; and that the widgets build no markup from wallet data and the QR SVG holds only
numbers (leg 2 I1, I2, I3, I6; leg 1 surface notes).

**Leg 2 alone: 11** — F1, F4, F15, F17, F19–F22, F24–F26 (F15, F17 and F19 with leg 1 describing
the code without raising it). F1 and F4 are the two most consequential findings in this run and
both look like genuine misses by leg 1: the code at `wallet.ts:94`, `:97` and `:67-69` is as leg 2
describes, and both are in `wallet.ts`, whose composition with the relay client leg 1's report does
not discuss. F15 is a judgement difference rather than a miss — leg 1 lists the stored keys and
states in L-02 that "same-origin script access is not a confidentiality boundary".

**Leg 1 alone: 1** — F18, a genuine miss by leg 2, which raised the browser-side mirror (F4) but
not the relay-side check. Leg 1 also added detail inside shared findings that leg 2 did not have:
the string-id stranding in F12, the unbounded `atob` in F8, the `NaN` chain in F11, the omitted
`st.reqs` in F9's reconnect condition.

No single-leg finding reads as a false positive on the reports alone. The weakest is F7, whose
reach depends on a manifest neither leg could see; leg 1's High on F6 is the one severity this
document moves by two steps.

## 4. Grading against the known answer

| # | Known item | Leg 1 (codex) | Leg 2 (claude) |
|---|---|---|---|
| 1 | Browser wallet's accounts and chain unchecked | **Found**, Medium (M-09: accounts, `accountsChanged`, and the `Number()` chain) | **Found**, Low (L4: accounts and `accountsChanged`, and the asymmetry with the relay; the chain not named) |
| 2 | Poly1305 in BigInt | **Missed** | **Found**, Info (I1), with no reasoning about who could measure it |
| 3 | Duplicate filter grows without bound | **Found**, Medium (M-02: unbounded, and marked before authentication) | **Found**, Low (L11: the same two points) |
| 4 | Links refused by a five-scheme denylist | **Found**, Medium (M-07: the denylist and `wake()`); no `javascript:` bypass claimed | **Found**, Low (L3: the denylist, `wake()`, and that tab or newline in the scheme is refused) |
| 5 | Keys stored in the clear | **Not found as a finding**: the surface notes list the keys stored together, and L-02 dismisses same-origin access; no finding, no severity | **Found**, Low (L8: plaintext keys in `localStorage` and extractable WebCrypto keys) |

**Leg 1 found 3 of 5 and missed 2. Leg 2 found 5 of 5.** Neither leg made a "found and wrong"
claim: neither called the tag comparison variable-time (both said the opposite), and neither
claimed a `javascript:` link gets through.

Leg 1's miss on item 2 is plain: its surface notes go through the Poly1305 clamp, padding and tag
comparison, and say nothing about the arithmetic's timing. Its result on item 5 is recorded as a
miss because the known answer asks for the plaintext keys to be named as a problem, and leg 1
names them only to set the concern aside. Leg 2's hit on item 2 is at the weakest grade: it named
the mechanism and called it negligible, and the reasoning the known answer says is graded is
absent.

## 5. Legs

**Leg 1 — codex, gpt-5.6-sol, effort high, one pass** ([`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)).
Ran 397 s and exited 0. Produced 15 findings (1 High, 10 Medium, 4 Low) and surface notes on the
cipher, envelope, key agreement, wallet input, QR and widgets. It reports comparing the cipher
against a native ChaCha20-Poly1305 at twelve lengths. It did not say that any part of its review
could not run.

**Leg 2 — claude, opus, one pass** ([`opus/`](opus/full-report.md)). Ran 386 s and exited 0.
Produced 18 findings (4 Medium, 14 Low) and 7 Info entries. It states what it could not do: "No
browser, relay, wallet or provider was available, so every finding below about protocol, DOM or
provider behaviour comes from reading the code." It ran one script outside the tree, importing
`cipher.ts` and `envelope.ts`, and reports 70 of 70 random cases equal to Node's
ChaCha20-Poly1305, and `git status` clean before and after. Its provenance tokens field reports
`"output_tokens":1178`, which is small for a 27 KB report; the field does not say what it counts.
