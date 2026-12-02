/* OneDoor registry: saves applications to a local SQL database (SQLite) and serves the app.
   No dependencies. Needs Node 22.5 or newer (uses the built-in node:sqlite module).

     node server/server.js            then open http://localhost:8787
     STAFF_KEY=choose-a-secret PORT=8787 node server/server.js

   Applicant API                         Staff API (send the key as header x-staff-key or ?key=)
     POST /api/applications                GET   /api/staff/applications
     GET  /api/applications/:id            PATCH /api/staff/applications/:id   {status, note}
     PUT  /api/applications/:id            GET   /api/staff/stats
                                           GET   /api/staff/export.csv
   Staff screen: /staff                                                                      */
'use strict';
const http = require('node:http'), fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), os = require('node:os');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.join(__dirname, '..');
const PORT = Number(process.env.PORT || 8787);
const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
// The staff key comes from STAFF_KEY, or is made once and kept in server/data/staff-key.txt (never committed).
function staffKey() {
  if (process.env.STAFF_KEY) return process.env.STAFF_KEY;
  const f = path.join(DATA_DIR, 'staff-key.txt');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(6).toString('hex') + '\n', { mode: 0o600 });
  return fs.readFileSync(f, 'utf8').trim();
}
const STAFF_KEY = staffKey();
const ALLOW_ORIGIN = process.env.ALLOW_ORIGIN || '';          // set to your site's address if the app is hosted elsewhere
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'data', 'onedoor.sqlite');
const STATUSES = ['received', 'review', 'lender', 'approved', 'declined', 'paid'];

fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
const db = new DatabaseSync(DB_FILE);
db.exec(`
  CREATE TABLE IF NOT EXISTS applications (
    id           TEXT PRIMARY KEY,          -- application ID given to the applicant, e.g. OD-7K3M-9QTX
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'received',
    channel      TEXT NOT NULL DEFAULT 'web',   -- web | helper | phone
    country      TEXT, language TEXT,
    sector       TEXT, region TEXT, need TEXT, disaster TEXT,
    amount_band  TEXT, sales_band TEXT, collateral TEXT, bank TEXT,
    top_match    TEXT, top_match_name TEXT, matches INTEGER NOT NULL DEFAULT 0,
    papers_missing INTEGER NOT NULL DEFAULT 0,
    contact_name TEXT, contact_phone TEXT,
    staff_note   TEXT,
    data         TEXT NOT NULL                 -- the full application file (onedoor.application/v1) as JSON
  );
  CREATE INDEX IF NOT EXISTS applications_status ON applications(status);
  CREATE INDEX IF NOT EXISTS applications_bank ON applications(bank);
  CREATE TABLE IF NOT EXISTS signups (
    id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, household TEXT, language TEXT, channel TEXT
  );
  CREATE TABLE IF NOT EXISTS help_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, message TEXT, language TEXT, application_id TEXT, status TEXT NOT NULL DEFAULT 'open'
  );
  CREATE TABLE IF NOT EXISTS history (
    id INTEGER PRIMARY KEY AUTOINCREMENT, application_id TEXT NOT NULL, at TEXT NOT NULL, event TEXT NOT NULL, detail TEXT
  );
`);

for (const [col, def] of [['recipient', "TEXT NOT NULL DEFAULT 'OneDoor team'"], ['contact_pref', 'TEXT'], ['staff_note', 'TEXT']]) {
  if (!db.prepare('PRAGMA table_info(help_requests)').all().some(c => c.name === col)) db.exec(`ALTER TABLE help_requests ADD COLUMN ${col} ${def}`);
}
const HELP_STATUSES = ['open', 'contacted', 'done'];

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';        // no 0/O or 1/I, so an ID survives being read over the phone
function newId() {
  for (;;) {
    const b = crypto.randomBytes(8); let s = '';
    for (let i = 0; i < 8; i++) s += ALPHABET[b[i] % ALPHABET.length];
    const id = 'OD-' + s.slice(0, 4) + '-' + s.slice(4);
    if (!db.prepare('SELECT 1 FROM applications WHERE id = ?').get(id)) return id;
  }
}
const cleanId = s => String(s || '').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 12);
const str = (v, n) => (v == null ? null : String(v).slice(0, n || 200));
const now = () => new Date().toISOString();

function columns(body) {
  const app = body.application || {}, a = app.answers || {}, m = (app.matches || [])[0] || {}, c = body.contact || {};
  const missing = Object.values(app.papers || {}).filter(v => v === 'lost' || v === 'never').length;
  return {
    channel: ['web', 'helper', 'phone'].includes(body.channel) ? body.channel : 'web',
    country: str(app.country, 40), language: str(app.language, 8),
    sector: str(a.sector, 40), region: str(a.region, 80), need: str(a.need, 40), disaster: str(a.disaster, 8),
    amount_band: str(a.amountBand, 16), sales_band: str(a.salesBand, 16), collateral: str(a.collateral, 16), bank: str(a.bank, 40),
    top_match: str(m.id, 40), top_match_name: str(m.name, 200), matches: (app.matches || []).length, papers_missing: missing,
    contact_name: str(c.name, 120), contact_phone: str(c.phone, 40), data: JSON.stringify(app)
  };
}
function valid(body) {
  if (!body || typeof body !== 'object') return 'Send a JSON object.';
  if (!body.application || body.application.schema !== 'onedoor.application/v1') return 'application must follow onedoor.application/v1.';
  if (body.consent !== true) return 'Consent is required to save an application.';
  const c = body.contact || {};
  if (!String(c.name || '').trim()) return 'A contact name is required.';
  if (String(c.phone || '').replace(/\D/g, '').length < 7) return 'A contact phone number is required.';
  return null;
}
const log = (id, event, detail) => db.prepare('INSERT INTO history (application_id, at, event, detail) VALUES (?,?,?,?)').run(id, now(), event, detail || null);
const publicView = r => ({ id: r.id, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at, application: JSON.parse(r.data), contact: { name: r.contact_name || '', phone: r.contact_phone || '' } });

// ---- PDF of a saved application, rebuilt from the stored file with the same engine the phone uses ----
const Engine = require('../engine.js'), Pdf = require('../pdf.js');
const EN = JSON.parse(fs.readFileSync(path.join(ROOT, 'i18n', 'en.json'), 'utf8'));
const tr = (k, v) => { const s = EN[k]; return s == null ? k : s.replace(/\{(\w+)\}/g, (m, n) => (v && v[n] != null ? v[n] : m)); };
function applicationPdf(row) {
  const app = JSON.parse(row.data), a0 = app.answers || {};
  const file = path.join(ROOT, 'countries', String(app.country || 'jamaica').replace(/[^a-z0-9-]/g, '') + '.json');
  const country = JSON.parse(fs.readFileSync(fs.existsSync(file) ? file : path.join(ROOT, 'countries', 'jamaica.json'), 'utf8'));
  const a = Engine.validAnswers(Engine.fields(country, tr), { sector: a0.sector, disaster: a0.disaster, need: a0.need, amount: a0.amountBand, sales: a0.salesBand, years: a0.yearsBand, collateral: a0.collateral, bank: a0.bank, region: a0.region });
  const papers = app.papers || {}, lost = [], missing = [];
  Object.keys(papers).forEach(k => { if (papers[k] === 'lost') { lost.push(k); missing.push(k); } else if (papers[k] === 'never') missing.push(k); });
  const x = { lost, missing, vouchers: (app.vouchers || []).map(v => String(v).slice(0, 160)) };
  const doc = Engine.applicationDocument(country, a, Engine.matchProducts(country, a), Engine.matchGrants(country, a), x, tr,
    { id: row.id, name: row.contact_name, phone: row.contact_phone, story: app.story, other: app.other, date: String(row.created_at).slice(0, 10) });
  doc.splice(3, 0, { style: 'p', text: 'Status: ' + row.status + (row.staff_note ? '   |   Staff note: ' + row.staff_note : '') });
  return Pdf.make(doc);
}

// ---- HTTP ---------------------------------------------------------------------------------------
const TYPES = { '.jpg': 'image/jpeg', '.m4a': 'audio/mp4', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json' };
const STATIC = /^\/(index\.html|app\.js|engine\.js|pdf\.js|sw\.js|manifest\.webmanifest|i18n\/[a-z]{2}\.json|assets\/[a-z0-9-]+\.(jpg|m4a)|countries\/[a-z0-9-]+\.json)$/;
function send(res, code, body, type) {
  const h = { 'Content-Type': type || 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
  if (ALLOW_ORIGIN) { h['Access-Control-Allow-Origin'] = ALLOW_ORIGIN; h['Access-Control-Allow-Headers'] = 'content-type, x-staff-key'; h['Access-Control-Allow-Methods'] = 'GET, POST, PUT, PATCH, OPTIONS'; }
  res.writeHead(code, h); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 64 * 1024) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (e) { reject(new Error('bad json')); } });
    req.on('error', reject);
  });
}
const isStaff = (req, url) => { const k = req.headers['x-staff-key'] || url.searchParams.get('key') || ''; return k.length === STAFF_KEY.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(STAFF_KEY)); };
const csv = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), p = url.pathname;
  try {
    if (req.method === 'OPTIONS') return send(res, 204, '');
    if (p === '/' || p === '/index.html') return send(res, 200, fs.readFileSync(path.join(ROOT, 'index.html')), TYPES['.html']);
    if (p === '/config.js') return send(res, 200, "window.ONEDOOR_CONFIG = { country: '" + (process.env.COUNTRY || 'jamaica') + "', readerEndpoint: '', look: 'reef', apiBase: '/api' };", TYPES['.js']);
    if (p === '/staff') return send(res, 200, fs.readFileSync(path.join(__dirname, 'staff.html')), TYPES['.html']);
    if (req.method === 'GET' && STATIC.test(p)) {
      const f = path.join(ROOT, p); if (!fs.existsSync(f)) return send(res, 404, { error: 'Not found' });
      const buf = fs.readFileSync(f), type = TYPES[path.extname(f)] || 'application/octet-stream';
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
      if (range && (range[1] || range[2])) {   // iPhones ask for audio in byte ranges and will not play without this
        let start = range[1] ? Number(range[1]) : buf.length - Number(range[2]);
        let end = range[1] && range[2] ? Number(range[2]) : buf.length - 1;
        start = Math.max(0, start); end = Math.min(buf.length - 1, end);
        if (start > end) { res.writeHead(416, { 'Content-Range': 'bytes */' + buf.length }); return res.end(); }
        res.writeHead(206, { 'Content-Type': type, 'Content-Range': 'bytes ' + start + '-' + end + '/' + buf.length, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, 'Cache-Control': 'no-store' });
        return res.end(buf.subarray(start, end + 1));
      }
      res.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': buf.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return res.end(buf);
    }

    if (p === '/api/applications' && req.method === 'POST') {
      const body = await readBody(req), err = valid(body); if (err) return send(res, 400, { error: err });
      const id = newId(), c = columns(body), t = now();
      db.prepare(`INSERT INTO applications (id, created_at, updated_at, status, channel, country, language, sector, region, need, disaster, amount_band, sales_band, collateral, bank, top_match, top_match_name, matches, papers_missing, contact_name, contact_phone, data)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .run(id, t, t, 'received', c.channel, c.country, c.language, c.sector, c.region, c.need, c.disaster, c.amount_band, c.sales_band, c.collateral, c.bank, c.top_match, c.top_match_name, c.matches, c.papers_missing, c.contact_name, c.contact_phone, c.data);
      log(id, 'created', c.channel);
      return send(res, 201, { id, status: 'received' });
    }
    if (p === '/api/help' && req.method === 'POST') {
      const b = await readBody(req);
      if (!String(b.name || '').trim() || String(b.phone || '').replace(/\D/g, '').length < 7) return send(res, 400, { error: 'A name and phone number are required.' });
      db.prepare('INSERT INTO help_requests (created_at, name, phone, message, language, application_id, recipient, contact_pref) VALUES (?,?,?,?,?,?,?,?)').run(now(), str(b.name, 120), str(b.phone, 40), str(b.message, 300), str(b.language, 8), b.applicationId ? cleanId(b.applicationId) : null, str(b.to, 80) || 'OneDoor team', ['call', 'whatsapp', 'text'].includes(b.how) ? b.how : 'call');
      return send(res, 201, { ok: true });
    }
    if (p === '/api/signups' && req.method === 'POST') {
      const b = await readBody(req);
      if (b.consent !== true) return send(res, 400, { error: 'Consent is required.' });
      if (!String(b.name || '').trim() || String(b.phone || '').replace(/\D/g, '').length < 7) return send(res, 400, { error: 'A name and phone number are required.' });
      db.prepare('INSERT INTO signups (created_at, name, phone, household, language, channel) VALUES (?,?,?,?,?,?)').run(now(), str(b.name, 120), str(b.phone, 40), str(b.family, 8), str(b.language, 8), ['web', 'helper', 'phone'].includes(b.channel) ? b.channel : 'web');
      return send(res, 201, { ok: true });
    }
    let m = p.match(/^\/api\/applications\/([A-Za-z0-9-]{1,14})$/);
    if (m && req.method === 'GET') {
      const r = db.prepare('SELECT * FROM applications WHERE id = ?').get(cleanId(m[1]));
      return r ? send(res, 200, publicView(r)) : send(res, 404, { error: 'No application with that ID.' });
    }
    if (m && req.method === 'PUT') {
      const id = cleanId(m[1]), body = await readBody(req), err = valid(body); if (err) return send(res, 400, { error: err });
      const r = db.prepare('SELECT status FROM applications WHERE id = ?').get(id); if (!r) return send(res, 404, { error: 'No application with that ID.' });
      const c = columns(body);
      db.prepare(`UPDATE applications SET updated_at=?, language=?, sector=?, region=?, need=?, disaster=?, amount_band=?, sales_band=?, collateral=?, bank=?, top_match=?, top_match_name=?, matches=?, papers_missing=?, contact_name=?, contact_phone=?, data=? WHERE id=?`)
        .run(now(), c.language, c.sector, c.region, c.need, c.disaster, c.amount_band, c.sales_band, c.collateral, c.bank, c.top_match, c.top_match_name, c.matches, c.papers_missing, c.contact_name, c.contact_phone, c.data, id);
      log(id, 'edited by applicant');
      return send(res, 200, { id, status: r.status });
    }

    if (p.startsWith('/api/staff/')) {
      if (!isStaff(req, url)) return send(res, 401, { error: 'Staff key required.' });
      if (p === '/api/staff/applications' && req.method === 'GET') {
        const rows = db.prepare('SELECT id, created_at, updated_at, status, channel, sector, region, need, disaster, amount_band, sales_band, collateral, bank, top_match_name, matches, papers_missing, contact_name, contact_phone, staff_note FROM applications ORDER BY created_at DESC LIMIT 500').all();
        return send(res, 200, { statuses: STATUSES, applications: rows });
      }
      if (p === '/api/staff/stats' && req.method === 'GET') {
        const group = col => db.prepare(`SELECT COALESCE(${col}, 'not given') AS k, COUNT(*) AS n FROM applications GROUP BY 1 ORDER BY n DESC`).all();
        return send(res, 200, {
          total: db.prepare('SELECT COUNT(*) AS n FROM applications').get().n,
          signups: db.prepare('SELECT COUNT(*) AS n FROM signups').get().n,
          helpOpen: db.prepare("SELECT COUNT(*) AS n FROM help_requests WHERE status = 'open'").get().n,
          noMatch: db.prepare('SELECT COUNT(*) AS n FROM applications WHERE matches = 0').get().n,
          papersMissing: db.prepare('SELECT COUNT(*) AS n FROM applications WHERE papers_missing > 0').get().n,
          byStatus: group('status'), byRegion: group('region'), bySector: group('sector'), byChannel: group('channel'), byProgramme: group('top_match_name')
        });
      }
      if (p === '/api/staff/help' && req.method === 'GET') return send(res, 200, { statuses: HELP_STATUSES, requests: db.prepare('SELECT * FROM help_requests ORDER BY id DESC LIMIT 500').all() });
      const hm = p.match(/^\/api\/staff\/help\/(\d+)$/);
      if (hm && req.method === 'PATCH') {
        const b = await readBody(req);
        if (!db.prepare('SELECT id FROM help_requests WHERE id = ?').get(Number(hm[1]))) return send(res, 404, { error: 'No such request.' });
        if (HELP_STATUSES.includes(b.status)) db.prepare('UPDATE help_requests SET status = ? WHERE id = ?').run(b.status, Number(hm[1]));
        if (typeof b.note === 'string') db.prepare('UPDATE help_requests SET staff_note = ? WHERE id = ?').run(str(b.note, 300), Number(hm[1]));
        return send(res, 200, { ok: true });
      }
      if (p === '/api/staff/help.csv' && req.method === 'GET') {
        const cols = ['id', 'created_at', 'recipient', 'name', 'phone', 'contact_pref', 'message', 'language', 'application_id', 'status', 'staff_note'];
        const rows = db.prepare('SELECT ' + cols.join(', ') + ' FROM help_requests ORDER BY id').all();
        return send(res, 200, cols.join(',') + '\n' + rows.map(r => cols.map(k => csv(r[k])).join(',')).join('\n') + '\n', 'text/csv; charset=utf-8');
      }
      if (p === '/api/staff/signups.csv' && req.method === 'GET') {
        const cols = ['id', 'created_at', 'name', 'phone', 'household', 'language', 'channel'];
        const rows = db.prepare('SELECT ' + cols.join(', ') + ' FROM signups ORDER BY id').all();
        return send(res, 200, cols.join(',') + '\n' + rows.map(r => cols.map(k => csv(r[k])).join(',')).join('\n') + '\n', 'text/csv; charset=utf-8');
      }
      if (p === '/api/staff/export.csv' && req.method === 'GET') {
        const cols = ['id', 'created_at', 'updated_at', 'status', 'channel', 'sector', 'region', 'need', 'disaster', 'amount_band', 'sales_band', 'collateral', 'bank', 'top_match_name', 'matches', 'papers_missing', 'contact_name', 'contact_phone', 'staff_note'];
        const rows = db.prepare('SELECT ' + cols.join(', ') + ' FROM applications ORDER BY created_at').all();
        return send(res, 200, cols.join(',') + '\n' + rows.map(r => cols.map(k => csv(r[k])).join(',')).join('\n') + '\n', 'text/csv; charset=utf-8');
      }
      m = p.match(/^\/api\/staff\/applications\/([A-Za-z0-9-]{1,14})\.pdf$/);
      if (m && req.method === 'GET') {
        const r = db.prepare('SELECT * FROM applications WHERE id = ?').get(cleanId(m[1])); if (!r) return send(res, 404, { error: 'Not found' });
        return send(res, 200, Buffer.from(applicationPdf(r)), 'application/pdf');
      }
      m = p.match(/^\/api\/staff\/applications\/([A-Za-z0-9-]{1,14})$/);
      if (m && req.method === 'GET') {
        const r = db.prepare('SELECT * FROM applications WHERE id = ?').get(cleanId(m[1])); if (!r) return send(res, 404, { error: 'Not found' });
        return send(res, 200, Object.assign(publicView(r), { note: r.staff_note || '', history: db.prepare('SELECT at, event, detail FROM history WHERE application_id = ? ORDER BY id').all(r.id) }));
      }
      if (m && req.method === 'PATCH') {
        const id = cleanId(m[1]), body = await readBody(req);
        const r = db.prepare('SELECT status FROM applications WHERE id = ?').get(id); if (!r) return send(res, 404, { error: 'Not found' });
        const status = STATUSES.includes(body.status) ? body.status : r.status;
        db.prepare('UPDATE applications SET status = ?, staff_note = COALESCE(?, staff_note), updated_at = ? WHERE id = ?').run(status, body.note == null ? null : str(body.note, 500), now(), id);
        if (status !== r.status) log(id, 'status', r.status + ' -> ' + status);
        return send(res, 200, { id, status });
      }
    }
    return send(res, 404, { error: 'Not found' });
  } catch (e) {
    return send(res, e.message === 'too large' ? 413 : e.message === 'bad json' ? 400 : 500, { error: e.message === 'too large' || e.message === 'bad json' ? e.message : 'Server error' });
  }
});

if (require.main === module) {
  server.listen(PORT, () => {
    const ips = Object.values(os.networkInterfaces()).flat().filter(i => i && i.family === 'IPv4' && !i.internal).map(i => i.address);
    console.log('OneDoor registry running');
    console.log('  App on this computer:  http://localhost:' + PORT);
    ips.forEach(ip => console.log('  App for phones on the same Wi-Fi:  http://' + ip + ':' + PORT));
    console.log('  Staff screen:          http://localhost:' + PORT + '/staff');
    console.log('  Staff key:             ' + (process.env.STAFF_KEY ? 'from STAFF_KEY' : 'in server/data/staff-key.txt'));
    console.log('  Database file:         ' + DB_FILE);
  });
}
module.exports = { server, db };
