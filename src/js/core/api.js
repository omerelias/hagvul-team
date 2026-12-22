// Talking to the server: the functions of sql/schema.sql, file storage, and the "something changed" channel.
import CONFIG from '../config.js';

const LS_TOKEN = 'hg2:token';
let kept = ''; // for a phone that doesn't let us save: signed in until the app is closed
export const session = {
  get token() { try { return localStorage.getItem(LS_TOKEN) || kept; } catch { return kept; } },
  set token(v) { kept = ''; try { v ? localStorage.setItem(LS_TOKEN, v) : localStorage.removeItem(LS_TOKEN); } catch { kept = v; } },
};

// kind: 'offline' (couldn't reach the server, worth trying again) | 'server' (it answered, and refused)
export class ApiError extends Error {
  constructor(kind, message, status = 0) { super(message); this.kind = kind; this.status = status; }
}
const heads = (extra, token = session.token) => ({ apikey: CONFIG.KEY, ...(token ? { 'x-team-token': token } : {}), ...extra });

async function call(url, init, ms) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ms);
  let res;
  try { res = await fetch(url, { ...init, signal: stop.signal, cache: 'no-store' }); }
  catch (e) { clearTimeout(timer); throw new ApiError('offline', 'אין חיבור לשרת'); }
  if (!res.ok) {
    let m = ''; try { m = (await res.json()).message || ''; } catch { /* not json */ }
    clearTimeout(timer);
    throw new ApiError(res.status >= 500 || res.status === 429 || res.status === 408 ? 'offline' : 'server', m || `שגיאה ${res.status}`, res.status);
  }
  return { res, end: () => clearTimeout(timer) };
}

// token: whose request it is, when that must not change on the way
export async function rpc(fn, args = {}, ms = 15000, token = session.token) {
  const { res, end } = await call(`${CONFIG.API}/rest/v1/rpc/hagvul_${fn}`, { method: 'POST', headers: heads({ 'content-type': 'application/json' }, token), body: JSON.stringify(args) }, ms);
  try { return await res.json(); } catch { throw new ApiError('offline', 'אין חיבור לשרת'); } finally { end(); }
}

const enc = p => p.split('/').map(encodeURIComponent).join('/');
export const files = {
  async upload(path, blob) {
    const { end } = await call(`${CONFIG.API}/storage/v1/object/${CONFIG.BUCKET}/${enc(path)}`, { method: 'POST', headers: heads({ 'content-type': blob.type || 'image/jpeg', 'x-upsert': 'false' }), body: blob }, 120000);
    end();
  },
  async url(path, { download = false } = {}) {
    const { res, end } = await call(`${CONFIG.API}/storage/v1/object/sign/${CONFIG.BUCKET}/${enc(path)}`, { method: 'POST', headers: heads({ 'content-type': 'application/json' }), body: JSON.stringify({ expiresIn: 3600 }) }, 15000);
    const { signedURL } = await res.json(); end();
    return `${CONFIG.API}/storage/v1${signedURL}${download ? '&download=' : ''}`;
  },
  async blob(path) {
    const { res, end } = await call(`${CONFIG.API}/storage/v1/object/authenticated/${CONFIG.BUCKET}/${enc(path)}`, { headers: heads() }, 60000);
    try { return await res.blob(); } catch { throw new ApiError('offline', 'אין חיבור לשרת'); } finally { end(); }
  },
  async remove(paths) {
    const { end } = await call(`${CONFIG.API}/storage/v1/object/${CONFIG.BUCKET}`, { method: 'DELETE', headers: heads({ 'content-type': 'application/json' }), body: JSON.stringify({ prefixes: paths }) }, 15000);
    end();
  },
};

// A tiny "someone changed something" ping between phones; the data itself always comes through pull().
// The channel library loads after the app is already on screen.
export async function listen(topic, onPing) {
  if (!CONFIG.REALTIME || !topic) return { ping() {}, close() {} };
  const { RealtimeClient } = await import('@supabase/realtime-js');
  const client = new RealtimeClient(`${CONFIG.API.replace(/^http/, 'ws')}/realtime/v1`, { params: { apikey: CONFIG.KEY } });
  const ch = client.channel(topic, { config: { broadcast: { self: false } } });
  let joined = false;
  ch.on('broadcast', { event: 'chg' }, onPing).subscribe(s => { joined = s === 'SUBSCRIBED'; if (joined) onPing(); });
  return { ping() { if (joined) ch.send({ type: 'broadcast', event: 'chg', payload: {} }); }, close() { joined = false; client.disconnect(); } };
}
