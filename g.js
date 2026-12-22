/* Google sign-in, Calendar and Drive for the stand-alone version.
   Gives the page the same small interface it had inside Claude: claude.use('mcp' | 'db' | 'user'). */
{
const CLIENT_ID = '638878112832-jepqkcqdeb6fd3q6svquushgg1id4k4e.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/drive.appdata';
const CAL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const DRV = 'https://www.googleapis.com/drive/v3/files', UP = 'https://www.googleapis.com/upload/drive/v3/files';
const TZ = 'Pacific/Auckland', FILE = 'planner.json';
const RD = location.origin + location.pathname.replace(/index\.html$/, '');
const ls = {get(k){try{return localStorage.getItem(k)}catch{return null}}, set(k,v){try{v==null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch{}}};
const $ = i => document.getElementById(i);

/* ---- sign-in (OAuth redirect; works inside a Home Screen app) ---- */
let tok = null, authErr = '';
try { tok = JSON.parse(ls.get('g.tok') || 'null') } catch {}
if (/[#&]access_token=|[#&]error=/.test(location.hash)) {
  const p = new URLSearchParams(location.hash.slice(1));
  if (p.get('state') && p.get('state') === ls.get('g.state')) {
    if (p.get('access_token')) {
      tok = {t: p.get('access_token'), e: Date.now() + (Number(p.get('expires_in') || 3600) - 120) * 1000};
      ls.set('g.tok', JSON.stringify(tok));
      const granted = (p.get('scope') || '');
      if (!granted.includes('calendar.events') || !granted.includes('drive.appdata')) authErr = '授权时要把日历和 Drive 两项都勾上，请再连接一次。';
    } else authErr = p.get('error') === 'access_denied' ? '你取消了授权，或者学校账号不允许这个网站。' : '授权没有成功：' + p.get('error');
  }
  ls.set('g.state', null);
  history.replaceState(null, '', RD + '#' + (ls.get('g.tab') || 'today'));
}
const valid = () => !!tok && tok.e > Date.now();
function login() {
  if (CLIENT_ID.startsWith('__')) { authErr = '还差一步：Google 授权还没设置好。'; return bar() }
  const st = Math.random().toString(36).slice(2) + Date.now().toString(36);
  ls.set('g.state', st); ls.set('g.tab', location.hash.slice(1) || 'today');
  location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({client_id: CLIENT_ID, redirect_uri: RD, response_type: 'token', scope: SCOPE, include_granted_scopes: 'true', state: st});
}
function bar() {
  const b = $('auth'); if (!b) return;
  b.hidden = valid() && !authErr;
  $('authT').textContent = authErr || (tok ? '授权过期了，点一下重新连接。' : '连接 Google 后才能同步日程，记录也会保存到你的 Google Drive。');
}
function expired() { tok = null; ls.set('g.tok', null); bar() }
document.addEventListener('DOMContentLoaded', () => { $('authBtn').onclick = login; bar() });
setInterval(bar, 30000);

async function api(url, opt = {}) {
  if (!valid()) { bar(); throw {code: 'consent_required'} }
  let r;
  try { r = await fetch(url, {...opt, headers: {Authorization: 'Bearer ' + tok.t, ...(opt.headers || {})}}) }
  catch { throw {code: 'upstream_error'} }
  if (r.status === 401) { expired(); throw {code: 'consent_required'} }
  if (r.status === 403 && /insufficient|scope/i.test(await r.clone().text())) { expired(); throw {code: 'consent_required'} }
  if (r.status === 429 || r.status >= 500) throw {code: 'upstream_error'};
  if (!r.ok) throw {code: 'tool_error', status: r.status};
  return r.status === 204 ? {} : r.json().catch(() => ({}));
}

/* ---- Calendar, in the shape the page already reads ---- */
const iso = t => new Date(t).toISOString(), when = t => ({dateTime: iso(t), timeZone: TZ});
async function call(tool, i) {
  if (tool === 'list_events') {
    const q = new URLSearchParams({singleEvents: 'true', orderBy: 'startTime', maxResults: String(i.pageSize || 250), timeMin: iso(i.startTime), timeMax: iso(i.endTime)});
    if (i.pageToken) q.set('pageToken', i.pageToken);
    const r = await api(CAL + '?' + q);
    return {events: r.items || [], nextPageToken: r.nextPageToken};
  }
  if (tool === 'create_event') return api(CAL, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({summary: i.summary, description: i.description, colorId: i.colorId || undefined, location: i.location || undefined, start: when(i.startTime), end: when(i.endTime)})});
  if (tool === 'update_event') {
    const b = {}; if (i.summary != null) b.summary = i.summary; if (i.location != null) b.location = i.location; if (i.colorId != null) b.colorId = i.colorId || null; if (i.description != null) b.description = i.description; if (i.startTime) { b.start = when(i.startTime); b.end = when(i.endTime) }
    return api(CAL + '/' + encodeURIComponent(i.eventId), {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(b)});
  }
  if (tool === 'delete_event') return api(CAL + '/' + encodeURIComponent(i.eventId), {method: 'DELETE'});
  throw {code: 'tool_error'};
}
const watchers = new Set();
const mcp = {
  watchTool(s, t, input, h, opt) {
    const key = 'g.w.' + input.startTime; let dead = false;
    try { const c = JSON.parse(ls.get(key) || 'null'); if (c) setTimeout(() => !dead && h({type: 'data', result: {payload: c.p, cache: {storedAt: c.at}}}), 0) } catch {}
    const run = async () => {
      if (!valid()) return bar();
      try { const p = await call(t, input); if (dead) return; ls.set(key, JSON.stringify({p, at: Date.now()})); h({type: 'data', result: {payload: p, cache: {storedAt: Date.now()}}}) }
      catch (e) { if (!dead && e.code !== 'consent_required' && e.code !== 'upstream_error') h({type: 'error', error: e}) }
    };
    watchers.add(run); run();
    const iv = setInterval(() => document.hidden || run(), opt?.refetchInterval || 120000);
    return () => { dead = true; clearInterval(iv); watchers.delete(run) };
  },
  async callTool(s, t, i) { return {payload: await call(t, i)} },
  async invalidate() { watchers.forEach(f => f()) },
};

/* ---- saved data: this phone first, then a hidden file in Google Drive; newest edit of each item wins ---- */
let st = {}; try { st = JSON.parse(ls.get('g.store') || '{}') } catch {}
const L = {}, name = p => p.split('/').pop();
const emit = c => (L[c] || []).forEach(f => f({metadata: {fromCache: false}, docs: Object.entries(st[c] || {}).filter(([, v]) => v.d).map(([id, v]) => ({id, data: () => v.d}))}));
const keep = () => ls.set('g.store', JSON.stringify(st));
function merge(o) { let ch = false; for (const c in o) for (const id in o[c]) { const a = (st[c] ||= {})[id], b = o[c][id]; if (!a || b.t > a.t) { st[c][id] = b; ch = true } } return ch }
let fid = ls.get('g.fid'), dirty = ls.get('g.dirty') === '1', tm = 0, busy = false;
async function findFile() {
  if (fid) return fid;
  const r = await api(DRV + '?' + new URLSearchParams({spaces: 'appDataFolder', q: `name='${FILE}'`, fields: 'files(id)'}));
  fid = r.files?.[0]?.id || null; if (fid) ls.set('g.fid', fid); return fid;
}
async function pull() {
  if (!await findFile()) return;
  let r; try { r = await api(DRV + '/' + fid + '?alt=media') } catch (e) { if (e.status === 404) { fid = null; ls.set('g.fid', null) } throw e }
  if (merge(r || {})) { keep(); Object.keys(st).forEach(emit) }
}
async function push() {
  if (busy) return; if (!valid()) return bar(); busy = true;
  try {
    await pull(); dirty = false; ls.set('g.dirty', '0');
    const body = JSON.stringify(st);
    if (fid) await api(UP + '/' + fid + '?uploadType=media', {method: 'PATCH', headers: {'Content-Type': 'application/json'}, body});
    else {
      const fd = new FormData();
      fd.append('m', new Blob([JSON.stringify({name: FILE, parents: ['appDataFolder']})], {type: 'application/json'}));
      fd.append('f', new Blob([body], {type: 'application/json'}));
      const r = await api(UP + '?uploadType=multipart&fields=id', {method: 'POST', body: fd}); fid = r.id; ls.set('g.fid', fid);
    }
  } catch { dirty = true; ls.set('g.dirty', '1') } finally { busy = false; if (dirty && valid()) { clearTimeout(tm); tm = setTimeout(push, 20000) } }
}
function put(c, id, d) { (st[c] ||= {})[id] = {d, t: Date.now()}; keep(); emit(c); dirty = true; ls.set('g.dirty', '1'); clearTimeout(tm); tm = setTimeout(push, 1500) }
const db = {collection(p) { const c = name(p); return {
  onSnapshot(f) { (L[c] ||= []).push(f); setTimeout(() => emit(c), 0); return () => {} },
  doc: id => ({set: async d => put(c, id, JSON.parse(JSON.stringify(d))), delete: async () => put(c, id, null)}),
}}};
window.__imp = o => { let n = 0; const t = Date.now();
  const add = (c, id, d) => { if (!id || !d) return; (st[c] ||= {})[id] = {d, t}; n++ };
  (o.assignments || []).forEach(({id, ...d}) => add('assignments', id, d));
  (o.prompts || []).forEach(({id, ...d}) => add('prompts', id, d));
  Object.entries(o.done || {}).forEach(([id, d]) => add('done', id, d));
  if (o.settings) add('settings', 'main', {...o.settings, gc: {}});
  keep(); Object.keys(st).forEach(emit); dirty = true; push(); return n };
if (valid()) pull().then(() => dirty && push()).catch(() => {});
document.addEventListener('visibilitychange', () => { if (!document.hidden && valid()) pull().then(() => dirty && push()).catch(() => {}) });

window.claude = {use: async n => n === 'mcp' ? mcp : n === 'db' ? db : n === 'user' ? {id: async () => 'me'} : null};
if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
