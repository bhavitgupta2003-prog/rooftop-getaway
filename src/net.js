// Online rooms for racing friends. Browsers talk to each other directly over WebRTC (PeerJS):
// no game server is needed, so it runs on plain static hosting. PeerJS's free public broker only
// introduces the players; its TURN relays carry the race when two phones cannot connect directly.
//
// One player hosts. The host's game is the referee: it builds the course (with the AI Hunter) and
// forwards everyone's position to everyone else. Rooms hold up to 4 players.

const PREFIX = 'rooftop-getaway-v1-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I: easy to read out loud
export const MAX_PLAYERS = 4;

let loading = null;
function loadPeer() {
  if (window.Peer) return Promise.resolve(window.Peer);
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/vendor/peerjs.min.js';
    s.onload = () => resolve(window.Peer);
    s.onerror = () => { loading = null; reject(new Error('Could not load the multiplayer library. Check your connection.')); };
    document.head.appendChild(s);
  });
  return loading;
}

export function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return [...bytes].map((v) => CODE_CHARS[v % CODE_CHARS.length]).join('');
}
export const cleanCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);

const NICE_ERRORS = {
  'peer-unavailable': 'No room with that code. Check the code and try again.',
  'unavailable-id': 'That room code is taken. Try again.',
  network: 'Lost the connection to the matchmaking server.',
  'server-error': 'The matchmaking server is not answering. Try again in a moment.',
  'socket-error': 'The matchmaking server is not answering. Try again in a moment.',
  'browser-incompatible': 'This browser cannot play online. Try Chrome or Safari.',
};

export class Room {
  // events: onMessage(msg, fromPeerId), onJoin(peerId), onLeave(peerId), onClosed(reason), onError(text)
  constructor(events) {
    this.ev = events;
    this.peer = null;
    this.conns = new Map();   // peerId -> DataConnection (host: every guest; guest: just the host)
    this.isHost = false;
    this.code = null;
    this.closed = false;
  }

  async host() {
    const Peer = await loadPeer();
    for (let tries = 0; tries < 4; tries++) {
      const code = newCode();
      try {
        this.peer = await this.#open(Peer, PREFIX + code);
        this.code = code; this.isHost = true;
        this.peer.on('connection', (conn) => {
          if (this.conns.size >= MAX_PLAYERS - 1) { conn.on('open', () => { conn.send({ t: 'full' }); setTimeout(() => conn.close(), 300); }); return; }
          this.#wire(conn);
        });
        return code;
      } catch (err) {
        if (err.type !== 'unavailable-id') throw err;
      }
    }
    throw new Error(NICE_ERRORS['unavailable-id']);
  }

  async join(code) {
    const Peer = await loadPeer();
    this.peer = await this.#open(Peer);
    this.code = code; this.isHost = false;
    const conn = this.peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Could not reach that room. Ask the host to check their connection.')), 12000);
      conn.on('open', () => { clearTimeout(timer); resolve(); });
      this.peer.once('error', (e) => { clearTimeout(timer); reject(new Error(NICE_ERRORS[e.type] || e.message)); });
    });
    this.#wire(conn);
    return code;
  }

  #open(Peer, id) {
    return new Promise((resolve, reject) => {
      const peer = id ? new Peer(id, { debug: 0 }) : new Peer({ debug: 0 });
      const fail = (e) => { peer.destroy(); const err = new Error(NICE_ERRORS[e.type] || e.message); err.type = e.type; reject(err); };
      peer.once('open', () => {
        peer.off('error', fail);
        peer.on('error', (e) => { if (!this.closed && e.type !== 'peer-unavailable') this.ev.onError?.(NICE_ERRORS[e.type] || e.message); });
        peer.on('disconnected', () => { if (!this.closed) peer.reconnect(); }); // the broker dropped us; the races already running keep going
        resolve(peer);
      });
      peer.once('error', fail);
    });
  }

  #wire(conn) {
    const add = () => { this.conns.set(conn.peer, conn); this.ev.onJoin?.(conn.peer); };
    if (conn.open) add(); else conn.on('open', add);
    conn.on('data', (msg) => { if (msg && typeof msg === 'object') this.ev.onMessage?.(msg, conn.peer); });
    const gone = () => {
      if (!this.conns.has(conn.peer)) return;
      this.conns.delete(conn.peer);
      if (this.isHost) this.ev.onLeave?.(conn.peer);
      else if (!this.closed) this.ev.onClosed?.('The host left the room.');
    };
    conn.on('close', gone);
    conn.on('error', gone);
  }

  get myId() { return this.peer?.id; }

  send(msg, to) {
    const c = this.conns.get(to);
    if (c?.open) try { c.send(msg); } catch { /* dropped connection: the close handler cleans up */ }
  }

  broadcast(msg, except) {
    for (const [id, c] of this.conns) if (id !== except && c.open) try { c.send(msg); } catch { /* see send */ }
  }

  kick(id) { this.conns.get(id)?.close(); }

  close() {
    this.closed = true;
    for (const c of this.conns.values()) try { c.close(); } catch { /* already closed */ }
    this.conns.clear();
    this.peer?.destroy();
    this.peer = null;
  }
}
