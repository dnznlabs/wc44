# Security

## Reporting a problem

Report a vulnerability privately, through GitHub's private vulnerability reporting on this repository: the Security tab, then "Report a vulnerability". Please do not open a public issue for one. A report is answered there.

## How the code was reviewed

The code that ships has been through a two-model agent review, not an audit by a security firm. Two language models, in two different harnesses, each read the files listed in `audits/SCOPE` independently and without seeing the other's work, and a third pass reconciled their reports and graded them against problems the project already knew of. The method is `audits/README.md`, and every run, with its reports and transcripts, is a directory under `audits/`. Each finding was either fixed, with a test that fails without the fix, or accepted for the reason given below.

The one cryptographic primitive written here is ChaCha20-Poly1305, in `src/core/cipher.ts`, because WebCrypto has none. It is tested against the official WalletConnect client's library and against OpenSSL. Key agreement, key derivation, signatures, hashing and randomness are WebCrypto's.

## Accepted

What the reviews found and the project accepts, with the reason. The number is the finding's in the run's `AUDIT.md`, and the issue holds the ruling.

| Finding | What | Why it is accepted |
|---|---|---|
| 2026-12-17 F15, 2026-12-17b F18 (#59, #67) | The session's key, the pairing's keys and the relay sign-in key are stored in `localStorage` in the clear, and the private keys are extractable. Any script on the page's origin can read them. | A session that survives a reload, which a phone needs while the wallet app is in front, has to store its key, and the envelope's cipher is the library's own, so the key cannot stay inside WebCrypto. A script on the origin can already ask the connected wallet for anything. |
| 2026-12-17 F22, 2026-12-17b F25 (#59, #67) | Poly1305 is computed in `BigInt`, whose time depends on the values. The tag comparison itself is constant-time. | Whoever could time the arithmetic closely enough is a script on the origin, which already has the key (above). The relay can time only whole messages. |
| 2026-12-17 F10, 2026-12-17b F16 (#59, #67) | The wallet-app links and the copy button carry the whole pairing link, its key included, to the wallet vendor's https host, to an app scheme any app may register, or to the clipboard. Whoever holds it within five minutes could answer the pairing first. | It is how a WalletConnect pairing reaches a wallet app, and the visitor chooses the link or the copy. |
| 2026-12-17 F19, 2026-12-17b F17 (#59, #67) | On a phone with no browser wallet, `<wc44-connect>` starts a pairing by itself when it is first on screen, which opens a connection to the relay. | Ruled in `docs/ROADMAP.md`, decision 10: on a phone the pairing link is the whole interface. The attribute `manual` turns it off. |
| 2026-12-17 F21, 2026-12-17b F12 (#59, #67) | The first EIP-6963 announcement for an `rdns` is listed, so a script can announce under a real wallet's name first; and only the first twenty wallets are listed, so a script that announces twenty first keeps a real one off the list. | Whatever can announce is already script on the page, which the spoof gives nothing it lacks. Extensions usually announce from a content script that runs before the page's own. |
| 2026-12-17b F11 (#67) | A browser wallet's chain is what the provider last said; a request is checked against it, and the provider could sign on another. | The provider is the signer, so nothing in the page can bind it. |
| 2026-12-17b F14 (#67) | With fifty-one requests to a phone wallet open at once, the oldest one's late answer is no longer delivered as `result`. | It takes fifty-one open requests at once. |
| 2026-12-17b F23, 2026-12-17c F13 (#67, #74) | Tabs on one origin share one stored record, each writing all of it: a pairing started in one tab is replaced by one started in another, and a tab still holding a session can write it back after another tab disconnected it. | One session per origin is the model, and the record is what lets a reload find it. A page that opens itself in more than one tab and cares holds one tab to the wallet. |
| 2026-12-17b F26 (#67) | The envelope's type byte is read loosely, and a type 1 envelope's sender key is skipped. | Neither is authenticated, and changing either only makes a valid message fail to open. |
| 2026-12-17b F27 (#67) | A wallet's X25519 key is checked only for its form, so a low-order point is refused only by WebCrypto. | WebCrypto's X25519 `deriveBits` throws on an all-zero shared secret, as its specification requires, and the review observed it doing so. |
| 2026-12-17c F4 (#59, #74) | `wake()` may lead to any https link the wallet named as its `universal` redirect, behind the page's own "Open the wallet to approve". | Ruled on #59: a wallet's https link is how many wallets are brought to the front, so it is kept, and only an app scheme is narrowed to a bare one. |
| 2026-12-17c F12 (#74) | A stored session is believed without being authenticated, so whoever writes the record plays the wallet across reloads. | Its writer is script on the origin, which can already read the keys (above) and call `request()`; no check the page could make would be out of that script's reach. |
| 2026-12-17c F24 (#74) | The relay sign-in key is kept, so the relay can link one visitor's sessions on the origin. | It is the relay's own sign-in, and a new key at each session would not hide the visitor's address from it. |
| 2026-12-17c F25 (#74) | The duplicate filter's mark is over the message's text, so a relay can re-encode an authentic message and deliver it under a new mark. | Each request is still acted on once by its id, and each answer once by its request's. |
| 2026-12-17c F28 (#74) | A browser wallet that keeps moving to chains the page did not give is asked back once for each, so a provider can raise prompt after prompt. | The provider controls its own chain, and is code the visitor installed. |
| 2026-12-17c F29 (#74) | Two requests made in one millisecond past the thousandth get one id, and the first's waiter never settles. | No page makes a thousand requests to a wallet in a millisecond. |
| 2026-12-17c F32 (#74) | `Session.accounts` is what the wallet says. Nothing proves it holds those accounts. | Whoever answers the pairing is the wallet. A page checks a signature or a transaction against the chain before it believes it. |
