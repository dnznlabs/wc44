// Everything the library reaches outside itself for.
/* Here and not with the helpers in bytes.ts, so that a consumer's compiler reading these
   declarations never meets that module's globals. */
export type Bytes = Uint8Array<ArrayBuffer>;

/** One string that outlives a reload: the pairing in flight, the session, the requests still open. */
export interface Store {
  get(): string | null;
  set(value: string): void;
}

/** One connection to the relay. The shape is the part of a browser's WebSocket the client uses. */
export interface Socket {
  readonly readyState: number;
  send(text: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onerror: (() => void) | null;
  onclose: ((e?: { reason?: string }) => void) | null;
}

export type Transport = (url: string) => Socket;

/** Time: `now` is milliseconds since the epoch, and `after` runs `f` once, `ms` later. */
export interface Clock {
  now(): number;
  after(ms: number, f: () => void): void;
}

/** `n` bytes nobody can guess: keys, nonces and the sign-in's subject are made of them. */
export type Random = (n: number) => Bytes;

/** `pub` is hex for an agreement key and base64 for a signing key; `priv` is base64 PKCS#8, so a
    pair survives being written to the store. */
export interface Keypair { pub: string; priv: string }

/** The primitives the relay path needs that a page cannot be assumed to have: X25519, Ed25519,
    HKDF and SHA-256. The envelope's ChaCha20-Poly1305 is not here; the core carries its own. */
export interface Cryptography {
  /** Whether this adapter has X25519 and Ed25519 here. Asked before anything else is. */
  available(): Promise<boolean>;
  sha256(data: Bytes): Promise<Bytes>;
  agreementKey(): Promise<Keypair>;
  /** What two X25519 keys agree on, through HKDF-SHA256 with no salt and no info, as hex. */
  sessionKey(priv: string, peerPub: string): Promise<string>;
  signingKey(): Promise<Keypair>;
  /** An Ed25519 signature. */
  sign(priv: string, data: Bytes): Promise<Bytes>;
}

/** A wallet's EIP-1193 provider, as far as the library uses it. */
export interface Provider {
  request(a: { method: string; params?: unknown }): Promise<unknown>;
  on?(event: string, f: (v: unknown) => void): void;
}

export interface BrowserWallet {
  id: string;
  name: string;
  icon: string | null;
  provider: Provider;
}

/** The wallets the browser itself carries. More may arrive after the first `list()`. */
export interface WalletSource {
  list(): BrowserWallet[];
  watch(changed: () => void): void;
}
