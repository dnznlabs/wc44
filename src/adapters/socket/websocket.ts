import type { Socket, Transport } from '../../core/ports.ts';

/* The cast is the whole adapter: the port is the part of WebSocket the client uses, with handler
   parameters narrower than the DOM's, which a function-typed property does not accept structurally. */
export function createWebSocketTransport(): Transport {
  return url => new WebSocket(url) as unknown as Socket;
}
