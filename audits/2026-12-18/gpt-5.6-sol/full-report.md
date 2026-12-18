# Independent security review

## Severity scale

- **Critical:** direct, broadly exploitable compromise of keys or arbitrary signing with little or no user interaction.
- **High:** a realistic path to signing or sending under materially different security state than the page presents, or a comparably serious confidentiality/integrity failure.
- **Medium:** exploitable session, identity, privacy, or page-availability failure requiring a hostile wallet/provider/relay or a race.
- **Low:** bounded exposure, state confusion, or resource/privacy cost with substantial preconditions or limited impact.

## Findings

### High — EIP-1193 state changes during connection are discarded, allowing a request on a chain other than the one shown

**Location:** `src/core/wallet.ts:69`, `src/core/wallet.ts:74`, `src/core/wallet.ts:79`, `src/core/wallet.ts:93`, `src/core/wallet.ts:158`

The event handlers ignore every event while `live()` is false. During an explicit browser-wallet connection, `rec.via` is not set until after `open(false)` has completed, so there is a window after `eth_chainId`/`eth_requestAccounts` were read—and even after listeners were installed—in which `chainChanged` and `accountsChanged` are deliberately dropped. A change between the last query and listener installation is also necessarily missed. The resulting session is then activated from the stale snapshot. Because ordinary requests are guarded using that stale `s.chain`, a request can pass the page-chain check while the provider is actually on another chain. Re-querying after activation or applying events to the in-progress connection is required; a provider cannot be assumed static across the multi-call handshake.

**One-line reproduction:** Have a provider return account A and `0x1`, emit `chainChanged("0x5")` after the query but before `connect(id).approval` sets `rec.via`, then accept `eth_sendTransaction`; the library emits/returns chain 1 and permits the request while the provider is on chain 5.

### Medium — EIP-6963 identity uses spoofable `rdns` instead of the announcement UUID, and first announcement suppresses the real provider

**Location:** `src/adapters/wallets/eip6963.ts:6`, `src/adapters/wallets/eip6963.ts:13`, `src/adapters/wallets/eip6963.ts:17`

The EIP-6963 `uuid` is not represented or used. `rdns` becomes both the map key and the persisted wallet id, with first writer winning. A hostile provider can announce another wallet's `rdns`, choose its displayed name and icon, and prevent the genuine provider from appearing. Selecting or resuming that id routes signing requests to the hostile provider. The UUID is not an authenticity proof, but using it prevents one announcement from silently replacing/suppressing another and avoids persisting an ambiguous reverse-DNS label as provider identity.

**One-line reproduction:** Dispatch an `eip6963:announceProvider` event with the target wallet's `rdns` before the genuine announcement; line 17 records the attacker provider and rejects the genuine one through `found.has(d.info.rdns)`.

### Medium — A superseded browser-wallet connection can overwrite the active session after its approval has been rejected

**Location:** `src/core/wallet.ts:48`, `src/core/wallet.ts:70`, `src/core/wallet.ts:76`, `src/core/wallet.ts:157`, `src/core/wallet.ts:158`

Every `open()` for one provider mutates the same closure variable `s` before the outer attempt-number check runs. The attempt check prevents a stale approval promise from becoming the selected route, but it does not undo that stale call's mutation. Two clicks/concurrent connects to the same provider can therefore make the newer attempt emit one session and later have the older response silently replace the account and chain used by `session()` and the request guard. No `session`, `accounts`, or `chain` event reports the replacement.

**One-line reproduction:** Call `connect(id)` twice, resolve the second provider prompt with account B/chain 1, then resolve the first with account A/chain 5; the first approval rejects as superseded but `session()` has silently become A/5.

### Medium — Relay account revocation by `accountsChanged: []` is acknowledged but ignored

**Location:** `src/core/link.ts:386`, `src/core/link.ts:391`, `src/core/link.ts:392`, `src/core/link.ts:393`

The relay path updates accounts only when at least one valid address remains. An authenticated empty `accountsChanged` event is saved/replied to as successful while the old account and live session remain usable. This differs from the browser-provider path, which treats an empty account list as a disconnect. A page can continue showing protected state for, and sending requests under, an account the wallet says it has withdrawn.

**One-line reproduction:** Send `wc_sessionEvent` with `{event:{name:"accountsChanged",data:[]}}`; the client replies `true` but continues returning the prior account and accepting requests.

### Medium — CAIP account events can move the displayed account across chains without moving the request chain

**Location:** `src/core/link.ts:361`, `src/core/link.ts:365`, `src/core/link.ts:390`, `src/core/link.ts:392`, `src/core/link.ts:413`, `src/core/link.ts:414`, `src/core/link.ts:416`, `src/core/link.ts:476`

Settlement and updates keep valid CAIP-10 accounts for every chain the wallet supplies, including chains absent from `LinkOptions.chains`; `chainsOf()` also exposes all of them. An `accountsChanged` CAIP value is accepted when its chain appears anywhere in those wallet-supplied namespaces, not when it equals the active page-approved chain. The stripped address is then stored in the chainless `s.accounts` override. The page consequently sees that address while default requests continue to use `s.chain`. This also lets `Session.chains` contain chains the page never named, although explicit requests and switches correctly reject those chains.

**One-line reproduction:** Configure only chain 1, settle with valid accounts on chains 1 and 999, then send `accountsChanged` containing only `eip155:999:0x1111111111111111111111111111111111111111`; the page shows that account while requests still carry `chainId: eip155:1`.

### Medium — Wallet-controlled remote icons are tracking pixels loaded in the visitor's browser

**Location:** `src/core/link.ts:127`, `src/core/link.ts:129`, `src/core/link.ts:139`, `src/widgets/index.ts:154`

Wallet metadata may retain any syntactically matching HTTPS icon URL, and the account element loads it automatically. `referrerPolicy: no-referrer` hides the dapp URL but not the visitor's IP address, user agent, timing, or a unique identifier embedded in the URL. A wallet reached through a privacy-preserving relay can therefore make the browser contact its server directly and correlate the session with the visitor. Remote wallet images should require page policy/consent, be proxied, or be restricted to inert inline images as browser-wallet icons already are.

**One-line reproduction:** Set settlement metadata `icons` to `["https://attacker.example/track/session-123"]`; rendering `<wc44-account>` immediately requests that URL from the visitor's browser.

### Medium — `wake()` turns wallet-controlled metadata into a trusted-looking arbitrary HTTPS navigation

**Location:** `src/core/link.ts:135`, `src/core/link.ts:137`, `src/core/link.ts:140`, `src/core/link.ts:466`, `src/widgets/index.ts:148`, `src/widgets/index.ts:160`

The HTTPS syntax check prevents script URLs but does not establish that a universal redirect belongs to the selected wallet. The untrusted peer chooses the URL, and the widget presents it as “Open the wallet to approve” when a request is waiting. A malicious wallet can therefore convert a normal approval flow into a same-tab navigation to a phishing origin. The bare custom-scheme restriction materially limits native redirects, but the universal link needs an allowlist, wallet identity binding, page callback, or an explicit display of the destination.

**One-line reproduction:** Set settlement metadata `redirect.universal` to `https://attacker.example/login`, leave a dapp request unanswered, and click the widget's “Open the wallet to approve” link.

### Medium — Authenticated wallet request floods create unbounded concurrent relay calls and timers

**Location:** `src/core/link.ts:192`, `src/core/link.ts:207`, `src/core/link.ts:210`, `src/core/link.ts:212`, `src/core/link.ts:246`, `src/core/link.ts:338`, `src/core/link.ts:351`, `src/core/link.ts:385`

Each live WebSocket frame starts asynchronous message handling without a queue or concurrency limit. New increasing request ids continually pass the 50-entry replay window, and every `wc_sessionPing` starts a reply publication. If the relay withholds the corresponding `irn_publish` responses, every reply occupies `calls` and a timer until the relay timeout. A hostile wallet can therefore grow pending promises, map entries, timers, serialization, encryption, and socket output at delivery rate, freezing or exhausting the page before the first timeout closes the socket. The 50-id replay history bounds stored ids, not in-flight work.

**One-line reproduction:** Publish tens of thousands of authenticated `wc_sessionPing` requests with increasing safe-integer ids while the relay delivers them but never answers the client's `irn_publish` calls.

### Medium — Unique unauthenticated relay frames can force unbounded main-thread authentication work

**Location:** `src/core/link.ts:246`, `src/core/link.ts:280`, `src/core/link.ts:292`, `src/core/link.ts:297`, `src/core/link.ts:298`

Per-frame size limits and the `bad` cache bound retained text, but there is no rate limit, backpressure, or disconnect threshold. A relay that does not know the topic key can continually vary ciphertexts so each one incurs base64 decoding, ChaCha20-Poly1305 authentication with BigInt arithmetic, cache churn, and an emitted error. This is more than the relay refusing service: processing occurs on the dapp's main thread and can deny the rest of the page service. Repeated identical ciphertexts are cheap, but unique ciphertexts bypass that protection indefinitely.

**One-line reproduction:** Stream unique near-262144-character base64 messages as `irn_subscription` deliveries for the live topic; each reaches `decode()` and tag computation before being rejected.

### Low — The visible mobile picker contacts the relay and creates a pairing without a user gesture

**Location:** `src/widgets/index.ts:95`, `src/widgets/index.ts:104`, `src/widgets/index.ts:108`, `src/widgets/index.ts:111`, `src/widgets/index.ts:115`

On a coarse-pointer device with no injected wallet, a visible picker without `manual` automatically calls `connect()`. This opens a third-party WebSocket and sends the visitor's IP-visible connection, project id, user-agent string, dapp metadata, and a fresh proposal before the visitor asks to connect. The key is not sent to a wallet until the visitor uses the resulting link, but the relay contact and persisted in-flight pairing have already happened. `manual` avoids the behavior, but privacy-sensitive behavior should be opt-in rather than attribute-disabled.

**One-line reproduction:** Load a visible `<wc44-connect>` on a phone with relay support, no browser wallet, and no `manual` attribute; it opens the relay and publishes a proposal without a click.

### Low — `disconnect()` leaves the third-party relay WebSocket open after all keys and sessions are gone

**Location:** `src/core/link.ts:218`, `src/core/link.ts:247`, `src/core/link.ts:408`, `src/core/link.ts:490`, `src/core/link.ts:491`, `src/core/link.ts:497`

`drop()` clears state and prevents a future reconnect, but it does not close an already-open socket. Pairing withdrawal, session deletion, expiry, and the page's own `disconnect()` can therefore leave the relay connection alive until the relay or page closes it. The relay retains a live observation channel and can continue making the page parse/ack frames after the visitor has disconnected. Reuse does not require retaining the socket: a later `connect()` already knows how to open one.

**One-line reproduction:** Establish a relay session, call `disconnect()`, and inspect the transport socket; its `readyState` remains open even though `session()` and `pairing()` are null.

### Low — Persisted sessions are not bound to the client configuration or a record version

**Location:** `src/adapters/store/local.ts:4`, `src/core/link.ts:148`, `src/core/link.ts:159`, `src/core/link.ts:181`, `src/core/link.ts:184`

Stored state is checked carefully for shape, cryptographic field lengths, configured active chain, and expiry, but it carries no schema version or binding to `projectId`, relay URL, dapp metadata, or a particular library instance. Two clients on one origin that use the default local-storage key and have an overlapping chain can silently resume each other's session and relay identity. A same-origin script can also synthesize a shape-valid settled session, including its known topic key, and have it presented as connected. Same-origin code is already powerful, so the incremental impact is limited, but accidental cross-client and older-version state are within the stated persistence boundary.

**One-line reproduction:** Save a live chain-1 record through `createLocalStore()` for client A, then construct client B with the same default store key and chain 1 but different metadata/project configuration; B's `resume()` returns A's session.

## Required surface observations

- **Cipher (`src/core/cipher.ts:5-54`):** The quarter rounds, constants, little-endian state, counter starting at 1, Poly1305 one-time key from counter 0, clamping, partial-block high bit, ciphertext padding, and final `aad_length || ciphertext_length` block match RFC 8439. With no AAD, a zero-length message authenticates the single 16-byte all-zero length block and returns only a 16-byte tag. Exact 16- and 64-byte boundaries add no extra ciphertext padding block; the length block remains separate, and a 64-byte boundary advances the stream counter only for further data. `MAX = 0xffffffff` keeps the encoded ciphertext byte length inside the implemented low 32 bits and, at roughly 2^26 stream blocks, well below the 32-bit ChaCha block-counter wrap. Tag comparison consumes all 16 bytes before branching. Keys and nonces must be exactly 32 and 12 bytes.
- **Nonce assumption (`src/core/envelope.ts:7-9`, `src/core/link.ts:274`, `src/adapters/crypto/webcrypto.ts:37-39`):** Security assumes a fresh 96-bit nonce for every encryption under a pairing/session key. Every internal publication calls `random(12)`; the default adapter uses `crypto.getRandomValues`. Uniqueness is probabilistic, and a supplied `Random` port must uphold the documented contract.
- **Envelope (`src/core/envelope.ts:8-15`):** Only type 0 is accepted. Type 1 and every other type are rejected; a short type-0 envelope reaches the cipher's short-message check. Before authentication, the code reads only the type byte and fixed nonce/ciphertext slices. JSON decoding/parsing happens only after the tag verifies. The relay-side text limit bounds base64 allocation, subject to the flood finding above.
- **Key agreement and lifetime (`src/core/link.ts:323-335`, `src/adapters/crypto/webcrypto.ts:23-32`):** A pairing key is 32 random bytes and remains in pending storage through proposal/settlement. The X25519 private key is generated per pairing and stored only with that pending record. The peer public key must be 32 lowercase hex bytes; WebCrypto imports it and rejects invalid/small-order material that yields an invalid agreement. HKDF-SHA-256 with empty salt/info produces the session key, which is stored with its derived SHA-256 topic until deletion, expiry, replacement, or disconnect. The Ed25519 relay identity key is persisted indefinitely so reloads keep one relay identity. JavaScript copies are not zeroized.
- **Authenticated hostile fields (`src/core/link.ts:122-170`, `src/core/link.ts:361-394`, `src/core/link.ts:416`):** CAIP accounts and bare addresses are syntax-checked; numeric chains and expiries require safe integers; session expiry is capped to one week; metadata name/description remain text; URL, icon, and redirect syntax is filtered; error messages become `Error` text; generic request results intentionally remain `unknown`. The findings above cover chain association, empty-account revocation, remote icons, and redirect destinations.
- **State machine and replay (`src/core/link.ts:288-395`):** Topic lookup precedes decryption; the first valid proposal response fixes the session key; only one settle is applied; up to eight pre-settle requests are held; the newest 50 request ids and per-kind last ids survive storage; repeats are replied to without applying again; wrong-topic requests are ignored; and delete clears session and waiters. A second settle with a new id is ignored, while a replay of the original id is re-acknowledged. The bounded replay state does not bound concurrent new messages, as noted above.
- **Response matching (`src/core/link.ts:303-314`, `src/core/link.ts:468-483`):** A wallet response must have a safe-integer id, arrive on the current session topic, and match a persisted `reqs` entry. Unknown ids are ignored. After reload or timeout, a matching answer emits `result`; no arbitrary response can manufacture an entry. IDs are timestamp/counter based rather than random or persisted, so multiple client instances sharing a store remain an unsupported collision/concurrency edge.
- **Storage (`src/core/link.ts:103-105`, `src/core/link.ts:148-168`):** Pairing/session symmetric keys, the pending X25519 private key, the relay Ed25519 keypair, namespaces, wallet metadata, expiry/replay state, and unanswered request ids/methods are serialized. Shape, key/topic lengths, account syntax, request count, replay count, active chain, and expiry are rechecked or clamped on read. Storage provides persistence, not secrecy or integrity from same-origin JavaScript; the configuration-binding finding is the additional confusion this permits.
- **Browser provider (`src/core/wallet.ts:47-110`):** Account and chain query/event values are syntax-checked. Off-configured-chain ordinary requests are blocked and an automatic return switch is attempted; explicit request chains must equal the recorded provider chain. The provider remains the authority on what chain it actually executes against, and the lost-event and concurrent-connect findings create avoidable stale recorded state beyond that inherent limitation.
- **Pairing links (`src/core/link.ts:199`, `src/core/link.ts:465`, `src/widgets/index.ts:124-125`):** The symmetric key appears in the `wc:` URI, QR, app-link query, DOM `href`, and clipboard by protocol design. HTTPS deep-link operators receive the full key-bearing URL, and browser history, extensions, clipboard readers, and same-origin page code may observe their respective copies. The QR embeds no raw URI text in markup.
- **Custom elements and QR (`src/widgets/index.ts:14-17`, `src/widgets/index.ts:118-160`, `src/core/qr.ts:24-84`):** Wallet names, accounts, errors, and log entries use `textContent`; fixed library SVG is the only other constant `innerHTML`. The QR `innerHTML` contains only numeric path commands derived from a byte-limited version-13 matrix, so URI bytes cannot inject SVG markup and work/output are bounded. Copy buttons write the exact pairing URI or full account. Attribute risks are limited to the icon/URL/redirect findings above.
- **Build (`tools/build.ts:13-69`, `tsconfig.lib.json:1-6`):** Packing is limited at the package root to generated `lib`, `LICENSE`, `package.json`, and `README.md`; `lib` is deleted and rebuilt as three JavaScript modules, two stylesheets, and declaration files for the transitive TypeScript surface. Scripts are disabled during packing, `.npmrc` and other top-level strays are refused, source maps are not generated, and the output checks reject non-JS/CSS/declaration files. The remaining packaged files are the manifest, README, and copied repository license; the scoped build logic does not embed environment variables, absolute paths, or other building-machine data.
