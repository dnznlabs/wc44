# Independent security review

The full package build and typecheck could not be run because this deliberately scoped tree omits `npm/`, `package.json`, `LICENSE`, `tsconfig.dom.json`, and installed dependencies. No network access was used. The cipher was compared locally with the platform ChaCha20-Poly1305 implementation at plaintext lengths 0, 1, 15, 16, 17, 63, 64, 65, and 1024 bytes; every ciphertext, tag, and round trip matched.

## Severity scale

- **Critical:** direct, broadly exploitable compromise of session keys or signing authority with little prerequisite.
- **High:** realistic compromise of wallet/session identity, request integrity, or a secret-bearing trust boundary.
- **Medium:** meaningful integrity, privacy, or availability impact requiring timing, user interaction, an already-adjacent actor, or another stated condition.
- **Low:** limited denial of service, robustness failure, or constrained unsafe behavior.

## Findings

### 1. High — An obsolete proposal can install a session after replacement or disconnect

**Location:** `src/core/link.ts:289` (especially `src/core/link.ts:298-301`; replacement occurs at `src/core/link.ts:384-390`)

`proposed()` captures the current `Pairing`, sets `taking`, and awaits `crypto.sessionKey()`. After that await it does not verify that `st.pending` is still the captured pairing. A user can disconnect, or a second `connect()` can replace pairing A with pairing B, while A's derivation is outstanding. When A resumes, it installs A's session anyway. If A then settles, `settle()` uses the single global `approval`, so it can resolve B's approval with A's session and clears B's pending pairing. The same race can resurrect a session after an explicit disconnect or expiry.

**One-line reproduction:** Deliver pairing A's valid proposal response so `sessionKey()` is pending, start pairing B, let A's derivation finish, then settle A; B's `approval` resolves to A's session.

### 2. Medium — Pairing expiry is enforced only by a delayable timer

**Location:** `src/core/link.ts:289-303`, `src/core/link.ts:392`

`proposed()` never compares `p.expiry` with the current time. The 300-second callback is the only in-page invalidation. Browser background throttling can delay that callback while an already-open WebSocket still delivers a wallet response, allowing the expired pairing to create and settle a session. The public `pairing()` already returns `null` at that time, so the internal acceptance disagrees with the advertised lifetime.

**One-line reproduction:** Background the page until more than 300 seconds have elapsed without its timeout running, then deliver a valid response and settle on the pending pairing topic; the session is accepted.

### 3. High — A storage writer can forge a live wallet session and read or answer future requests

**Location:** `src/core/link.ts:150-173`

The stored record is shape-checked but not authenticated. A script that can write the storage key can supply a configured chain, valid-looking account, future expiry, and attacker-chosen 32-byte topic and symmetric key. The client reports that record as a live session, subscribes to its topic on `resume()`, and encrypts dapp requests with the attacker-known key. The writer can therefore impersonate the wallet persistently across reloads and return arbitrary request results.

**One-line reproduction:** Store a settled record with a configured chain, `eip155:<chain>:0x<40 hex>` account, future expiry, and attacker-known 64-hex topic/key, reload and call `resume()`, then subscribe with that key and answer the dapp's next request.

### 4. Medium — A valid-shaped stored expiry can create an immediate timer loop

**Location:** `src/core/link.ts:155`, `src/core/link.ts:356`

Stored session expiry is required only to be a safe integer. `ends()` multiplies the attacker-selected seconds by 1000 and passes the result to `setTimeout`. Browser timers use a bounded delay; a value such as `Number.MAX_SAFE_INTEGER` overflows/clamps to an immediate timer. Its callback sees that the session is not expired and recursively schedules the same immediate timer, producing persistent CPU denial of service on each reload.

**One-line reproduction:** Store an otherwise valid settled session with `expiry: 9007199254740991`, reload, and call `resume()`; `ends()` repeatedly schedules an overflowed timer while `over()` remains false.

### 5. Medium — Relay reordering can roll session state back

**Location:** `src/core/link.ts:311-335`, `src/core/link.ts:341-348`

The `done` list prevents duplicate IDs but does not impose order until more than 49 IDs have accumulated. Distinct authenticated updates or events are applied in relay delivery order, not wallet creation order. A relay can withhold an older account/chain update, deliver a newer one, and then release the older one to restore stale state. This can change the account or chain the page displays and uses for subsequent decisions without forging a tag.

**One-line reproduction:** Withhold authenticated `wc_sessionUpdate` id 100 naming account A, deliver id 200 naming account B, then deliver id 100; the client changes the session back to A.

### 6. Medium — `accountsChanged` is detached from the event's chain

**Location:** `src/core/link.ts:341-347`, `src/core/link.ts:361-364`

WalletConnect session events carry a `chainId`, but the code ignores `q.chainId`. Bare addresses are accepted for any event, and CAIP-10 addresses are checked only against some chain in the session, not the event chain or current chain. The accepted list is placed in `s.accounts`, which overrides namespace-derived accounts globally. A page can therefore be shown and handed an account from a different chain while requests default to `s.chain`.

**One-line reproduction:** On a session currently at `eip155:1`, send `wc_sessionEvent` with `chainId: "eip155:999"` and `event: {name:"accountsChanged",data:["0x<40 hex>"]}`; that address becomes the chain-1 session account.

### 7. Medium — Repeated invalid relay messages force unbounded authentication work

**Location:** `src/core/link.ts:263-271`

The size cap bounds one message but there is no rate limit or backpressure. Deduplication occurs only after successful decryption, so a relay can repeat the same maximum-sized invalid envelope and force base64 decoding plus BigInt Poly1305 work every time. Each failure also emits an error; with widgets attached this drives repeated rendering. The WebSocket event queue and CPU work are unbounded by message count.

**One-line reproduction:** Stream repeated 262,144-character invalid base64 envelopes through `irn_subscription` on a subscribed topic; every copy is decoded and authenticated again and the page becomes CPU-bound.

### 8. Medium — A wallet chooses the widget's trusted-looking approval destination

**Location:** `src/core/link.ts:138-143`, `src/core/link.ts:405`, `src/widgets/index.ts:147-159`

Wallet metadata may set any syntactically valid HTTPS `redirect.universal`, with no binding to the wallet's identity or to a dapp-approved origin. While a request is pending, the account widget labels that URL “Open the wallet to approve.” A hostile wallet can turn a trusted dapp control into a link to an arbitrary phishing site. The native alternative is likewise wallet-selected, although constrained to a bare custom scheme.

**One-line reproduction:** Settle with `controller.metadata.redirect.universal` equal to an attacker HTTPS URL, leave one request pending, and click “Open the wallet to approve”; the widget navigates to the attacker.

### 9. Medium — Wallet metadata icons trigger attacker-chosen network requests

**Location:** `src/core/link.ts:133`, `src/core/link.ts:141`, `src/widgets/index.ts:153`

`safeIcon()` accepts every HTTPS URL, and the connected-account widget loads the first one automatically. `referrerPolicy: "no-referrer"` removes the Referer header but does not hide the visitor's IP, browser characteristics, timing, or a unique token embedded in the URL. A wallet can therefore cause a no-click request to any tracking host and correlate a relay session with the browser.

**One-line reproduction:** Settle with `metadata.icons: ["https://attacker.example/track/<unique-session-token>"]`; displaying `<wc44-account>` requests that URL automatically.

### 10. Medium — Universal wallet links disclose the bearer pairing key to web infrastructure

**Location:** `src/core/link.ts:118-120`, `src/core/link.ts:186`, `src/core/link.ts:404`, `src/widgets/index.ts:123-124`

The `wc:` URI contains `symKey`. MetaMask and Rainbow links place that whole URI, percent-encoded, in an HTTPS query parameter. If universal-link handling falls back to the web, the wallet domain, its request logs, and any URL-aware analytics receive the key; browser/OS URL history and handlers may also retain it. Possession before settlement is sufficient to decrypt the proposal and race to become the peer. Trust's custom scheme and the bare `wc:` link expose the same bearer value to their registered handlers, while the copy button places it on the clipboard.

**One-line reproduction:** Call `links(pairingUri)` and open the MetaMask or Rainbow `href`; the HTTP request query contains the pairing URI's `symKey` in recoverable form.

### 11. Medium — One provider can suppress or impersonate browser-wallet announcements

**Location:** `src/adapters/wallets/eip6963.ts:6-18`

Discovery ignores EIP-6963's per-announcement UUID, keys wallets by the self-asserted `rdns`, keeps the first claimant, and stops accepting announcements after 20 entries. A hostile provider can claim a well-known `rdns` before the real provider or fill all 20 slots, hiding every later legitimate wallet. The picker then presents only attacker-selected providers and names.

**One-line reproduction:** Before legitimate extensions answer, dispatch 20 `eip6963:announceProvider` events with unique `rdns` values and attacker providers; subsequent real announcements never enter `found`.

### 12. Medium — A visible picker creates keys and contacts the relay without a user action

**Location:** `src/widgets/index.ts:95`, `src/widgets/index.ts:103-110`, `src/widgets/index.ts:128-135`

On a coarse-pointer device with no injected wallet, a visible `<wc44-connect>` without `manual` calls `connect()` automatically. This generates and stores pairing/agreement/signing material, opens a third-party WebSocket exposing the visitor's IP plus the configured project ID and UA, subscribes, and publishes a proposal. Merely assigning any widget a wallet also causes `hub()` to call `resume()` and `capabilities()`. The `manual` attribute prevents creation of the fresh pairing, but it is opt-in.

**One-line reproduction:** Load a visible `<wc44-connect>` on a phone-like browser with no injected wallets and no `manual` attribute; observe a relay WebSocket and proposal without clicking anything.

### 13. Low — An injected provider can leave every ordinary request pending forever

**Location:** `src/core/wallet.ts:86-89`

Connection and switching calls have deadlines, but ordinary EIP-1193 requests return the provider's promise directly. A provider that never settles leaves the caller permanently waiting, with no cancellation or late-result event. The comment explains why transaction requests are not cut short, but the API still has no bounded completion path for non-transaction methods or caller-selected cancellation.

**One-line reproduction:** Use a provider whose `request()` returns `new Promise(() => {})`, connect it, and call `wallet.request({method:"personal_sign"})`; the returned promise never settles.

### 14. Low — A stale browser-wallet ID prevents later relay sessions from becoming active

**Location:** `src/core/wallet.ts:109-122`, `src/core/wallet.ts:152-163`

If storage names a browser wallet that no longer announces, `resume()` returns `null` without clearing `rec.via`. A later relay `connect()` also leaves that value in place. When the relay settles, `browser()` is still true, so the session listener immediately disconnects the new relay session instead of adopting it. An old-version/corrupt record or a removed extension can persistently break the fallback path.

**One-line reproduction:** Store `{"via":"missing-wallet","wc":null}`, reload, call `resume()`, then complete a relay pairing; the `session` handler treats the missing browser wallet as active and disconnects the relay.

### 15. Low — Wallet metadata can expose arbitrary external protocol handlers

**Location:** `src/core/link.ts:124-130`, `src/widgets/index.ts:153-155`

`safeUrl()` blocks a short denylist but accepts every other absolute scheme, including `intent:`, `mailto:`, and locally registered application protocols, as well as plaintext HTTP. The account widget makes the result a wallet-name link. A hostile wallet can therefore cause a click in trusted UI to launch an arbitrary external handler; syntax-based denial of known script schemes is not a safe navigation policy.

**One-line reproduction:** Settle with `metadata.url` equal to an `intent:` or attacker-registered custom-protocol URL and click the wallet name; the browser invokes that external handler.

## Required surface analysis

### Cipher and envelope

The ChaCha20 block constants, little-endian key/nonce loading, 20 rounds, feed-forward, counter-zero Poly1305 key, counter-one payload stream, Poly1305 clamp, per-block high bit, ciphertext padding, and length block match RFC 8439 for the supported range. Empty plaintext authenticates only the 16-byte zero length block. Exact 16-byte boundaries add no padding block before the length block; partial blocks are zero-padded once. The four-byte ciphertext length is correct because `MAX` is `0xffffffff`; the highest supported plaintext needs about 67 million payload blocks, far below the 32-bit block-counter wrap. Tag comparison always visits all 16 bytes. Keys and nonces are length-checked. Every production publish caller supplies `random(12)`; uniqueness is probabilistic and is not recorded across peers or reloads.

`decode()` treats byte value 1 as type 1 and skips 32 public-key bytes; every other value, not only zero, is treated as type 0. It does not use the type-1 public key. Short input, a truncated nonce/tag, invalid base64, a bad tag, invalid UTF-8/JSON, and malformed ciphertext all throw into the caller's error path. Nothing from the JSON is parsed before tag verification. The unauthenticated type/header bytes can be changed by the relay, but changing the cut normally makes authentication fail; the ignored type-1 public key has no downstream effect.

### Key agreement and key lifetime

The pairing symmetric key and topic are generated from 32 random bytes; the pairing X25519 private key is generated separately. A responder public key must be exactly 32 lowercase hex bytes. The default WebCrypto adapter imports it as X25519 and rejects all-zero/low-order agreements with `OperationError`; explicit curve checks are otherwise delegated to WebCrypto. HKDF-SHA256 uses the 32-byte X25519 result with empty salt and info. The session topic is SHA-256 of the session key. The pairing key, X25519 private key, session key, and long-lived Ed25519 relay signing key all enter the store; disconnect removes pairing/session/request material but retains the relay signing key. The pairing key is also carried in the URI, QR, app links, and clipboard. Finding 1 covers lifetime invalidation across asynchronous agreement.

### Wallet-controlled fields and request chains

Relay namespace accounts are accepted only as EVM CAIP-10 strings with bounded decimal chain syntax and 20-byte hex addresses. Bare account events accept 20-byte addresses. Names and descriptions remain text. Wallet URLs, icons, and redirects pass the syntactic filters described in findings 8, 9, and 15. Expiry must be a safe integer, must be in the future at settlement, and wallet-supplied settle/extend expiry is capped to one week; stored expiry has finding 4. Event chain values are bounded integers or bounded decimal/hex strings. Wallet results remain untyped hostile values returned to the page; wallet error message is reduced to a string and code to a safe integer. Widgets put these values into `textContent` or fixed attributes, not wallet-derived markup.

For relay sessions, initial and updated default chains are chosen from `o.chains`; explicit requests require both a configured chain and a wallet-approved chain. `chainChanged` follows only a configured, approved chain. Thus the relay cannot select an unconfigured request chain directly. Findings 5 and 6 cover stale/misattributed visible account and chain state. For injected providers, the provider can initially report or later move to an unconfigured chain; the session displays that actual claim and asynchronously requests a move back, while ordinary methods are blocked until the cached chain is configured. A browser-provider request cannot carry a chain, so a lying provider or a chain change after the guard cannot be cryptographically prevented.

### Session state, responses, relay behavior, and storage

Settle must arrive on the derived session topic and precede other operations; up to eight pre-settle requests are buffered. A second settle is ignored. Exact duplicate IDs are remembered, the newest 50 survive reload, and sufficiently old IDs are rejected after the window fills. Messages on unknown topics cannot obtain a key, and old session topics disappear when the session is dropped. Findings 1, 2, and 5 cover stale asynchronous work, expiry, and distinct-message reordering.

A wallet response is accepted only on the live session topic and only when its safe-integer ID exists in stored `reqs`. Unknown answers are ignored. After reload, a known answer has no in-memory waiter and becomes a `result` event carrying the recorded method. Requests time out to the caller after five minutes but remain recorded, so an authenticated later answer can still become that event. More than 50 concurrent requests evicts the oldest stored ID without rejecting its in-memory waiter; an answer to that evicted request is ignored until its timeout.

Relay RPC calls have an open/answer timeout, established-socket loss rejects relay calls, and reconnect delay caps at 30 seconds while a live waiter or pairing remains. Frames and encrypted messages have per-item size caps, but finding 7 covers rate floods. The relay can lie about publish/subscribe success or withhold traffic, producing denial of service but not plaintext or authenticated wallet messages. Storage values are parsed and basic shapes rechecked, but findings 3, 4, and 14 show that shape validation does not make the record trustworthy or safe.

### Custom elements and QR code

Wallet/provider names and accounts use `textContent`; account copy copies the validated full address. The pairing copy button deliberately copies the complete bearer URI. The only `innerHTML` assignments are the constant copy icon and `qrSvg()` output. QR input influences only a bounded bit matrix and never enters SVG markup as text or an attribute. Versions are capped at 13, so excessive input throws before matrix/path construction; pairing links are well inside that bound. Remote image and navigation attributes have the issues in findings 8, 9, 10, and 15. Finding 12 states the cost of pairing without an explicit action.

### Build output

The build emits bundled/minified `wc44.js` and `qr.js`, a separately bundled `widgets.js` importing the adjacent QR module, two minified themes, declarations, and declaration shims. Packaging also includes the existing `npm/package.json` and `npm/README.md` plus the copied root `LICENSE`, subject to the unseen manifest. `npm/lib` is removed before rebuilding, and the top-level `npm/` name check rejects entries other than `lib`, `LICENSE`, `package.json`, and `README.md`; pack scripts are disabled. No source maps, legal comments, environment values, absolute source contents, or network-fetched material are requested by this code. The omitted manifest and allowed static package files prevent verification of the final tarball membership in this scoped review.
