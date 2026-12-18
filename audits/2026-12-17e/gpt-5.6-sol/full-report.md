# Independent adversarial review

## Severity scale

- **Critical:** direct, broadly exploitable compromise of session keys or authorization without meaningful user interaction.
- **High:** practical theft or misdirection of signing authority, or disclosure that lets another party become the wallet peer.
- **Medium:** exploitable integrity, privacy, or sustained availability failure with a realistic precondition.
- **Low:** bounded denial of service, misleading state, or defense-in-depth failure requiring a trusted-origin actor, unusual configuration, or explicit user action.

## Findings

### 1. Type-1 envelopes are cut at the type-1 offset but decrypted with the type-0 symmetric key — Medium

`src/core/envelope.ts:12-13` recognizes byte `1` only by skipping the 32-byte sender public key. It neither validates nor returns that key, and `decode` has no receiver private key with which to derive the type-1 X25519/HKDF key. It always calls `open(unhex(symKey), ...)`, where `symKey` is the key selected from the pairing or session topic at `src/core/link.ts:285-295`. Thus the implementation accepts a non-standard “type 1 header plus type 0 encryption” but cannot open a genuine type-1 envelope. The unauthenticated sender key is also semantically ignored.

**One-line reproduction:** Deliver on the pairing topic a valid type-1 envelope containing the responder public key and ciphertext sealed under the X25519-derived key; `decode(pairingKey, text)` computes the tag with the pairing key and throws `bad tag`.

### 2. In-memory duplicate suppression prevents the replay response the state machine was designed to send — Medium

`src/core/link.ts:290-297` drops an authenticated envelope already present in `seen` before its JSON-RPC request reaches `request()`. This makes the replay branch at `src/core/link.ts:341-343` unreachable for an exact redelivery during the same page lifetime. If the response publish failed or the socket dropped after the request was applied, a relay redelivery cannot recover the peer-visible state: settle, update, extend, event, delete, and ping are all silently discarded rather than acknowledged again. For settle in particular, the dapp can expose a live session while the wallet never learns that settlement succeeded.

**One-line reproduction:** Deliver a valid `wc_sessionSettle`, drop its tag-1103 reply, then redeliver the identical encrypted envelope; line 290 returns without publishing the stored-id replay reply.

### 3. EIP-6963 identity is keyed by attacker-claimed `rdns`, allowing a provider to hide and impersonate another wallet — High

`src/adapters/wallets/eip6963.ts:6-17` omits the announcement UUID and uses the self-asserted `rdns` as both public wallet id and deduplication key. The first provider to claim a value wins permanently; the genuine later announcement is dropped. The same untrusted announcement supplies the displayed name and icon, and selection routes every request to the retained provider. A malicious extension can therefore occupy a familiar wallet's identity rather than merely appearing as a separate untrusted wallet. The 20-entry first-arrival cap also lets malicious providers suppress all later wallets.

**One-line reproduction:** Dispatch an `eip6963:announceProvider` with the target wallet's `rdns`, familiar name/icon, and an attacker provider before the genuine announcement; the genuine provider fails `!found.has(d.info.rdns)` and the picker sends requests to the attacker provider.

### 4. HTTPS wallet links disclose the pairing symmetric key to web/deep-link infrastructure — High

The pairing URI contains `symKey` at `src/core/link.ts:199`. `src/core/link.ts:117-120,461` embeds that complete URI in the query of the MetaMask and Rainbow HTTPS links. On platforms where the OS does not intercept the universal link locally, the browser requests that URL and exposes the encoded pairing URI to the destination web service, its redirect infrastructure, browser history, and any endpoint logs. Possession of the symmetric key permits reading the proposal and authenticating a proposal response; the relay topic itself is also in the same URL. The bare `wc:` fallback avoids an HTTPS intermediary, but the two branded choices do not.

**One-line reproduction:** On a phone without the relevant app-link interception, click the generated MetaMask link and observe a request to `https://metamask.app.link/wc?uri=...symKey%3D<key>` containing the pairing key.

### 5. A wallet can turn the account widget's trusted-looking controls into attacker-chosen navigation — Medium

`src/core/link.ts:135-140` treats any syntactically shaped HTTPS destination as safe wallet metadata. `src/widgets/index.ts:154-160` renders the wallet URL under the wallet's name and, more seriously, renders `redirect.universal` as “Open the wallet to approve” whenever a request is pending. Scheme filtering prevents script URLs but does not address the threat model's hostile wallet choosing the destination. The wake link replaces the current page and presents no destination, so a peer can send the visitor to a credential or seed-phrase phishing page at the moment approval is expected.

**One-line reproduction:** Settle with `controller.metadata.redirect.universal` equal to `https://attacker.example/approve`, wait for the dapp to issue a request, and click the widget's “Open the wallet to approve” link.

### 6. Wallet icons cause automatic attacker-directed HTTPS requests, including to loopback/private hosts — Medium

`src/core/link.ts:127-140` accepts any HTTPS icon whose textual host matches a permissive regular expression, including numeric, loopback, and private-network hosts with ports. `src/widgets/index.ts:154-155` assigns the first accepted icon to an `img.src`, causing a request without user action. `referrerPolicy = no-referrer` hides the dapp URL but not the visitor's IP, timing, or reachability, and it does not make state-changing GET endpoints safe. A hostile wallet can use this as a tracking beacon or browser-mediated request into an HTTPS service reachable from the visitor.

**One-line reproduction:** Settle with `icons: ["https://127.0.0.1:8443/action"]`; rendering `<wc44-account>` immediately asks the visitor's browser for that URL.

### 7. The phone picker contacts the relay and publishes metadata without a user action — Low

`src/widgets/index.ts:95-111` automatically calls `w.connect()` once a picker intersects the viewport on a coarse-pointer device with no injected wallet, unless the page remembered to add `manual`. This generates and stores a pairing, opens a third-party WebSocket, supplies the project id and user-agent string in its URL, and publishes the dapp metadata and requested chains/methods. Merely viewing the element therefore creates a relay-visible visit and consumes network, CPU, and battery before the visitor chooses to connect.

**One-line reproduction:** Load a visible `<wc44-connect>` without `manual` on a coarse-pointer browser with no announced wallet; the intersection callback reaches `#pair()` and opens the relay connection without a click.

### 8. A refused relay produces a background reconnect loop for the entire stored session lifetime — Low

`src/core/link.ts:218-223,261-262` retries forever while any live session, unexpired pairing, or waiter exists, backing off only to 30 seconds. A restored session may live for a week. Opening failures do not clear the session or impose a retry budget, and `resume()` can reject while the detached `opening.catch(() => again())` keeps the loop alive. This lets a failing or adversarial relay cause persistent connection attempts and repeated key/JWT work long after the foreground operation has failed.

**One-line reproduction:** Resume a stored week-long session against a transport whose sockets always fail to open; after `resume()` rejects, observe a new `online()` attempt every 30 seconds until expiry or `close()`.

### 9. Unique invalid encrypted frames can monopolize the browser main thread — Medium

The only live-frame limit is two MiB at `src/core/link.ts:243-245`, and each purported WalletConnect message may be 262,144 characters at `src/core/link.ts:285-295`. Every unique invalid ciphertext is base64-decoded and authenticated before being placed in the bounded `bad` set. Authentication invokes the BigInt Poly1305 loop once per 16-byte block at `src/core/cipher.ts:26-32`; a near-limit envelope entails thousands of BigInt modular multiplications. The cache prevents repeat work only for byte-identical frames and there is no message-rate, work, or error budget.

**One-line reproduction:** Have the relay stream distinct 262,144-character base64 messages with invalid tags on a subscribed topic; each reaches full Poly1305 computation and repeated frames keep the UI thread busy indefinitely.

### 10. Direct-provider requests can remain pending forever — Low

The injected-wallet request path at `src/core/wallet.ts:93-96` returns the provider's promise directly. Timeouts exist for account discovery, chain reads, and chain switching, but not for arbitrary requests. A provider that never settles `eth_sendTransaction`, `personal_sign`, or any other request leaves the page's promise permanently pending, with no id, cancellation, late-result event, or disconnect-triggered rejection. Avoiding an ambiguous timeout is reasonable for a transaction, but the API exposes no way to resolve the resulting lifecycle.

**One-line reproduction:** Use an EIP-1193 provider whose `request({method: "eth_sendTransaction"})` returns `new Promise(() => {})`; `wallet.request(...)` never settles, including after `disconnect()`.

### 11. Stored request entries are neither bounded nor validated as request ids — Low

`src/core/link.ts:148-159` accepts an arbitrary non-array object as `reqs` as long as its values are strings. It imposes no entry cap and does not require decimal safe-integer keys produced by `payloadId()`. On restore these entries are believed by response matching at `src/core/link.ts:303-310`: an authenticated wallet response for a fabricated stored id is emitted as a late answer to a method the current library never requested. A large object also makes load-time validation and every `asking()` enumeration proportional to attacker/corruption-controlled storage size. Same-origin scripts are trusted by the stated model, so this is principally an older-version/corrupt-write integrity failure rather than an origin-boundary escape.

**One-line reproduction:** Restore an otherwise valid session with `reqs: {"123": "eth_sendTransaction"}` and deliver authenticated response id `123`; the library emits a `result` event for the invented request.

### 12. Browser-wallet state transitions are not atomic when storage writes fail — Low

Unlike the relay core's guarded `save()`, `src/core/wallet.ts:118-121` lets every outer-store write throw. Several paths mutate in-memory state before saving. In particular, `src/core/wallet.ts:156-158` sets `inj` and `rec.via` after the provider approves, then a quota/security exception rejects the approval before the `session` event even though `session()` now returns the connected wallet. Provider event callbacks and disconnect paths can similarly throw midway. The page can consequently retry a signing connection or render contradictory state after a routine local-storage failure.

**One-line reproduction:** Supply a store whose `set()` throws, connect an injected provider that returns a valid account and chain, and observe the approval reject while `via()` and `session()` report that provider in memory.

## Required surface analysis

### Cipher and nonce use

No cipher-specific finding was identified. The ChaCha state constants, little-endian key/nonce words, ten double rounds, feed-forward, block-zero Poly1305 key, block-one payload counter, Poly1305 clamp, per-block high bit, ciphertext padding, and 64-bit RFC length area are consistent with RFC 8439 for the allowed length range. The implementation writes only the low 32 ciphertext-length bits but rejects lengths above `0xffffffff`, so the remaining high bits are correctly zero. A zero-length plaintext authenticates only the 16-byte zero length block and returns a 16-byte tag. Exact 16- and 64-byte boundaries add no ciphertext padding and advance the ChaCha block counter correctly. The four-GiB maximum uses at most 67,108,864 payload blocks, far short of the 32-bit block-counter wrap. Tag comparison processes all 16 bytes before branching. Boundary cases 0, 1, 15, 16, 17, 63, 64, 65, and 1024 bytes also matched the platform ChaCha20-Poly1305 implementation.

`encode()` assumes exactly 12 fresh unpredictable nonce bytes and does not enforce uniqueness itself. Its sole scoped caller supplies `random(12)` at `src/core/link.ts:268-272`; the default adapter uses `crypto.getRandomValues` at `src/adapters/crypto/webcrypto.ts:37-39`. Random nonces are not persisted or collision-checked, so the security argument is the 96-bit CSPRNG collision bound rather than a counter. Pairing and session topics select different keys.

### Envelope parsing and authentication order

Apart from finding 1, malformed envelopes fail closed. A first byte of `1` selects offset 33; every other byte, including unknown types, selects offset 1. Short nonces fail the exact-size check and short ciphertexts fail the 16-byte tag minimum. JSON parsing and UTF-8 interpretation happen only after tag verification. Accepting unknown type bytes as type 0 is non-canonical, but changing the type or offset of an authentic envelope changes the bytes supplied as nonce/ciphertext and causes tag failure; no unauthenticated wallet field is consumed first.

### Key creation, derivation, validation, and lifetime

The 32-byte pairing key is generated by the page, hashed to its topic, stored with the pending pairing, and placed in the `wc:` URI. The page's X25519 private key is generated per proposal and stored only in the pending record. The responder public key inside the authenticated proposal answer must be exactly 64 lowercase hex characters at `src/core/link.ts:314-326`; WebCrypto imports it as raw X25519 and derives 256 bits, then HKDF-SHA256 with empty salt/info produces the session key. The derived key is hashed into the session topic. WebCrypto import/derive errors, including platform rejection of an unusable point, abort agreement; the core itself does not explicitly test for an all-zero shared secret. The agreement private key and pairing key disappear when pending state is cleared. The session key remains in storage until disconnect, deletion, replacement, or expiry. The Ed25519 relay key is generated once and retained in storage without an explicit expiry; its JWTs last one day. With `createLocalStore`, all of these private/symmetric values are readable by every script in the dapp origin, which is trusted by the stated model.

### Wallet-controlled fields

Relay accounts are accepted only as CAIP-10 EVM addresses and exposed only as 20-byte hex addresses. Injected-provider accounts receive the same address check. Settlement/update chains come from those CAIP-10 values; default and switched relay chains must be both page-configured and present in the session. Expiry must be a safe integer in the future and is capped to one week. Names and descriptions remain text. Wallet URLs and redirect fields are scheme/shape filtered but retain attacker-chosen destinations (finding 5). Icons are filtered to HTTPS or `data:image/`; HTTPS loading is finding 6. Event names are recognized narrowly; chain data must parse as a bounded integer and be page-configured/session-approved, while account data must validate as addresses. Result values remain opaque and reach the request promise or late-result event; error message/code are reduced to a string and safe integer. The event log uses text, replaces line separators, and caps entries by count. It does not construct markup from wallet strings.

### Chain selection

For relay sessions, settlement chooses the first configured chain with an approved account. Updates may move only to another configured approved chain; chain events are followed only when both configured and approved; explicit requests perform the same two checks. Default requests use the internal selected chain. Although `Session.chains` includes every CAIP-10 chain the wallet advertised, including unconfigured ones, those extra values cannot be selected or requested through the relay API. For injected providers, an off-list chain is exposed but non-switch/non-add requests are blocked while the provider is there and an automatic switch back is attempted. A hostile provider can lie about `eth_chainId` or ignore a requested chain switch; because that provider performs the signing, the library cannot cryptographically establish its actual network. No code path was found where a relay message chooses an unconfigured request chain.

### Session and response state

Settlement is accepted only for the pending derived session, once, with a live pairing, future expiry, and configured account. Up to eight pre-settlement messages are delayed. Update, extend, event, delete, and ping require the session topic and settled state; processed request ids and per-kind ordering ids persist across reload. Finding 2 breaks same-runtime replay recovery. A second settle with a new id is silently ignored; an identical one is suppressed even earlier. Delete content is not inspected because any authenticated peer may end its own session.

A wallet response must use the session topic and an id present in `st.reqs`; otherwise it is ignored. The id-to-method ledger survives reload, so a legitimate late result becomes an event. Errors and results are intentionally opaque. At most 50 requests produced by the current code are retained, and waiters time out after five minutes. Finding 11 describes the weaker restored-record contract.

### Relay, storage, and provider behavior

Live frames have a two-MiB outer cap and encrypted messages a 256-KiB cap. Authenticated replay memory is capped at 500 and invalid-message cache memory at roughly two MiB; early messages, processed ids, and generated request records are also capped. Held-message arrays are constrained indirectly by the two-MiB JSON frame but not by count. Calls have an open/answer timeout and wallet requests have a five-minute waiter timeout. Findings 8 and 9 cover the remaining reconnect and flood behavior.

Stored topics and keys must be 32-byte lowercase hex, settled sessions need safe-integer chain/expiry, namespaces/metadata/accounts are re-sanitized, processed ids are capped and checked, and a stored selected chain must be configured with an account. Pending embedded session data, request keys/count, and key encodings are less strictly checked; malformed PKCS#8 and impossible X25519 values fail later in WebCrypto. The outer wallet record accepts only string `via`/`wc` fields, but finding 12 covers write failure.

Injected-provider account and chain answers and events are shape-checked. Off-list chains gate ordinary requests. Provider metadata is restricted to text and inline image data. Discovery identity and never-settling requests remain findings 3 and 10.

### Links, widgets, and QR

The pairing key appears in the QR, clipboard, `wc:` link, and branded deep links. Anyone who can read the screen/QR, clipboard, DOM, browser history, or an HTTPS deep-link request can obtain it; the first three are inherent handoff channels, while finding 4 adds web infrastructure. `wake()` can return only a bare non-web custom scheme or syntactically valid HTTPS URL, but the wallet chooses the latter (finding 5).

Wallet/provider names and accounts are assigned through `textContent`, and account copying writes the full validated address. Pairing copying writes the complete secret-bearing URI as advertised. The only `innerHTML` values are two library-generated constants: the copy icon and `qrSvg(uri)`. QR input is encoded into modules and never interpolated into SVG markup; the SVG path contains generated integer coordinates only. The public QR encoder rejects text beyond version 13, and the widget pairing URI has fixed-size random fields, so wallet-controlled QR size exhaustion was not found. Automatic pairing is finding 7.

### Build output

`tools/build.ts:18-69` clears `npm/lib`, emits three minified ESM modules (`wc44.js`, `qr.js`, `widgets.js`), two minified theme stylesheets, declaration files for the selected entry graphs, and the three declaration shims. The package may additionally contain only the allowed top-level `npm/package.json`, `npm/README.md`, and copied root `LICENSE`; `.npmrc` and other top-level entries stop the build. The output tree is checked to contain only root JavaScript, theme CSS, and declarations before packing. Source maps are not enabled, legal comments are removed, and no source or absolute build path is intentionally emitted. The copied license and pre-existing package manifest/readme are the only build-machine/project files outside the generated modules that enter the tarball. Packing disables lifecycle scripts. No path in the scoped build code was found that adds arbitrary home-directory or environment content.
