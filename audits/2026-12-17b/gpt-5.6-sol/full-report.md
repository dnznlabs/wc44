# Independent security review

Severity scale: **Critical** permits direct compromise without a meaningful prerequisite; **High** permits control of a signing/session decision or comparably serious confidentiality or integrity loss under the stated adversary model; **Medium** permits practical state corruption, privacy loss, or sustained availability loss; **Low** is narrow, user-assisted, or defense-in-depth impact.

The scoped code was fully reviewable under the required offline conditions. The cipher was additionally compared locally with the platform ChaCha20-Poly1305 implementation at lengths 0, 1, 16, 63, 64, 65, and 1024 bytes.

## Findings

### 1. High — A stale browser-wallet approval can replace the wallet the user connected later

`src/core/wallet.ts:129-135`

Every injected `connect()` independently commits `inj`, `rec.via`, and a `session` event when its provider promise resolves. There is no connection-attempt generation or check that this approval is still current. A malicious provider can retain its first prompt, let the visitor connect a second wallet, then resolve and silently become the target of all later requests. `disconnect()` and `close()` likewise do not invalidate an outstanding injected approval.

**Reproduction:** Start `connect("A")` against a provider whose `eth_requestAccounts` stays pending, connect and approve provider B, then resolve A; line 134 changes `rec.via` back to A and subsequent `request()` calls go to A.

### 2. High — An EIP-1193 provider can make the page show one chain while executing on another

`src/core/wallet.ts:53-60`, `src/core/wallet.ts:75-78`

The same untrusted provider supplies `eth_chainId` and executes every signing or sending request. The checks only compare the caller's requested chain with the provider's earlier claim; no chain identifier is added to an EIP-1193 request and no result is verified. The comment that the session shows the chain the wallet is “really on” is therefore not an enforceable property. This is a fundamental security limit of treating a hostile provider as a transport, not merely malformed-input handling.

**Reproduction:** Have a provider return `0x1` from `eth_chainId`, accept `eth_sendTransaction`, and submit it on chain 137; `session().chain` remains 1 and the library resolves the provider's result.

### 3. High — EIP-6963 identity is first-writer-wins and can be spoofed

`src/adapters/wallets/eip6963.ts:13-17`, `src/core/wallet.ts:118-119`

An announcement is keyed only by the self-asserted `rdns`; the first announcement permanently suppresses later announcements with that value. Its self-asserted name and icon are then presented as the wallet identity. A hostile extension/provider can announce a familiar wallet's `rdns`, name, and icon first, receive the visitor's selection, and become the signing provider. The code also omits the EIP-6963 UUID, so separate providers with the same `rdns` cannot coexist even when honest.

**Reproduction:** Before the real provider announces, dispatch `eip6963:announceProvider` with its `rdns` and display metadata but an attacker-controlled provider; the real announcement is discarded by `found.has(...)` and the attacker's button is shown.

### 4. Medium — A wallet can steer implicit requests to a non-default configured chain

`src/core/link.ts:304`, `src/core/link.ts:318-324`, `src/core/link.ts:379-388`

The documented default is the page's first configured chain, but settlement selects the first approved account in wallet-controlled order. Later, an authenticated `chainChanged` event can replace `s.chain` with any configured and approved chain. Requests that omit `Ask.chain` use this wallet-controlled value. The page receives a chain event, but there is no acknowledgement barrier preventing an already scheduled/default request from following the wallet's change.

**Reproduction:** Configure `[1, 137]` and settle with accounts ordered as `eip155:137:<address>, eip155:1:<address>`; the first request with no `chain` is published with `chainId: "eip155:137"`.

### 5. Medium — Session updates can leave the account, approved chains, and request chain inconsistent

`src/core/link.ts:309-314`, `src/core/link.ts:335-340`, `src/core/link.ts:379-388`

An update is accepted when it contains any syntactically valid CAIP-10 account, including only accounts on chains the page did not configure. It replaces `namespaces` without ensuring the current `s.chain` remains approved and without selecting a replacement. An implicit request then bypasses the explicit-chain validation and continues to use stale `s.chain`, while `session().accounts` and `session().chains` describe the new, incompatible namespace.

**Reproduction:** With a live chain-1 session, send `wc_sessionUpdate` containing only `eip155:137:<address>` and then call `request()` without `chain`; the session exposes the chain-137 account while the request is sent as `eip155:1`.

### 6. Medium — Persisted state can bypass the page's chain allowlist

`src/core/link.ts:145-152`, `src/core/link.ts:339-340`, `src/core/link.ts:379-388`

Stored settled sessions require only that `chain` and `expiry` are safe integers. The loader does not require the chain to be in `o.chains`, require it to occur in a validated namespace, or sanitize the namespace. Because only an explicitly supplied `Ask.chain` is checked, an implicit request trusts the persisted chain. A record written by another application under the origin, an older release, or a corrupt write can therefore defeat the configuration boundary after `resume()`.

**Reproduction:** Store a syntactically valid settled session with `chain: 137` and known topic/key, create the client with `chains: [1]`, resume, and call `request({method: "personal_sign"})`; line 387 publishes it as `eip155:137`.

### 7. Medium — Persisted peer metadata bypasses URL and icon sanitization

`src/core/link.ts:145-152`, `src/core/link.ts:340`, `src/widgets/index.ts:147-159`

Live wallet metadata passes through `metadata()`, but a stored `session.peer` object is accepted wholesale and returned wholesale. The account element assigns its `url` to an anchor and its first icon to an image. This turns a storage record into a clickable script/custom-scheme URL or arbitrary image source, despite the public contract saying these fields were checked. `wake()` rechecks redirects, but the wallet-name link does not.

**Reproduction:** Store an otherwise valid settled session whose `peer.url` is `javascript:alert(document.domain)`, resume it, render `wc44-account`, and click the wallet-name anchor created at line 154.

### 8. Medium — Relay-controlled frames permit unbounded parsing and repeated expensive authentication work

`src/core/link.ts:215-216`, `src/core/link.ts:241-259`, `src/core/envelope.ts:11-13`, `src/core/cipher.ts:26-37`

The outer WebSocket frame is passed to `JSON.parse` without a size bound. The 262,144-character limit applies only to the nested encrypted message after parsing. Moreover, failed ciphertexts are not entered in `seen`, so a relay can replay a maximum-size invalid base64 value indefinitely; every copy is decoded and runs BigInt Poly1305 over the entire ciphertext before failing. There is no rate or concurrency limit. This lets a relay consume far more CPU and memory than simply refusing service.

**Reproduction:** Repeatedly deliver `irn_subscription` frames containing the same 262,144-character base64 ciphertext with a bad tag; each frame repeats the full decode and Poly1305 calculation and emits another error.

### 9. Medium — Out-of-order messages are permanently marked handled before state validation

`src/core/link.ts:291-302`

Every recognized inbound request ID is added to the persisted `done` list before the code checks whether a settle is first or whether another method is allowed after settlement. A relay that reorders authentic traffic can deliver an event/update before the settle, causing it to be discarded but remembered. Re-delivery after settlement is then suppressed. The “older than the newest fifty” heuristic similarly discards a delayed, never-processed lower ID after enough later IDs arrive.

**Reproduction:** Have the wallet publish settle followed by `wc_sessionEvent`, but have the relay deliver the event first; line 302 drops it, the settle succeeds, and replaying the event is rejected by `done.includes()`.

### 10. Medium — Browser-provider operations can hang forever

`src/core/wallet.ts:53-58`, `src/core/wallet.ts:75-83`, `src/core/wallet.ts:142-149`

Relay calls have deadlines, but no injected-provider call does. A hostile or broken provider can leave connect approval, resume, a request, or a chain switch pending indefinitely. The widgets retain the pending work and expose no cancellation; a delayed connect also enables finding 1.

**Reproduction:** Announce a provider whose `request()` returns `new Promise(() => {})` for `eth_requestAccounts`; `connect(id).approval` never settles.

### 11. Medium — EIP-6963 announcements and picker DOM growth are unbounded

`src/adapters/wallets/eip6963.ts:11-17`, `src/widgets/index.ts:115-117`

Every unique attacker-selected `rdns` is retained for the life of the source, and every announcement synchronously notifies watchers. The picker serializes the full list and builds a button and optional image for every entry. An extension/provider can therefore drive unbounded map, repaint, and DOM growth; repeated announcements make total work superlinear.

**Reproduction:** Dispatch thousands of EIP-6963 announcements with distinct `rdns` values while `wc44-connect` is visible; the map and shadow-root button list grow without a cap.

### 12. Medium — Wallet-controlled HTTPS icons make direct tracking requests from the dapp origin

`src/core/link.ts:130-137`, `src/widgets/index.ts:153-154`

Relay metadata may contain any `https:` icon, and rendering a connected wallet automatically loads it. This reveals the visitor's IP and normally at least the dapp origin directly to a wallet-controlled server, bypassing the relay's separation; a unique URL also correlates the relay identity with the browser. No `referrerPolicy` is set and there is no user action before the fetch.

**Reproduction:** Settle with `metadata.icons: ["https://attacker.example/track/<unique>"]` and render `wc44-account`; the browser requests that URL when line 153 creates the image.

### 13. Medium — The fifty-request cap silently loses live response correlation

`src/core/link.ts:265-272`, `src/core/link.ts:382-392`

When a 51st request is created, the oldest `st.reqs` entry is deleted, but its live waiter remains until the five-minute timeout. If the wallet already executed that request, its authenticated response no longer matches and is ignored rather than resolving the promise or producing a late-result event. A caller may interpret the timeout as non-execution and retry a state-changing transaction.

**Reproduction:** Issue 51 concurrent `eth_sendTransaction` requests, then answer the first; its ID was removed at line 384, so the answer is ignored and the first promise later rejects as unanswered.

### 14. Medium — The “Open the wallet” control navigates to an arbitrary wallet-selected destination

`src/core/link.ts:129-137`, `src/core/link.ts:377`, `src/widgets/index.ts:147-160`

`safeUrl` blocks script/data/file-like schemes but deliberately accepts every other absolute scheme, including arbitrary `https:` and custom handlers. The authenticated but hostile wallet selects both redirect values. The widget presents the result under the trusted label “Open the wallet to approve,” allowing a connected wallet to navigate the page to a phishing site or unexpected native application. There is no origin binding between wallet metadata and redirect.

**Reproduction:** Settle with `redirect.native: "https://attacker.example/approve"`, leave one request pending, and click the wake control; the page navigates to the attacker URL.

### 15. Low — The picker contacts the relay without an explicit visitor action

`src/widgets/index.ts:95-110`, `src/widgets/index.ts:128-135`

On a coarse-pointer device with no detected browser wallet, merely intersecting a non-`manual` picker starts a pairing. This opens the third-party relay connection and exposes the visitor's IP, project ID, user-agent string, timing, and pairing topic, while generating and storing pairing/signing material. It does not replace a resumed session, but it is still externally observable behavior before consent.

**Reproduction:** On a phone-like viewport, place `<wc44-connect>` without `manual`, assign a wallet, and scroll it into view; `#auto()` calls `connect()` without a click.

### 16. Low — Pairing secrets are exposed to URL and clipboard infrastructure

`src/core/link.ts:176`, `src/core/link.ts:376`, `src/widgets/index.ts:123-124`

The pairing URI contains `symKey`. Fixed HTTPS app links place the entire URI, including that key, in a query parameter visible to the app-link web server, its URL logs, and browser history when the universal link falls back to the web. The copy action additionally exposes it to clipboard history, synchronization, and clipboard-reading applications. Possession during the five-minute pairing window permits decrypting the proposal and impersonating the wallet that answers it.

**Reproduction:** Start a pairing and follow the first HTTPS app link on a device where the app does not claim it; the resulting web request URL contains the percent-encoded `wc:` URI and `symKey`.

## Coverage notes

- **Cipher:** `src/core/cipher.ts:5-38` implements the RFC 8439 block rounds, counter-0 Poly1305 key, counter-1 payload stream, clamped `r`, ciphertext padding, and 64-bit little-endian AAD/ciphertext lengths correctly for its enforced range. A zero-length plaintext produces only a valid 16-byte tag; exact block boundaries add no ciphertext padding but still add the length block. `MAX` limits plaintext to 2^32−1 bytes, so neither the 32-bit encoded low length nor the ChaCha block counter wraps. Tag comparison always examines 16 bytes. The implementation assumes a 32-byte key and unique 12-byte nonce; all in-scope production callers use stored/derived 32-byte keys and `random(12)`, with uniqueness delegated to the `Random` port.
- **Envelope:** `src/core/envelope.ts:11-13` chooses offset 33 only for type 1 and treats every other type as type 0. Short base64, IV, or tag inputs throw and are caught by `message()`. JSON parsing occurs only after tag verification. The type byte and type-1 public-key header are not themselves authenticated, but changing them only changes the parse offset and makes a valid envelope fail; the header is otherwise unused. Accepting undefined envelope types as type 0 is protocol laxity without an additional capability for a peer that already knows the topic key.
- **Key agreement and lifetime:** `src/core/link.ts:355-364` creates a random pairing key and X25519 pair, storing both until settle/expiry. `src/adapters/crypto/webcrypto.ts:24-28` imports a format-checked 32-byte peer key and relies on WebCrypto to reject low-order points; the local platform rejected the all-zero and `01 00…00` points. HKDF-SHA256 uses empty salt/info as declared. The derived session key remains in the store until delete, disconnect, replacement, or expiry. The persistent Ed25519 relay key remains for the whole stored client lifetime. `createLocalStore` therefore makes all three secrets readable to every script with origin storage access.
- **Wallet fields:** Live CAIP-10 accounts, chain IDs, expiry, metadata text, URLs, icons, and redirects pass the checks at `src/core/link.ts:121-141`; findings 4-7 describe invariant and stored-record bypasses. Event names are matched explicitly; event account/chain data is syntax-checked but `params.chainId` is ignored. Result and error payloads are not schema-checked and reach promises or `result` events as hostile data; widget rendering uses text, while error codes/messages become `Error` objects. An unsolicited response is ignored unless its numeric ID exists in `st.reqs`.
- **State machine:** One settle is accepted and non-settle methods are rejected before it; repeated settles are ignored. Session-topic equality prevents pairing/session cross-topic use. Delete drops requests, local disconnect publishes delete before dropping, and expiry has a timer. Findings 4, 5, and 9 cover the reachable ordering and invariant failures.
- **Links and custom elements:** Wallet/provider names and accounts use `textContent`; account copy writes only the validated address, and pairing copy writes the full secret URI. The two `innerHTML` assignments use a fixed icon and the QR generator's fixed numeric SVG grammar. Findings 7, 11, 12, 14, and 15 cover the remaining sinks and side effects.
- **QR:** `src/core/qr.ts:24-85` UTF-8 encodes input, rejects anything beyond version 13 before matrix construction, and emits only numeric path commands derived from bits. Input cannot inject SVG markup, and work is bounded by the version-13 matrix. The library-generated pairing URI is within that bound.
- **Build:** `tools/build.ts:15-65` permits only `npm/lib`, `LICENSE`, `package.json`, and `README.md` at package top level; it recreates `lib`, emits the three modules, declarations, and two stylesheets, copies the repository licence, then packs that directory with scripts disabled. No source map or environment value is requested by this file, so it has no direct path for host paths, environment variables, or unrelated machine files into the package. The invoked compiler, packer, manifest, and TypeScript configuration were outside the explicit review scope.
