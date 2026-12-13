const major = Number(process.versions.node.split('.')[0]);
if (major < 22) {
  console.error(`\nThis site needs Node.js 22 or newer (you have ${process.versions.node}).`);
  console.error('Install the latest LTS from https://nodejs.org or run: brew install node\n');
  process.exit(1);
}

const express = require('express');
const path = require('node:path');
const { db, hashPassword, verifyPassword } = require('./lib/db');
const { login, logout, requireAdmin, invalidateOtherSessions } = require('./lib/auth');
const { CATEGORIES } = require('./lib/site');
const pages = require('./lib/pages');
const admin = require('./lib/adminPages');
const ugc = require('./lib/ugc');

const app = express();
const PORT = process.env.PORT || 3000;
const { SITE } = require('./lib/site');
const SECURE_COOKIES = SITE.url.startsWith('https');

app.disable('x-powered-by');
app.set('trust proxy', 1); // correct client IPs behind nginx/Render/Railway etc.

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; " +
    "script-src 'self' https://cdn.jsdelivr.net; " +
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; " +
    "font-src https://fonts.gstatic.com; " +
    "img-src 'self' data: blob:; " +
    "media-src 'self' blob:; " +
    "connect-src 'self'; " +
    "base-uri 'self'; form-action 'self'; frame-ancestors 'self'; object-src 'none'");
  if (SECURE_COOKIES) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

// Tiny in-memory rate limiter (per IP per route)
const rlBuckets = new Map();
function rateLimit(name, max, windowMs) {
  return (req, res, next) => {
    const key = `${name}:${req.ip}`;
    const now = Date.now();
    let b = rlBuckets.get(key);
    if (!b || now > b.reset) { b = { count: 0, reset: now + windowMs }; rlBuckets.set(key, b); }
    if (++b.count > max) return res.status(429).json({ error: 'Too many requests — please try again later.' });
    if (rlBuckets.size > 5000) { // keep memory bounded
      for (const [k, v] of rlBuckets) if (now > v.reset) rlBuckets.delete(k);
    }
    next();
  };
}

// Tiny cookie parser (no dependency needed) — must run before any auth check
app.use((req, res, next) => {
  req.cookies = {};
  (req.headers.cookie || '').split(';').forEach(p => {
    const i = p.indexOf('=');
    if (i > 0) { try { req.cookies[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); } catch { /* ignore malformed cookie */ } }
  });
  next();
});

// Blog editor image upload (own 30mb body parser, registered before the global 2mb one)
const fs = require('node:fs');
app.post('/api/admin/upload-image', requireAdmin, express.json({ limit: '30mb' }), (req, res) => {
  const { filename, data } = req.body || {};
  const m = /^data:image\/(png|jpe?g|webp|gif);base64,(.+)$/.exec(String(data || ''));
  if (!m) return res.status(400).json({ error: 'Unsupported image type — use JPG, PNG, WEBP or GIF.' });
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  // Verify magic bytes match the claimed type (don't trust the data-URL label)
  const head = Buffer.from(m[2].slice(0, 24), 'base64');
  const magicOk =
    (ext === 'jpg' && head[0] === 0xFF && head[1] === 0xD8 && head[2] === 0xFF) ||
    (ext === 'png' && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4E && head[3] === 0x47) ||
    (ext === 'gif' && head.slice(0, 4).toString('latin1') === 'GIF8') ||
    (ext === 'webp' && head.slice(0, 4).toString('latin1') === 'RIFF' && head.slice(8, 12).toString('latin1') === 'WEBP');
  if (!magicOk) return res.status(400).json({ error: 'File content does not match its image type.' });
  const safe = String(filename || 'image').toLowerCase()
    .replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'image';
  const dir = path.join(__dirname, 'public', 'images', 'uploads');
  fs.mkdirSync(dir, { recursive: true });
  const name = `${Date.now().toString(36)}-${safe}.${ext}`;
  fs.writeFileSync(path.join(dir, name), Buffer.from(m[2], 'base64'));
  res.json({ ok: true, url: `/images/uploads/${name}` });
});

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false }));

app.use(express.static(path.join(__dirname, 'public'), {
  extensions: false,
  setHeaders(res, filePath) {
    // photos can cache long; css/js revalidate every load so updates show immediately
    if (/\.(jpe?g|png|svg|webp)$/i.test(filePath)) res.setHeader('Cache-Control', 'public, max-age=604800');
    else res.setHeader('Cache-Control', 'no-cache');
  }
}));

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const today = () => new Date().toISOString().slice(0, 10);

/* ---- Timeslot rules: sessions are 2h, hourly starts 9:00-16:00, day ends 18:00 ---- */
const DAY_OPEN = 540, DAY_CLOSE = 1080, SESSION_MIN = 120, STEP = 60;
const validClientStart = s => Number.isInteger(s) && s >= DAY_OPEN && s + SESSION_MIN <= DAY_CLOSE && (s - DAY_OPEN) % STEP === 0;

function expirePendingHolds() { // pending client requests auto-release after 7 days
  db.prepare(`DELETE FROM bookings WHERE status='pending' AND created_at < datetime('now','-7 days')`).run();
}
function hasOverlap(date, s, e, excludeId = 0) {
  return !!db.prepare(
    `SELECT 1 FROM bookings WHERE date=? AND id!=? AND start_min < ? AND end_min > ? LIMIT 1`
  ).get(date, excludeId, e, s);
}

/* ---------------- Public pages ---------------- */

app.get('/', (req, res) => res.send(pages.home()));

app.get('/portfolio', (req, res) => res.redirect('/'));

app.get('/portfolio/:slug', (req, res, next) => {
  const cat = CATEGORIES.find(c => c.slug === req.params.slug);
  if (!cat) return next();
  res.send(pages.gallery(cat));
});

app.get('/blog', (req, res) => {
  const posts = db.prepare(
    `SELECT title, slug, excerpt, cover, published_at FROM posts
     WHERE status='published' ORDER BY published_at DESC`).all();
  res.send(pages.blogList(posts));
});

app.get('/blog/:slug', (req, res, next) => {
  const post = db.prepare(`SELECT * FROM posts WHERE slug=? AND status='published'`).get(req.params.slug);
  if (!post) return next();
  res.send(pages.blogPost(post));
});

app.get('/about', (req, res) => res.send(pages.about()));

app.get('/contact', (req, res) => res.send(pages.contact()));

app.get('/ugc', (req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.send(pages.ugc({
    comingSoon: ugc.isComingSoon(),
    videos: ugc.listPublished()
  }));
});

// Uploaded videos stay in data/uploads/ugc. Range responses let players scrub.
app.get('/media/ugc/:filename', (req, res) => ugc.serveMedia(req, res));

/* ---------------- Public APIs ---------------- */

// Availability for a month: busy intervals per date (no detail about who/what)
app.get('/api/availability', (req, res) => {
  const month = String(req.query.month || '');
  if (!/^\d{4}-\d{2}$/.test(month)) return res.status(400).json({ error: 'month must be YYYY-MM' });
  expirePendingHolds();
  const rows = db.prepare(
    `SELECT date, start_min AS s, end_min AS e FROM bookings WHERE date LIKE ? || '-%' ORDER BY date, s`).all(month);
  const busy = {};
  rows.forEach(r => { (busy[r.date] = busy[r.date] || []).push([r.s, r.e]); });
  res.json({ month, busy, open: DAY_OPEN, close: DAY_CLOSE, session: SESSION_MIN, step: STEP });
});

// Contact form: message + optional pending 2h hold (date and time are optional together)
app.post('/api/contact', rateLimit('contact', 6, 60 * 60 * 1000), (req, res) => {
  // Honeypot: real visitors never fill this hidden field; bots do. Pretend success, store nothing.
  if (req.body && String(req.body.website || '').trim() !== '') return res.json({ ok: true });
  const { name, email, phone, session_type, message, date } = req.body || {};
  const start = req.body && req.body.start != null ? Number(req.body.start) : null;
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'Please enter your name.' });
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email))) return res.status(400).json({ error: 'Please enter a valid email.' });
  if (!message || !String(message).trim()) return res.status(400).json({ error: 'Please write a short message.' });
  let requestedDate = null, requestedStart = null;
  if (date) {
    if (!ISO_DATE.test(date)) return res.status(400).json({ error: 'Invalid date.' });
    if (date <= today()) return res.status(400).json({ error: 'Please pick a future date.' });
    if (start == null) return res.status(400).json({ error: 'Please pick a time slot for your chosen date (or clear the date).' });
    if (!validClientStart(start)) return res.status(400).json({ error: 'Invalid time slot.' });
    expirePendingHolds();
    if (hasOverlap(date, start, start + SESSION_MIN))
      return res.status(409).json({ error: 'Sorry, that time has just been taken — please pick another slot.' });
    requestedDate = date; requestedStart = start;
  }
  const msg = db.prepare(
    `INSERT INTO messages (name, email, phone, session_type, message, requested_date, requested_start)
     VALUES (?,?,?,?,?,?,?)`)
    .run(String(name).trim().slice(0, 120), String(email).trim().slice(0, 200),
         String(phone || '').trim().slice(0, 40), String(session_type || '').slice(0, 60),
         String(message).trim().slice(0, 4000), requestedDate, requestedStart);
  if (requestedDate) {
    db.prepare(`INSERT INTO bookings (date, start_min, end_min, kind, status, message_id, note) VALUES (?,?,?,?,?,?,?)`)
      .run(requestedDate, requestedStart, requestedStart + SESSION_MIN, 'client', 'pending',
           msg.lastInsertRowid, `Request from ${String(name).trim().slice(0, 60)}`);
  }
  res.json({ ok: true });
});

/* ---------------- Admin pages ---------------- */

app.get('/admin', (req, res) => {
  const { getAdmin } = require('./lib/auth');
  if (getAdmin(req.cookies.tcp_session)) return res.redirect('/admin/dashboard');
  res.send(admin.loginPage());
});

// Per-username lockout (defeats distributed guessing that rotates IPs)
const userFails = new Map();
function userLocked(username) {
  const f = userFails.get(username);
  return f && f.count >= 20 && Date.now() < f.reset;
}
function recordFail(username) {
  const now = Date.now();
  let f = userFails.get(username);
  if (!f || now > f.reset) f = { count: 0, reset: now + 15 * 60 * 1000 };
  f.count++; userFails.set(username, f);
}

app.post('/admin/login', rateLimit('login', 8, 15 * 60 * 1000), (req, res) => {
  const username = String(req.body.username || '').slice(0, 80);
  if (userLocked(username))
    return res.status(429).send(admin.loginPage('Too many failed attempts for this account — try again in 15 minutes.'));
  const token = login(username, String(req.body.password || ''));
  if (!token) {
    recordFail(username);
    return res.status(401).send(admin.loginPage('Wrong username or password.'));
  }
  userFails.delete(username);
  res.setHeader('Set-Cookie',
    `tcp_session=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=43200${SECURE_COOKIES ? '; Secure' : ''}`);
  res.redirect('/admin/dashboard');
});

// Forced password change (account still on the default password)
app.get('/admin/change-password', requireAdmin, (req, res) => {
  if (!req.admin) return; // requireAdmin handled it
  res.send(admin.changePasswordPage());
});
app.post('/admin/change-password', requireAdmin, (req, res) => {
  const { current, next: nextPw, repeat } = req.body || {};
  const row = db.prepare('SELECT * FROM admins WHERE id=?').get(req.admin.id);
  try {
    if (!verifyPassword(String(current || ''), row.salt, row.pass_hash))
      return res.status(400).send(admin.changePasswordPage('Current password is wrong.'));
  } catch { return res.status(400).send(admin.changePasswordPage('Current password is wrong.')); }
  if (!nextPw || String(nextPw).length < 12)
    return res.status(400).send(admin.changePasswordPage('New password must be at least 12 characters.'));
  if (nextPw !== repeat)
    return res.status(400).send(admin.changePasswordPage('New passwords do not match.'));
  if (String(nextPw) === 'candid2026' || String(nextPw) === String(current))
    return res.status(400).send(admin.changePasswordPage('Pick a genuinely new password.'));
  const { salt, hash } = hashPassword(String(nextPw));
  db.prepare('UPDATE admins SET pass_hash=?, salt=?, force_pw_change=0 WHERE id=?').run(hash, salt, req.admin.id);
  invalidateOtherSessions(req.admin.id, req.cookies.tcp_session);
  res.redirect('/admin/dashboard');
});

app.get('/admin/logout', (req, res) => {
  logout(req.cookies.tcp_session);
  res.setHeader('Set-Cookie', 'tcp_session=; HttpOnly; Path=/; Max-Age=0');
  res.redirect('/admin');
});

app.get('/admin/dashboard', requireAdmin, (req, res) => res.send(admin.dashboard(
  req.admin.username, req.admin.prev_login, { ugcComingSoon: ugc.isComingSoon() }
)));
app.get('/admin/blog/new', requireAdmin, (req, res) => res.send(admin.editor(null)));
app.get('/admin/blog/edit/:id', requireAdmin, (req, res, next) => {
  const post = db.prepare('SELECT * FROM posts WHERE id=?').get(Number(req.params.id));
  if (!post) return next();
  res.send(admin.editor(post));
});

/* ---------------- Admin APIs ---------------- */
const api = express.Router();
api.use(requireAdmin);

// Messages
api.get('/messages', (req, res) => {
  expirePendingHolds();
  const rows = db.prepare(
    `SELECT m.*, b.id AS booking_id, b.status AS booking_status, b.date AS booking_date,
            b.start_min AS booking_start, b.end_min AS booking_end
     FROM messages m LEFT JOIN bookings b ON b.message_id = m.id
     ORDER BY m.created_at DESC`).all();
  res.json(rows);
});
api.post('/messages/:id/read', (req, res) => {
  db.prepare(`UPDATE messages SET status='read' WHERE id=?`).run(Number(req.params.id));
  res.json({ ok: true });
});
api.delete('/messages/:id', (req, res) => {
  const id = Number(req.params.id);
  db.prepare(`DELETE FROM bookings WHERE message_id=? AND status='pending'`).run(id);
  db.prepare('DELETE FROM messages WHERE id=?').run(id);
  res.json({ ok: true });
});

// Bookings / calendar — ?month=YYYY-MM or ?from=YYYY-MM-DD&to=YYYY-MM-DD (for week view)
api.get('/bookings', (req, res) => {
  expirePendingHolds();
  const sel = `SELECT b.*, m.name AS client_name, m.email AS client_email
               FROM bookings b LEFT JOIN messages m ON m.id = b.message_id`;
  const month = String(req.query.month || '');
  if (/^\d{4}-\d{2}$/.test(month)) {
    return res.json(db.prepare(`${sel} WHERE b.date LIKE ? || '-%' ORDER BY b.date, b.start_min`).all(month));
  }
  const from = String(req.query.from || ''), to = String(req.query.to || '');
  if (ISO_DATE.test(from) && ISO_DATE.test(to)) {
    return res.json(db.prepare(`${sel} WHERE b.date >= ? AND b.date <= ? ORDER BY b.date, b.start_min`).all(from, to));
  }
  res.status(400).json({ error: 'Pass ?month=YYYY-MM or ?from&to dates' });
});
// Admin block: single slot, custom range, or whole day
api.post('/bookings', (req, res) => {
  const { date, note } = req.body || {};
  let s = Number(req.body?.start_min ?? DAY_OPEN), e = Number(req.body?.end_min ?? DAY_CLOSE);
  if (!ISO_DATE.test(String(date || ''))) return res.status(400).json({ error: 'Invalid date' });
  if (!Number.isInteger(s) || !Number.isInteger(e) || s < DAY_OPEN || e > DAY_CLOSE || s >= e ||
      (s - DAY_OPEN) % STEP !== 0 || (e - DAY_OPEN) % STEP !== 0)
    return res.status(400).json({ error: 'Times must be on the hour between 9:00 and 18:00.' });
  if (hasOverlap(date, s, e)) return res.status(409).json({ error: 'That time overlaps an existing booking.' });
  db.prepare(`INSERT INTO bookings (date, start_min, end_min, kind, status, note) VALUES (?,?,?,'admin','booked',?)`)
    .run(date, s, e, String(note || 'Blocked by admin').slice(0, 200));
  res.json({ ok: true });
});
api.post('/bookings/:id/confirm', (req, res) => {
  db.prepare(`UPDATE bookings SET status='booked' WHERE id=?`).run(Number(req.params.id));
  res.json({ ok: true });
});
api.delete('/bookings/:id', (req, res) => {
  db.prepare('DELETE FROM bookings WHERE id=?').run(Number(req.params.id));
  res.json({ ok: true });
});

// Blog posts
function slugify(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120) || 'post';
}
api.get('/posts', (req, res) => {
  res.json(db.prepare(
    `SELECT id, title, slug, excerpt, cover, status, created_at, updated_at, published_at
     FROM posts ORDER BY COALESCE(published_at, updated_at) DESC`).all());
});
api.post('/posts', (req, res) => {
  const { id, title, slug, excerpt, cover, content, publish } = req.body || {};
  if (!title || !String(title).trim()) return res.status(400).json({ error: 'A title is required.' });
  let finalSlug = slugify(slug || title);
  const clash = db.prepare('SELECT id FROM posts WHERE slug=?').get(finalSlug);
  if (clash && clash.id !== Number(id || 0)) finalSlug += '-' + Date.now().toString(36);
  const now = new Date().toISOString();
  if (id) {
    const existing = db.prepare('SELECT * FROM posts WHERE id=?').get(Number(id));
    if (!existing) return res.status(404).json({ error: 'Post not found' });
    const status = publish ? 'published' : existing.status;
    const publishedAt = publish ? (existing.published_at || now) : existing.published_at;
    db.prepare(
      `UPDATE posts SET title=?, slug=?, excerpt=?, cover=?, content=?, status=?, updated_at=?, published_at=? WHERE id=?`)
      .run(String(title).slice(0, 200), finalSlug, String(excerpt || '').slice(0, 300),
           String(cover || '').slice(0, 500), String(content || ''), status, now, publishedAt, Number(id));
    return res.json({ ok: true, id: Number(id), slug: finalSlug, status });
  }
  const status = publish ? 'published' : 'draft';
  const r = db.prepare(
    `INSERT INTO posts (title, slug, excerpt, cover, content, status, published_at)
     VALUES (?,?,?,?,?,?,?)`)
    .run(String(title).slice(0, 200), finalSlug, String(excerpt || '').slice(0, 300),
         String(cover || '').slice(0, 500), String(content || ''), status, publish ? now : null);
  res.json({ ok: true, id: Number(r.lastInsertRowid), slug: finalSlug, status });
});
api.post('/posts/:id/unpublish', (req, res) => {
  db.prepare(`UPDATE posts SET status='draft' WHERE id=?`).run(Number(req.params.id));
  res.json({ ok: true });
});
api.post('/posts/:id/publish', (req, res) => {
  db.prepare(`UPDATE posts SET status='published', published_at=COALESCE(published_at, ?) WHERE id=?`)
    .run(new Date().toISOString(), Number(req.params.id));
  res.json({ ok: true });
});
api.delete('/posts/:id', (req, res) => {
  db.prepare('DELETE FROM posts WHERE id=?').run(Number(req.params.id));
  res.json({ ok: true });
});

// Portfolio photo visibility
api.get('/photos', (req, res) => {
  const { CATEGORIES, galleryImages } = require('./lib/site');
  const out = CATEGORIES.map(c => {
    const hidden = new Set(db.prepare('SELECT file FROM hidden_photos WHERE category=?').all(c.slug).map(r => r.file));
    return {
      category: c.slug, label: c.label,
      photos: galleryImages(c.slug).map(im => ({ file: im.file, hidden: hidden.has(im.file) }))
    };
  });
  res.json(out);
});
api.post('/photos/toggle', (req, res) => {
  const { category, file, hidden } = req.body || {};
  const { CATEGORIES, galleryImages } = require('./lib/site');
  if (!CATEGORIES.some(c => c.slug === category)) return res.status(400).json({ error: 'Unknown category' });
  if (!galleryImages(category).some(im => im.file === file)) return res.status(400).json({ error: 'Unknown photo' });
  if (hidden) db.prepare('INSERT OR IGNORE INTO hidden_photos (category, file) VALUES (?,?)').run(category, file);
  else db.prepare('DELETE FROM hidden_photos WHERE category=? AND file=?').run(category, file);
  res.json({ ok: true });
});

// Settings
api.post('/password', (req, res) => {
  const { current, next } = req.body || {};
  const row = db.prepare('SELECT * FROM admins WHERE id=?').get(req.admin.id);
  try {
    if (!verifyPassword(String(current || ''), row.salt, row.pass_hash))
      return res.status(400).json({ error: 'Current password is wrong.' });
  } catch { return res.status(400).json({ error: 'Current password is wrong.' }); }
  if (!next || String(next).length < 12) return res.status(400).json({ error: 'New password must be at least 12 characters.' });
  if (String(next) === 'candid2026') return res.status(400).json({ error: 'Pick a genuinely new password.' });
  const { salt, hash } = hashPassword(String(next));
  db.prepare('UPDATE admins SET pass_hash=?, salt=?, force_pw_change=0 WHERE id=?').run(hash, salt, req.admin.id);
  invalidateOtherSessions(req.admin.id, req.cookies.tcp_session);
  res.json({ ok: true });
});

function ugcId(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    res.status(400).json({ error: 'Unknown video.' });
    return null;
  }
  return id;
}
function ugcWrite(req, res, save) {
  ugc.readMultipart(req).then(parsed => {
    res.json({ ok: true, ...save(parsed) });
  }).catch(err => ugc.sendError(res, err));
}

api.get('/ugc', (req, res) => {
  res.json({
    coming_soon: ugc.isComingSoon(),
    categories: ugc.CATEGORIES,
    videos: ugc.listAdmin()
  });
});
api.post('/ugc/settings', (req, res) => {
  ugc.setComingSoon(!!(req.body && req.body.coming_soon));
  res.json({ ok: true, coming_soon: ugc.isComingSoon() });
});
api.post('/ugc/reorder', (req, res) => {
  const id = Number(req.body && req.body.id);
  if (!Number.isInteger(id) || id < 1) return res.status(400).json({ error: 'Unknown video.' });
  try {
    res.json({ ok: true, ...ugc.moveVideo(id, req.body && req.body.direction) });
  } catch (err) { ugc.sendError(res, err); }
});
api.post('/ugc', rateLimit('ugc-upload', 40, 60 * 60 * 1000), (req, res) => {
  ugcWrite(req, res, parsed => ugc.createVideo(parsed));
});
api.post('/ugc/:id/publish', (req, res) => {
  const id = ugcId(req, res);
  if (!id) return;
  try {
    if (!ugc.setStatus(id, 'published')) return res.status(404).json({ error: 'That video was not found.' });
    res.json({ ok: true });
  } catch (err) { ugc.sendError(res, err); }
});
api.post('/ugc/:id/unpublish', (req, res) => {
  const id = ugcId(req, res);
  if (!id) return;
  try {
    if (!ugc.setStatus(id, 'draft')) return res.status(404).json({ error: 'That video was not found.' });
    res.json({ ok: true });
  } catch (err) { ugc.sendError(res, err); }
});
api.post('/ugc/:id', rateLimit('ugc-upload', 40, 60 * 60 * 1000), (req, res) => {
  const id = ugcId(req, res);
  if (!id) return;
  ugcWrite(req, res, parsed => ugc.updateVideo(id, parsed));
});
api.delete('/ugc/:id', (req, res) => {
  const id = ugcId(req, res);
  if (!id) return;
  if (!ugc.removeVideo(id)) return res.status(404).json({ error: 'That video was not found.' });
  res.json({ ok: true });
});

app.use('/api/admin', api);

/* ---------------- SEO: robots + sitemap ---------------- */
app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(`User-agent: *\nDisallow: /admin\nDisallow: /api\nSitemap: ${SITE.url}/sitemap.xml\n`);
});
app.get('/sitemap.xml', (req, res) => {
  const staticPages = ['/', '/about', '/blog', '/ugc', '/contact', ...CATEGORIES.map(c => `/portfolio/${c.slug}`)];
  const posts = db.prepare(`SELECT slug, updated_at FROM posts WHERE status='published'`).all();
  const urls = [
    ...staticPages.map(p => `<url><loc>${SITE.url}${p}</loc></url>`),
    ...posts.map(p => `<url><loc>${SITE.url}/blog/${p.slug}</loc><lastmod>${(p.updated_at || '').slice(0, 10)}</lastmod></url>`)
  ].join('');
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`);
});

/* ---------------- 404 + error handling ---------------- */
app.use((req, res) => res.status(404).send(pages.notFound()));

// Never leak stack traces; JSON errors for API routes, friendly page elsewhere
app.use((err, req, res, next) => {
  console.error(new Date().toISOString(), err.message);
  const code = err.type === 'entity.too.large' ? 413 : (err.status || 500);
  if ((req.originalUrl || '').startsWith('/api/')) {
    return res.status(code).json({ error: code === 413 ? 'Request too large.' : 'Something went wrong — please try again.' });
  }
  res.status(code).send(pages.notFound());
});

process.on('uncaughtException', err => { console.error('FATAL', err); process.exit(1); });
process.on('unhandledRejection', err => { console.error('FATAL (rejection)', err); process.exit(1); });

const server = app.listen(PORT, () => console.log(`The Candid People running at ${SITE.url} (port ${PORT})`));
// Large UGC uploads need longer than Node's default request timeout.
server.requestTimeout = 20 * 60 * 1000;
server.headersTimeout = 21 * 60 * 1000;
