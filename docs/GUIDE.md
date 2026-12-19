# Guide

How to put wc44 on a page: the library on its own, the widgets, and how to style them. The same material, live, is the dev site's `/docs`, `/widget` and `/style` pages (`make serve`).

## Install

```bash
npm install @dnzn/wc44
```

| IMPORT | WHAT |
|:---|:---|
| `@dnzn/wc44` | `createWallet()`, `createWalletLink()`, `createLocalStore()` and the types |
| `@dnzn/wc44/qr` | `qrSvg(text)`, an SVG string, and `qr(text)`, the modules (`size`, `dark(x, y)`) to draw your own |
| `@dnzn/wc44/widgets` | Defines `<wc44-connect>`, `<wc44-account>` and `<wc44-log>` |
| `@dnzn/wc44/themes/dev.css`, `light.css` | The two themes |

The modules are plain ES modules. With no bundler, an import map names `@dnzn/wc44` and `@dnzn/wc44/widgets`; `widgets.js` loads `./qr.js` from beside itself.

**Vendored.** A dapp stored on chain copies the files it uses from the package's `lib/` into its own source and imports them by relative path, `./wc44/wc44.js`; they need no build step. The README's [Usage](../README.md#vendored-for-an-on-chain-dapp) has the commands.

**A project ID.** A phone wallet is reached over the WalletConnect relay, which needs a Reown project ID: create one at [dashboard.reown.com](https://dashboard.reown.com) and list your domains on its allowlist. The ID is public; the allowlist is what keeps other sites from using it, so leave `localhost` off. A wallet in the browser needs none.

**Browsers.** The relay needs Ed25519 and X25519 in WebCrypto: Safari 17, Chrome 137, Firefox 130 or later, and only on https or `localhost`. Below that, `capabilities()` gives `{ relay: false }`, `connect()` with no id is refused, and a wallet in the browser still works.

## The library

```js
import { createWallet, createLocalStore } from '@dnzn/wc44';
import { qrSvg } from '@dnzn/wc44/qr';

const wallet = createWallet({
  projectId: '<your Reown project ID>',
  chains: [1],                         // the first is the default; a phone wallet on any other is not followed
  metadata: { name: 'My dapp', url: location.origin },
  store: createLocalStore('my-dapp'),  // survives a reload; the default lasts as long as the page
});

await wallet.resume();                 // a session from before, or null

// A wallet in this browser:
const [first] = wallet.wallets();      // more may arrive: wallet.on('wallets', ...)
const { approval } = await wallet.connect(first.id);

// Or a wallet on a phone:
const { uri, approval } = await wallet.connect();
code.innerHTML = qrSvg(uri);           // to scan from a desktop
wallet.links(uri);                     // [{ name, href }] to tap on the phone itself

const session = await approval;        // { accounts, chains, chain, wallet, expiry }
const signature = await wallet.request({ method: 'personal_sign', params: [message, session.accounts[0]] });
await wallet.disconnect();
```

A store key holds one set of chains. Pages on one origin that ask for different chains each use their own key: a page that finds a session on none of its chains ends it with the wallet.

### Methods

| METHOD | WHAT |
|:---|:---|
| `wallets()` | The wallets in this browser, `{ id, name, icon }`. At most twenty |
| `connect(id?)` | With an `id`, asks that browser wallet. With none, starts a relay pairing and also returns its `uri`. `approval` settles either way |
| `resume()` | The stored session, checked again, or `null` |
| `session()` | The current session, or `null` |
| `request({ method, params, chain? })` | A JSON-RPC request to the wallet. `chain` names one of your `chains` |
| `switch(chain)` | Moves to another of your `chains`; the `chain` event says when it has |
| `disconnect()` | Ends the session, and withdraws a pairing still on offer. Made offline, the wallet is told when the relay is next reached, after a reload too |
| `capabilities()` | `{ relay }`: false where only a browser wallet can be used |
| `via()` | `'relay'`, a browser wallet's id, or `null` |
| `pairing()` | The link of a pairing still waiting for its wallet, or `null`. It survives a reload, so a page shows the same code again |
| `links(uri)` | `[{ name, href }]`, links that open the wallet apps on a phone |
| `wake()` | A link that brings the phone wallet to the front, or `null` |
| `asking()` | How many requests the phone wallet has yet to answer. Show `wake()` while it is not 0 |
| `close()` | Stops the wallet: the socket closes and nothing more is written to the store |
| `on(name, f)` | Listens; there is no way to stop |

`createWalletLink()` is the relay client alone, with the same options and no browser wallets.

### Events

| EVENT | VALUE |
|:---|:---|
| `session` | A session, new or resumed |
| `accounts` | The session's accounts changed |
| `chain` | The session's chain changed |
| `disconnect` | The session ended, by either side or at its expiry |
| `status` | The relay: `'online'` or `'offline'` |
| `wallets` | The list of browser wallets changed |
| `asking` | `asking()` changed |
| `result` | `{ id, method, result, error }`: an answer that arrived after a reload, or after its request had rejected |
| `error` | Something failed with nobody waiting on it |

A listener that throws does not stop the others; its error is rethrown as an unhandled rejection.

### Behaviour worth knowing

- **Chains.** A phone wallet's session stays on your `chains`: it starts on the first of them it approved, `switch()` only changes which one its requests name, and an update that drops that chain moves it to the next, with a `chain` event. A browser wallet's session shows the chain the wallet says it is on; off your `chains` it is asked back to the first, and until it is there `request()` is refused for every method but `wallet_switchEthereumChain` and `wallet_addEthereumChain`. A request naming a chain the browser wallet is not on is refused.
- **One way in at a time.** Connecting a browser wallet ends a relay session and withdraws a pairing on offer. Starting a pairing ends a phone wallet's session.
- **Timeouts.** A request the wallet has not answered in five minutes rejects, but the wallet may still act on it: a sent transaction can be broadcast later and its answer arrives as `result`, so retrying can send it twice. A pairing nobody took rejects its `approval` when it expires. A browser wallet has five minutes to answer a connect. The relay has `relayMs` (default 15 s) to open and to answer each call. A session ends at the expiry the wallet gave, at most a week on.
- **Refusals.** A wallet that approves no account on any of your `chains` is refused: `approval` rejects. Of two connects, only the newer one's approval counts.
- **What a wallet says is untrusted.** The library keeps a name only as text, a `url` only as an https link, and an icon only as `https:` or `data:image/` (a browser wallet's only as `data:image/`). Show the name as text, never as markup, and load an icon with `referrerpolicy="no-referrer"`, as the widgets do.

## The widgets

```html
<link rel="stylesheet" href="themes/dev.css">
<wc44-connect></wc44-connect>
<wc44-account></wc44-account>
<wc44-log></wc44-log>

<script type="module">
  import { createWallet, createLocalStore } from '@dnzn/wc44';
  import '@dnzn/wc44/widgets';

  const wallet = createWallet({ projectId, chains: [1], metadata, store: createLocalStore('my-dapp') });
  for (const e of document.querySelectorAll('wc44-connect,wc44-account,wc44-log')) e.wallet = wallet;
</script>
```

Each element takes the wallet through its `wallet` property, resumes a stored session itself, and shows nothing when it has nothing to show, so the three can sit together and the page never swaps them. Signing and sending stay your page's code: call `wallet.request()`.

| ELEMENT | WHAT | PARTS |
|:---|:---|:---|
| `<wc44-connect>` | The picker: the wallets in this browser, and a phone wallet by QR code or the copied pairing. Empty while a wallet is connected | `box` `label` `wallet` `wallet-name` `icon` `note` `pair` `code` `link` `copy` |
| `<wc44-account>` | The connected wallet: its name, the account (shortened, beside a button that copies all of it), chain and relay status, "Open the wallet to approve" while a request waits, and Disconnect. Empty while none is connected | `box` `row` `label` `icon` `name` `via` `copy-account` `account` `chain` `status` `wake` `disconnect` |
| `<wc44-log>` | A log of the wallet's events, newest first. Optional. `log.write(...parts)` adds a line of your own | `box` `log` |

**On a phone or a tablet**, `<wc44-connect>` adds links that open the wallet apps, and with no wallet in the browser it starts the pairing as soon as it is on screen, one for the wallet however many pickers show it, which opens a connection to the relay with no action by the visitor. The attribute `manual` keeps the button instead.

The event `wc44-error` bubbles from an element when connecting, copying or disconnecting fails; `event.detail` is the error.

## Styling

A theme is a stylesheet. Two ship, `themes/dev.css` and `themes/light.css`, and switching between them changes one link and no markup. A theme, or any rule on an element that holds the widgets, sets these properties, each of which has a default:

| PROPERTY | WHAT |
|:---|:---|
| `--wc44-font` | The font shorthand, size and family |
| `--wc44-fg`, `--wc44-bg` | Text and surface |
| `--wc44-muted`, `--wc44-border` | Secondary text and borders |
| `--wc44-accent`, `--wc44-on-accent` | The main buttons and the text on them |
| `--wc44-radius`, `--wc44-gap`, `--wc44-pad` | Corners, the space between pieces, the space inside them |
| `--wc44-code` | The surface behind the QR code. Keep it light, or cameras will not read the code |

Every piece an element draws carries a `part` (the table above), so `::part()` reaches any single one:

```css
.corner {
  --wc44-font: 15px/1.5 ui-rounded, system-ui, sans-serif;
  --wc44-fg: #f4f1ff;
  --wc44-bg: #1b1730;
  --wc44-accent: #b9f25c;
  --wc44-on-accent: #141222;
  --wc44-radius: 14px;
}
.corner ::part(box) { padding: 0; border: 0; background: none; }       /* the page's panel is the frame */
.corner ::part(status) { padding: 1px 8px; border-radius: 99px; }        /* the status as a pill */
.corner ::part(disconnect) { color: #ff9d9d; background: none; border: 0; }
```

### An account chip, with the widgets

The elements in a panel under a `<details>` chip; the chip is the page's own markup.

```html
<details class="corner">
  <summary>connect</summary>
  <div class="panel">
    <wc44-connect></wc44-connect>
    <wc44-account></wc44-account>
  </div>
</details>
```

```js
const corner = document.querySelector('.corner'), chip = corner.querySelector('summary');
const show = () => {
  const account = wallet.session()?.accounts[0];
  chip.textContent = account ? account.slice(0, 6) + '…' + account.slice(-4) : 'connect';
};
for (const name of ['session', 'accounts', 'disconnect']) wallet.on(name, show);
wallet.on('session', () => { corner.open = false; });
wallet.resume().then(show, show);
```

A network picker beside it calls `wallet.switch(chain)` and shows the chain from the `chain` event, never from its own click: a browser wallet is asked and may refuse.

### Without the widgets

Only `wc44.js` and `qr.js`; the page draws everything, and the care is the page's too.

```js
import { qrSvg } from '@dnzn/wc44/qr';

// The browser's wallets as buttons. A wallet's name goes in as text, never as HTML.
tiles.replaceChildren(...wallet.wallets().map(({ id, name, icon }) => {
  const tile = document.createElement('button');
  if (icon) tile.append(Object.assign(new Image(), { src: icon, alt: '', referrerPolicy: 'no-referrer' }));
  tile.append(name);
  tile.onclick = () => wallet.connect(id).then(c => c.approval).then(show, fail);
  return tile;
}));

// A phone wallet: the code for a desktop, the links for the phone itself.
phone.onclick = () => wallet.connect().then(({ uri, approval }) => {
  code.innerHTML = qrSvg(uri);   // the library's own SVG, made from the pairing alone
  links.replaceChildren(...wallet.links(uri).map(l => Object.assign(document.createElement('a'), { href: l.href, textContent: l.name })));
  return approval;
}).then(show, fail);

wallet.capabilities().then(c => { phone.disabled = !c.relay; });
for (const name of ['session', 'accounts', 'chain', 'disconnect', 'wallets']) wallet.on(name, show);
wallet.resume().then(show, show);
```

The dev site's `/style` page runs both examples in full, with their markup, stylesheets and scripts.

## Advanced: the ports

`createWallet()` and `createWalletLink()` take any port in place of the browser's own: `store` (anything with `get()` and `set()`, for storage that is not `localStorage`), `transport` (a socket that is not `WebSocket`), `clock`, `crypto`, `random` and `wallets`. The types are exported. In `0.x` a change to a port is a minor version, as any breaking change is.
