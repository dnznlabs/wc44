# Independent security review

Limitation: the package build and browser behavior could not be executed from this deliberately scoped tree because the package manifest, installed build dependencies, and browser harness are absent. The review below is based on the complete named source files.

## Severity scale

- **Critical:** direct, broadly exploitable compromise of keys or assets with little or no user involvement.
- **High:** a plausible path to unauthorized signing, transaction execution, origin code execution, or comparable asset loss.
- **Medium:** a concrete trust-boundary, privacy, or page-wide availability failure requiring a malicious wallet, provider, relay, or a user action.
- **Low:** limited privacy, availability, or robustness impact, or a narrow precondition.

## Findings

### M-1 — An injected-wallet switch resolves successfully on a different chain

**Severity: Medium.** `src/core/wallet.ts:104`

After `wallet_switchEthereumChain` resolves, `switch()` asks `eth_chainId` but merely feeds the answer to `on()` and resolves regardless of whether it equals the requested chain. If the provider reports a different configured chain, ordinary requests without an explicit `chain` pass the guard at lines 99–102 and are sent there. A caller following the natural `await wallet.switch(A); await wallet.request(...)` contract can therefore send on B even though the switch to A reported success. The provider can always lie about its real execution, but here it explicitly reports B and the library still represents the switch to A as successful.

**One-line reproduction:** Configure chains `[1, 137]`; have the provider resolve `wallet_switchEthereumChain` for `0x1`, return `0x89` from the following `eth_chainId`, then observe `switch(1)` resolve and a chain-less `eth_sendTransaction` reach the provider while the session is on 137.

### M-2 — The first EIP-6963 announcement can impersonate or suppress a real wallet

**Severity: Medium.** `src/adapters/wallets/eip6963.ts:17`

Discovery keys providers only by the self-asserted `rdns`, keeps the first assertion, ignores EIP-6963's per-provider UUID, and stops after twenty entries. The picker then presents the untrusted name and icon at `src/widgets/index.ts:119` without any distinction. A hostile provider can claim a familiar wallet's `rdns` before the genuine announcement, causing the genuine provider to be discarded and the attacker's provider to receive the user's connection and signing requests. It can also fill all twenty slots to hide every later provider.

**One-line reproduction:** Dispatch an `eip6963:announceProvider` event first with a well-known wallet's `rdns`, name, icon, and an attacker provider, then dispatch the genuine announcement with the same `rdns`; `list()` and the picker retain only the attacker.

### M-3 — A relay wallet can make the page fetch a correlation URL automatically

**Severity: Medium.** `src/widgets/index.ts:155`

Relay metadata permits any syntactically HTTPS icon at `src/core/link.ts:128` and the account element loads the first one automatically. `referrerPolicy: 'no-referrer'` hides the dapp URL but not the visitor's IP, user agent, timing, or a wallet-chosen token in the icon URL. A wallet reached only through the relay can consequently correlate the browser that displayed the session with the phone-side pairing, defeating the relay's network separation without another user action.

**One-line reproduction:** Settle with `controller.metadata.icons` equal to `['https://attacker.example/track?pair=chosen-token']`; assigning the wallet to `<wc44-account>` causes the browser to request that URL.

### M-4 — The wallet chooses the destination behind a trusted approval prompt

**Severity: Medium.** `src/widgets/index.ts:161`

The session peer chooses `redirect.native` and `redirect.universal`; `wake()` returns any bare non-denied custom scheme or any HTTPS URL (`src/core/link.ts:131–139,471`). While a request is outstanding, the widget labels that destination “Open the wallet to approve.” Syntax filtering prevents script URLs but does not establish that the scheme or host belongs to the connected wallet. A malicious wallet can send the visitor to a phishing page or invoke an unrelated installed app under a trusted approval call-to-action.

**One-line reproduction:** Settle with `redirect.universal: 'https://attacker.example/approve'`, wait for the dapp to issue a session request, and click the rendered “Open the wallet to approve” link.

### M-5 — Relay-chosen ciphertexts can synchronously monopolize the page

**Severity: Medium.** `src/core/link.ts:246`

The 2 MiB frame limit still permits roughly 1.5 MiB of decoded ciphertext. `message()` authenticates each candidate synchronously at line 298, and Poly1305 performs one BigInt modular multiplication per 16-byte block at `src/core/cipher.ts:26–30`. There is no queue, rate limit, yield, or per-topic budget. The relay knows subscribed topics and can stream large unauthenticated candidates; each consumes about one hundred thousand BigInt iterations before the bad tag is known, blocking wallet UI and all other dapp work on the main thread. The invalid-message cache limits retained text bytes, not work over time or queued WebSocket events.

**One-line reproduction:** On a subscribed topic, repeatedly send near-2-MiB `irn_subscription` frames whose base64 message starts with type 0 and contains a 12-byte nonce plus about 1.5 MiB of random sealed bytes with an invalid tag.

### M-6 — The event log's count limit permits hundreds of megabytes of wallet text

**Severity: Medium.** `src/widgets/index.ts:176`

`Wc44Log` retains 200 strings but has no byte limit. Authenticated wallet event data can approach the relay's frame limit; `accountsChanged` joins the entire array at line 188, and late results are stringified at line 192. Two hundred unique large events can therefore retain roughly 300 MiB of text, in addition to parsing and repaint costs, and can exhaust a mobile page. Core account arrays and result values likewise have no element, depth, or byte bound after envelope authentication.

**One-line reproduction:** Send 200 authenticated `wc_sessionEvent` requests with increasing IDs and `accountsChanged` arrays whose valid addresses fill each near-2-MiB relay frame while a `<wc44-log>` is attached.

### M-7 — Disconnect preserves a stable relay tracking identity indefinitely

**Severity: Medium.** `src/core/link.ts:233`

The Ed25519 relay key is persisted in `st.rk` and reused as the JWT issuer. Neither `drop()` at line 412 nor `disconnect()` at lines 498–506 clears it, so a later, unrelated pairing from the same store has the same `did:key` identity even when no held messages remain to recover. The untrusted relay can link all connections and wallet sessions for the storage lifetime, across explicit user disconnects and changing network addresses.

**One-line reproduction:** Connect, record the JWT `iss` seen by the relay, disconnect, then connect again using the same store; the second JWT has the identical `iss` public key.

### L-1 — A live session causes a week-long reconnect loop controlled by the relay

**Severity: Low.** `src/core/link.ts:218`

Any live session keeps `wanted()` true. An adversarial relay that accepts and immediately closes sockets drives `again()` forever, with backoff capped at 30 seconds, until the session expires (which can be a week away). Only one retry timer exists, so this is not an instantaneous timer explosion, but it creates persistent network, radio, JWT-signing, status-event, and battery work after the relay has demonstrated that it will not carry the session.

**One-line reproduction:** Resume a week-long stored session against a relay that opens and immediately closes every WebSocket; observe a new connection attempt at least every 30 seconds until expiry or explicit close/disconnect.

### L-2 — The phone picker contacts the relay before the visitor asks to connect

**Severity: Low.** `src/widgets/index.ts:109`

On a coarse-pointer device with no browser wallet, merely making a non-`manual` picker visible calls `connect()`. This contacts the third-party relay, discloses the visitor's network address, project ID, timing, and stable relay issuer, creates and stores pairing/signing/agreement keys, publishes a proposal, and starts retry/expiry timers before a click or scan. The behavior is documented in the component, but its privacy and resource cost occurs without an affirmative wallet action.

**One-line reproduction:** On a phone-like media query, attach a visible `<wc44-connect>` with a relay-capable wallet object, no announced browser wallets, and no `manual` attribute; a WebSocket and proposal appear without a click.

### L-3 — The exported QR encoder allocates the full input before enforcing its small limit

**Severity: Low.** `src/core/qr.ts:25`

`qr()` first UTF-8-encodes the entire input and only then discovers that version 13 cannot hold it. The picker supplies a fixed-size library-generated pairing URI, and `qrSvg()` constructs markup only from numeric module coordinates, so wallet data cannot inject SVG markup there. The separately exported QR API, however, can double the memory cost of an arbitrarily large caller-supplied string before returning “too long.”

**One-line reproduction:** Call `qrSvg()` with an already-held 500 MiB string; `TextEncoder().encode(text)` attempts another roughly 500 MiB allocation before line 28 rejects it.

### L-4 — `accountsChanged` ignores the event's chain and becomes a global account override

**Severity: Low.** `src/core/link.ts:393`

WalletConnect session events carry their chain context in the request parameters, but this handler never reads `q.chainId`. Bare addresses from an `accountsChanged` event are accepted and stored in `s.accounts`; `accountsOf()` at line 417 then returns that override for every current chain. A wallet can label an account change for chain A while the session is on configured chain B, and the page will display and copy it as B's current account while requests continue to name B. A later wallet-driven chain change also retains the override because `move()` clears it only for page-driven moves.

**One-line reproduction:** While the session is on `eip155:137`, send `wc_sessionEvent` with `params.chainId: 'eip155:1'` and `event: {name:'accountsChanged', data:['0x1111111111111111111111111111111111111111']}`; `session().accounts[0]` changes while `session().chain` remains 137.

### L-5 — A validly shaped intermediate pairing record cannot recover

**Severity: Low.** `src/core/link.ts:332`

Proposal handling saves `pending.session` and only afterward creates and saves `st.session`. A termination between those synchronous writes, or a corrupt/older writer producing the same shape, passes `stored()` at lines 147–158. On resume, `keys()` ignores `pending.session`, no session topic is subscribed, `pairing()` returns null because a session is recorded on the pending object, and `proposed()` rejects another proposal answer because `p.session` is already set. The pairing remains unusable until expiry.

**One-line reproduction:** Seed the store with a valid pending pairing whose `pending.session` contains a valid topic/key but whose top-level `session` is null, then call `resume()`; no pairing URI or session can be recovered.

## Required surface observations

### Cipher and envelope

The ChaCha20 block constants, little-endian key/nonce words, ten double rounds, feed-forward, and data counter starting at one match RFC 8439. Counter zero supplies the first 32 bytes of the Poly1305 one-time key. The clamp mask and per-block appended 1 bit are correct. With no associated data, the MAC input is ciphertext, zero padding to a 16-byte boundary, eight zero bytes for the AAD length, and the little-endian ciphertext length; the implementation writes the low 32 bits and rejects plaintext above `0xffffffff`, so its admitted length is represented exactly and the ChaCha block counter remains far below wrap. A zero-length plaintext produces only a 16-byte tag over the length block. An exact block boundary adds no ciphertext padding but still appends the separate length block. Tag comparison always visits all 16 bytes before branching; JavaScript supplies no stronger constant-time guarantee.

Every production `encode()` call receives 12 random bytes from the configured random port. There is no persisted nonce counter; uniqueness relies on the default CSPRNG and the collision resistance of a 96-bit random nonce under each pairing/session key. Key and nonce lengths are enforced before encryption/decryption.

The decoder accepts only envelope type 0 and rejects type 1 or any other first byte before authentication. Short type-0 envelopes fail in `open()` before JSON parsing. Before authentication it performs base64 decoding, reads the type byte, and slices nonce/ciphertext; JSON parsing happens only after tag verification. This client has no type-1 parser because all inbound flows represented here use an already-known pairing or session symmetric key.

### Key agreement and key lifetime

Pairing keys are 32 random bytes and pairing topics are their SHA-256 hashes. The X25519 keypair is generated per pairing; the wallet public key must be exactly 32 lowercase-hex bytes, then WebCrypto import/derive is the final curve-key validity check. Derivation failures establish no session. HKDF-SHA-256 with empty salt/info produces the 32-byte session key, whose SHA-256 is the session topic. The X25519 private key and pairing key remain stored until settle, rejection, withdrawal, or five-minute expiry; the session key remains stored until delete, disconnect, replacement, or expiry. The relay Ed25519 private key remains stored beyond those events, as described in M-7. All of these records are plaintext to other scripts with access to the same origin's chosen store.

### Wallet fields, chains, state, and responses

Relay accounts are retained only as valid EVM CAIP-10 entries, and emitted bare accounts must match a 20-byte hex address. Browser-provider accounts receive the same address check. Numeric chains accept bounded safe integer/decimal/hex forms; relay chain moves and explicit requests must be both configured by the page and present in the session namespaces. Relay requests always include an explicit CAIP chain, including the session default. Browser requests cannot name a transport chain; their guard rejects ordinary requests while the provider reports an unconfigured chain and rejects an explicit `Ask.chain` mismatch. M-1 is the remaining successful-switch ambiguity, and L-4 is the account/chain association failure.

Expiry must be an integer in the future and is capped to one week. Wallet metadata names/descriptions remain text; URL/redirect/icon schemes are filtered, with the trust and fetch consequences in M-3 and M-4. Results remain arbitrary authenticated JSON for the page, while error messages become `Error` text and integer codes. Responses are accepted only on the current session topic for an ID present in stored requests; unknown IDs are ignored, and known answers after reload become `result` events. At most fifty outstanding method records are retained.

The proposal answer must match the pending proposal ID on the pairing topic. Settle must arrive on the derived session topic; up to eight pre-settle session requests are held in memory. Processed request IDs and per-kind last IDs suppress duplicates and older updates across storage reloads. A duplicate settle with the same ID is acknowledged from the processed-ID path; a different second settle is ignored. Valid update, extend, event, ping, delete, local replacement, expiry, and disconnect transitions are bounded by the stored session topic/key. Invalid updates that contain no usable page chain are ignored rather than applied.

### Relay and storage

Live relay frames must be strings no larger than 2 MiB and parse as JSON. Unknown topics and non-string encrypted messages are ignored. Authenticated duplicate marks are capped at 500; invalid message text is capped by two million text characters, though many tiny entries can still have substantial `Set` overhead. Relay RPC open/call timeouts reject and close the socket; socket loss rejects active relay calls, while wallet waits have a five-minute deadline. M-5 and L-1 cover the remaining adversarial work and retry behavior.

Stored top-level state, topics, symmetric keys, request IDs, request count, processed IDs, signing-key encoding, settled chain/expiry, namespaces, accounts, and metadata are shape-checked or sanitized before use. Settled stored sessions are discarded unless their current chain is configured and has an account, and stored expiries are capped. A same-origin writer can still deny service by replacing the record, and L-5 identifies a malformed state the validator specifically accepts and cannot resume.

### Widgets, QR, links, and build

Wallet/provider names and accounts enter the DOM as `textContent`; account copy copies the validated full address, and pairing copy copies the intentionally secret-bearing `wc:` URI. The two `innerHTML` assignments are a fixed copy icon and QR SVG made only from numeric coordinates. Browser-wallet icons must be inline `data:image/`; relay icons have M-3's remote-fetch issue. Pairing app links place the symmetric key in a URL handed to the selected wallet service: the bare `wc:` URI exposes it to the chosen scheme handler, while the MetaMask/Rainbow HTTPS universal-link operators receive it as an encoded query value. That recipient can become the pairing peer by design. Wake links have M-4's distinct post-pairing trust problem.

The build creates the three JavaScript modules (`wc44.js`, `qr.js`, `widgets.js`), declaration trees and entry declarations, two minified theme stylesheets, and packages the existing manifest/README plus a copied LICENSE. It removes `npm/lib` first, rejects unexpected top-level entries under `npm`, rejects unexpected compiler outputs, disables package scripts, emits neither source maps nor legal comments, and then installs exactly the generated tarball. In the reviewed script there is no path that embeds environment variables, command output, absolute source paths, or arbitrary building-machine files into generated module content.
