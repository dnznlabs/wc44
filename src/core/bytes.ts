import type { Bytes } from './ports.ts';

export type { Bytes };

export const te = new TextEncoder(), td = new TextDecoder();
export const hex = (b: Bytes): string => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
export const unhex = (s: string): Bytes => Uint8Array.from(s.match(/../g) || [], x => parseInt(x, 16));
export const b64 = (b: Bytes): string => { let s = ''; for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]!); return btoa(s); };
export const unb64 = (s: string): Bytes => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const b64url = (b: Bytes): string => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
export const cat = (...a: Bytes[]): Bytes => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let p = 0; for (const x of a) { o.set(x, p); p += x.length; } return o; };

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function base58(b: Bytes): string {
  let n = 0n, s = ''; for (const x of b) n = (n << 8n) | BigInt(x);
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const x of b) { if (x) break; s = '1' + s; }
  return s;
}
