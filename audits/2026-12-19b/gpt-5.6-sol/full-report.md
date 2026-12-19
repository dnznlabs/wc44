# Independent security review

The package build and project test suite were not runnable from this scoped tree: `tools/build.ts` requires `npm/`, `LICENSE`, `tsconfig.dom.json`, `node_modules`, and package dependencies that the scope deliberately omits. No network access was used. The review is static except for a local equivalence check of the scoped cipher module against the runtime's ChaCha20-Poly1305 implementation.

## Severity scale

- **Critical:** direct, broadly exploitable compromise of wallet keys or signing authority without meaningful user action.
- **High:** practical request-integrity failure that can cause unintended signing or spending, or a broad compromise requiring limited preconditions.
- **Medium:** exploitable integrity, phishing, privacy, or sustained availability failure with material preconditions.
- **Low:** bounded or conditional exposure, persistent nuisance, or defense-in-depth failure.

## Findings

### F1 — Medium — The 51st outstanding request destroys correlation for the oldest request (`src/core/link.ts:533`)

The client stores at most fifty request-to-method mappings, but it leaves every corresponding waiter alive. Adding request 51 deletes the oldest `st.reqs` entry at line 534. A response for that request then fails the gate at line 322, so it neither resolves the original promise nor emits the late-result event; the promise eventually rejects as unanswered even if the wallet completed a transaction. Retrying after that rejection can duplicate an irreversible wallet action.

**Reproduction:** Issue 51 relay `eth_sendTransaction` requests before any answer, then return the first request's valid response; line 322 ignores it and the first promise rejects at its five-minute timer.

### F2 — Medium — Whole-record storage writes lose requests across tabs (`src/core/link.ts:184`)

Each client reads the store once into a private `st` object and every change overwrites the complete serialized state at line 192. Two tabs that loaded the same session do not merge `reqs`, session updates, replay state, or deletes. A request saved by one tab is removed when the other tab later saves its older snapshot. This is especially damaging to the documented reload flow: after the first tab reloads, an authenticated answer to its transaction has no mapping and is silently ignored.

**Reproduction:** Load the same stored session in tabs A and B, request in A, request in B, reload A, and answer A's request; B's whole-record write removed A's id, so the reloaded client drops the answer.

### F3 — Medium — An untrusted provider can occupy another wallet's picker identity (`src/adapters/wallets/eip6963.ts:17`)

Announcements are keyed only by caller-supplied `rdns`, and the first announcement permanently wins. The adapter ignores the announcement's unique instance identity and caps the map before authentic providers can replace or supplement entries. Any provider that announces first can therefore use a target wallet's name, icon, and `rdns`; the picker displays that identity but connects to the attacker's provider. Twenty fake distinct announcements also exclude every later wallet.

**Reproduction:** Dispatch an `eip6963:announceProvider` event for `com.target.wallet` with the target's name/icon and an attacker provider before the real announcement; the real provider is rejected by `found.has(...)` and the picker connects to the attacker.

### F4 — Medium — Unique maximum-size forged envelopes are an effective CPU flood (`src/core/link.ts:260`)

The two-megabyte frame limit still permits roughly 1.5 MiB of decoded ciphertext. Every unique type-0 envelope is authenticated before rejection, and Poly1305 performs a BigInt modular multiplication for each 16-byte block (`src/core/cipher.ts:30`). The `bad` cache suppresses only exact repeats. The relay knows subscribed topics and can stream unique, correctly shaped messages without knowing their keys, forcing nearly one hundred thousand BigInt rounds per frame and monopolizing the page.

**Reproduction:** On an active topic, repeatedly deliver distinct two-megabyte base64 type-0 envelopes with random ciphertext and invalid tags; every frame traverses the complete Poly1305 loop before `bad tag` is reported.

### F5 — Medium — Direct provider requests can remain pending forever (`src/core/wallet.ts:102`)

Connection and chain-discovery calls have deadlines, but ordinary EIP-1193 requests return the provider's promise directly. A provider that never resolves leaves the dapp's promise permanently pending. The library exposes no cancellation or late-result mechanism for this path, and `asking()` remains zero, so the supplied account widget cannot even represent the stuck approval. The comment at lines 49–51 explains the duplicate-transaction trade-off but does not bound the resource or application-state hang.

**Reproduction:** Have the selected provider return `new Promise(() => {})` for `personal_sign`; `wallet.request(...)` never settles.

### F6 — Medium — The event log can retain and repeatedly copy hundreds of megabytes of wallet data (`src/widgets/index.ts:182`)

`Wc44Log` caps entries by count, not bytes. Relay frames permit two-megabyte authenticated messages, and account/result events are turned into comparably large strings. Two hundred such entries retain about 400 MiB, while every repaint joins the accumulated array again and installs the result as one DOM text node. The repeated joins make the CPU and allocation cost grow quadratically before the count cap is reached.

**Reproduction:** Attach `wc44-log` and send 200 valid near-two-megabyte `accountsChanged` updates; line 195 creates a large line for each and lines 182–183 retain all 200.

### F7 — Medium — A hostile wallet controls the destination of a trusted approval link (`src/core/link.ts:524`)

Settlement metadata accepts any syntactically valid HTTPS `redirect.universal` and any bare custom scheme. When a request is pending, `wc44-account` labels that wallet-chosen destination “Open the wallet to approve” (`src/widgets/index.ts:167`). Scheme filtering prevents script URLs but does not establish that the destination belongs to the wallet the visitor selected. An authenticated hostile wallet can therefore turn the library's security-sensitive call to action into a same-tab phishing navigation.

**Reproduction:** Settle with `controller.metadata.redirect.universal` equal to `https://phish.example/`, leave one request pending, and click the rendered “Open the wallet to approve” link.

### F8 — Medium — HTTPS wallet links disclose the pairing authentication key to link infrastructure (`src/core/link.ts:523`)

The pairing URI contains `symKey` at line 208. For the HTTPS entries in `WALLETS`, `links()` embeds the complete URI in a query parameter, and the widget places that URL in an `href` (`src/widgets/index.ts:129`). The resolver host, its request logs, same-origin analytics, browser history/diagnostics, and any redirect handling can therefore receive the key during its five-minute life. Possession is sufficient to answer the proposal and become the session peer; the HTTPS link service is consequently inside the wallet-authentication trust boundary, not merely a launcher.

**Reproduction:** Start a pairing and follow either HTTPS app link; the HTTP request URL contains the percent-encoded `wc:` URI including its `symKey`.

### F9 — Low — Cross-tab request ids can collide and bind the wrong answer (`src/core/link.ts:205`)

Request ids combine the millisecond clock with a sequence initialized to only 500 possible offsets. Two tabs sharing a session and asking in the same millisecond collide with probability 1/500. Both store the same id for potentially different methods and both accept the first authenticated response carrying it; the second response is then ignored. Randomizing a small starting offset reduces but does not prevent cross-client correlation failure.

**Reproduction:** Start two clients on one session with equal randomized sequence offsets, issue different requests in the same millisecond, and deliver one response first; both clients consume it as their own answer.

### F10 — Low — A visible picker initiates relay traffic without visitor action (`src/widgets/index.ts:112`)

On a coarse-pointer device with no announced browser wallet, merely placing a non-`manual` picker on screen calls `connect()` automatically. That opens a relay socket, sends the project id and a relay identity/JWT, publishes dapp metadata and a proposal, writes keys when persistent storage is configured, and starts retry timers. It gives the relay the visitor's IP and connection timing before the visitor chooses to connect.

**Reproduction:** On a phone-like browser with no injected wallets, place a visible `<wc44-connect>` bound to a wallet and omit `manual`; line 116 starts a pairing without a click.

### F11 — Low — Detached widgets remain strongly retained and continue processing events (`src/widgets/index.ts:58`)

Assigning a wallet adds each element's bound `paint` function to a hub, but no base `disconnectedCallback` removes it. `Wc44Log` additionally installs a failure closure in `Hub.fails` at line 199 and never removes it, even when its `wallet` changes. The document visibility listener created per wallet also has no removal path. SPA mount/unmount cycles therefore retain detached shadow trees and make every later wallet event perform work for all of them.

**Reproduction:** Repeatedly create a `wc44-log`, assign the same wallet, append and remove it, then emit a wallet event; every removed element remains in the hub and is invoked.

### F12 — Low — A corrupt but syntactically valid stored relay identity is never repaired (`src/core/link.ts:162`)

Stored Ed25519 public and private material is accepted by a broad base64-length regex without checking exact encodings or that the keys match. `online()` replaces the identity only when local JWT signing fails at line 249. A valid private key paired with an unrelated or wrong-length public value still signs successfully, but the relay must reject the JWT because its `iss` names a different key. That remote rejection leaves the bad record intact, so every later relay connection fails until storage is cleared.

**Reproduction:** Store a valid Ed25519 PKCS#8 private key with `pub: "A".repeat(40)` in an otherwise valid state, then call `connect()`; JWT creation succeeds, relay authentication fails, and retries reuse the same bad identity.

### F13 — Low — A hostile relay can keep a background reconnect loop alive for the session lifetime (`src/core/link.ts:230`)

Any live session makes `wanted()` true. Every connection failure or close schedules another attempt, backing off only to 30 seconds, and a session accepted or restored from storage can live for a week. There is no retry budget, offline suspension, or visibility gating. A relay that closes every socket therefore causes repeated cryptography, JWT construction, network, timers, and status events for days even when the page makes no request.

**Reproduction:** Restore a week-long session and have the relay close each WebSocket immediately; `again()` reconnects every 30 seconds until expiry or explicit close/disconnect.

### F14 — Low — Stored account overrides are trusted without relation to the authenticated namespace (`src/core/link.ts:167`)

On load, `kept()` checks only that `session.accounts` entries look like EVM addresses. It does not require them to be present for the stored session chain in `namespaces`; `accountsOf()` then prefers the override unconditionally at line 459. A record from an older version, a corrupt write, or another same-origin script can make the page display, copy, and expose an account that the session peer never approved, even though the namespace itself passes the configured-chain check.

**Reproduction:** Store a settled session whose valid namespace contains account A but whose top-level `accounts` is attacker address B; `session()` returns B as the connected account.

## Required surface observations

### Cipher and envelope

The ChaCha20 block constants, little-endian key/nonce words, 20 rounds, counter-0 Poly1305 key, counter-1 payload stream, clamp, per-block high bit, ciphertext padding, and 64-bit length layout agree with RFC 8439 for empty associated data. The implementation writes only the low 32 ciphertext-length bits but rejects inputs above `0xffffffff`, so the high word is correctly zero. Empty plaintext authenticates the 16-byte all-zero length block and returns a tag-only sealed value. Exact 16- and 64-byte boundaries add no ciphertext padding; the length block remains a separate Poly1305 block. The maximum accepted plaintext uses about `2^26` ChaCha blocks, so its 32-bit block counter does not approach wrap. The tag comparison examines all 16 bytes before branching. Local comparisons against the runtime implementation matched lengths 0, 1, 15, 16, 17, 63, 64, 65, and 1024.

`seal()` assumes every 12-byte nonce is fresh for its 32-byte key. All in-scope production callers use `random(12)` for each publish; the browser adapter uses `crypto.getRandomValues`. There is no nonce registry across reloads, so safety rests on 96-bit random collision resistance and on custom `Random` adapters honoring the port contract.

`decode()` base64-decodes first, then accepts only a leading type byte of zero. It cuts bytes 1–12 as the nonce and the remainder as ciphertext/tag. Empty, short, malformed-base64, nonzero-type, wrong-key, truncated, and modified envelopes throw before JSON parsing; only base64 conversion and the type byte are processed before authentication. Type-1 envelopes are not parsed at all and are rejected by the type check.

### Key agreement and key lifetime

Pairing symmetric keys are 32 random bytes; their topics are SHA-256 hashes. The pairing record also contains a generated X25519 private/public pair and survives for at most five minutes. A proposal response public key must be exactly 64 lowercase hexadecimal characters before WebCrypto imports it. Curve-point and shared-secret validity are otherwise delegated to WebCrypto. HKDF-SHA256 with empty salt and info derives the session key from X25519, and SHA-256 of that key is the session topic.

After settlement, the pairing key and X25519 private key are dropped. The derived session key remains in the store until disconnect or expiry, capped at one week. A disconnected session key can remain in one of up to eight `byes` until its delete is published or its old expiry passes. The relay Ed25519 signing key persists without an expiry so reloads retain one relay identity. F12 covers malformed stored identities.

### Wallet fields, chains, and state transitions

Relay accounts are accepted only as `eip155:<positive decimal chain>:<20-byte hex address>`; browser accounts only as bare 20-byte hex addresses. Relay chains exposed by the session are intersected with the page's configured chains. Settlement chooses the first configured chain represented by an approved account. Updates stay on the current approved/configured chain when possible and otherwise choose the page's first configured approved chain. Relay `chainChanged` events move only to a configured chain already represented in the namespace. Each relay request explicitly carries its selected `eip155` chain.

Browser-provider accounts and chain ids are shape-checked. A provider event may move the displayed session to an unconfigured chain, but ordinary requests are then blocked until it returns; direct requests that name a chain must match the provider's last reported chain. The provider can still lie about where it executes a request, which no in-page wrapper can independently verify. A dapp can bypass the convenience `switch()` chain allowlist by directly issuing `wallet_switchEthereumChain` through generic `request()`; the page is trusted under the stated model, but the API does not make the configured list an absolute invariant.

Wallet metadata names/descriptions remain text. Metadata `url` and universal redirects are restricted to absolute HTTPS URLs without user-info syntax; native redirects are restricted to bare, non-web custom schemes. Icons are restricted to HTTPS or `data:image/`; browser-wallet icons are further restricted to `data:image/`. These values reach text nodes, `href`, or `img.src`, not wallet-derived markup. F7 covers the remaining destination-trust problem. Expiry must be a safe integer later than the current time and is capped at one week. Event accounts and chains are validated before state changes. Arbitrary RPC `result` values are deliberately returned as `unknown`; error message/code values are converted into a local `Error` with a safe-integer code.

The session topic must match before any wallet request is handled. Non-settle traffic arriving before settlement is capped at eight messages. Settlement happens once; a second settle is ignored. Applied request ids are retained up to fifty, and older ids are suppressed once the window is full. Per-kind last ids prevent reordered account/chain messages from rolling state backward. Wrong-topic and unknown methods are ignored. Delete removes the key and pending requests; disconnect queues an encrypted delete before forgetting the live session. F1, F2, and F9 cover response-correlation gaps.

### Relay, storage, and provider behavior

Live relay frames are limited to two million characters, held-message batches are limited by the same JSON frame, invalid-envelope cache bytes are capped near two million, authenticated deduplication retains 500 marks, early messages retain eight entries, replay ids retain fifty, outstanding stored requests retain fifty, and owed deletes retain eight. Socket opening and relay RPCs have deadlines. Pairing approval and relay request waiters have five-minute deadlines. Relay close triggers exponential reconnect capped at 30 seconds; F4 and F13 cover the remaining flood and retry costs. Withheld publish acknowledgements can also make `disconnect()` wait serially for up to eight relay-call deadlines before it resolves, although local session state is dropped immediately.

Stored JSON is shape-checked before use: topics/keys are lowercase 32-byte hex, request ids and replay ids are bounded in count and numeric shape, settled chain/expiry are integers, metadata and namespace fields are re-sanitized, configured-chain membership is rechecked, and expired records are dropped or capped. It has no version, integrity tag, transaction/merge protocol, or cross-tab coordination. F2, F12, and F14 describe consequences of those gaps.

Provider discovery caps announcements at twenty. Account and chain discovery are timed; prompting and switching are capped at five minutes, while silent reads are capped at fifteen seconds. Provider events are validated before state changes. Ordinary request results remain method-specific `unknown` values, and F5 covers their absent deadline.

### Links, widgets, QR, and build

The pairing key appears in the `wc:` URI returned by `pairing()`, copied to the clipboard, encoded into wallet-app links, and represented by the QR modules. The QR generator never interpolates the input text into SVG: it encodes bytes into a bounded version-1-to-13 matrix, and `qrSvg()` emits only numeric path commands. A pairing URI is fixed-size and below that limit. Direct callers that pass over-capacity text get an exception after `TextEncoder` has first allocated the input bytes.

Wallet/provider names use `textContent`; accounts use text/title and clipboard text; icons use filtered `src`; metadata and wake destinations use filtered `href`. The two `innerHTML` assignments contain either a fixed copy icon or numeric SVG generated internally, so wallet text cannot inject markup there. The copy buttons copy the full validated account or the full secret-bearing pairing URI. F6, F7, F8, F10, and F11 cover the remaining widget risks.

From the scoped build code, the generated package contains the three minified JavaScript entry modules, two minified theme stylesheets, generated declarations (including transitive declarations under `types/`), package metadata/README, and a copied license. The top-level `npm/` whitelist rejects extra names, the output whitelist rejects unexpected generated file types or locations, no source maps are requested, legal comments are removed, package scripts are ignored, and no environment value, hostname, absolute working path, or build timestamp is deliberately embedded. Because the manifest and other build inputs are outside this review's explicit scope, their inclusion rules and the actual tarball could not be inspected or executed here.
