# Independent security review

Severity scale: **Critical** permits direct, broadly exploitable theft or key compromise; **High** permits signing or security-boundary compromise under realistic conditions; **Medium** permits material integrity, confidentiality, privacy, or persistent availability impact with a hostile wallet, relay, provider, or malformed persisted state; **Low** is limited-impact abuse, transient availability loss, or defence-in-depth weakness.

No network access or external material was used. The scoped sources and local runtime were sufficient for the review.

## Findings

### Medium — A dropped response is recorded as complete and can never be retransmitted

**Location:** `src/core/link.ts:326` (also `src/core/link.ts:328`, `src/core/link.ts:347`)

Every inbound session request is placed in `done` before its JSON-RPC response is published. If the relay drops the socket after delivering `wc_sessionSettle` but before accepting the response, the dapp has already marked the session settled, cleared the pairing, resolved `approval`, and recorded the request ID. A replay is then discarded by either the `s.settled` or `done.includes` check without another response. The dapp believes it is connected while the wallet can remain waiting for the settle response; updates, extensions, events, and pings have the same lost-acknowledgement failure.

**One-line reproduction:** Deliver a valid `wc_sessionSettle`, close the socket while the client's `irn_publish` for its response is pending, then redeliver the same settle request; the replay returns at `link.ts:326` and no response is sent.

The request needs separate “applied” and “acknowledged” state, or duplicate requests must resend the cached response.

### Medium — Session events ignore their `chainId` and can replace the current chain's account with one from another chain

**Location:** `src/core/link.ts:361` (also `src/core/link.ts:366`)

`wc_sessionEvent` reads only `event.name` and `event.data`; it never validates `params.chainId`. A bare address is accepted for any event, and a CAIP-10 address is accepted for any chain present in the wallet's namespaces, including a chain the page did not request. The accepted addresses are stored in the chainless `s.accounts` override, which `accountsOf()` returns for the current chain. The page can therefore show account B on chain 1 and send its next request on chain 1 even though the event asserted B for chain 137.

**One-line reproduction:** In a session whose current chain is 1, send `wc_sessionEvent` with `params.chainId="eip155:137"` and `event={"name":"accountsChanged","data":["0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"]}`; `session().accounts[0]` becomes the supplied address while `session().chain` remains 1.

Validate the event's `chainId` against the configured, approved, current chain and retain account-to-chain association instead of storing a chainless override.

### Medium — An injected wallet's failed switch is reported as success when it reports any valid chain

**Location:** `src/core/wallet.ts:95`

After `wallet_switchEthereumChain` resolves, `switch(chain)` asks `eth_chainId` and passes the answer to `on()`, but never compares it with the requested chain. A provider can report another configured chain and the promise still resolves. A caller that relies on successful resolution can then issue an unqualified request, which is sent on that other chain because it is still in the dapp's allowlist.

**One-line reproduction:** Configure chains `[1,137]`, call `switch(1)` while on 137, have the provider resolve the switch and return `0x89` from `eth_chainId`; `switch(1)` resolves and the next request is allowed on 137.

Reject unless the post-switch `eth_chainId` equals the requested chain.

### Medium — Wallet metadata icons create a direct tracking channel around the relay

**Location:** `src/core/link.ts:129` (sink at `src/widgets/index.ts:154`)

Relay-wallet metadata accepts every HTTPS icon URL. The account widget immediately assigns the first one to an `img.src`. `referrerPolicy="no-referrer"` hides the dapp URL, but the wallet-controlled server still receives the visitor's IP address, timing, user agent, and a per-session token embedded in the URL. A wallet otherwise reached only through the relay can therefore correlate or deanonymize the browser directly.

**One-line reproduction:** Settle with `controller.metadata.icons=["https://attacker.example/icon/unique-session-token"]`; rendering `<wc44-account>` makes the browser request that URL.

Proxy, omit, or require explicit consent for remote wallet images; carried `data:image/` icons do not create this network channel.

### Medium — A hostile wallet controls a trusted “Open the wallet” navigation target

**Location:** `src/core/link.ts:427` (validation at `src/core/link.ts:132`, sink at `src/widgets/index.ts:160`)

The wallet may set `redirect.universal` to any HTTPS origin or `redirect.native` to any non-denied bare custom scheme. While a request is awaiting approval, the account widget presents that value under the trusted text “Open the wallet to approve.” This turns authenticated but hostile wallet metadata into a phishing/navigation primitive in the dapp's UI; there is no binding to the wallet's metadata URL, selected deep-link provider, or an application allowlist.

**One-line reproduction:** Settle with `redirect.universal="https://attacker.example/approve"`, let the page issue a request, and click the widget's “Open the wallet to approve” link.

The dapp should supply or approve redirect targets for known wallets; peer metadata should not by itself authorize navigation.

### Medium — HTTPS wallet links disclose the pairing key to the link intermediary

**Location:** `src/core/link.ts:426` (key construction at `src/core/link.ts:188`, sink at `src/widgets/index.ts:124`)

The `wc:` URI contains `symKey`, and the MetaMask and Rainbow choices embed the complete URI in an HTTPS query parameter. Their web hosts, browser history/synchronization, and any same-origin logging at those hosts receive the pairing key. Possession of that key permits decryption of the proposal and publication on the pairing topic; the first accepted responder key can then establish a session as the wallet. Encoding the URI prevents delimiter injection but provides no secrecy.

**One-line reproduction:** Start a pairing on a phone and follow the MetaMask link; the resulting request URL is `https://metamask.app.link/wc?uri=<encoded wc URI containing symKey>`.

This is a protocol/deep-link trust delegation that should be explicit to the caller and visitor; custom-scheme or verified app-link handling avoids handing the secret to an ordinary web endpoint.

### Medium — Browser-provider requests can remain pending forever

**Location:** `src/core/wallet.ts:90`

Connection, chain queries, and switches have deadlines, but ordinary injected-provider requests return the provider's promise without a deadline or late-result mechanism. A provider that never settles leaves the dapp's request permanently pending. The comment correctly notes that timing out a transaction cannot prove it was not sent, but leaving the only promise unresolved gives the caller no bounded completion or explicit indeterminate state.

**One-line reproduction:** Have `provider.request({method:"eth_sendTransaction",...})` return `new Promise(() => {})`; the `Wallet.request()` promise never settles, including after `disconnect()`.

A bounded transition to an “outcome unknown” result, with late-answer reporting comparable to the relay path, preserves transaction safety without an immortal promise.

### Low — The default store discards pairings, sessions, and unanswered requests on reload

**Location:** `src/index.ts:11`

Both public constructors default to `createMemoryStore()`. The normal no-port API therefore loses exactly the state that the phone flow needs to survive a reload: the pairing key and X25519 private key, session key, and pending request IDs. `createLocalStore()` exists but persistence is opt-in, so the default contradicts the reload-resume behavior exposed by `resume()` and the widgets.

**One-line reproduction:** Call `createWallet(options)`, start a relay pairing, reload the page, construct the wallet with the same options, and call `resume()`; it returns `null` and the wallet's response cannot be decrypted.

### Low — Corrupt records that pass the storage validator can permanently disable relay use or silently lose request IDs

**Location:** `src/core/link.ts:149`

The validator accepts any strings for the persisted Ed25519 public/private key and accepts arrays as `reqs` and `session.last`. An invalid signing key remains truthy, so `online()` never replaces it and every JWT signature attempt fails. With `reqs: []`, numeric request IDs are assigned as non-index array properties and disappear from `JSON.stringify`, so answers after a reload cannot be matched. These are shapes produced by neither the current writer nor a usable older record, yet they are trusted instead of discarded.

**One-line reproduction:** Initialize the store with `{"rk":{"pub":"x","priv":"x"},"pending":null,"session":null,"reqs":{}}` and call `connect()`; signing fails on every attempt until the record is manually cleared.

Require canonical encodings and plain records, validate request-ID keys and bounds, and discard the entire record when cryptographic imports fail.

### Low — EIP-6963 discovery can be preempted and exhausted by one provider

**Location:** `src/adapters/wallets/eip6963.ts:17`

Discovery ignores EIP-6963's per-announcement UUID, keys entries by the self-asserted `rdns`, keeps the first claimant, and stops after twenty. A hostile extension can claim another wallet's `rdns` before it announces, or emit twenty distinct records synchronously in response to discovery and prevent every later wallet from appearing. The picker then gives the attacker the trusted wallet-selection surface.

**One-line reproduction:** Before the legitimate provider responds, dispatch twenty `eip6963:announceProvider` events with distinct `info.rdns` values and attacker providers; later announcements are dropped at `found.size < 20`.

Use the required UUID for instance identity, surface duplicate/spoofable metadata appropriately, and apply limits per source without making arrival order an exclusion mechanism.

### Low — The connect widget initiates third-party relay activity without a visitor gesture

**Location:** `src/widgets/index.ts:108`

On a coarse-pointer device with no injected wallet, merely bringing `<wc44-connect>` on screen calls `resume()`, probes cryptography, creates and persists keys, opens a WebSocket to the configured relay, and publishes the dapp's metadata and a proposal. The visitor has not selected a wallet or pressed Connect. This leaks visit timing and network metadata to the relay and consumes relay/project quota; the live pairing remains for five minutes.

**One-line reproduction:** Load a page containing a visible `<wc44-connect>` on a phone without its `manual` attribute and without an injected wallet; observe a relay connection and `wc_sessionPropose` before any tap.

Default to gesture-driven pairing; retain the current behavior only behind an explicit opt-in.

## Required surface observations

### Cipher and envelope

`src/core/cipher.ts` follows the RFC 8439 no-associated-data construction: ChaCha20 counter 0 supplies the Poly1305 key, payload encryption starts at counter 1, `r` is clamped, ciphertext padding and the two 64-bit length slots are authenticated, and the tag comparison always visits all sixteen bytes. The implementation's 32-bit ciphertext-length encoding is paired with a `0xffffffff` byte limit; at that limit the payload uses 67,108,864 blocks, far below counter wrap. A zero-length plaintext produces only a sixteen-byte tag. Exact 64-byte boundaries use one block per boundary without an extra keystream block. Local checks covered zero, 1, 63, 64, 65, 127, and 128 bytes and matched the platform ChaCha20-Poly1305 result for the RFC plaintext/key/nonce with no AAD.

Nonce safety is an explicit caller obligation. The sole production caller is `publish()` at `src/core/link.ts:255`, which requests twelve random bytes for every envelope. The browser adapter uses `crypto.getRandomValues`; there is no nonce ledger or deterministic counter, so safety rests on CSPRNG uniqueness under each pairing/session key.

`src/core/envelope.ts:12` treats byte 1 as type 1 with a 32-byte public-key field and treats every other byte as type 0. Unknown type bytes are therefore accepted if the remaining type-0 layout authenticates. Short inputs fail through the tag/key/nonce length checks, invalid base64 fails before decryption, and JSON is decoded and parsed only after tag verification. A type-1 public-key field is skipped and neither validated nor used; the nonce and header are not AAD, although changing the nonce causes tag verification to fail. Accepting unknown types has no present content-forgery consequence because the ciphertext still needs a valid tag, but strict type and minimum-layout checks would remove parser ambiguity.

### Keys and persistence

`connect()` creates a 32-byte pairing key and an ephemeral X25519 pair. The pairing key, X25519 private/public values, topic, expiry, and proposal ID are persisted in `pending`; the complete pairing key is also placed in the `wc:` URI. A responder key must be exactly 32 lowercase-hex bytes before WebCrypto imports it. X25519 low-order/all-zero output is rejected by the platform operation, and the shared secret is expanded with HKDF-SHA-256 with empty salt and info. The derived session key and its SHA-256 topic replace the pending agreement material after settle and remain stored until deletion or expiry, capped at one week. The Ed25519 relay identity is extractable PKCS#8 in the same record and intentionally survives sessions; it signs one-day relay JWTs.

### Wallet fields, chains, and responses

Settle/update accounts pass CAIP-10 parsing and EVM-address validation; rendered account overrides pass the address regex. Expiry must be a safe integer later than now and is capped at one week. Metadata names/descriptions remain text, URLs are restricted to HTTPS-shaped strings, icons to HTTPS or `data:image/`, and redirects to HTTPS or a bare custom scheme; the navigation and tracking consequences are findings above. Session updates retain a configured current chain or select the first configured approved chain. Relay requests require the requested chain to be both configured and present in the session, and the wire request explicitly names it. Injected requests are blocked while the provider reports an unconfigured chain, except for switch/add-chain methods; the failed-switch success case is reported above.

Wallet `result` values are intentionally opaque and reach the caller or a late-result event. Error messages are reduced to a string fallback and codes to safe integers. Relay responses must match a stored request ID on the current session topic; unsolicited and duplicate answers are ignored. Up to fifty unanswered IDs survive reload, although the malformed-array record case above defeats persistence.

### State machine and relay

Proposal answers must match the proposal ID on the pairing topic. Settle must arrive on the derived session topic while the pairing is live; only the first settle is applied. At most eight pre-settle session messages are queued. Applied inbound IDs are persisted, newest fifty, with older IDs rejected; update/account/chain ordering also tracks the last ID per kind. Wrong-topic traffic has no key and is ignored, previous sessions have different keys/topics, delete drops requests and waiters, and local disconnect attempts delete before dropping local state. The lost-response replay defect is the material state-machine finding.

Live relay frames are string-only and capped at 300,000 characters; encrypted messages are capped at 262,144. Authenticated and failed-message caches are bounded at 500 and 50, the early queue at eight, and stored inbound IDs and outbound request IDs at fifty. RPC calls time out and close the socket; established sessions reconnect with bounded exponential delay. A relay can still consume CPU by continuously sending bounded malformed frames and can always withhold traffic, but the reviewed collections do not grow without a bound from relay input.

### Widgets and QR

Wallet/provider names, accounts, chain values, errors, and results are inserted with `textContent`; the only `innerHTML` inputs are the constant copy icon and `qrSvg()`. Link and image attributes pass through the validators described above. The account copy button copies the full validated address; the pairing copy button copies the complete secret-bearing `wc:` URI. The QR SVG interpolates only integers and a path generated from the bit matrix, never the input text. Input is UTF-8 encoded and rejected above version 13, bounding its matrix, Reed-Solomon work, and SVG size. The production pairing URI is also fixed from generated 32-byte keys/topics and a numeric expiry.

### Build

`tools/build.ts` removes and recreates `npm/lib`, bundles `wc44.js` and `qr.js`, builds `widgets.js` with `qr.js` external, emits declaration files, and builds the two theme stylesheets. It also copies the repository `LICENSE` and permits the pre-existing `npm/package.json` and `npm/README.md` into the package. The top-level `npm/` allowlist rejects every other entry, `.npmrc` included; generated declarations are checked to contain only `.d.ts` files; scripts are disabled for `npm pack`; child processes use argument arrays rather than a shell; and neither esbuild source maps nor legal comments are emitted. Within the scoped build logic, no environment value, hostname, path, source map, or arbitrary build-directory file is copied into the package. The remaining package metadata and README are deliberate source inputs outside this leg's scope, not machine discovery performed by the build.
