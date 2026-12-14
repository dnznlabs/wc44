/* A stand-in relay for the interop test: topics, mailboxes, and the two session shortcuts the
   official wallet side uses, each of which also subscribes its caller (the official client
   skips its own subscribe when it uses them). It keeps a message until a client other than its publisher has it. */
import { type WebSocket, WebSocketServer } from 'ws';

interface Held { message: string; tag: number; at: number; from: string }
type Client = WebSocket & { who: string };
export interface Relay { log: { from: string; topic: string; tag: number; taken?: boolean }[]; close(): Promise<void> }

export function startRelay(port: number): Relay {
  const boxes = new Map<string, Held[]>(), subs = new Map<string, Set<Client>>(), log: Relay['log'] = [];
  let n = 1;
  const wss = new WebSocketServer({ port });
  const who = (url: string): string => { try { return JSON.parse(Buffer.from(new URL(url, 'ws://x').searchParams.get('auth')!.split('.')[1]!, 'base64url').toString()).iss; } catch { return 'anon' + n++; } };
  const push = (sock: Client, topic: string, m: Held) => sock.send(JSON.stringify({ id: Date.now() * 1000 + (n++ % 1000), jsonrpc: '2.0', method: 'irn_subscription', params: { id: 'sub-' + topic.slice(0, 8), data: { topic, message: m.message, publishedAt: m.at, tag: m.tag } } }));
  function publish(from: string, topic: string, message: string, tag: number): void {
    log.push({ from: from.slice(-6), topic: topic.slice(0, 8), tag });
    const m = { message, tag, at: Date.now(), from };
    let taken = false;
    for (const s of subs.get(topic) || []) if (s.who !== from && s.readyState === 1) { push(s, topic, m); taken = true; }
    log[log.length - 1]!.taken = taken;
    if (!taken) { if (!boxes.has(topic)) boxes.set(topic, []); boxes.get(topic)!.push(m); }
  }
  function subscribe(sock: Client, topic: string): void {
    if (!subs.has(topic)) subs.set(topic, new Set());
    subs.get(topic)!.add(sock);
    const keep: Held[] = [];
    for (const m of boxes.get(topic) || []) { if (m.from === sock.who) keep.push(m); else push(sock, topic, m); }
    boxes.set(topic, keep);
  }
  wss.on('connection', (ws, req) => {
    const sock = Object.assign(ws, { who: who(req.url ?? '') });
    sock.on('close', () => subs.forEach(set => set.delete(sock)));
    sock.on('message', raw => {
      const p = JSON.parse(String(raw)); if (!p.method) return;
      const a = p.params || {}; let result: unknown = true;
      if (p.method === 'irn_publish') publish(sock.who, a.topic, a.message, a.tag);
      else if (p.method === 'irn_subscribe') { result = 'sub-' + a.topic.slice(0, 8); setTimeout(() => subscribe(sock, a.topic), 0); }
      else if (p.method === 'irn_batchSubscribe') { result = a.topics.map((t: string) => 'sub-' + t.slice(0, 8)); setTimeout(() => a.topics.forEach((t: string) => subscribe(sock, t)), 0); }
      else if (p.method === 'irn_batchFetchMessages') result = { messages: [], hasMore: false };
      else if (p.method === 'wc_proposeSession') { subscribe(sock, a.pairingTopic); publish(sock.who, a.pairingTopic, a.sessionProposal, 1100); }
      else if (p.method === 'wc_approveSession') { subscribe(sock, a.sessionTopic); publish(sock.who, a.pairingTopic, a.sessionProposalResponse, 1101); publish(sock.who, a.sessionTopic, a.sessionSettlementRequest, 1102); }
      else if (p.method === 'irn_unsubscribe' || p.method === 'irn_batchUnsubscribe') { /* nothing to free */ }
      else { sock.send(JSON.stringify({ id: p.id, jsonrpc: '2.0', error: { code: -32601, message: 'no method ' + p.method } })); return; }
      sock.send(JSON.stringify({ id: p.id, jsonrpc: '2.0', result }));
    });
  });
  return { log, close: () => new Promise(r => { wss.clients.forEach(c => c.terminate()); wss.close(() => r()); }) };
}
