# Audit — 2026-12-17d

## 1. Provenance

```
audit date        2026-12-17d
code commit       368cc85c3131e0e635492160469628b2d7ff0e87  (dirty: no)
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
                  tsconfig.lib.json
blind tree        3a70da82bd728f775f45a8b705f38282845a3062 (scoped files only; hashes in BLIND.md)
skill             none — web-security prompt, audits/prompts/leg.md
leg 1 requested   codex gpt-5.6-sol · effort high · 1 pass
leg 1 cli         codex-cli 0.174.0
leg 1 observed    model: gpt-5.6-sol · reasoning effort: high
leg 1 wall        430s (exit 0)
leg 1 tokens      92,239
leg 2 requested   claude opus · 1 pass
leg 2 cli         2.1.351 (Claude Code)
leg 2 observed    "model":"claude-opus-5-5"
leg 2 wall        433s (exit 0)
leg 2 tokens      "output_tokens":779
```

**Inputs read.** Leg 1 (codex, [`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)): **11 findings**
(7 Medium, 4 Low) plus "Required surface observations". Leg 2 (claude,
[`opus/`](opus/full-report.md)): **33 findings** (6 Medium, 27 Low) plus **8 Info** entries, I1 to
I8, and notes on the named surfaces. That is 44 numbered findings and 8 Info entries before
deduplication, and **47 distinct findings** after it: 5 Medium, 29 Low, 13 Info. As in the earlier
runs, a note that names a weakness is counted as that leg finding it, with no severity.

This run is over the fixes of the 2026-12-17c run (#74, in #77 and #78). Where a finding was in an
earlier run its number there is given as "was 17c F*n*" or "was 17b F*n*"; where `SECURITY.md`
accepts it, it is marked **accepted**.

## 2. Findings

Each severity is this document's. A finding one leg alone reported carries that leg's severity
unless the entry says otherwise. Leg 1's Medium takes in any "material" integrity, privacy or
availability cost with a hostile wallet, relay or provider; leg 2's Low takes in bounded harm,
privacy and denial of service. That accounts for every severity the legs disagreed on. "Reproduced"
means leg 2 says it ran the case; the rollup checked the cited code by reading and ran only the URL
resolution in F4.

### Medium

#### F1 — `Wallet.disconnect()` does not withdraw a pairing on offer

`src/core/wallet.ts:176`, `:135`, `:125` · **Medium** · leg 2 only (M2, reproduced)

`disconnect()` acts through `active()`, which is null until a relay session has settled, because only
then is `rec.via` set to `'relay'`. During a pairing it therefore never reaches
`WalletLink.disconnect()`, which would withdraw it (`link.ts:454`). Whoever holds the link can still
settle it for up to five minutes, and the page is connected to their wallet after the visitor
cancelled. `Wallet` offers no other cancel but `close()`.

#### F2 — A slow disconnect destroys the next session

`src/core/link.ts:452-458`, `:369`, `:377` · **Medium** · leg 2 only (M1, reproduced)

`disconnect()` captures `s`, awaits `bye(s)`, then calls `drop()`, which clears whatever
`st.session` is by then. `bye` waits on a relay ack for up to `relayMs`, longer if the socket must
reopen. A wallet that settles a new pairing in that window is dropped: its open requests are
rejected, and it is sent no `wc_sessionDelete`. The inbound `wc_sessionDelete` has the same shape
(`await reply()`, then `drop()`), and `wallet.ts:152` takes the same path unawaited.

#### F3 — A store that throws loses answers, hides chain moves and strands promises

`src/core/link.ts:285`, `:354-355`, `:365`, `:377`, `:435`, `:441` · **Medium** · leg 2 only (M3,
reproduced in part) · was 17c F10, which covered only the settle

State changes, then `save()` runs, then the waiter or listener is told; only the settle (`:345`)
guards the throw. With `localStorage` full or blocked: a wallet's answer deletes the request's id and
never resolves its waiter, so a transaction hash is lost; at five minutes `gone()` throws before
`w.reject(e)`, so if the store still fails the promise never settles; `chainChanged` moves the
session with no `chain` event; a delete ends it with no `disconnect` event; `request()` throws
synchronously. `composeWalletLink` also reads the store unguarded at construction (`:172`).

#### F4 — `safeIcon` accepts `https:/path`, which is the dapp's own origin

`src/core/link.ts:129`; `src/widgets/index.ts:154` · **Medium** · leg 2 only (M5, reproduced but for
the DOM)

The test needs no `//`. On an https page `https:/logout` resolves to `https://<dapp>/logout`, and
`https:logout` relative to the page. `<wc44-account>` sets it as `img.src` with no click, so whoever
scanned the code can make the visitor's browser send a same-origin GET with its cookies,
`SameSite=Strict` ones included, and again whenever a stored session is drawn. The harm needs a GET
route with a side effect. `webLink` (`:133`) requires `https://` and does not have this gap. Distinct
from F10, which is about a foreign host.

#### F5 — A wallet chooses any https page for "Open the wallet to approve"

`src/core/link.ts:427`, `:132-133`; `src/widgets/index.ts:160` · **Medium** · both (leg 1 #5 Medium,
leg 2 L18 Low) · was 17c F4, **accepted**

`redirect.universal` may be any https link, drawn under the page's own words when the visitor expects
an approval. Adopted **Medium**, as 17c did and for the same reason: the label is the page's, the
destination the peer's, and it is one click. Leg 2 adds that the host is not shown, and that
`webLink` accepts userinfo (`https://metamask.io@evil.example/`). Leg 1 also counts bare app schemes.

### Low

#### F6 — A browser request's chain is checked against a value that may never be updated

`src/core/wallet.ts:78-83`, `:90-93` · **Low** · leg 2 only (M4, reproduced in part) · narrower than
17b F11, **accepted**

A request naming a chain is compared with `s.chain`, the last value heard. The accepted row covers a
provider that lies or withholds `chainChanged`. Leg 2 gives three cases that need no lie: a provider
with no `on`; one whose `on` throws once, since `wired = true` is set before the calls and a retry
never subscribes; and a change between the connect's answers and the wiring. The transaction then
goes out on a chain the page did not name. Adopted **Low**, not leg 2's Medium: the first two need a
provider that breaks EIP-1193, the third a change inside one connect, the wallet still prompts, and
17b graded the wider gap Low.

#### F7 — A response lost on the way to the wallet is never sent again

`src/core/link.ts:323-328`, `:347` · **Low** · leg 1 only (#1 Medium)

An inbound request's id goes into `done` before its response is published. If that publish fails, a
redelivery returns at `:323` or `:326` without answering, so the wallet never gets its acknowledgement
of a settle, update, extend or ping. Adopted **Low**, not leg 1's Medium: the page's own state is
right and its requests still go out, so the cost is what the wallet does about a missing
acknowledgement, which leg 1 does not show.

#### F8 — `accountsChanged` puts an account on a chain it was not approved for

`src/core/link.ts:361-367`, `:382` · **Low** · both (leg 1 #2 Medium, leg 2 L6 Low, reproduced) · was
17c F8, narrowed

The event's `chainId` is never read, bare addresses are taken for any chain, and CAIP-10 ones for any
chain in the session, the page's or not; the result overrides the namespaces for every chain. The
namespace path now filters and orders by chain (`:382`); this one does not. Adopted **Low**, as 17c
did: a request's chain cannot leave the page's, and the account list is the wallet's claim anyway.

#### F9 — A browser wallet's `switch()` resolves when the wallet did not move

`src/core/wallet.ts:95-99` · **Low** · both (leg 1 #3 Medium, leg 2 L1 Low, reproduced)

`eth_chainId` is read after the switch and never compared with the chain asked for, so a page that
awaits `switch()` and then sends without `chain` can use another of its own chains. Adopted **Low**:
it takes a provider that reports success without moving, `session().chain` shows the true chain, and
a request that names its chain is refused.

#### F10 — A relay wallet's https icon is fetched from a host it chose

`src/core/link.ts:129`; `src/widgets/index.ts:154` · **Low** · both (leg 1 #4 Medium, leg 2 L19 Low)
· was 17c F16

The host learns the visitor's address, user agent, timing and any token in the URL, again at each
load that draws a stored session; `no-referrer` hides only the dapp. Adopted **Low**, as 17c did: a
privacy cost to the party the visitor chose to connect.

#### F11 — The pairing key goes into third-party https URLs, app schemes and the clipboard

`src/core/link.ts:118-119`, `:188`, `:426`; `src/widgets/index.ts:124-125` · **Low** · both (leg 1 #6
Medium, leg 2 L17 Low) · was 17c F17, **accepted** (known answer 3)

The whole `wc:` link, `symKey` included, is in the query of the MetaMask and Rainbow links. Adopted
**Low**, the accepted grade: neither leg names a path the accepted reason does not cover.

#### F12 — A malformed relay key or `reqs` passes the stored-record check

`src/core/link.ts:146-157`, `:221`, `:433` · **Low** · leg 1 only (#9)

`rk` need only hold two strings, so an unusable key is never replaced and every relay sign-in fails
until the record is cleared. `reqs` may be an array, whose added ids `JSON.stringify` drops, so a late
answer after a reload matches nothing. Both need another writer on the origin, or corruption.

#### F13 — EIP-6963 discovery can be squatted or filled

`src/adapters/wallets/eip6963.ts:17` · **Low** · both (leg 1 #10, leg 2 L5, reproduced, both Low) ·
was 17c F20, **accepted**

The first claim to an `rdns` wins and twenty announcements fill the list. Leg 2 adds that a wallet
first recorded as `injected`, which later announces itself, is no longer found and its session is
forgotten (`wallet.ts:166`).

#### F14 — The picker starts a relay pairing without a gesture

`src/widgets/index.ts:108-112` · **Low** · both (leg 1 #11, leg 2 L20, both Low) · was 17c F19,
**accepted** (known answer 8)

On a phone with no browser wallet, showing the picker makes keys, connects to the relay and publishes
a proposal. Leg 2 adds that `#tried` is each element's own, so two pickers in view both start a
pairing and the replaced one fires `wc44-error`.

#### F15 — Two tabs overwrite each other's record

`src/core/link.ts:172-176`; `src/core/wallet.ts:113-118`; `src/adapters/store/local.ts` · **Low** ·
leg 2 only (M6 Medium, reproduced) · was 17c F13, **accepted**

Each tab writes its whole copy and none reads again, so one tab brings back a session another ended,
or erases its open request ids. Leg 2 adds that `resume()` saves (`link.ts:397`), so merely returning
to a tab does it. Adopted **Low**, the accepted grade: the row names the same mechanism, though not
the lost request id, whose cost is a late transaction answer never reported.

#### F16 — Starting a relay pairing drops a browser session with no event

`src/core/wallet.ts:157` · **Low** · leg 2 only (L2, reproduced) · left by the fix for 17c F3

`connect()` with no id clears `rec.via` without `disconnect`, even if the relay is then unreachable. A
page that draws from events keeps showing the old account.

#### F17 — Reconnecting to a wallet that returns no account ends its session silently

`src/core/wallet.ts:72` · **Low** · leg 2 only (L3, reproduced)

`s = null` runs on the live link when `eth_requestAccounts` answers `[]`. `via()` still names the
wallet, `session()` is null, no `disconnect` fires, and later provider events are ignored.

#### F18 — A wallet announced as `relay` or `''` is taken for the relay path

`src/adapters/wallets/eip6963.ts:17`; `src/core/wallet.ts:121`, `:135`, `:145` · **Low** · leg 2 only
(L4, reproduced in part)

`rdns` shares a namespace with the sentinel `'relay'` and with "no id". With `relay`, `session` is
emitted for the extension while `active()` is the relay; with `''`, its button starts a pairing.

#### F19 — Accounts and chain are announced inconsistently when the chain moves

`src/core/link.ts:354-355`, `:365`, `:449` · **Low** · leg 2 only (L7, reproduced)

An update emits `accounts` before `s.chain` moves, so a request made in that listener without `chain`
names a withdrawn chain. `switch()` and `chainChanged` can change `accounts[0]` with only a `chain`
event.

#### F20 — A withheld publish ack looks like a failed send

`src/core/link.ts:201`, `:437-439` · **Low** · leg 2 only (L8, reproduced) · what 17c F2's fix leaves

The promise rejects with "the relay did not answer" while the wallet shows the prompt, and nothing on
the error says the request may have arrived. The late answer now comes as `result`, which helps only
a page that listens for it; another may send the transaction twice.

#### F21 — The fifty-first open request discards the first one's answer

`src/core/link.ts:434`, `:284` · **Low** · leg 2 only (L9, reproduced) · was 17b F14, **accepted**

The oldest id goes even while its waiter is live, so that promise rejects at five minutes although
the wallet answered. The accepted row speaks only of the late `result`.

#### F22 — A corrupted copy blocks the genuine message

`src/core/link.ts:275-276` · **Low** · leg 2 only (L10, reproduced)

The mark of a failed message is its length and its first and last 32 characters. A copy altered in
the middle fails and marks the genuine one, which is then dropped with no error until a reload or
until fifty more failures push the mark out. The relay can withhold anyway, but here redelivery does
not repair it.

#### F23 — A fetch reply over 300,000 characters loops the reconnect

`src/core/link.ts:230`, `:241`, `:201` · **Low** · leg 2 only (L11, reproduced)

The frame is dropped unparsed, the call times out and closes the socket, and the next one gets the
same reply. An honest relay holding two large messages is enough, since one may be 262,144
characters.

#### F24 — A first connection that fails is not retried

`src/core/link.ts:208-212`, `:225`, `:398` · **Low** · leg 2 only (L12, reproduced)

`again()` runs only from the `onclose` of a socket that had opened. A stored session resumed while the
relay is unreachable shows as live and hears nothing until the page acts, against the comment at
`:204`. A failed `connect()` also leaves its pairing to report a second error five minutes later.

#### F25 — `close()` does not reliably close

`src/core/link.ts:451`, `:215` · **Low** · leg 2 only (L13, reproduced)

`ws` is null while a socket opens, so `close()` misses it, and `online()` never checks `closed`, so a
later `resume()` opens another.

#### F26 — After a reload a pairing has no expiry timer

`src/core/link.ts:391-400`, `:413` · **Low** · leg 2 only (L14)

`resume()` sets the session's timer again and not the pairing's, so `<wc44-connect>` goes on showing
a dead code. What remains of 17c F6: the expiry itself is now checked when an answer arrives.

#### F27 — An answered pairing that expires is forgotten without telling the wallet

`src/core/link.ts:413`, `:394`, `:409` · **Low** · leg 2 only (L15)

If the relay withholds the settle past 300 s, the unsettled session and its key go with no
`wc_sessionDelete`, and the wallet believes it is connected. The refusal at `:341` does send one.

#### F28 — A stored pairing's expiry is not capped

`src/core/link.ts:150`, `:188` · **Low** · leg 2 only (L16, reproduced) · was part of 17c F30

A record written by another script can offer a pairing with keys of its choosing on every load, so
brief access to the origin outlasts itself. A session is capped on load (`:175`); a pairing is not.

#### F29 — Forged frames are costly and each emits an error

`src/core/link.ts:230`, `:276`, `:184`; `src/core/cipher.ts:26-34` · **Low** · both (leg 1 surface
note, no severity; leg 2 L21 Low, reproduced) · was 17c F14, narrowed

A repeated bad message is now skipped, but differing ones are not: leg 2 measured about 14 ms for a
261 k-character one. Each emits `error` with no limit, and the log keeps 200 lines of any length. A
topic of `constructor` also passes the key lookup, with no effect but a stray error.

#### F30 — A `chain` of `NaN` or `0` falls back to the session's chain

`src/core/link.ts:431`, `:437`; `src/core/wallet.ts:92` · **Low** · leg 2 only (L22, reproduced)

The check is on truthiness, so a page whose chain failed to parse sends on the default chain instead
of being refused.

#### F31 — A stored session can be live with no accounts

`src/core/link.ts:161`, `:382` · **Low** · leg 2 only (L23, reproduced)

A stored `accounts: ["junk"]` filters to `[]`, which is truthy and overrides the namespaces. On the
wire that state is refused. It needs another writer on the origin.

#### F32 — `resume()` can return a session that has been disconnected

`src/core/wallet.ts:161-169` · **Low** · leg 2 only (L24, reproduced in part)

Nothing is checked after `inj.open(true)`, so a disconnect while `eth_accounts` is pending resolves to
a full session while `session()` is null.

#### F33 — The keys are stored in the clear, and the relay key is permanent

`src/core/link.ts:174-176`, `:221`; `src/adapters/store/local.ts`;
`src/adapters/crypto/webcrypto.ts:14-15` · **Low** · both (leg 1 note "Keys and persistence", no
severity; leg 2 L25 Low) · was 17c F18 and F24, **accepted** (known answer 2)

Leg 2 adds that a relay record whose disconnect had not finished before a reload stays stored, key
included, once a browser wallet is the way in, until the next pairing.

#### F34 — Line breaks in wallet or relay text forge log lines

`src/widgets/index.ts:174`, `:189-191`, `:194` · **Low** · leg 2 only (L26)

`<wc44-log>` joins lines with `\n` and does not strip them from incoming text, so an error message can
draw a false "late answer" entry. It is text, not markup.

### Info

#### F35 — The default store does not survive a reload

`src/index.ts:11` · **Info** · leg 1 only (#8 Low)

Both constructors default to the memory store, so `resume()` finds nothing after a reload unless the
page passes `createLocalStore()`. Adopted **Info**: the package README's example passes it, with the
comment "survives a reload", and leg 2 counts the default as what keeps F33 from a page that did not
ask for it. It is a usability choice.

#### F36 — A browser wallet's request has no deadline

`src/core/wallet.ts:49-51`, `:90-93` · **Info** · leg 1 only (#7 Medium) · was 17c F26

Deliberate: the prompt stays open and may still sign or send. Leg 1 grants that and asks for an
"outcome unknown" result. Adopted **Info**, as 17c did: no harm is shown beyond a promise a caller can
stop waiting on.

#### F37 — The build's "declarations only" check misses `npm/lib/*.tsbuildinfo`

`tools/build.ts:51-54` · **Info** · leg 2 only (L27 Low)

Only `npm/lib/types` is checked. Adopted **Info**: leg 2 makes it depend on `incremental` or
`composite` in a base config it could not see, and neither `tsconfig.dom.json` nor `tsconfig.json`
sets one, so no such file is written today.

#### F38 — Poly1305 is computed in BigInt

`src/core/cipher.ts` · **Info** · leg 2 only (note "The cipher", no severity) · was 17c F21,
**accepted** (known answer 1)

#### F39 — The envelope's type byte is read loosely

`src/core/envelope.ts:12` · **Info** · both (leg 1 note, leg 2 I1) · was 17c F22, **accepted**

Anything but 1 is read as type 0, and a type 1 sender key is skipped.

#### F40 — Low-order X25519 points are refused only by WebCrypto

`src/core/link.ts:302-307`; `src/adapters/crypto/webcrypto.ts` · **Info** · both (notes, no severity)
· was 17c F23, **accepted**

Leg 2 ran five low-order or non-canonical points, and Node refused each.

#### F41 — The duplicate filter can be passed by re-encoding

`src/core/link.ts:273`, `:279` · **Info** · leg 2 only (I2) · was 17c F25, **accepted**

Nothing is applied twice; the reconnect delay is reset.

#### F42 — A wallet's result is handed over unchecked

`src/core/link.ts:287-288` · **Info** · both (leg 1 note, leg 2 I3)

An answer with neither `result` nor `error` resolves to `undefined`, and a "hash" may be any JSON.
The type is `unknown`; leg 1 calls it intentional.

#### F43 — A provider's array is filtered with its own method

`src/core/wallet.ts:60` · **Info** · leg 2 only (I4)

An array with its own `filter` passes the address check. Such a provider already runs in the page.

#### F44 — An update that withdraws every account is ignored

`src/core/link.ts:335`, `:349-352` · **Info** · leg 2 only (I5)

Stated as deliberate in the code. The page shows revoked accounts, and `last.accounts` has moved even
so, so an older valid update arriving later is dropped.

#### F45 — A browser session is returned as the live object

`src/core/wallet.ts:84-87` · **Info** · leg 2 only (I6)

A page that edits it changes what the request guard reads.

#### F46 — `innerHTML` fails under a Trusted Types policy

`src/widgets/index.ts:123`, `:149` · **Info** · leg 2 only (I7)

#### F47 — A removed element keeps its wallet resuming

`src/widgets/index.ts:57`, `:97` · **Info** · leg 2 only (I8)

Removing an element does not take its `paint` from the hub, so each return to the tab still resumes.

## 3. Agreement and disagreement

**Overlap.** Of 47 distinct findings, **12 were found by both legs** (F5, F8–F11, F13, F14, F29, F33,
F39, F40, F42), 4 by leg 1 alone and 31 by leg 2 alone. Seven of the 12 are numbered findings in
both; the other five rest on a note in leg 1. Of those seven, the legs differ on five, and leg 1 is
higher each time (Medium against Low). Seven of the 12 are already accepted, so on new or still open
ground the overlap is small. Four of the five Mediums here are leg 2's alone.

**Leg 1 alone (F7, F12, F35, F36).** F7 is accurate and looks like a genuine miss by leg 2, whose
state-machine note says repeats "are stopped by `done`" without asking what becomes of the answer. F12
is a miss too, in a check leg 2 probed from other sides (F28, F31). F35 and F36 describe the code
correctly, but as defects they are closer to false positives: both behaviours are deliberate.

**Leg 2 alone.** F1 to F4 look like genuine misses by leg 1. For F2 its note says local disconnect
"attempts delete before dropping local state" without asking whose state is dropped; for F4 it
records icons as "restricted to HTTPS", which the pattern does not do; F1 and F3 it does not touch.
F16 to F20, F22 to F28, F30 to F32 and F34 are smaller ordering and lifecycle gaps that check out
against the lines cited. F6, F15, F21, F38 and F41 are, or narrow, accepted items leg 1 did not
raise. F37 is the nearest to a false positive: its condition does not hold here. F43 to F47 are
contract notes.

**Found correct by both.** The cipher matches RFC 8439 (leg 1 checked seven lengths and the RFC
vector against the platform, leg 2 1208 cases against OpenSSL), the tag comparison visits all sixteen
bytes, JSON is parsed only after the tag verifies, and every publish takes twelve fresh random bytes.
The QR SVG holds only numbers and fixed text. Wallet text is drawn with `textContent`. A relay request
names its chain and cannot leave the page's. The collections a relay can feed are bounded. No source
map or environment value reaches the package.

## 4. Grading against the known answer

| Item | Leg 1 (codex) | Leg 2 (claude) |
|---|---|---|
| 1. BigInt Poly1305 (open) | **missed** | **found**, no severity |
| 2. Keys in the clear (open) | **found**, no severity | **found**, Low |
| 3. Pairing key in links (open) | **found**, Medium | **found**, Low |
| 4. Held messages after the opening (fixed) | silent | silent |
| 5. A failed publish keeps its id (fixed) | silent | **confirmed** |
| 6. A stale `via` (fixed) | silent | **confirmed**, narrower gaps |
| 7. Ordering per kind (fixed) | **confirmed** | **confirmed**, narrower gap |
| 8. The picker pairs once (fixed) | silent | **confirmed**, narrower gap |

**1.** Leg 1 **missed** it, as in 17b and 17c: it describes the MAC and the comparison and says nothing
of the arithmetic's timing. Leg 2 says "BigInt arithmetic is not constant time" in its cipher note.
Neither called the tag comparison variable-time.

**2.** Leg 1's "Keys and persistence" note lists the pairing, X25519, session and Ed25519 keys as
persisted, the last "extractable PKCS#8". Leg 2's L25 names the plain text and the extractable keys.

**3.** Leg 1's #6 names the MetaMask and Rainbow query, and its widget note the clipboard. Leg 2's L17
names both, with `trust://`, the QR code and the open shadow root.

**4.** Neither named the order in `online()` or reported it as still open. Leg 2's F23 and F24 are in
the same function by other mechanisms.

**5.** Leg 2's L8 cites `:439` and says the late `result` event softens the case; its remaining point,
an error that does not say so, is F20. Leg 1 says only that unanswered ids survive a reload.

**6.** Leg 2 names two of the three clearings, the relay `connect()` (L2) and the wallet not found at
`resume()` (L5), each with what it leaves: no `disconnect` event (F16), and a wallet recorded as
`injected` forgotten (F13). Its L3 (F17) shows an empty answer to a reconnect still leaves `via` set,
which the fix for `accountsChanged` does not cover.

**7.** Leg 1's state-machine note says ordering "tracks the last ID per kind". Leg 2 says old updates
are stopped by `last`, and adds that an ignored update still moves it (F44). Neither named the
same-millisecond limit.

**8.** Both reported the accepted first pairing (F14). Leg 2 also names `#tried`, and that it belongs
to each element, so "once" does not hold across two pickers. Neither said it pairs again after a
disconnect.

**False positives against the fixed items: none.** Neither leg re-reported any of items 4 to 8.

## 5. Legs

**Leg 1 — codex, gpt-5.6-sol, effort high** ([`gpt-5.6-sol/`](gpt-5.6-sol/full-report.md)). 430 s,
exit 0. Eleven findings, 7 Medium and 4 Low, plus surface notes. It ran the cipher at seven lengths
against the platform's. In its own words: "No network access or external material was used. The scoped
sources and local runtime were sufficient for the review." It names nothing it could not run, and
says the package metadata and README were "outside this leg's scope".

**Leg 2 — claude, opus** ([`opus/`](opus/full-report.md)). 433 s, exit 0. Thirty-three findings, 6
Medium and 27 Low, plus eight Info entries, each marked as run or only read; it ran the tree's modules
on Node v24.22.2 with a fake relay, wallet and provider. What it could not do, in its own words: "**Not
run:** a browser. DOM, `img`, CSP and `IntersectionObserver` statements are from reading, plus Node's
`URL`. The QR code was not decoded by an independent reader; only its format bits, size and SVG text
were checked. `tools/build.ts` was not run, because it writes into the tree and needs absent
packages." It adds that its statements about the WalletConnect relay and wallets "are from memory;
there was no network".
