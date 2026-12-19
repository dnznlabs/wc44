import type { Socket, Transport } from '../../core/ports.ts';

/** The other side of a memory relay: what a test plays the wallet through. */
export interface RelayPeer {
  subscribe(topic: string, f: (message: string, tag: number) => void): void;
  publish(topic: string, message: string, tag: number): void;
}

export interface MemoryRelay {
  transport: Transport;
  peer(): RelayPeer;
  /** Every URL a client opened, in order. */
  urls: string[];
  /** Every message published, by anyone, in order. */
  published: { topic: string; tag: number; message: string }[];
  /** Closes every client socket, as a phone does when the wallet app comes to the front. */
  drop(): void;
}

interface Held { message: string; tag: number; from: string }
interface Listener { who: string; take(topic: string, m: Held): void }

/** A relay in one process, with the real one's two properties a client depends on: a message is
    kept until somebody other than its publisher has it, and a client is known by the `iss` of its
    sign-in, so it never gets its own messages back, on this socket or the next. */
export function createMemoryRelay(): MemoryRelay {
  const boxes = new Map<string, Held[]>(), subs = new Map<string, Set<Listener>>(), socks = new Set<Socket>();
  const urls: string[] = [], published: MemoryRelay['published'] = [];
  let n = 0;

  function publish(from: string, topic: string, message: string, tag: number): void {
    published.push({ topic, tag, message });
    const m = { message, tag, from };
    let taken = false;
    for (const l of subs.get(topic) || []) if (l.who !== from) { l.take(topic, m); taken = true; }
    if (!taken) boxes.set(topic, [...(boxes.get(topic) || []), m]);
  }
  function subscribe(l: Listener, topic: string): void {
    if (!subs.has(topic)) subs.set(topic, new Set());
    subs.get(topic)!.add(l);
    const keep: Held[] = [];
    for (const m of boxes.get(topic) || []) { if (m.from === l.who) keep.push(m); else l.take(topic, m); }
    boxes.set(topic, keep);
  }
  const iss = (url: string): string => {
    try { return JSON.parse(atob(new URL(url).searchParams.get('auth')!.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/'))).iss; } catch { return 'anon' + n++; }
  };

  function transport(url: string): Socket {
    urls.push(url);
    let state = 0;
    const later = (f: () => void) => queueMicrotask(() => { if (state === 1) f(); });
    const push = (o: unknown) => later(() => sock.onmessage && sock.onmessage({ data: JSON.stringify(o) }));
    const me: Listener = { who: iss(url), take: (topic, m) => push({ id: ++n, jsonrpc: '2.0', method: 'irn_subscription', params: { id: 'sub', data: { topic, message: m.message, tag: m.tag } } }) };
    const sock: Socket = {
      get readyState() { return state; },
      onopen: null, onmessage: null, onerror: null, onclose: null,
      send(text) {
        /* What a closed socket is handed goes nowhere, as with a browser's WebSocket. */
        if (state !== 1) return;
        const p = JSON.parse(text); if (!p.method) return;
        const a = p.params || {}; let result: unknown = true;
        if (p.method === 'irn_publish') publish(me.who, a.topic, a.message, a.tag);
        else if (p.method === 'irn_subscribe') result = 'sub';
        else if (p.method === 'irn_batchSubscribe') result = a.topics.map(() => 'sub');
        else if (p.method === 'irn_batchFetchMessages') result = { messages: [], hasMore: false };
        push({ id: p.id, jsonrpc: '2.0', result });
        /* After the answer, as a relay does: the client learns it is subscribed before it is handed anything. */
        for (const t of p.method === 'irn_subscribe' ? [a.topic] : p.method === 'irn_batchSubscribe' ? a.topics : []) subscribe(me, t);
      },
      close() {
        if (state === 3) return;
        state = 3; socks.delete(sock); subs.forEach(set => set.delete(me));
        queueMicrotask(() => sock.onclose && sock.onclose());
      },
    };
    socks.add(sock);
    queueMicrotask(() => { if (state === 0) { state = 1; if (sock.onopen) sock.onopen(); } });
    return sock;
  }

  return {
    transport, urls, published,
    peer() {
      const who = 'peer' + n++;
      return {
        subscribe(topic, f) { subscribe({ who, take: (t, m) => queueMicrotask(() => { if (t === topic) f(m.message, m.tag); }) }, topic); },
        publish(topic, message, tag) { publish(who, topic, message, tag); },
      };
    },
    drop() { [...socks].forEach(s => s.close()); },
  };
}
