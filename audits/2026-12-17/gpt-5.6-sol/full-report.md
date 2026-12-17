# Independent security review

## Severity scale

- **Critical:** direct, broadly exploitable loss of session keys, signatures, transactions, or build/release control with little or no user interaction.
- **High:** practical compromise of a build host or release, or a credible path to unauthorized wallet actions or key disclosure.
- **Medium:** attacker-controlled integrity failure, persistent or targeted denial of service, privacy loss, or a compromise requiring meaningful preconditions or user interaction.
- **Low:** limited-impact robustness or protocol-compliance defect with difficult preconditions.

## Findings

### H-01 — A missing local compiler makes the build execute a registry package

**Severity:** High  
**Location:** `tools/build.ts:43`

The build invokes `npx tsc` without a no-install constraint or an explicit package identity. When no local `tsc` binary is installed, `npx` can resolve, download, and execute the registry package owning that command. This turns an incomplete or selectively installed build environment into registry-controlled code execution under the build user's credentials; the command name also does not pin a version or integrity.

**One-line reproduction:** Install the build dependency needed to start this script but leave the local `tsc` binary absent, then run `node tools/build.ts` and accept/observe `npx` fetching and executing the package resolved for `tsc`.

### M-01 — Relay replays become fresh protocol actions after every reload

**Severity:** Medium  
**Location:** `src/core/link.ts:153`, `src/core/link.ts:217-222`, `src/core/link.ts:249-271`

Replay state is an in-memory `Set` and is neither persisted nor tied to protocol request IDs or state transitions. The relay can retain any valid encrypted frame, wait for a reload, and deliver it again. A replayed `wc_sessionSettle`, update, extend, event, or delete is processed as new; an older update/event can roll accounts or the active chain back after a newer one, and a replayed settle can replace current namespaces, metadata, and expiry. The relay does not need the session key because it reuses the original authenticated ciphertext.

**One-line reproduction:** Deliver a valid encrypted accounts update A, then update B, reload the page, and have the relay redeliver A on the same session topic; the stored accounts revert to A.

### M-02 — Unauthenticated relay frames permanently grow the replay set and are decoded without a size bound

**Severity:** Medium  
**Location:** `src/core/link.ts:217-221`, `src/core/envelope.ts:11-13`, `src/core/bytes.ts:9`

For a known pairing or session topic, `message()` inserts a relay-controlled marker into `seen` before base64 decoding or authenticating the envelope. Each distinct invalid frame therefore leaves a permanent entry. The complete frame is also passed to `atob` with no length limit before authentication. A malicious relay can exhaust the tab with many small invalid frames or one very large frame; authentication does not bound the work or memory first.

**One-line reproduction:** Send repeated `irn_subscription` notifications for the active topic with distinct invalid base64 messages; every notification adds a new `seen` entry before `decode()` rejects it.

### M-03 — Relay and wallet silence leaves operations pending forever, and expired answers remain valid

**Severity:** Medium  
**Location:** `src/core/link.ts:167-168`, `src/core/link.ts:161-162`, `src/core/link.ts:224-231`, `src/core/link.ts:315-320`, `src/core/wallet.ts:49-57`, `src/core/wallet.ts:67-74`

Relay RPCs, relay wallet requests, and browser-provider requests have no deadline. The displayed `asking()` count merely stops counting a relay request after 300 seconds; it does not delete `st.reqs`, reject its waiter, or prevent a later response from resolving it. A withholding relay or wallet can accumulate stored requests and live promises indefinitely, and can return an answer long after the request's advertised expiry when the dapp may no longer expect it.

**One-line reproduction:** Publish a request successfully, withhold its wallet response for more than 300 seconds, then return the matching ID; `asking()` has reported zero but the original promise still resolves.

### M-04 — Reconnection stops after one failed attempt and omits reloaded outstanding requests

**Severity:** Medium  
**Location:** `src/core/link.ts:175-190`, `src/core/link.ts:286-292`

The close handler schedules one call to `online()`, but a connection that fails before opening uses the temporary rejection handlers and never installs the close handler that schedules another retry. The failure is swallowed by the scheduled callback, leaving request waiters unresolved. After a reload, persisted `st.reqs` have no entries in `waits`; a later close also does not reconnect because the condition checks only `waits.size || st.pending`, not `st.reqs` or the live session.

**One-line reproduction:** Close an active socket while a request waits, then make the next transport fail before `onopen`; no further connection is scheduled and the request never settles.

### M-05 — Runtime-unchecked response IDs permit unsolicited results and strand real waiters

**Severity:** Medium  
**Location:** `src/core/link.ts:101-105`, `src/core/link.ts:223-231`

`st.reqs` is a normal prototype-bearing object and the decoded `m.id` is never required to be a number. An ID such as `toString` or `constructor` finds an inherited value and is treated as an answer to a request that never existed, emitting a forged late-result event with a non-string `method`. Conversely, returning a real numeric ID as a JSON string finds the stored object property but misses the number-keyed `waits` map, so the real promise is left pending and a late-result event is emitted instead.

**One-line reproduction:** On the authenticated session topic, send `{"id":"toString","result":"unsolicited"}`; the client emits a `result` event despite never creating that request.

### M-06 — The session state machine accepts out-of-order and repeated settlement

**Severity:** Medium  
**Location:** `src/core/link.ts:249-273`

Inbound methods are gated only by topic and method name, not by the current session phase. Updates, events, extends, pings, and deletes are accepted before settlement. Every `wc_sessionSettle`, including a second or replayed one, sets `settled`, overwrites expiry, namespaces, and peer metadata, clears the pairing, replies successfully, and emits another session. Settlement also succeeds with no valid account or approved namespace, resolving the connection as an empty session. These transitions make authenticated hostile input and relay replay overwrite newer state rather than being rejected as protocol-invalid.

**One-line reproduction:** Send two authenticated `wc_sessionSettle` requests on the session topic, the second with empty namespaces and different metadata; the second state replaces the first and emits another session.

### M-07 — Wallet metadata can turn “Open the wallet” into a phishing or external-protocol link

**Severity:** Medium  
**Location:** `src/core/link.ts:119-133`, `src/core/link.ts:313`, `src/widgets/index.ts:146-159`

`safeUrl()` blocks five active-content/local schemes but accepts every other absolute scheme and every HTTP(S) origin. A hostile wallet chooses both redirect fields, while the widget labels the resulting anchor “Open the wallet to approve.” It can therefore direct a user to an attacker-controlled HTTPS page or invoke a browser-supported external scheme such as an application intent. The validation prevents direct script URLs but does not establish that the destination is the connected wallet.

**One-line reproduction:** Set settlement metadata `redirect.universal` to `https://attacker.invalid/approve`; while a request is outstanding, the trusted-looking approval link navigates there.

### M-08 — HTTPS wallet links disclose the pairing symmetric key to the link endpoint

**Severity:** Medium  
**Location:** `src/core/link.ts:113-116`, `src/core/link.ts:160`, `src/core/link.ts:312`, `src/widgets/index.ts:120-124`

The pairing URI contains `symKey`. Two predefined app links embed the entire URI, percent-encoded, in an HTTPS URL. If the universal link is not intercepted locally—or at any server/logging layer that observes the requested URL—the destination receives the topic and symmetric key and can decrypt the proposal and race to become the wallet. The same complete key-bearing URI is deliberately placed on the clipboard by the copy button and in browser-visible anchor attributes; the bare final `wc:` link hands it to the registered scheme handler.

**One-line reproduction:** Open one of the predefined HTTPS pairing links on a device without the corresponding app and inspect the destination request URL; its decoded `uri` value contains `symKey=`.

### M-09 — Browser-provider account and chain replies are trusted as typed values and can break consumers/widgets

**Severity:** Medium  
**Location:** `src/core/wallet.ts:50-61`, `src/widgets/index.ts:144-156`

`eth_requestAccounts`/`eth_accounts` is cast to `string[]` without checking that it is an array of valid addresses, `eth_chainId` is accepted after unrestricted `Number()` conversion, and `accountsChanged` is cast then dereferenced without a shape check. These values reach the public session and events. The account widget assumes the first account has string methods, so a provider can make rendering throw; a `null` accounts event likewise throws in the provider callback. Chain replies can become `NaN` or infinity, violating the public `Session` contract even though ordinary non-wallet methods are subsequently blocked off configured chains.

**One-line reproduction:** Have `eth_requestAccounts` return `[{}]` and `eth_chainId` return `"0x1"`; drawing `<wc44-account>` throws when it calls `a.slice()`.

### M-10 — The package is built in a non-isolated directory and can include ambient files

**Severity:** Medium  
**Location:** `tools/build.ts:13-15`, `tools/build.ts:39`, `tools/build.ts:55-58`

Only `npm/lib` is cleaned before `npm pack ./npm`; the package root itself is reused. The tarball therefore consists of the generated modules, declaration tree, two themes, copied licence, package metadata, and any other file already under `npm/` that the package manifest and npm's default exclusions do not omit. A stale artifact or machine-local secret placed there can enter the published tarball. Unpacking the tarball locally does not detect or remove such files.

**One-line reproduction:** Put `npm/build-token.txt` in the package root under a name allowed by the manifest, run the build, and list the packed tarball; the file is present.

### L-01 — Relay requests can name a chain outside the dapp's configured set

**Severity:** Low  
**Location:** `src/core/link.ts:315-320`

The relay request path interpolates `Ask.chain` directly and never applies `asked()` or verifies that the wallet approved the chain. The default session chain is constrained to a configured chain, relay `chainChanged` events are constrained, and `switch()` checks both configuration and namespaces, but an explicit per-request chain bypasses all three. The page is trusted, so this is a policy-footgun rather than an untrusted-peer escalation, but it defeats the API's stated configured-chain boundary.

**One-line reproduction:** Configure `chains: [1]`, then call `request({method:"personal_sign",params:[],chain:137})`; the encrypted request names `eip155:137`.

### L-02 — Persisted records are shallow-merged without validating their shape

**Severity:** Low  
**Location:** `src/core/link.ts:148-156`, `src/core/link.ts:276-292`, `src/core/wallet.ts:88-103`

Both stored records are parsed and shallowly assigned to trusted default objects. Nested fields are not reconstructed or type-checked before use. A corrupt, older-version, or same-origin-written record can make `reqs`, `session`, `pending`, keys, topics, or the selected browser-wallet ID have arbitrary shapes, causing synchronous exceptions or subscriptions/decryption attempts with attacker-chosen material. Same-origin script access is not a confidentiality boundary, but malformed persistence can prevent the client and widgets from recovering without manually clearing storage.

**One-line reproduction:** Start `composeWalletLink` with a store returning `{"reqs":null}` and call `asking()`; `Object.keys(st.reqs)` throws instead of treating the record as corrupt.

### L-03 — A wallet can create a session with no effective expiry

**Severity:** Low  
**Location:** `src/core/link.ts:137`, `src/core/link.ts:252-255`, `src/core/link.ts:286-290`

Expiry is checked only for being a safe integer; it is not required, range-checked, or required to be in the future. A missing expiry or zero remains falsy in `resume()` and is never expired, so the persisted session symmetric key and relay subscription can live indefinitely. The relay signing key is intentionally persistent, while the pairing private key is stored until settlement/expiry and the session key is stored until delete, disconnect, or the optional truthy expiry check.

**One-line reproduction:** Settle with `expiry: 0`, reload after any interval, and call `resume()`; the session is retained because the expiry guard is falsy.

### L-04 — The AEAD length encoding is only 32 bits and no maximum is enforced

**Severity:** Low  
**Location:** `src/core/cipher.ts:21-23`, `src/core/cipher.ts:35-37`

RFC 8439 authenticates 64-bit little-endian AAD and ciphertext lengths, but the implementation writes only the low 32 bits of the ciphertext length. Its block counter also wraps after `2^32` data blocks without rejecting the input. Common browser typed-array limits make the counter wrap unreachable and usually prevent a single ciphertext from exceeding the low-32-bit length range, so normal and relay-sized messages are unaffected; a runtime capable of a larger typed array would produce non-standard tags above 4 GiB, and there is no explicit guard preserving that assumption.

**One-line reproduction:** On a runtime that permits a `Uint8Array` longer than `2^32-1`, seal a message of length `2^32+n` and compare its tag with RFC 8439; this implementation authenticates the length as `n`.

## Surface notes

The ChaCha20 block constants, little-endian key/nonce words, 20 rounds, counter-zero Poly1305 key, counter-one data stream, clamp, partial-block high bit, ciphertext padding, and constant-work tag comparison match RFC 8439 for representable ordinary messages. Zero-length plaintext authenticates the 16-byte length block; exact 16- and 64-byte boundaries add no extra ciphertext padding. Native ChaCha20-Poly1305 comparison matched for lengths 0, 1, 15, 16, 17, 63, 64, 65, 255, 256, 257, and 4096. Every production caller supplies 12 bytes from the random port; uniqueness is probabilistic and is not recorded or enforced.

Envelope decoding treats byte `1` as type 1 and skips a 32-byte sender-public-key field; every other discriminator, including unknown values, is cut as type 0. The type-1 public-key bytes are ignored. Only the discriminator and that ignored header are examined before tag verification; JSON parsing follows successful authentication. Empty, short, invalid-base64, invalid-tag, and invalid-JSON envelopes throw and are converted to error events by the relay message path. Accepting unknown discriminators is non-canonical but does not let the relay forge a valid tag.

The pairing symmetric key and X25519 private key, derived session key, long-lived Ed25519 relay key, session state, and open request IDs/methods are stored together. A proposed peer public key must be exactly 32 lowercase hex bytes before WebCrypto imports it; WebCrypto performs curve-key import/derivation checks. HKDF-SHA256 uses the X25519 shared secret with empty salt and info. Settlement does not bind its controller metadata/public-key field back to the proposal response, although possession of the derived session key authenticates the sender.

Relay settlement accounts are filtered as EVM CAIP-10 strings; namespace chains come from those accounts, including chains the page did not configure. Relay `accountsChanged` accepts raw valid EVM addresses but does not bind them to a namespace or event chain. Relay `chainChanged` is applied only for configured chains, and the settlement default chooses a configured chain; aside from the explicit override in L-01 or a malformed stored `session.chain`, relay wallet messages do not move requests to an unconfigured chain. A browser provider can report and display an unconfigured chain, but non-`wallet_` requests are blocked until it reports a configured one; the library cannot verify whether a hostile provider actually executes on the chain it reports. Browser accounts and chains otherwise have the validation gap in M-09. Names and descriptions require strings and are rendered as text; icons allow HTTPS and `data:image/` values; URL and redirect handling has M-07. Results intentionally remain `unknown`; error message/code shapes and inbound event/request IDs are not runtime-validated.

The QR SVG interpolates only dimensions and path commands generated from matrix coordinates, not the pairing text, so the pairing URI cannot inject markup. Versions are capped at 13 and a normal pairing URI is bounded; the public `qr()` function does encode the entire caller-supplied string before rejecting an oversized value, but wallet data does not control that argument in the widget.

The visible mobile picker automatically resumes and, when no browser wallet or session is found, creates keys, opens the third-party relay socket, publishes a proposal, and writes pairing state without a click unless `manual` is present (`src/widgets/index.ts:95-110`, `src/widgets/index.ts:128-134`). This exposes the visitor's connection metadata to the configured relay and creates five minutes of key-bearing persisted state merely by scrolling the element into view; it is a privacy/consent cost rather than markup execution. Wallet/provider names and accounts are inserted as text, constant SVG fragments are the only other `innerHTML`, account copying uses the full provider/wallet value, and pairing copying uses the complete key-bearing URI.
