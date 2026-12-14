// The library's surface for a page: the core with a browser's adapters filled in. Any port may be
// handed in instead.
import { createSystemClock } from './adapters/clock/system.ts';
import { createWebCrypto, createWebRandom } from './adapters/crypto/webcrypto.ts';
import { createWebSocketTransport } from './adapters/socket/websocket.ts';
import { createMemoryStore } from './adapters/store/memory.ts';
import { createBrowserWallets } from './adapters/wallets/eip6963.ts';
import { composeWalletLink, type LinkOptions, type LinkPorts, type WalletLink } from './core/link.ts';
import { composeWallet, type Wallet, type WalletPorts } from './core/wallet.ts';

const ports = (o: Partial<LinkPorts>): LinkPorts => ({ store: o.store || createMemoryStore(), transport: o.transport || createWebSocketTransport(), clock: o.clock || createSystemClock(), crypto: o.crypto || createWebCrypto(), random: o.random || createWebRandom() });

/** The relay client by itself, for a page that never wants a wallet in the browser. */
export function createWalletLink(o: LinkOptions & Partial<LinkPorts>): WalletLink {
  return composeWalletLink(o, ports(o));
}

/** The one object a page talks to: wallets in the browser, and every other wallet by the relay. */
export function createWallet(o: LinkOptions & Partial<WalletPorts>): Wallet {
  return composeWallet(o, { ...ports(o), wallets: o.wallets || createBrowserWallets() });
}

export { createLocalStore } from './adapters/store/local.ts';
export type { Ask, Asked, Capabilities, Late, LinkEvents, LinkOptions, LinkPorts, Metadata, Session, WalletError, WalletLink } from './core/link.ts';
export type { BrowserWallet, Bytes, Clock, Cryptography, Keypair, Provider, Random, Socket, Store, Transport, WalletSource } from './core/ports.ts';
export type { Wallet, WalletEvents, WalletInfo, WalletPorts } from './core/wallet.ts';
