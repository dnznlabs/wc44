# Independent security review

Limitations: the package build and project test suite could not be run because the scoped tree deliberately omits `npm/`, `tsconfig.dom.json`, dependencies, and tests. The cipher was cross-checked locally against Node's ChaCha20-Poly1305 for plaintext lengths 0, 1, 15, 16, 17, 63, 64, 65, and 1024 bytes; every ciphertext, tag, and round trip matched. No network access was used.

## Severity scale

- **Critical:** direct, broadly exploitable compromise of wallet authority or funds with little or no user involvement.
- **High:** plausible wrong-chain signing, unauthorized wallet substitution, key compromise, or direct financial-integrity impact.
- **Medium:** meaningful security, privacy, or availability impact under realistic conditions, with prerequisites or user interaction.
- **Low:** limited privacy/resource impact, defense-in-depth failure, or a problem requiring substantial cooperation from the page.

## Findings

### High — `switch()` can report success while the provider remains on another approved chain

**Location:** `src/core/wallet.ts:110`

After `wallet_switchEthereumChain` resolves, the implementation reads `eth_chainId` and feeds it to `on()`, but never checks that the observed chain equals the requested chain. If the provider returns another configured chain, `switch(target)` resolves successfully. A subsequent request with no explicit `chain` passes the guard and is sent to the provider on that other chain. This turns a provider's false success or race into an API-level false success that a dapp can reasonably use as the precondition for a transaction.

**One-line reproduction:** Configure chains `[1, 137]`; have the provider resolve `wallet_switchEthereumChain(0x89)` but answer `eth_chainId` with `0x1`; `await wallet.switch(137)` resolves and the next chainless `eth_sendTransaction` is sent while the session says chain 1.

### Medium — The public constructors default to volatile storage despite reload-sensitive transactions

**Location:** `src/index.ts:11`

`createWallet()` and `createWalletLink()` use `createMemoryStore()` unless every caller explicitly supplies a store. A reload therefore discards the pairing key, session key, and unanswered request IDs. The phone flow described by the code naturally reloads while the wallet app is foregrounded; if an `eth_sendTransaction` executed but its response had not returned, the reloaded page cannot receive the late result and can invite a duplicate submission. The exported local-storage adapter does not protect callers that follow the default API.

**One-line reproduction:** Call `createWallet({...})` without `store`, send `eth_sendTransaction`, reload before the wallet's response, and observe that `resume()` returns no session and the executed request ID can never produce a `result` event.

### Medium — First-come `rdns` identity lets one provider replace or suppress another wallet

**Location:** `src/adapters/wallets/eip6963.ts:17`

EIP-6963 announcements are indexed only by attacker-supplied `rdns`; the required per-announcement `uuid` is omitted from the model. The first provider claiming an `rdns` wins and later announcements with that value are discarded. The global cap of twenty first-arriving announcements also lets bogus providers suppress all later wallets. In the picker, the winning provider controls the displayed name and data-image icon, so a malicious provider can occupy a familiar wallet's slot and receive the user's account and signing requests.

**One-line reproduction:** Dispatch an announcement with `rdns: "io.metamask"`, name/icon matching MetaMask, and an attacker provider before the real announcement; only the attacker provider is listed under that identity.

### Medium — Authenticated wallet fields have no semantic size or cardinality limits

**Location:** `src/core/link.ts:142`

The two-megabyte WebSocket-frame limit is the only effective limit on metadata strings, icon data URLs, namespace account arrays, event arrays, error messages, and results. Valid accounts are filtered for shape but not count, and metadata is filtered for URL scheme but not length. A hostile wallet can make settlement perform large filters, deep copies, serialization, storage writes, event delivery, widget-state serialization, and image decoding on the browser's main thread. Repeated valid updates bypass the invalid-message cache. Storage quota failure is reported but the oversized in-memory session remains live.

**One-line reproduction:** Send a valid `wc_sessionSettle` just under 2 MiB whose `eip155.accounts` contains tens of thousands of valid CAIP-10 addresses and whose icon is a megabyte-scale `data:image/...` URL; settlement copies, stores, emits, and renders the payload.

### Medium — Invalid-envelope authentication is a main-thread CPU amplification primitive for the relay

**Location:** `src/core/link.ts:300`

For every new invalid message, `decode()` computes Poly1305 over the entire ciphertext using a BigInt modular multiply per 16-byte block before rejecting its tag (`src/core/cipher.ts:30`). A malicious relay knows the subscribed topic and may send endlessly many distinct messages just under the 2 MiB frame cap. The `bad` set only makes exact repeats cheap and is itself evicted at 2 MiB, so changing one byte forces roughly 120,000 BigInt block operations again. This can stall the dapp's main thread without knowing any session key.

**One-line reproduction:** Deliver repeated `irn_subscription` frames for a live topic with distinct ~1.9 MiB base64 type-0 envelopes and invalid tags; every variant performs a full Poly1305 pass before emitting `bad tag`.

### Medium — Wallet metadata creates trusted-looking navigation to attacker-chosen sites

**Location:** `src/widgets/index.ts:162`

Settlement accepts any syntactically valid HTTPS `metadata.url` and `redirect.universal` (`src/core/link.ts:134-139`). The account widget presents the former behind the wallet's chosen name and the latter as the high-intent “Open the wallet to approve” control. Neither destination is tied to the selected wallet, its app-link allowlist, or each other. The hostile wallet is therefore able to turn the dapp's shadow-DOM UI into a phishing link at exactly the moment the visitor expects an approval.

**One-line reproduction:** Settle with `metadata.redirect.universal = "https://attacker.example/approve"`, leave one request unanswered, and the widget renders “Open the wallet to approve” with that `href`.

### Medium — Browser-provider requests can remain pending forever

**Location:** `src/core/wallet.ts:102`

Connection and chain queries use `within()`, but normal `request()` calls return the provider's promise directly. A broken or hostile provider can leave a signing or transaction request pending forever; there is no deadline, cancellation, late-result event, or disconnect rejection for these waiters. This can permanently block dapp state machines that serialize sensitive actions behind the returned promise.

**One-line reproduction:** Have the injected provider return `new Promise(() => {})` for `eth_sendTransaction`; the `wallet.request()` promise never settles, including after `disconnect()`.

### Medium — HTTPS wallet links disclose the pairing key outside the browser/app boundary

**Location:** `src/core/link.ts:482`

The pairing URI contains `symKey` (`src/core/link.ts:199`). For MetaMask and Rainbow it is percent-encoded into the query of an HTTPS link (`src/core/link.ts:117-119`). The destination web service, redirect infrastructure, browser history, and software with URL-history access can therefore read a bearer secret that was otherwise intended to be transferred locally by QR/app handoff. Any reader can decrypt the proposal and race to become the wallet peer; the relay itself still cannot learn the key.

**One-line reproduction:** Click the generated MetaMask link and inspect the navigation URL received by `metamask.app.link`; its `uri` query parameter decodes to a `wc:` URI containing the full `symKey`.

### Low — A live session causes an unbounded reconnect loop

**Location:** `src/core/link.ts:221`

As long as a live session, pairing, or waiter exists, every close or open failure schedules another connection attempt; backoff stops growing at 30 seconds and there is no attempt, elapsed-time, or visibility budget. A relay that repeatedly accepts and drops connections can keep a background page generating WebSockets, signing JWTs, emitting status events, and consuming battery/network for the entire session lifetime (up to a week), even when no request is active.

**One-line reproduction:** Resume a week-long session and have the relay close every socket immediately; the client reconnects every 30 seconds until expiry or explicit close/disconnect.

### Low — A relay wallet can force a cross-origin tracking request through its icon

**Location:** `src/widgets/index.ts:156`

`safeIcon()` explicitly accepts arbitrary HTTPS hosts (`src/core/link.ts:128`), and the account widget loads the first accepted URL as an image. `referrerPolicy: no-referrer` hides the page URL but not the visitor's IP address, timing, user agent, or per-session token embedded in the icon path. WalletConnect otherwise hides the visitor's network address from the wallet behind the relay, so this introduces a new direct channel to the untrusted wallet.

**One-line reproduction:** Settle with `icons: ["https://attacker.example/pixel/<unique-session-id>"]`; displaying `<wc44-account>` sends a request to that URL.

### Low — The phone picker contacts the relay and creates a pairing without a user gesture

**Location:** `src/widgets/index.ts:109`

On a coarse-pointer device with no injected wallet, merely making the picker visible calls `connect()` unless the page remembered to add `manual`. This opens a third-party WebSocket, sends the project identifier and JWT, publishes a proposal, creates key material, and may persist the pairing before the visitor asks to connect. It exposes presence/timing and spends network/battery based on viewport intersection rather than consent.

**One-line reproduction:** On a phone, attach a visible `<wc44-connect>` without `manual` to a wallet with no session or injected providers; it automatically opens the relay and publishes a pairing proposal.

### Low — Removed custom elements remain strongly retained by wallet hubs

**Location:** `src/widgets/index.ts:56`

Hub subscriptions are removed only when the `wallet` property is changed, not when an element is disconnected. `Wc44Connect.disconnectedCallback()` stops only its observer, while account and log elements have no disconnection cleanup. Log elements also add permanent closures to `Hub.fails` (`src/widgets/index.ts:194`) that are never removed even when the wallet property changes. A long-lived wallet in an SPA can therefore retain every mounted instance and repaint detached shadow trees on each event.

**One-line reproduction:** Repeatedly create, assign the same wallet to, and remove 10,000 `<wc44-account>` or `<wc44-log>` elements; wallet events still traverse retained callbacks and the elements cannot be collected.

## Required surface notes

### Cipher and envelope

The ChaCha20 constants, little-endian key/nonce words, 20-round column/diagonal schedule, feed-forward, counter starting at 1, and block-boundary handling match RFC 8439. The Poly1305 one-time key is block counter 0; `r` is clamped correctly; each partial or full block receives the required high `1` bit; ciphertext padding and the 16-byte length block are correct for zero AAD. A zero-length plaintext authenticates the all-zero length block and produces only a 16-byte tag. Exact 16- and 64-byte boundaries add no spurious data padding; the length block remains a separate Poly1305 block. The implementation restricts plaintext to `0xffffffff` bytes, so the 32-bit low ciphertext length it writes is sufficient and the ChaCha block counter cannot approach wrap. Tag comparison visits all 16 bytes, although JavaScript itself provides no strict constant-time guarantee.

Every encode call supplies twelve fresh bytes from the `Random` port and `seal()` enforces a 32-byte key and 12-byte nonce. With the default WebCrypto random adapter, nonce uniqueness is probabilistic and appropriate; there is no persisted nonce counter, so a custom/broken random port can catastrophically reuse a nonce under the long-lived pairing or session key.

The decoder checks the unsealed type byte and accepts only type 0; type 1 is rejected rather than reinterpreted. It slices the 12-byte nonce and sealed body, and `open()` rejects any body shorter than the 16-byte tag before a short nonce can reach `DataView`. Base64 errors, bad tags, UTF-8/JSON failures, and malformed envelopes throw. Only the type byte, size, and raw nonce/ciphertext boundaries are examined before authentication; JSON is parsed after the tag passes.

### Key agreement and key lifetime

`connect()` creates a random 32-byte pairing key and an ephemeral X25519 pair. The pairing key and private agreement key remain in `pending` storage until rejection, expiry, replacement, disconnect, or successful settlement. The wallet's responder key is required to be exactly 32 lowercase-hex bytes before WebCrypto import; the local WebCrypto implementation also rejected an all-zero X25519 peer with `OperationError`. X25519 output is passed through HKDF-SHA-256 with empty salt/info to produce the session key, and SHA-256 of that key names the session topic. The session key remains stored until session deletion/disconnect/expiry/replacement. The independent Ed25519 relay key is generated once, stored indefinitely, and used for one-day JWTs; a stored signing key that cannot sign is replaced.

The pairing URI and all local-store records contain bearer keys in plaintext. That is necessary for reload recovery but means a same-origin storage reader obtains the session. The stated threat model trusts the page; no cryptographic isolation from other scripts in that origin is present.

### Wallet-controlled fields and chain selection

Relay accounts are retained only as valid EIP-155 CAIP-10 addresses; provider accounts are retained only as 20-byte hex addresses. Settlement and updates choose a default only from `LinkOptions.chains`, chain events move only to a configured chain that is represented in the approved namespaces, explicit relay requests recheck both conditions, and relay requests always carry their selected CAIP-2 chain. Expiry must be a safe integer in the future and is capped to one week. Metadata names/descriptions stay text; URL/redirect/icon handling is covered in the findings. Event chain data is narrowly parsed, event accounts are shape-checked, wallet error codes are safe integers, and results remain opaque JSON delivered to the caller. The relay path did not expose a way for a wallet or relay to make a request name an unconfigured chain.

For injected providers, off-list chain events are exposed in the session but ordinary requests are blocked until the provider reports an allowed chain; switch/add-chain methods remain allowed so the wallet can return. A provider can always lie about the chain on which it executes a request; the actionable false-success case in `switch()` is reported above.

### State machine, replies, relay, and storage

Inbound wallet methods are accepted only on the current session topic. Non-settle methods arriving before settlement are capped at eight and replayed after the first settle; a second settle is ignored and not acknowledged. Processed request IDs keep the greatest fifty IDs, which makes duplicates and older replays no-ops across reloads. Updates/events also keep per-kind last IDs. Messages under old or wrong topic keys fail authentication or are ignored. The wallet can choose non-monotonic IDs, in which case a newly delivered low ID may be treated as an old replay; that is an availability/interoperability cost rather than a way for the relay to forge state.

Responses are accepted only on the current session topic and only when their safe-integer ID exists in `st.reqs`; an answer for an unasked ID is ignored. The mapping is deleted on the first answer. With persistent storage, an answer after reload becomes a `result` event containing the remembered method; without persistence, the default-store finding applies.

Relay frames must be strings no larger than 2 MiB. RPC calls and socket opens have deadlines, message/error/seen caches are bounded, the early queue is bounded, and outstanding request records are capped at fifty. The invalid-envelope CPU path and endless reconnect path are reported above. A relay can still withhold messages or lie in RPC results, which produces refusal/timeouts but does not bypass envelope authentication.

Stored JSON is shape-checked for keys/topics, IDs, expiries, replay arrays, request maps, and relay keys; session namespaces, accounts, and peer metadata are sanitized again. The configured chain and a matching namespace account are rechecked before a settled record is retained, and expiry is capped. A syntactically valid same-origin write can nevertheless install a chosen live topic/key/session and pending-request map, after which the client will display it and send encrypted requests under that chosen key. This is inherent in treating origin storage as trusted bearer state and is not isolated from other origin scripts.

### Widgets, QR, and build

Wallet/provider names, accounts, chain values, results, and errors reach `textContent`, text nodes, or clipboard text rather than markup. The only `innerHTML` assignments are the constant copy icon and `qrSvg()` output. QR input bytes influence only matrix bits; the SVG generator emits fixed markup and numeric path coordinates, so the pairing URI cannot inject markup. QR versions are capped at 13 and oversized text throws; the actual pairing URI has fixed-size topic/key fields.

The build emits `wc44.js`, `qr.js`, `widgets.js`, their declaration entrypoints and declaration tree, and the two theme stylesheets. `npm pack` also includes the allowed package `package.json`, `README.md`, and the root `LICENSE` copied into `npm/`. The build deletes and recreates `npm/lib`, rejects other top-level entries in `npm/`, rejects compiler outputs other than JavaScript, CSS, and declarations, emits no source maps, and strips legal comments. Nothing in the reviewed build logic intentionally embeds absolute paths, environment variables, or host metadata; the contents of the out-of-scope manifest, README, LICENSE, compiler config, and installed build tools could not be inspected.
