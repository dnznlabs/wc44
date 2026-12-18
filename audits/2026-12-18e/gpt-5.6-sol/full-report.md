# Independent security review

Execution limits: the full build and project test suite were not run because the scoped tree omits their inputs and the build writes into the reviewed tree. The ChaCha20-Poly1305 implementation was differentially checked against Node's platform implementation at 12 lengths from 0 through 4096 bytes, including both sides of 16- and 64-byte boundaries.

## Severity scale

- **Critical:** direct, broadly exploitable compromise of wallet authority or key material with little or no user interaction.
- **High:** practical theft, signing on an unauthorized chain, or durable session compromise under the stated threat model.
- **Medium:** a practical integrity, privacy, phishing, or whole-page availability failure requiring control of a wallet, provider, or relay.
- **Low:** limited-impact exposure or spoofing that needs additional user action or favorable conditions.

## Findings

### 1. Medium — A malicious relay can monopolize the page's main thread with invalid authenticated-envelope work

`src/core/link.ts:249` limits each WebSocket frame to 2 MiB, but there is no aggregate byte, rate, or failure budget. At `src/core/link.ts:301`, every unique purported envelope for a live topic is synchronously base64-decoded and authenticated; `src/core/cipher.ts:30` performs a BigInt Poly1305 operation for every 16-byte block before the bad tag is rejected. The bad-message cache limits retained memory, not repeated computation. A relay can therefore make the entire dapp unresponsive rather than merely make the wallet connection unavailable.

Reproduction: repeatedly deliver `irn_subscription` frames for a subscribed topic whose `message` is a unique, nearly 2 MiB base64 type-0 envelope with an invalid tag.

### 2. Medium — Authenticated wallet events can make the event-log widget retain hundreds of megabytes

`src/core/link.ts:400` accepts every valid address in an `accountsChanged` array and emits the complete list. `src/widgets/index.ts:189` joins the complete array into one string, while `src/widgets/index.ts:177-178` caps the log by entry count only: 200 entries, with no byte limit. The 2 MiB relay-frame limit still permits roughly a megabyte of address text per event, so a malicious paired wallet can grow the widget's retained strings and rendered `<pre>` into hundreds of megabytes. The same absence of count and string-length limits affects settlement namespaces and metadata at `src/core/link.ts:136-144`.

Reproduction: send 200 authenticated `wc_sessionEvent` requests with increasing IDs, `event.name` equal to `accountsChanged`, and each `event.data` filled with valid 42-character addresses up to the relay frame limit.

### 3. Medium — Merely showing the picker can contact the relay and create persistent credentials without consent

On a coarse-pointer device, an intersecting `<wc44-connect>` automatically calls `connect()` at `src/widgets/index.ts:112` unless the page opted into the `manual` attribute. This generates pairing and signing keys, writes the record, and opens the third-party relay URL at `src/core/link.ts:239`. The relay learns the visitor's IP address, project ID, user-agent value, and relay identity before the visitor activates a wallet control; with persistent storage, the signing identity is reused across loads.

Reproduction: emulate `(hover:none) and (pointer:coarse)`, attach a visible non-`manual` picker to a wallet with no session or injected providers, and observe the WebSocket connection occur without a click.

### 4. Medium — Wallet-controlled redirects are presented as a trusted approval action

`src/core/link.ts:135-140` checks that `redirect.universal` is syntactically HTTPS but does not establish any relationship between its host and the wallet. `src/widgets/index.ts:162` then labels that URL “Open the wallet to approve” and navigates the current dapp tab to it. A hostile wallet can turn the dapp's trusted UI into a phishing link exactly while the visitor expects to approve a signing request. The wallet-controlled `url` is similarly placed behind the wallet's chosen name at `src/widgets/index.ts:157`.

Reproduction: settle with `controller.metadata.redirect.universal` set to `https://attacker.example/approve`, wait for the dapp to issue a request, and click “Open the wallet to approve”.

### 5. Medium — HTTPS deep links disclose the pairing symmetric key to web infrastructure

The pairing URI contains `symKey` at `src/core/link.ts:200`. For MetaMask and Rainbow, `src/core/link.ts:118` and `src/core/link.ts:483` place the entire URI in an HTTPS query parameter. If the universal link is handled as a web request, the wallet site's servers, CDN, access logs, monitoring, and browser history receive the topic and symmetric key. Possession of that value during the five-minute pairing window is sufficient to decrypt the proposal and race to become the peer; percent-encoding provides no confidentiality.

Reproduction: call `links(uri)`, navigate to the MetaMask or Rainbow `href`, and inspect the HTTP request target to recover the percent-decoded `wc:` URI and `symKey`.

### 6. Low — A wallet can make the dapp issue a tracking request to an arbitrary host

`src/core/link.ts:129` accepts any HTTPS wallet icon. `src/widgets/index.ts:156` immediately loads it in an `<img>` after settlement. `referrerPolicy="no-referrer"` suppresses the dapp URL but not the request itself, its IP address, timing, user agent, or any applicable cookies. A unique URL therefore lets a phone wallet correlate its wallet identity and session with the browser running the dapp.

Reproduction: settle with `controller.metadata.icons` containing `https://attacker.example/pixel/<unique-session-id>` and display `<wc44-account>`.

### 7. Low — First-announcer-wins provider identity lets one browser wallet impersonate another

`src/adapters/wallets/eip6963.ts:17` uses the self-asserted `rdns` as both identity and deduplication key and keeps the first announcement. The picker then displays only the self-asserted name and icon at `src/widgets/index.ts:119`. A malicious provider can announce another wallet's `rdns`, name, and icon first; the genuine announcement is discarded and the expected-looking button invokes the malicious provider.

Reproduction: dispatch an `eip6963:announceProvider` for a well-known wallet's `rdns`, name, and icon with an attacker provider before the genuine provider announces.

## Security-surface notes

- **Cipher (`src/core/cipher.ts:5-55`):** the block constants, quarter-round schedule, counter-1 payload stream, counter-0 Poly1305 key, clamping, 16-byte padding, and little-endian length block match RFC 8439 for no AAD. A zero-length plaintext authenticates the 16-byte zero length block; exact 16- and 64-byte boundaries do not add a data block. The 32-bit encoded ciphertext length is sound under the explicit `0xffffffff`-byte maximum, which is far below exhaustion of the 32-bit block counter. Security assumes each caller supplies a fresh 12-byte nonce; all protocol sends use `random(12)` at `src/core/link.ts:277`, so uniqueness is probabilistic and depends on the Random port's contract.
- **Envelope (`src/core/envelope.ts:8-15`):** only type 0 is supported. Type 1 and every other type are rejected before slicing; short base64, short nonce/tag, malformed base64, bad tags, and malformed authenticated JSON throw. JSON parsing occurs only after tag verification. The type byte itself is not authenticated, but changing a differently laid-out type-1 envelope to type 0 changes the nonce/ciphertext interpretation and fails authentication.
- **Key agreement and lifetime (`src/core/link.ts:236-238`, `src/core/link.ts:452-470`, `src/adapters/crypto/webcrypto.ts:24-32`):** the relay Ed25519 private key is persisted and reused; the pairing symmetric key and X25519 private key persist until refusal, expiry, replacement, or settlement; the derived HKDF-SHA256 session key persists until deletion, disconnect, or expiry. The peer key must be exactly 32 lowercase-hex bytes before WebCrypto import, and conforming WebCrypto X25519 rejects low-order inputs that derive an all-zero secret. Raw private and symmetric keys are present in the selected Store; `createLocalStore` therefore exposes them to every same-origin script, consistent with the stated trusted-page boundary but important to the consequence of any origin compromise.
- **Wallet fields (`src/core/link.ts:122-170`, `src/core/link.ts:364-402`):** accounts and CAIP-10 chains are syntax-checked; settlement and extension expiries are safe integers and capped to one week; metadata text stays text; URLs and redirects are scheme-constrained; icons have the issue above; event names/data are applied only for the two recognized events; arbitrary results remain opaque; error messages become `Error` text. Count and length limits are missing as described in finding 2.
- **Chain selection (`src/core/link.ts:366-400`, `src/core/link.ts:486-513`, `src/core/wallet.ts:62-110`):** relay settlement, updates, events, explicit switches, and per-request overrides are intersected with the dapp's configured chains and approved CAIP accounts. An injected provider may report an off-list chain, but ordinary requests are blocked until it returns; chain-management methods remain available. No wrapper can prevent a malicious provider from lying about the chain on which it actually executes an EIP-1193 request.
- **State and responses (`src/core/link.ts:291-418`):** messages need the topic key; proposal responses match the proposal ID; responses match a stored outstanding ID; reload-late responses are emitted with the stored method; unknown response IDs are ignored. Inbound requests are held before settlement, settlement is accepted once, duplicate handled IDs are re-answered, updates/events are ordered per kind, and delete clears requests. A second settlement with a new ID is ignored rather than applied.
- **Relay and storage (`src/core/link.ts:148-267`):** socket opens and relay RPCs have deadlines; reconnect backoff is capped; bad-message memory, replay marks, completed IDs, early messages, and stored requests are count- or byte-bounded. Stored JSON is shape-checked, metadata/accounts are filtered again, settled sessions must retain a configured chain/account, and expiries are capped. Corrupt records can cause loss of availability but do not bypass the configured-chain checks.
- **Provider (`src/core/wallet.ts:47-119`):** account arrays and chain values are validated before reaching a Session; empty account events disconnect; invalid nonempty lists are ignored; requests naming a different reported chain are refused. Provider result values remain opaque to the dapp, as required by EIP-1193.
- **QR and DOM (`src/core/qr.ts:24-85`, `src/widgets/index.ts:14-18`):** QR input is encoded as bits and is never interpolated into SVG markup; version 13 bounds input, work, and output. Wallet names/accounts use `textContent`, account clipboard content is a validated address, and the pairing clipboard content is the intentionally secret-bearing URI. The only `innerHTML` values are the QR generator's numeric SVG and a constant copy icon.
- **Build (`tools/build.ts:15-69`):** the generated package contains the three JS modules, declaration tree and three declaration entry points, two theme stylesheets, plus the package's `package.json`, `README.md`, and copied `LICENSE`. The output directory is removed first, source maps are not emitted, legal comments are removed, and the top-level npm directory allowlist rejects ambient `.npmrc` or stray files; no path or environment value from the building machine is deliberately embedded.
