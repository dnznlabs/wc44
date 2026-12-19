# Changelog

`@dnzn/wc44` on npm. In `0.x` a breaking change is a minor version; `test/fixtures/api.txt` is the interface each entry is held to.

## 0.1.3 — 2026-12-19

The follow-ups to 0.1.2's review (#143, #147), reviewed by the self-audit of record, [`audits/2026-12-19b`](audits/2026-12-19b/); accepted findings are in [`SECURITY.md`](SECURITY.md). The four built files together are 13.9 KB gzipped. No change to the interface.

- A connect to a browser wallet whose provider was replaced, refused or still waiting, no longer stops the live session hearing the old provider; the new one takes over at the approval (#147).
- A delete owed while owed deletes are being sent goes in that round, not at the next opening (#147).
- A browser wallet's `switch()` keeps a move the wallet reports while it is asked where it is, rather than the older answer (#147).
- A relay message that changes nothing, such as an account on a chain the session is not on, no longer makes an older update or move that the wallet sent first be skipped (#147, #143).
- Two tabs on one record asking in the same millisecond share a request id about one time in 500 rather than always, so one answer settling both is now rare; a relay call whose socket dropped just before it is refused in words rather than with a `TypeError` (#143).
- A stored session the page no longer shows because its chains changed is ended with the wallet at the next opening, rather than left listed there until its expiry (#143).

## 0.1.2 — 2026-12-19

Fixes from the review of 0.1.0, reviewed again by the self-audit of record, [`audits/2026-12-19`](audits/2026-12-19/); accepted findings are in [`SECURITY.md`](SECURITY.md). The four built files together are 13.8 KB gzipped. No change to the interface.

- A `disconnect()` made while the relay is unreachable reaches the wallet once it is back, after a reload too, until the session would have ended anyway (#113); so does the delete for a settle the page refuses (#142).
- A wallet's delete is applied whatever its id; one older than the fifty kept ids was answered and dropped (#117).
- A proposal the relay refuses no longer leaves the socket open; pickers for one wallet start one pairing between them and all show it; `wc44-error` reaches the page before any log, whatever the rejection; a browser wallet's provider replaced under the same id is used from the next connect or resume (#118).

## 0.1.1 — 2026-12-18

The same code as 0.1.0; `lib/` is unchanged.

- The README is shorter, and the library, widgets and styling are documented in [`docs/GUIDE.md`](docs/GUIDE.md).
- The licence names Ðenizen.
- The first version staged by the publish workflow, by trusted publishing with provenance.

## 0.1.0 — 2026-12-18

The first version.

- `createWallet()`: one interface over the wallets in the browser (EIP-6963) and a phone wallet over the WalletConnect v2 relay, by QR code from a desktop or a link on the phone itself. `createWalletLink()` is the relay client alone. Sessions survive a reload through `createLocalStore()`.
- `@dnzn/wc44/qr`: the QR code for a pairing link, as SVG.
- `@dnzn/wc44/widgets`: the custom elements `<wc44-connect>`, `<wc44-account>` and `<wc44-log>`, themed through `--wc44-*` properties and `::part()`, with the themes `dev.css` and `light.css`.
- No runtime dependencies. The four built files together are 13.5 KB gzipped, one contract's code.
- The relay path needs Ed25519 and X25519 in WebCrypto: Safari 17, Chrome 137, Firefox 130, on https or `localhost`.
- Reviewed by the self-audit of record, [`audits/2026-12-18e`](audits/2026-12-18e/); accepted findings are in [`SECURITY.md`](SECURITY.md).
- Published by hand, without provenance; later versions are staged from a tag with provenance.
