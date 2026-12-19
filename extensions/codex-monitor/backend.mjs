import {existsSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {createConnection} from 'node:net';
import {createHash} from 'node:crypto';

const source = 'lumiisle.codex-monitor';
const valid = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,48}$/.test(id);
const activity = new Set(['tool/call', 'tool/result', 'assistant/message', 'assistant/reasoning']);

export function observe(query, send, since = Date.now()) {
  const sessions = new Map();
  function event({type, time, seq, data}, {sessionId}) {
    const turnId = data?.turn;
    const at = typeof time === 'number' ? time : Date.parse(time);
    const now = Date.now();
    if (!valid(sessionId) || !valid(turnId) || !Number.isSafeInteger(at) || at < since ||
        at < now - 15000 || at > now + 1000 || !Number.isSafeInteger(seq)) return;
    const prev = sessions.get(sessionId);
    if (prev && seq <= prev.seq) return;
    const same = prev?.turnId === turnId;
    if (same && prev.done) return;
    const row = {sessionId, turnId, updatedAt: at, lastSeenAt: now};
    if (type === 'turn/start') {
      sessions.set(sessionId, {seq, turnId, start: row});
    } else if (type === 'turn/complete' || type === 'turn/aborted') {
      if (prev && !same && !prev.done) return;
      sessions.set(sessionId, {seq, turnId, done: true});
      send({...row, state: type === 'turn/complete' ? 'Completed' : 'Aborted', source: type});
    } else if (activity.has(type)) {
      // A fresh, turn-bound event can recover a running turn after observer startup.
      if (same && now - prev.sent < 10000) return;
      sessions.set(sessionId, {seq, turnId, sent: now});
      send({...row, state: 'Running', source: 'activity'});
    }
  }
  return query.observeAll(event, {onStatus({sessionId, turn, status}) {
    const current = sessions.get(sessionId);
    if (!current || current.turnId !== turn || current.done) return;
    if (status === 'running' && current.start) {
      send({...current.start, state: 'Running', source: 'onStatus'});
      current.sent = Date.now();
      delete current.start;
    } else if (status !== 'running') {
      const now = Date.now();
      send({sessionId, turnId: turn, state: 'Unknown', updatedAt: now, lastSeenAt: now, source: 'onStatus'});
    }
  }});
}

function exchange(connection, monitor) {
  const {host, port, token, version} = connection;
  if (host !== '127.0.0.1' || !Number.isInteger(port) || port < 1 || port > 65535 ||
      connection.source !== source || version !== 1 || !/^[a-f0-9]{64}$/.test(token)) throw Error('Invalid pairing');
  return new Promise((resolve, reject) => {
    const socket = createConnection({host, port}, () => {
      socket.write(JSON.stringify({version, source, token, method: 'codex_monitor', monitor}) + '\n');
    });
    let response = '';
    const timeout = setTimeout(() => socket.destroy(), 1500);
    socket.on('error', reject).on('close', () => {clearTimeout(timeout); reject(Error('Disconnected'));});
    socket.on('data', chunk => {
      response += chunk;
      if (response.length > 1024) return socket.destroy();
      if (!response.includes('\n')) return;
      socket.destroy();
      try { if (JSON.parse(response).ok === true) resolve(); } catch {}
    });
  });
}

export default function start({sessionQuery, dataDir, config = {}}) {
  const instanceId = createHash('sha256').update(dataDir).digest('hex').slice(0, 16);
  const current = join(process.env.APPDATA, 'LumiIsle');
  const previous = join(process.env.LOCALAPPDATA, 'LumiIsle');
  const profile = !existsSync(join(current,'settings.txt')) && existsSync(join(previous,'settings.txt')) ? previous : current;
  const path = config.credentials || join(profile, 'plugin-notices', source + '.json');
  let connection, stop, online = false, busy = false;
  const pending = [];
  async function flush() {
    if (busy) return;
    busy = true;
    try {
      while (pending.length) {
        const item = pending[0];
        await exchange(connection, {instanceId, ...item});
        pending.shift();
        if (!online) {
          stop = observe(sessionQuery, row => {pending.push(row); void flush();});
          online = true;
        }
      }
    } catch {
      online = false;
      stop?.();
      stop = connection = undefined;
      pending.length = 0;
    } finally { busy = false; }
  }
  function heartbeat() {
    if (busy) return;
    try { connection = JSON.parse(readFileSync(path, 'utf8')); } catch {
      connection = undefined;
      return;
    }
    pending.push({source: online ? 'heartbeat' : 'connect', lastSeenAt: Date.now()});
    void flush();
  }
  heartbeat();
  setInterval(heartbeat, 5000);
  return {start: () => online};
}
