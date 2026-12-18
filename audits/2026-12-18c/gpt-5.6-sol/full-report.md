# Independent security review

This was a static review only. Runtime tests and the package build could not be run from the supplied tree because the build's package directory, extended TypeScript configuration, dependencies, and other required inputs were deliberately outside scope, and network access was forbidden.

## Severity scale

- **Critical:** direct, broadly exploitable compromise of wallet keys, signatures, or transactions with little or no additional precondition.
- **High:** reliable compromise of session security or reliable page-wide availability loss by a party already in the stated threat model.
- **Medium:** practical, scoped integrity/confidentiality loss, phishing leverage, or significant resource exhaustion requiring an active session or another material precondition.
- **Low:** limited exposure or resource cost, strong user/environment preconditions, or defense-in-depth failure.

## Findings

### High — An unauthenticated relay frame can synchronously monopolize the page with BigInt Poly1305 work

**Location:** `src/core/link.ts:248`, `src/core/link.ts:290`, `src/core/cipher.ts:26`

**One-line reproduction:** On a subscribed topic, repeatedly deliver distinct near-2 MiB JSON frames whose `message` is base64 decoding to type byte 0, a 12-byte nonce, a large ciphertext, and an invalid tag.

The 2 MiB frame ceiling still permits about 1.5 MiB of decoded ciphertext. `message()` authenticates each candidate synchronously, and `poly1305()` performs a BigInt addition, multiplication, and reduction for every 16-byte block before the bad tag is known. There is no per-socket rate limit, work budget, queue bound, or close-after-failure policy. The relay does not need a session key: it chooses the topic and ciphertext, and an invalid tag exercises the full MAC. Repeating a small number of such frames can keep the browser's main thread busy and freeze the dapp, which is a stronger effect than merely refusing relay service.

### Medium — A shape-valid stored record is accepted as an authenticated live session

**Location:** `src/core/link.ts:147`, `src/core/link.ts:180`, `src/core/link.ts:183`

**One-line reproduction:** Initialize the store with a settled record containing attacker-chosen 64-hex-character `topic` and `key`, a future integer expiry, a configured chain, one valid CAIP-10 account, and empty `reqs`, then call `resume()`.

The storage parser checks types and lengths but has no version, origin/config binding, topic-to-key invariant, or proof that the session resulted from this client's proposal and settle exchange. A record written by another same-origin script, an incompatible older release, or a different dapp configuration on the same origin can therefore become the current wallet session. The page displays its attacker-chosen account and metadata and encrypts later signing requests under the stored attacker-chosen key. The same issue applies to a fabricated in-flight pairing. Same-origin script execution is already powerful, but the stated storage boundary specifically requires records written by other scripts to be treated as hostile; here a storage-only write crosses directly into session authority.

### Medium — Non-canonical base64 bypasses replay suppression and turns one wallet request into unlimited relay publications

**Location:** `src/core/link.ts:295`, `src/core/link.ts:348`, `src/core/bytes.ts:9`

**One-line reproduction:** Capture one valid encrypted `wc_sessionPing`, deliver it once, then repeatedly redeliver it with different ASCII whitespace inserted within its final 24 base64 characters.

`atob()` accepts ignored base64 whitespace, so all variants authenticate and decode to the same envelope. Replay suppression hashes neither the decoded bytes nor the full authenticated message; it uses the last 24 characters of the relay's textual encoding. Changing ignored whitespace changes that marker. The persisted `done` list stops the request's state transition from running again, but duplicate requests are deliberately answered again, so every textual variant causes a fresh encrypted `irn_publish` call. A hostile relay can thereby amplify one captured wallet message into sustained CPU, network, and relay-RPC work without knowing the session key.

### Medium — Relay RPC identifiers repeat after 1,000 calls in one clock bucket and strand overwritten promises

**Location:** `src/core/link.ts:210`, `src/core/link.ts:212`

**One-line reproduction:** While `Date.now()` remains in one rounded millisecond bucket, cause 1,001 reply publications (for example with replay variants of a session ping) so `rid % 1000` wraps.

The identifier is `clock.now() * 1000 + (rid % 1000)`. On wrap, `calls.set()` overwrites the earlier waiter. A relay response resolves whichever waiter is currently stored, while the overwritten promise is unreachable from the map; its timeout later sees `calls.delete(id) === false` and does not reject it. This can leave a publish, disconnect, or other operation pending forever. Browser timer-precision reduction makes a clock bucket wider than the apparent one millisecond on some clients, and the replay-amplification finding gives the relay a way to generate the necessary calls from authenticated material.

### Medium — The malformed-envelope cache can retain hundreds of thousands of Set entries

**Location:** `src/core/link.ts:299`

**One-line reproduction:** Deliver 524,288 distinct four-character invalid envelope strings on a subscribed topic.

The cache is capped by the sum of JavaScript string lengths, not by entry count or actual heap cost. Four-character entries can fill the nominal 2 MiB budget with more than half a million `Set` nodes, whose indexing and object overhead are far larger than their strings. The relay needs no key because failed authentication is what adds an entry. Continuing the stream keeps the cache at that size while also emitting an error for every new value.

### Medium — The event-log widget can retain hundreds of megabytes of wallet-controlled text

**Location:** `src/widgets/index.ts:177`, `src/widgets/index.ts:178`, `src/widgets/index.ts:189`

**One-line reproduction:** With a `<wc44-log>` attached, send 200 increasing-ID authenticated `accountsChanged` events, each filling the relay frame with valid addresses for the current chain.

Each accounts list is joined into one large string and the newest 200 strings are retained. The relay frame limit still permits roughly megabyte-scale decoded event data, so a hostile wallet can cause hundreds of megabytes of live strings, repeated serialization during paints, and eventual tab termination. The core caps replay IDs and frame size but does not cap account count or the rendered/logged size of wallet fields.

### Medium — The default store loses sessions and transaction outcomes on the mobile reload the protocol is designed to survive

**Location:** `src/index.ts:11`

**One-line reproduction:** Use `createWallet(options)` without a `store`, submit `eth_sendTransaction`, let the mobile browser reload while the wallet app is foregrounded, then recreate the wallet and return the transaction result.

The default is an in-memory store, so the pairing key, session key, subscribed topic, and outstanding request ID all disappear on reload. The wallet may already have broadcast the transaction, but the new page cannot decrypt or match its answer. A dapp that interprets the missing answer as failure can prompt or send again. Callers can opt into `createLocalStore()`, but the default contradicts the stated reload path and fails without an explicit warning or refusal when a request whose effects may be irreversible is made.

### Medium — Wallet metadata controls a trusted-looking approval link to any HTTPS origin

**Location:** `src/core/link.ts:134`, `src/core/link.ts:484`, `src/widgets/index.ts:162`

**One-line reproduction:** Settle with `controller.metadata.redirect.universal` equal to `https://attacker.example/approve`, then make the dapp issue a request and click “Open the wallet to approve.”

The URL parser prevents script schemes and malformed host syntax, but it establishes no relationship between the redirect host and the wallet the visitor selected. The peer is explicitly hostile and can therefore place an arbitrary HTTPS phishing destination behind UI presented by the dapp's widget as the way to approve a wallet action. A bare arbitrary application scheme can likewise be selected through `redirect.native`, although it cannot carry additional path or query data.

### Medium — A hostile EIP-6963 provider can impersonate or crowd out browser wallets

**Location:** `src/adapters/wallets/eip6963.ts:17`

**One-line reproduction:** Before genuine providers answer discovery, dispatch announcements using a target wallet's `rdns`, name, and data-image icon—or dispatch 20 distinct fake `rdns` values—and supply the hostile provider object.

The first announcement for an `rdns` wins permanently, and the first 20 distinct values exhaust the global limit. No other EIP-6963 identifier is retained, and the displayed name/icon and programmatic `id` all come from the announcement. A hostile provider can consequently appear as a chosen wallet and suppress that wallet's later announcement, or hide all genuine wallets behind 20 fakes. Provider identity is self-asserted in this environment, but first-wins deduplication on a spoofable value turns that limitation into a deterministic UI substitution and denial of discovery.

### Low — HTTPS wallet links disclose the pairing symmetric key outside the page and wallet application

**Location:** `src/core/link.ts:117`, `src/core/link.ts:199`, `src/core/link.ts:483`, `src/widgets/index.ts:125`

**One-line reproduction:** On a phone, click the MetaMask or Rainbow link for a displayed pairing and inspect the HTTPS request URL received by the universal-link service.

The complete `wc:` URI, including `symKey`, is percent-encoded into an HTTPS query parameter. The universal-link operator, its access logs and analytics, browser history, and any downstream URL logging can therefore obtain the key needed to decrypt the proposal and become the pairing peer. The bare `wc:` link and QR necessarily disclose the key to the chosen wallet; the additional HTTPS hop expands that disclosure to web infrastructure. TLS protects the request in transit but does not hide its URL from the destination.

### Low — A visible picker initiates relay contact without user action

**Location:** `src/widgets/index.ts:109`, `src/widgets/index.ts:112`

**One-line reproduction:** On a coarse-pointer device with no injected wallet, assign a wallet to a visible `<wc44-connect>` lacking the `manual` attribute and do not interact with it.

The element resumes state, probes WebCrypto, generates pairing and agreement keys, opens a WebSocket, sends the relay the project ID, JWT-derived client identity and user-agent string, publishes a proposal, stores the pairing, and keeps retrying for the five-minute pairing lifetime. This exposes the visitor's network presence to the relay and consumes battery/network resources merely because the picker entered the viewport. The `manual` attribute avoids it, but the privacy-active behavior is the default.

### Low — A refused relay causes background reconnect attempts for the session's remaining lifetime

**Location:** `src/core/link.ts:218`, `src/core/link.ts:223`, `src/core/link.ts:266`

**One-line reproduction:** Resume a stored live session and have the relay immediately fail or close every connection.

As long as a live session, pending pairing, or wallet waiter exists, failures schedule another connection with backoff capped at 30 seconds. A settled session can retain this loop for up to a week even when the page makes no request, and there is no visibility check, retry ceiling, or explicit offline suspension. The relay can therefore impose persistent background network and battery cost while still never providing service.

## Reviewed load-bearing surfaces without an additional finding

### Cipher and nonce use

The ChaCha20 state constants, little-endian key/nonce loading, 20 rounds, feed-forward, and encryption counter starting at 1 match RFC 8439. Counter 0 supplies the first 32 bytes of the one-time Poly1305 key. The clamp mask, appended `1` bit per Poly1305 block, ciphertext padding, and 16-byte length block are consistent with AEAD with no associated data. A zero-length plaintext authenticates the all-zero length block and returns only a tag. At a 16-byte boundary no padding block is added; the following block is the lengths. The implementation caps plaintext at `0xffffffff` bytes because it writes only the low 32 bits of the 64-bit ciphertext length; that cap is far below ChaCha20's 32-bit block-counter wrap. Tag comparison accumulates all 16 byte differences before branching.

Every core caller supplies a fresh `random(12)` nonce for each publish. With the default WebCrypto adapter this is a 96-bit random nonce, including across reloads; safety therefore assumes collision-resistant randomness rather than persisted uniqueness. Key and nonce lengths are checked before block processing.

### Envelope parsing

Only type 0 is accepted. Any first byte other than zero, including type 1, is rejected before slicing the payload as a supported envelope. A short base64 decoding ultimately fails either the type check, the 16-byte tag minimum, or the exact 12-byte nonce check. JSON parsing occurs only after tag verification and decryption. The textual base64 canonicalization issue is reported above.

### Key agreement and key lifetimes

The relay Ed25519 signing key is generated on first use and retained indefinitely in the store; it signs one-day JWTs. A pairing creates a 32-byte random symmetric key and an extractable X25519 private key, both stored until settle, refusal, withdrawal, or the five-minute expiry. The peer public key is required to be exactly 32 lowercase-hex bytes before WebCrypto imports it. WebCrypto performs X25519, then HKDF-SHA-256 with empty salt and info; the derived session key and its SHA-256 topic replace the in-flight agreement state and remain stored until session deletion or expiry, capped to one week from each read/settle/extend. Session envelopes use the stored symmetric key. No explicit all-zero shared-secret test exists in this code; behavior for low-order public keys is delegated to the browser's X25519 implementation.

### Wallet fields, request matching, chains, and state transitions

Relay accounts are accepted only as EVM CAIP-10 values and exposed only on configured chains. Bare event accounts are accepted only when the event's CAIP-2 chain is the current session chain. Browser-provider accounts must be 20-byte hex addresses. Relay chain movement is restricted to configured chains also present in the session accounts; browser-provider movement to an unconfigured chain is displayed but ordinary requests are blocked while there. A request that explicitly names a chain must match the current injected chain or a configured, session-approved relay chain.

Expiry must be an integer in the future and is capped to one week. Metadata URLs and universal redirects are restricted to syntactically absolute HTTPS URLs without credentials; icons are HTTPS or `data:image/`; native wake links are bare non-web application schemes. Names and descriptions remain hostile text. Results are intentionally `unknown`; errors become `Error` objects with an integer code when present. The widgets use `textContent` for wallet names, accounts, event text, and log text. The only `innerHTML` values are a fixed copy icon and QR SVG generated exclusively from numeric module coordinates.

Proposal responses match the pending proposal ID and topic. The first valid responder key fixes the session. Non-settle requests are held, at most eight, until the one permitted settle. Session request IDs are persisted, with the newest 50 and an old-ID floor, so repeated update/event/delete messages do not reapply across reloads. A second settle is ignored. Responses are accepted only on the current session topic and only for IDs present in `reqs`; after reload they emit a late-result event instead of resolving a nonexistent promise. Session replacement deletes the prior key/topic, so messages from the prior session no longer decrypt or match.

Relay calls have an open/response deadline and wallet requests have a five-minute waiter deadline. Socket loss rejects relay calls; wallet requests remain recoverable until their own deadline. The resource and reconnect exceptions are reported above.

### QR and build

The pairing text never enters SVG markup. It is encoded to bits, and the SVG contains only integer coordinates and fixed element/attribute text. Version 13 is a hard size ceiling, bounding both QR computation and SVG output; an oversized public `qrSvg()` input throws.

The build emits the `wc44`, `qr`, and `widgets` modules, declaration files (including the declaration dependency tree), the two theme stylesheets, and the package's `LICENSE`, `README.md`, and `package.json`. It deletes and recreates `npm/lib`, rejects unexpected top-level entries in `npm/`, disables package scripts, emits no source maps, strips legal comments, and checks generated files by extension before packing. From the reviewed build code, no environment values, absolute source paths, or other building-machine contents are deliberately embedded.
