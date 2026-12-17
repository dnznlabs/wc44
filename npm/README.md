# @dnzn/wc44

A WalletConnect v2 dapp client and browser-wallet front for EVM chains, with no runtime dependencies. `lib/wc44.js` and `lib/qr.js` are the two minified modules a page loads, and `lib/widgets.js` adds three custom elements for a page that wants an interface ready-made; together they fit in one contract's code.

```js
import { createWallet, createLocalStore } from '@dnzn/wc44';
import { qr } from '@dnzn/wc44/qr';
import '@dnzn/wc44/widgets'; // defines <wc44-connect>, <wc44-account> and <wc44-log>
import '@dnzn/wc44/themes/dev.css'; // or light.css, or your own: a theme is a stylesheet
```

Source, tests and the dev wallet: <https://github.com/dnznlabs/wc44>.
