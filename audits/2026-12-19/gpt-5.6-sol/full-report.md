# Independent security review

## Severity scale

- **Critical:** direct, broadly exploitable loss of wallet authority or secret material without meaningful user interaction.
- **High:** a realistic path to signing through the wrong party, session compromise, or comparable integrity loss.
- **Medium:** attacker-triggered denial of service, credential exposure requiring a further condition, or transaction-integrity risk.
- **Low:** bounded privacy, stale-state, or lifecycle weakness with limited direct impact.

## Findings

### High — A provider can pre-empt another wallet's identity

**Location:** `src/adapters/wallets/eip6963.ts:17`

The discovery adapter uses the self-asserted, predictable `rdns` field as both the wallet ID and the `Map` key, then keeps the first announcement for that value. It ignores EIP-6963's per-provider `uuid`. A hostile provider can announce another wallet's `rdns` first, choose that wallet's familiar name and icon, suppress the genuine provider's later announcement, and receive every account or signing request after the visitor selects the impersonated entry. The provider fields are correctly treated as hostile for rendering, but they are still used as an exclusive identity claim.

**One-line reproduction:** Dispatch an `eip6963:announceProvider` event with `info.rdns` equal to a target wallet's value and an attacker provider before the genuine announcement; the genuine provider is dropped by `found.has(d.info.rdns)` and the picker invokes the attacker.

### Medium — The default store loses in-flight transaction identity on reload

**Location:** `src/index.ts:11`

The public constructors default to `createMemoryStore()`, although the relay protocol relies on the pairing, session, and unanswered request IDs surviving a reload. A phone browser can reload while its wallet app is foregrounded; the page then loses the request ID and session key, so a later transaction answer cannot be matched. An application that sees no answer may submit the transaction again. The exported local store makes persistence possible, but the default contradicts the reload guarantees on the public relay API and fails without an explicit opt-in.

**One-line reproduction:** Create a wallet without a `store`, send `eth_sendTransaction`, reload before the wallet answers, and return; the new client has no session or stored request ID and cannot associate the answer.

### Medium — Relay notification floods are acknowledged without validation or backpressure

**Location:** `src/core/link.ts:286`

Every frame whose `method` is `irn_subscription` is acknowledged synchronously before `params`, topic, message, or authentication is checked. There is no inbound rate limit and the socket port exposes no `bufferedAmount` or other backpressure signal. A relay that continues sending while not reading client traffic can make the browser queue an unbounded number of acknowledgement frames. Valid replayed wallet requests also cause fresh `irn_publish` RPCs at `src/core/link.ts:356`; those calls remain in `calls` until the relay timeout, so a replay flood grows both outbound buffering and waiter state. The bounded `seen`, `bad`, `done`, and `early` collections do not bound either path.

**One-line reproduction:** Have the relay stream distinct `{"method":"irn_subscription","id":N,"params":{"data":{"topic":"x","message":"x"}}}` frames while withholding reads; each frame queues a result frame at line 288 before its invalid topic/message is discarded.

### Medium — Large account events can make the supplied log retain hundreds of megabytes

**Location:** `src/widgets/index.ts:182`

An authenticated wallet may send an `accountsChanged` array containing as many syntactically valid addresses as fit in the 2 MiB relay frame. `src/core/link.ts:405-409` accepts the whole array and emits it. `Wc44Log` joins that array into a large string and retains the newest 200 strings. Increasing request IDs let the wallet repeat this, so the frame limit becomes roughly a 200-times retention multiplier and can exhaust the page. The same missing cardinality and string-length limits affect settlement namespaces and metadata, though the log makes repeated account events the clearest persistent amplification.

**One-line reproduction:** After settlement, send 200 `wc_sessionEvent` requests with increasing IDs and near-frame-limit arrays of valid `0x` addresses; a mounted `<wc44-log>` retains every joined array in `#lines`.

### Medium — Wallet-controlled HTTPS icons trigger browser requests

**Location:** `src/core/link.ts:131`

`safeIcon` treats every syntactically plausible HTTPS host as safe, and the account widget assigns the first such value to an image `src` at `src/widgets/index.ts:161`. Pairing with an untrusted wallet therefore lets that wallet make the dapp browser issue a GET to an arbitrary HTTPS origin, including a unique tracking URL or a same-origin/internal endpoint. `referrerPolicy: 'no-referrer'` hides the page URL but does not hide the visitor's network address or prevent credentials applicable to the image origin from accompanying the request.

**One-line reproduction:** Settle with `controller.metadata.icons` equal to `["https://attacker.example/pixel?visitor=123"]`; rendering `<wc44-account>` immediately requests that URL.

### Medium — The wallet chooses the trusted-looking approval destination

**Location:** `src/core/link.ts:514`

The peer supplies `redirect.native` and `redirect.universal`; filtering limits their syntax but does not establish that either destination belongs to the connected wallet. While a request is pending, the widget labels the resulting link “Open the wallet to approve” at `src/widgets/index.ts:167`. A wallet that scanned the pairing code can use a hostile HTTPS URL as its universal redirect and turn the dapp's component into a phishing link at precisely the moment the visitor expects an approval screen. The wallet-supplied `url` is similarly exposed under the wallet's supplied name at `src/widgets/index.ts:162`.

**One-line reproduction:** Settle with `redirect.universal: "https://phish.example/approve"`, leave one request unanswered, and click the widget's “Open the wallet to approve” link.

### Medium — HTTPS wallet links disclose the pairing bearer key to a web service

**Location:** `src/core/link.ts:513`

The `wc:` URI contains `symKey` at `src/core/link.ts:203`. The MetaMask and Rainbow choices wrap that entire URI in a query parameter on an HTTPS app-link domain. If the OS does not hand the universal link directly to an installed app, the browser requests that URL and the link service, its same-origin logs and analytics, and browser history receive the pairing key. During the five-minute pairing window that key authenticates and decrypts the proposal and lets its holder answer as the wallet. Encoding the URI protects URL structure but not secrecy from the destination.

**One-line reproduction:** On a device without the named wallet app installed, click the MetaMask link for a live pairing and inspect the request to `metamask.app.link`; its `uri` query parameter decodes to the full `wc:` URI including `symKey`.

### Medium — One local-storage record has no cross-tab ownership

**Location:** `src/adapters/store/local.ts:4`

The local adapter uses one fixed origin-wide key and the client rewrites the complete record at `src/core/link.ts:191`. Two tabs or two wallet instances using the default local-store key do not merge requests, detect a newer writer, or receive storage changes. Either can overwrite the other's session and unanswered request IDs. A reload then believes whichever complete snapshot was written last; an earlier transaction answer can be lost and subsequently retried. This is distinct from malicious same-origin modification: ordinary concurrent tabs produce it.

**One-line reproduction:** Open two tabs using `createLocalStore()` under the same origin, issue a relay request in each, let the second tab save last, then reload the first; its request ID is absent from the restored record and its eventual answer is ignored.

### Low — A visible picker contacts the relay before visitor action

**Location:** `src/widgets/index.ts:112`

On a coarse-pointer device with no announced browser wallet, a visible `<wc44-connect>` without `manual` automatically resumes, probes cryptographic capability, opens the third-party relay, subscribes, and publishes a pairing proposal. This exposes the visitor's network address, timing, project ID, and WalletConnect user-agent string and consumes relay resources before the visitor asks to connect. Merely adding the supplied element can therefore create a privacy-relevant external interaction.

**One-line reproduction:** Render a visible `<wc44-connect>` with a wallet on a phone-like browser, no injected wallet, and no `manual` attribute; observe a relay WebSocket and pairing publication without a click.

### Low — Removed widgets remain retained and can keep resuming wallets

**Location:** `src/widgets/index.ts:25`

Assigning a wallet adds the element's bound `paint` function to the hub, but DOM disconnection does not remove it. `Wc44Connect.disconnectedCallback()` at line 100 only disconnects its intersection observer; the other elements have no disconnection cleanup. The document-level visibility listener closes over the hub and wallet for the life of the page. Removed elements are therefore retained, and because `subs.size` remains nonzero, every later foreground transition can call `resume()` and reopen relay activity for UI that no longer exists.

**One-line reproduction:** Append a wallet-backed `<wc44-connect>`, remove it without setting `wallet = null`, then hide and show the page; the removed element remains in `hub.subs` and the wallet is resumed.

### Low — An empty relay account event leaves a stale connected account

**Location:** `src/core/link.ts:405`

The injected-provider path treats an empty `accountsChanged` list as withdrawal and disconnects, but the relay path only updates when at least one valid address remains. It acknowledges an authenticated empty list and keeps exposing the prior account and connected session. A wallet that revoked every account can therefore leave the page displaying and copying an account it no longer controls for the session, with subsequent requests failing later rather than the session state changing immediately.

**One-line reproduction:** Send `wc_sessionEvent` with `event.name: "accountsChanged"`, `event.data: []`, and `chainId` equal to the current chain; the reply is `true` but `session().accounts` is unchanged.

## Reviewed cryptographic and protocol behavior

- `src/core/cipher.ts:5-55` matches RFC 8439 for the tested empty, partial, exact-block, and multi-block cases. A zero-length plaintext still authenticates the 16-byte length block; an exact 16- or 64-byte boundary adds no extra ciphertext padding block; counter 0 supplies the Poly1305 key and encryption starts at 1. The implementation caps plaintext below 2^32 bytes, so its 32-bit encoded ciphertext length is complete and its block counter remains far from wrapping. Tag comparison visits all 16 bytes. It assumes each 12-byte nonce is fresh for its key; all in-scope production callers use `random(12)` for every publication.
- `src/core/envelope.ts:12-15` examines only the public type byte before authentication. Type 0 is split into one byte, a 12-byte nonce, and sealed bytes; short inputs fail in the cipher, malformed base64 fails in `atob`, and JSON is parsed only after the tag verifies. Every nonzero type, including type 1, is rejected rather than parsed.
- The pairing symmetric key and X25519 private key are created at `src/core/link.ts:480` and retained only while pairing; the derived session key is stored at lines 338-343 and the agreement private key disappears when `pending` is cleared. The long-lived Ed25519 relay key is stored at lines 240-242. A peer agreement key must be exactly 32 lowercase hex bytes; WebCrypto imports it as X25519 and rejects low-order inputs that produce an all-zero secret before HKDF-SHA256 derives the session key.
- Relay session chains come only from valid CAIP-10 accounts on configured chains. Settlement chooses the page's first approved chain, updates can move only among configured approved chains, events can move only to configured approved chains, and explicit requests recheck the selected chain. An injected provider can lie about where it signs—no wrapper can prevent that—but the client blocks ordinary requests whenever the provider reports an unconfigured chain and rejects a request whose explicit chain differs from the reported one.
- Responses are accepted only on the current session topic and only for an ID present in `reqs`; after reload such a response becomes a `result` event. Wallet requests are topic-bound, settlement is first-only, early non-settlement requests are bounded, acted-on IDs are persisted, and earlier-session topics lose their keys. The flood weakness above concerns resource bounds, not cross-topic authentication.
- The pairing copy control writes the complete bearer `wc:` URI to the system clipboard; the account copy control writes only the validated address. The QR renderer turns input bytes into numeric path commands, never interpolates the input into markup, and refuses text beyond QR version 13, so the `innerHTML` use at `src/widgets/index.ts:128` does not provide markup injection or attacker-selected SVG size.
- `tools/build.ts:18-69` permits the package directory to contain only `lib`, `LICENSE`, `package.json`, and `README.md`; it recreates `lib` as three JavaScript modules, two theme stylesheets, and declaration files, then packs those plus the three package metadata/document files. It emits no source maps or legal-comment side files, rejects other generated extensions, disables package scripts, and contains no path that embeds an absolute build-machine path or environment value in the package.
