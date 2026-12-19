# Independent security review

No network access was used. The package build was not executed because its required unscoped inputs (`npm/package.json`, `npm/README.md`, `LICENSE`, compiler, and bundler) are absent from this deliberately scoped tree. The ChaCha20-Poly1305 implementation was compared locally with the platform implementation at plaintext lengths 0, 1, 15, 16, 17, 63, 64, 65, and 1024 bytes; every ciphertext, tag, and round trip matched.

## Severity scale

- **Critical:** direct, broadly exploitable key or asset compromise with little or no user interaction.
- **High:** practical session compromise, unauthorized signing/sending, or comparable integrity loss.
- **Medium:** credible confidentiality or integrity loss, phishing boundary failure, or sustained resource exhaustion under stated threat actors or realistic preconditions.
- **Low:** limited privacy or availability impact, or an exploit requiring substantial interaction or environmental control.
- **Informational:** hardening or an explicit trust limitation without a demonstrated exploit.

## Findings

### F-01 — Medium — Request IDs collide across tabs and can bind an authenticated answer to the wrong request

**Location:** `src/core/link.ts:193`, `src/core/link.ts:201`, `src/core/link.ts:315`, `src/core/link.ts:518`

`payloadId()` is the current millisecond times 1000 plus a process-local counter. The counter starts at zero in every client and is not compared with stored outstanding IDs. Two tabs sharing the persisted session can therefore issue different requests in the same millisecond with the same JSON-RPC ID. Each tab records that ID as its own request, and each accepts the first authenticated response with that ID on the session topic. A relay that controls delivery order can route one genuine wallet response to both tabs, making one promise resolve with the other request's result. Reload after clock rollback creates the same class of collision, and a single instance wraps after 1000 IDs in one millisecond.

**One-line reproduction:** Load the same stored session in two tabs whose clocks return the same millisecond, call `request()` with different transactions in each, and deliver one wallet response for the shared ID to both; both promises resolve that result.

Use a collision-resistant random component and reject/regenerate any ID already present in persisted requests; coordinating session ownership across tabs would also prevent cross-instance response consumption.

### F-02 — Medium — First-announcement-wins EIP-6963 identity lets a hostile provider impersonate a named wallet

**Location:** `src/adapters/wallets/eip6963.ts:13-17`

Announcements are keyed only by caller-supplied `rdns`, and the first value wins permanently. The EIP-6963 UUID is not collected. Any injected provider or page script able to announce first can claim a legitimate wallet's `rdns`, name, and icon; the real announcement is then discarded and a user choosing the familiar entry is connected to the attacker's provider. The same source can fill the 20-entry cap with fake identifiers and suppress every later legitimate wallet.

**One-line reproduction:** Dispatch an `eip6963:announceProvider` event using a legitimate wallet's `rdns` and branding with an attacker provider before the real extension announces; selecting that wallet calls the attacker provider.

Retain and validate the required UUID, represent identity collisions to the user instead of silently keeping the first, and avoid allowing one announcer to consume the whole discovery budget.

### F-03 — Medium — Wallet-controlled strings and collections have no semantic size limits

**Location:** `src/core/link.ts:138-145`, `src/core/link.ts:373-377`, `src/core/link.ts:445-452`, `src/core/wallet.ts:60`, `src/core/wallet.ts:80-97`, `src/widgets/index.ts:69`

The 2 MiB WebSocket frame limit is the only bound on relay metadata, icons, namespace accounts, and event account lists. A settle can contain tens of thousands of individually valid CAIP-10 accounts and very large metadata strings. The client filters, maps, sorts, deduplicates, JSON-copies, persists, emits, and repeatedly JSON-stringifies that data for widget repaint keys. A browser provider has no frame limit at all and can return an arbitrarily large account array. This gives either untrusted wallet path a direct main-thread and memory exhaustion primitive and can make every storage write fail while the oversized in-memory session remains active.

**One-line reproduction:** Send `wc_sessionSettle` with roughly 30,000 valid `eip155:1:0x…` accounts and a near-2-MiB metadata field, or return a million valid addresses from `eth_requestAccounts`; session creation performs repeated full-size copies and widget serialization.

Cap counts and UTF-8 lengths before retaining data, with small protocol-appropriate limits for accounts, icons, names, descriptions, URLs, and event payloads.

### F-04 — Medium — Invalid-ciphertext cache permits high-amplification retained-memory exhaustion

**Location:** `src/core/link.ts:297-307`

Every distinct ciphertext that fails decoding is retained in `bad`. Eviction accounts only for the sum of JavaScript string lengths, not entry, hash-table, and string-object overhead. A relay can send hundreds of thousands of distinct two- or three-code-unit invalid messages while keeping `badLen` below 2 MiB, leaving a much larger Set resident for the client's lifetime. Authentication is not required to enter this cache; knowledge of an active topic is enough, and the relay necessarily knows topics.

**One-line reproduction:** On a subscribed topic, deliver about 700,000 distinct three-code-unit non-base64 `message` strings; all fail `decode()` and remain in `bad` while `badLen` stays near 2 MiB.

Bound failed-message entries by a small count as well as bytes, or avoid retaining unauthenticated payloads beyond a fixed-size digest/LRU.

### F-05 — Medium — Custom-scheme pairing links expose the session capability to any registered handler

**Location:** `src/core/link.ts:119-122`, `src/core/link.ts:203`, `src/core/link.ts:511`, `src/widgets/index.ts:129`

The Trust link embeds the complete `wc:` URI, including the pairing symmetric key, in `trust://wc?uri=…`. Custom schemes do not authenticate the receiving app on platforms that permit competing handlers. A malicious installed app that claims the scheme receives the pairing key and can answer as the wallet the visitor intended to open. The generic `wc:` handler has the same handler-selection trust boundary. HTTPS links also necessarily disclose the key to the destination service and its URL-handling infrastructure.

**One-line reproduction:** Install an app that registers `trust://`, click the widget's Trust link, and observe that the attacker app receives the encoded `wc:` URI and `symKey`.

Prefer verified universal/app links and clearly expose handler choice for the generic URI; document that the deep-link recipient obtains the wallet capability.

### F-06 — Medium — A connected wallet chooses the widget's “Open the wallet” navigation target

**Location:** `src/core/link.ts:132-142`, `src/core/link.ts:512`, `src/widgets/index.ts:154-167`

Wallet metadata may set `redirect.universal` to any syntactically valid HTTPS origin. When a request is pending, the account widget labels that wallet-chosen URL “Open the wallet to approve” and navigates the current tab there. HTTPS prevents script-scheme execution, but it does not establish that the destination is the wallet: a hostile peer can use the trusted-looking control as a phishing/open-redirect surface and move the visitor away from the dapp at the moment approval is expected.

**One-line reproduction:** Settle with `controller.metadata.redirect.universal` equal to `https://attacker.example/approve`, leave a request pending, and click “Open the wallet to approve”; the dapp navigates to the attacker.

Bind redirects to an application-owned wallet registry or show the destination origin and require explicit confirmation for an unrecognized host.

### F-07 — Low — Wallet icons make automatic requests to wallet-controlled origins

**Location:** `src/core/link.ts:129-141`, `src/widgets/index.ts:161`

An HTTPS icon is accepted from any host and loaded automatically when the account widget renders. `referrerPolicy: no-referrer` protects the dapp URL, but the request still reveals the visitor's IP, timing, browser request characteristics, and session display event to a wallet-selected server. Large or pathologically encoded images also add a decoding resource surface. The relay otherwise hides the visitor's network address from the wallet peer.

**One-line reproduction:** Settle with `controller.metadata.icons: ["https://attacker.example/seen/<unique-id>"]` and render `<wc44-account>`; the browser requests that URL without another user action.

Proxy/cache approved icons, require application-owned hosts, or make remote icon loading opt-in.

### F-08 — Low — A visible mobile picker contacts the relay and publishes a pairing without a user gesture

**Location:** `src/widgets/index.ts:98-116`, `src/widgets/index.ts:134-142`

On a coarse-pointer device with no injected wallet, the first visible picker automatically resumes, opens a relay socket, authenticates, subscribes, and publishes a five-minute proposal. This exposes the visitor's IP and dapp project identifier to the configured relay, consumes network/battery, and creates a live bearer pairing before the visitor chooses to connect. The `manual` attribute avoids it, but the privacy-sensitive behavior is the default.

**One-line reproduction:** Show `<wc44-connect>` without `manual` on a phone with no announced wallet; intersection alone calls `connect()` and publishes a pairing.

Require a user gesture by default and make automatic pairing the explicit opt-in mode.

### F-09 — Low — An unavailable relay is retried for the entire session lifetime

**Location:** `src/core/link.ts:220-229`, `src/core/link.ts:254-258`, `src/core/link.ts:450`

While a pairing, request, or live session exists, every failed or closed socket schedules another connection. Backoff stops growing at 30 seconds and has no retry count, visibility, or offline-state stop condition. A relay that accepts and immediately closes connections can therefore wake the page and force network and signing work every 30 seconds for a session retained for as long as a week. Refusal of service is inherent, but this sustained client-side resource cost is not.

**One-line reproduction:** Keep a settled one-week session and have the relay close each WebSocket after open; the client reconnects and signs a fresh JWT every 30 seconds until expiry or explicit close.

Pause retries when hidden/offline, add a bounded circuit breaker, and resume on visibility, network restoration, or an explicit operation.

## Required surface observations

### Cipher and envelopes

`src/core/cipher.ts:5-37` follows the RFC 8439 state layout, round schedule, counter split, one-time Poly1305 key at counter zero, clamping, partial-block high bit, ciphertext padding, and little-endian length encoding for the supported range. A zero-length plaintext produces no ciphertext and a tag over the 16-byte zero length block. A plaintext exactly on a 16-byte boundary adds no extra padding block; Poly1305 still processes the RFC length block. ChaCha data starts at counter one. The maximum accepted plaintext is `0xffffffff` bytes, so the data counter cannot approach its 32-bit wrap, and the 64-bit ciphertext length has zero high half. Tag comparison consumes all 16 bytes before branching. Production callers use `random(12)` for every seal; security relies on the `Random` port preserving 96-bit nonce uniqueness under a key, which the WebCrypto adapter satisfies probabilistically.

`src/core/envelope.ts:12-15` accepts only type 0 by checking the first decoded byte; type 1 and every other value are rejected. A missing type rejects immediately. A type-0 envelope shorter than 29 decoded bytes reaches `open()` with less than a full tag and throws. The unauthenticated type and nonce are the only fields cut before verification; JSON decoding and parsing happen only after the tag succeeds. Invalid base64, invalid key/nonce sizes, invalid tags, and invalid authenticated JSON all throw to the caller.

### Key agreement and key lifetime

The Ed25519 relay signing key is generated on first relay use and retained in the store across sessions (`src/core/link.ts:238-243`). A pairing creates a random 32-byte symmetric key and X25519 keypair; the pairing key and private agreement key remain stored until refusal, timeout, replacement, or settle (`src/core/link.ts:474-489`). A successful response must contain exactly 32 lowercase hex bytes before WebCrypto import and X25519/HKDF (`src/core/link.ts:326-343`); curve-point acceptance and low-order rejection are delegated to WebCrypto. The derived session key is stored until deletion, disconnect, expiry, or replacement. Pending delete records deliberately retain old session keys until publish or expiry. A local-storage adapter consequently places all live bearer keys where every same-origin script can read them; the supplied threat model treats the page origin as trusted.

### Wallet fields, chains, and state transitions

Relay accounts must be valid CAIP-10 EVM accounts and exposed bare addresses must match `0x` plus 40 hex digits. Session and update chains are selected only from configured chains represented in approved accounts. Chain events move only to a configured, approved chain; account events accept CAIP-10 entries for the current chain, or bare addresses only when `chainId` names that chain. Expiry must be a safe integer in the future and is capped to one week. Metadata names and descriptions remain text; web URLs are restricted to HTTPS, native redirects to a bare non-web scheme, and icons to HTTPS or `data:image/`. Result values remain untyped JSON for the application; error messages become `Error.message` and codes survive only as safe integers. The size finding above is the missing validation dimension.

The relay path requests only configured and wallet-approved chains (`src/core/link.ts:514-520`). Browser-provider requests cannot carry a chain, so they are blocked whenever the last provider-reported chain is outside configuration, except for switch/add-chain methods, and an explicit request chain must equal the reported chain (`src/core/wallet.ts:100-110`). A malicious provider can always lie about `eth_chainId` and ignore request semantics; no in-page wrapper can cryptographically determine the chain on which hostile provider code acts. The library does not silently send based on an unapproved reported chain.

Settle is accepted once and only while a live pairing exists; non-settle messages arriving first are held eight deep. Update replaces validated namespaces and chooses a configured remaining chain. Extend only moves expiry later within the one-week cap. Events validate their relevant payloads. Delete drops state and rejects active waiters. Duplicate authenticated requests are tracked by ID in a persisted 50-entry high-water window; responses require a current stored request ID and current session topic. A response after reload is emitted as a late `result`. F-01 is the remaining answer-binding failure.

### Relay, storage, provider, widgets, QR, and build

Relay calls have 15-second deadlines, wallet requests and approvals have five-minute deadlines, and active-socket loss rejects relay calls. Frames must be strings no longer than 2 MiB; malformed frames are caught. F-04 and F-09 cover the remaining flood and retry costs.

Stored state is parsed defensively, key/topic formats are checked, pending/request/delete counts are capped, displayed session data is re-sanitized, configured-chain membership is rechecked, and session/pairing lifetimes are capped on load (`src/core/link.ts:148-189`). Invalid signing material is replaced when signing fails. Stored namespaces, metadata, and account collections remain unbounded as described in F-03. There is no cross-tab session ownership or synchronization, which is what makes F-01 exploitable.

Browser-provider account and chain answers are shape-checked; empty account events disconnect, malformed nonempty account events are ignored, and unsupported chain changes are shown but transaction/signing requests are blocked until return. F-02 covers discovery identity and capacity. Provider result values intentionally pass through to the trusted dapp.

Wallet/provider names and accounts use `textContent`; URL and image attributes receive the sanitized forms above. The only `innerHTML` assignments are a fixed copy icon and `qrSvg()` output. The QR SVG interpolates only numeric matrix coordinates generated after UTF-8 encoding, not input text, so the pairing URI cannot inject markup. QR input is rejected beyond version 13 and the library-generated pairing URI is fixed-size, preventing caller-chosen matrix growth. Clipboard buttons copy the full account or the bearer pairing URI exactly as labeled. F-05 through F-08 cover link and automatic-widget effects.

Within `tools/build.ts`, `npm/lib` is deleted and rebuilt as the three JavaScript bundles, declarations, and two theme stylesheets; root `LICENSE` is copied, and `npm/package.json` plus `npm/README.md` are the other allowed package roots. Other top-level names under `npm/` and unexpected generated file extensions are rejected. Source maps and legal comments are not emitted, and no machine path or environment value is explicitly copied. Exact tar membership and manifest-controlled inclusion could not be checked because the deliberately unscoped package inputs are absent.
