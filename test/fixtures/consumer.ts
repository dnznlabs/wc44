// What a consumer of the package writes, typechecked against the installed tarball with no Node
// types and no DOM: both entry points, the options, and a port filled in by hand.
import { createLocalStore, createWallet, createWalletLink, type Session, type Store, type Wallet, type WalletLink } from '@dnzn/wc44';
import { type Code, qr, qrSvg } from '@dnzn/wc44/qr';

let kept: string | null = null;
const store: Store = { get: () => kept, set: v => { kept = v; } };
const options = { projectId: 'x', chains: [1], metadata: { name: 'consumer' } };

export const wallet: Wallet = createWallet({ ...options, store });
export const link: WalletLink = createWalletLink({ ...options, store: createLocalStore('k') });
export const accounts = (s: Session): string[] => s.accounts;
export const code: Code = qr('wc:x');
export const svg: string = qrSvg('wc:x');
