// Sturminsel – Server-Funktion: Konten (Name + Passwort, Google) und Spielstand in D1.
// Alles unter /api/* landet hier, alles andere liefert Cloudflare direkt aus dem Ordner public aus.

const enc = new TextEncoder();
const ITER = 100000;               // PBKDF2-Runden (Höchstwert in Cloudflare Workers)
const SESSION_DAYS = 90;
const MAX_FAILS = 10, LOCK_MIN = 15;
const NAME_RE = /^[\p{L}\p{N} _.-]{3,16}$/u;

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
const fail = (msg, status = 400) => json({ error: msg }, status);

const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const b64url = buf => b64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const randomToken = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))]
  .map(b => b.toString(16).padStart(2, '0')).join('');

let ready = null;
function init(db) {
  return ready ??= db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, name_key TEXT NOT NULL UNIQUE,
      pass TEXT, google_sub TEXT UNIQUE, created INTEGER NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS sessions(
      token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires INTEGER NOT NULL)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS progress(
      user_id INTEGER PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS fails(key TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL)`),
  ]).catch(e => { ready = null; throw e; });
}

// ---------- Passwörter ----------
async function pbkdf2(pw, salt, iter) {
  const key = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256));
}
async function hashPassword(pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITER}$${b64(salt)}$${b64(await pbkdf2(pw, salt, ITER))}`;
}
async function checkPassword(pw, stored) {
  const [kind, iter, salt, hash] = String(stored || '').split('$');
  if (kind !== 'pbkdf2') return false;
  const got = await pbkdf2(pw, unb64(salt), +iter), want = unb64(hash);
  if (got.length !== want.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got[i] ^ want[i];
  return diff === 0;
}

// ---------- Sitzungen ----------
function cookie(req, name) {
  const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? m[1] : null;
}
const sessionCookie = (token, maxAge) =>
  `sid=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

async function startSession(db, userId) {
  const token = randomToken();
  const expires = Date.now() + SESSION_DAYS * 864e5;
  await db.prepare('INSERT INTO sessions(token_hash,user_id,expires) VALUES(?,?,?)')
    .bind(await sha256(token), userId, expires).run();
  return sessionCookie(token, SESSION_DAYS * 86400);
}
async function currentUser(db, req) {
  const token = cookie(req, 'sid');
  if (!token) return null;
  const row = await db.prepare(
    'SELECT u.id, u.name, u.pass IS NOT NULL AS has_pass, u.google_sub IS NOT NULL AS has_google, s.expires FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?'
  ).bind(await sha256(token)).first();
  if (!row || row.expires < Date.now()) return null;
  return row;
}
const publicUser = u => u && { name: u.name, passwort: !!u.has_pass, google: !!u.has_google };

// ---------- Schutz gegen Passwort-Raten ----------
async function locked(db, key) {
  const r = await db.prepare('SELECT n, until FROM fails WHERE key=?').bind(key).first();
  return r && r.n >= MAX_FAILS && r.until > Date.now();
}
async function addFail(db, key) {
  const until = Date.now() + LOCK_MIN * 60000;
  await db.prepare(`INSERT INTO fails(key,n,until) VALUES(?,1,?)
    ON CONFLICT(key) DO UPDATE SET n=CASE WHEN fails.until<? THEN 1 ELSE fails.n+1 END, until=?`)
    .bind(key, until, Date.now(), until).run();
}

// ---------- Hilfen ----------
async function body(req) {
  try { return await req.json(); } catch { return {}; }
}
function checkName(name) {
  name = String(name || '').trim().replace(/\s+/g, ' ');
  if (!NAME_RE.test(name)) return [null, 'Name: 3 bis 16 Zeichen, nur Buchstaben, Zahlen, Leerzeichen, Punkt, _ und -'];
  return [name, null];
}
async function freeGuestName(db) {
  for (let i = 0; i < 20; i++) {
    const name = 'Spieler' + (1000 + Math.floor(Math.random() * 99000));
    if (!await db.prepare('SELECT 1 FROM users WHERE name_key=?').bind(name.toLowerCase()).first()) return name;
  }
  return 'Spieler' + Date.now().toString(36);
}

// ---------- Google ----------
function googleRedirect(url) { return url.origin + '/api/auth/google/callback'; }

async function googleStart(url, env) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return Response.redirect(url.origin + '/?login=google-aus', 302);
  const state = randomToken(16);
  const q = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: googleRedirect(url), response_type: 'code',
    scope: 'openid', state, prompt: 'select_account',
  });
  return new Response(null, {
    status: 302,
    headers: {
      location: 'https://accounts.google.com/o/oauth2/v2/auth?' + q,
      'set-cookie': `gstate=${state}; Path=/api/auth/google; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
    },
  });
}

async function googleCallback(req, url, env, db) {
  const back = (what, extra = {}) => new Response(null, {
    status: 302,
    headers: { location: url.origin + '/?login=' + what, ...extra },
  });
  const state = url.searchParams.get('state'), code = url.searchParams.get('code');
  if (!code || !state || state !== cookie(req, 'gstate')) return back('fehler');
  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: googleRedirect(url), grant_type: 'authorization_code',
    }),
  });
  if (!tokenRes.ok) return back('fehler');
  const { id_token } = await tokenRes.json();
  let claims;
  try {
    // Das Token kommt direkt per HTTPS von Google, daher reicht das Prüfen von Herausgeber und Empfänger.
    claims = JSON.parse(atob(id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
  } catch { return back('fehler'); }
  if (!['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss) || claims.aud !== env.GOOGLE_CLIENT_ID || !claims.sub) return back('fehler');

  let user = await db.prepare('SELECT id FROM users WHERE google_sub=?').bind(claims.sub).first();
  if (!user) {
    const me = await currentUser(db, req);
    if (me && !me.has_google) {
      // Angemeldet mit Name + Passwort: Google mit diesem Konto verbinden
      await db.prepare('UPDATE users SET google_sub=? WHERE id=?').bind(claims.sub, me.id).run();
      user = { id: me.id };
    } else {
      const name = await freeGuestName(db);
      user = await db.prepare('INSERT INTO users(name,name_key,google_sub,created) VALUES(?,?,?,?) RETURNING id')
        .bind(name, name.toLowerCase(), claims.sub, Date.now()).first();
    }
  }
  const sc = await startSession(db, user.id);
  const h = new Headers({ location: url.origin + '/?login=google' });
  h.append('set-cookie', sc);
  h.append('set-cookie', 'gstate=; Path=/api/auth/google; HttpOnly; Secure; SameSite=Lax; Max-Age=0');
  return new Response(null, { status: 302, headers: h });
}

// ---------- Rangliste (öffentlich, aus den gespeicherten Spielständen) ----------
const RANG_TOP = 50;
const RANG_SORT = {
  siege:      { order: 'w DESC, k DESC, n ASC', where: '' },
  abschuesse: { order: 'k DESC, w DESC, n ASC', where: '' },
  punkte:     { order: 'bp DESC, bk DESC',      where: "AND typeof(bp) IN ('integer','real') AND bp BETWEEN 0 AND 200" },
  schnell:    { order: 'ft ASC, fk DESC',       where: "AND w > 0 AND typeof(ft) IN ('integer','real') AND ft > 0" },
};
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

async function rangliste(db, req, url) {
  const nach = Object.hasOwn(RANG_SORT, url.searchParams.get('nach')) ? url.searchParams.get('nach') : 'siege';
  const { order, where } = RANG_SORT[nach];
  const me = await currentUser(db, req);
  const myId = me ? me.id : -1;
  // Der Spielstand kommt vom Browser, daher nur plausible Werte zulassen (höchstens 100 Abschüsse pro Runde, so viele Gegner gibt es höchstens).
  const { results } = await db.prepare(`
    WITH s AS (
      SELECT u.id, u.name,
        COALESCE(CAST(json_extract(p.data,'$.wins') AS INTEGER),0) AS w,
        COALESCE(CAST(json_extract(p.data,'$.kills') AS INTEGER),0) AS k,
        COALESCE(CAST(json_extract(p.data,'$.played') AS INTEGER),0) AS n,
        json_extract(p.data,'$.best.p') AS bp, json_extract(p.data,'$.best.k') AS bk,
        json_extract(p.data,'$.fast.t') AS ft, json_extract(p.data,'$.fast.k') AS fk
      FROM progress p JOIN users u ON u.id = p.user_id
    ),
    r AS (
      SELECT *, RANK() OVER (ORDER BY ${order}) AS platz FROM s
      WHERE n > 0 AND w BETWEEN 0 AND n AND k BETWEEN 0 AND n * 100 ${where}
    )
    SELECT platz, name, w, k, n, bp, ft, id = ? AS ich FROM r
    WHERE platz <= ${RANG_TOP} OR id = ?
    ORDER BY ich DESC, platz LIMIT ${RANG_TOP + 1}`).bind(myId, myId).all();
  const liste = results
    .map(r => ({
      platz: r.platz, name: r.name, siege: r.w, abschuesse: r.k, runden: r.n,
      punkte: num(r.bp), zeit: num(r.ft), ich: !!r.ich,
    }))
    .sort((a, b) => a.platz - b.platz);
  return json({ nach, liste, angemeldet: !!me });
}

// ---------- API ----------
async function api(req, env, url) {
  const db = env.DB;
  if (!db) return fail('Datenbank fehlt', 503);
  await init(db);
  const path = url.pathname.slice(5); // ohne "/api/"
  const method = req.method;

  // Schreibende Anfragen nur von der eigenen Seite (Schutz gegen fremde Webseiten)
  if (method !== 'GET') {
    const origin = req.headers.get('origin');
    if (origin && origin !== url.origin) return fail('Nicht erlaubt', 403);
  }

  if (path === 'me' && method === 'GET') {
    const u = await currentUser(db, req);
    return json({ user: publicUser(u), googleAktiv: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) });
  }

  if (path === 'register' && method === 'POST') {
    const b = await body(req);
    const [name, err] = checkName(b.name);
    if (err) return fail(err);
    const pw = String(b.password || '');
    if (pw.length < 8 || pw.length > 128) return fail('Passwort: mindestens 8 Zeichen');
    if (await db.prepare('SELECT 1 FROM users WHERE name_key=?').bind(name.toLowerCase()).first())
      return fail('Diesen Namen gibt es schon', 409);
    const user = await db.prepare('INSERT INTO users(name,name_key,pass,created) VALUES(?,?,?,?) RETURNING id, name')
      .bind(name, name.toLowerCase(), await hashPassword(pw), Date.now()).first();
    return json({ user: { name: user.name, passwort: true, google: false } }, 201, { 'set-cookie': await startSession(db, user.id) });
  }

  if (path === 'login' && method === 'POST') {
    const b = await body(req);
    const key = 'login:' + String(b.name || '').trim().toLowerCase();
    if (await locked(db, key)) return fail(`Zu viele Versuche. Bitte in ${LOCK_MIN} Minuten nochmal.`, 429);
    const u = await db.prepare('SELECT id, name, pass, google_sub FROM users WHERE name_key=?')
      .bind(String(b.name || '').trim().replace(/\s+/g, ' ').toLowerCase()).first();
    if (!u || !u.pass || !await checkPassword(String(b.password || ''), u.pass)) {
      await addFail(db, key);
      return fail('Name oder Passwort falsch', 401);
    }
    await db.prepare('DELETE FROM fails WHERE key=?').bind(key).run();
    return json({ user: { name: u.name, passwort: true, google: !!u.google_sub } }, 200, { 'set-cookie': await startSession(db, u.id) });
  }

  if (path === 'logout' && method === 'POST') {
    const token = cookie(req, 'sid');
    if (token) await db.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256(token)).run();
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
  }

  if (path === 'auth/google' && method === 'GET') return googleStart(url, env);
  if (path === 'auth/google/callback' && method === 'GET') return googleCallback(req, url, env, db);

  if (path === 'rangliste' && method === 'GET') return rangliste(db, req, url);

  // Ab hier nur für Angemeldete
  const me = await currentUser(db, req);
  if (!me) return fail('Nicht angemeldet', 401);

  if (path === 'progress' && method === 'GET') {
    const r = await db.prepare('SELECT data, updated FROM progress WHERE user_id=?').bind(me.id).first();
    return json({ data: r ? JSON.parse(r.data) : null, updated: r ? r.updated : 0 });
  }

  if (path === 'progress' && (method === 'PUT' || method === 'POST')) {
    const text = await req.text();
    if (text.length > 100000) return fail('Spielstand zu groß', 413);
    let data;
    try { data = JSON.parse(text).data; } catch { return fail('Ungültiger Spielstand'); }
    if (!data || typeof data !== 'object' || Array.isArray(data)) return fail('Ungültiger Spielstand');
    const now = Date.now();
    await db.prepare(`INSERT INTO progress(user_id,data,updated) VALUES(?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET data=excluded.data, updated=excluded.updated`)
      .bind(me.id, JSON.stringify(data), now).run();
    return json({ ok: true, updated: now });
  }

  if (path === 'name' && method === 'POST') {
    const [name, err] = checkName((await body(req)).name);
    if (err) return fail(err);
    const taken = await db.prepare('SELECT id FROM users WHERE name_key=?').bind(name.toLowerCase()).first();
    if (taken && taken.id !== me.id) return fail('Diesen Namen gibt es schon', 409);
    await db.prepare('UPDATE users SET name=?, name_key=? WHERE id=?').bind(name, name.toLowerCase(), me.id).run();
    return json({ user: { ...publicUser(me), name } });
  }

  if (path === 'password' && method === 'POST') {
    const b = await body(req);
    const row = await db.prepare('SELECT pass FROM users WHERE id=?').bind(me.id).first();
    if (row.pass && !await checkPassword(String(b.old || ''), row.pass)) return fail('Altes Passwort falsch', 401);
    const pw = String(b.password || '');
    if (pw.length < 8 || pw.length > 128) return fail('Passwort: mindestens 8 Zeichen');
    await db.prepare('UPDATE users SET pass=? WHERE id=?').bind(await hashPassword(pw), me.id).run();
    return json({ user: { ...publicUser(me), passwort: true } });
  }

  if (path === 'account' && method === 'DELETE') {
    await db.batch([
      db.prepare('DELETE FROM progress WHERE user_id=?').bind(me.id),
      db.prepare('DELETE FROM sessions WHERE user_id=?').bind(me.id),
      db.prepare('DELETE FROM users WHERE id=?').bind(me.id),
    ]);
    return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0) });
  }

  return fail('Nicht gefunden', 404);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try { return await api(req, env, url); }
      catch (e) { console.error(e); return fail('Serverfehler', 500); }
    }
    return env.ASSETS.fetch(req);
  },
};
