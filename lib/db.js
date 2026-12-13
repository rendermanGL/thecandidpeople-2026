// SQLite database (built-in node:sqlite, no native deps)
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

const dataDir = path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(path.join(dataDir, 'site.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS admins (
    id INTEGER PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    pass_hash TEXT NOT NULL,
    salt TEXT NOT NULL,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    admin_id INTEGER NOT NULL,
    expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    session_type TEXT,
    message TEXT NOT NULL,
    requested_date TEXT,
    status TEXT DEFAULT 'new',           -- new | read
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS bookings (
    id INTEGER PRIMARY KEY,
    date TEXT NOT NULL,                  -- YYYY-MM-DD
    start_min INTEGER NOT NULL DEFAULT 540,   -- minutes from midnight (540 = 9:00)
    end_min INTEGER NOT NULL DEFAULT 1080,    -- 1080 = 18:00
    kind TEXT DEFAULT 'client',          -- client | admin
    status TEXT DEFAULT 'pending',       -- pending | booked
    note TEXT,
    message_id INTEGER REFERENCES messages(id) ON DELETE SET NULL,
    created_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_bookings_date ON bookings(date);
  CREATE TABLE IF NOT EXISTS hidden_photos (
    category TEXT NOT NULL,
    file TEXT NOT NULL,
    PRIMARY KEY (category, file)
  );
  CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    content TEXT DEFAULT '',
    excerpt TEXT DEFAULT '',
    cover TEXT DEFAULT '',
    status TEXT DEFAULT 'draft',         -- draft | published
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    published_at TEXT
  );
  -- UGC portfolio. Additive only: the tables above are never rebuilt here.
  CREATE TABLE IF NOT EXISTS ugc_videos (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    brand TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'food-recipes',
    caption TEXT NOT NULL DEFAULT '',
    content_style TEXT NOT NULL DEFAULT '',
    deliverables TEXT NOT NULL DEFAULT '',
    skills TEXT NOT NULL DEFAULT '',
    video_filename TEXT NOT NULL DEFAULT '',
    thumb_filename TEXT NOT NULL DEFAULT '',
    external_url TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
  );
  CREATE INDEX IF NOT EXISTS idx_ugc_videos_status ON ugc_videos(status, sort_order);
  CREATE TABLE IF NOT EXISTS site_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  INSERT OR IGNORE INTO site_settings (key, value) VALUES ('ugc_coming_soon', '1');
`);

// ---- Migrations for databases created before the timeslot system ----
const bookingCols = db.prepare(`PRAGMA table_info(bookings)`).all().map(c => c.name);
if (!bookingCols.includes('start_min')) {
  // Old schema had UNIQUE(date) and no times — rebuild the table
  db.exec(`
    ALTER TABLE bookings RENAME TO bookings_old;
    CREATE TABLE bookings (
      id INTEGER PRIMARY KEY,
      date TEXT NOT NULL,
      start_min INTEGER NOT NULL DEFAULT 540,
      end_min INTEGER NOT NULL DEFAULT 1080,
      kind TEXT DEFAULT 'client',
      status TEXT DEFAULT 'pending',
      note TEXT,
      message_id INTEGER REFERENCES messages(id) ON DELETE SET NULL,
      created_at TEXT DEFAULT (datetime('now'))
    );
    INSERT INTO bookings (id, date, start_min, end_min, kind, status, note, message_id, created_at)
      SELECT id, date, 540, 1080,
             CASE WHEN message_id IS NULL THEN 'admin' ELSE 'client' END,
             status, note, message_id, created_at
      FROM bookings_old;
    DROP TABLE bookings_old;
    CREATE INDEX IF NOT EXISTS idx_bookings_date ON bookings(date);
  `);
  console.log('Migrated bookings to timeslot schema (old full-day bookings kept as 9:00-18:00).');
}
const messageCols = db.prepare(`PRAGMA table_info(messages)`).all().map(c => c.name);
if (!messageCols.includes('requested_start')) {
  db.exec(`ALTER TABLE messages ADD COLUMN requested_start INTEGER`);
}
const ugcCols = db.prepare(`PRAGMA table_info(ugc_videos)`).all().map(c => c.name);
for (const col of ['content_style', 'deliverables', 'skills']) {
  if (!ugcCols.includes(col)) {
    db.exec(`ALTER TABLE ugc_videos ADD COLUMN ${col} TEXT NOT NULL DEFAULT ''`);
  }
}
// Earlier drafts of this feature used a broader set of category slugs.
const ugcCategoryMap = {
  lifestyle: 'lifestyle-seasonal',
  'food-beverage': 'food-recipes',
  'family-kids': 'lifestyle-seasonal',
  'product-demos': 'kitchen-home'
};
const remapCategory = db.prepare('UPDATE ugc_videos SET category = ? WHERE category = ?');
for (const [from, to] of Object.entries(ugcCategoryMap)) remapCategory.run(to, from);

const adminCols = db.prepare(`PRAGMA table_info(admins)`).all().map(c => c.name);
if (!adminCols.includes('force_pw_change')) {
  db.exec(`ALTER TABLE admins ADD COLUMN force_pw_change INTEGER DEFAULT 0`);
  db.exec(`ALTER TABLE admins ADD COLUMN last_login TEXT`);
  db.exec(`ALTER TABLE admins ADD COLUMN prev_login TEXT`);
}

function hashPassword(password, salt) {
  salt = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}
function verifyPassword(password, salt, hash) {
  const candidate = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(candidate, 'hex'), Buffer.from(hash, 'hex'));
}

// Seed default admin on first run. If the well-known default password is used,
// the account is flagged and the admin is forced to change it at first login.
const adminCount = db.prepare('SELECT COUNT(*) AS n FROM admins').get().n;
if (adminCount === 0) {
  const seedPw = process.env.ADMIN_PASSWORD || 'candid2026';
  const isDefault = !process.env.ADMIN_PASSWORD ? 1 : 0;
  const { salt, hash } = hashPassword(seedPw);
  db.prepare('INSERT INTO admins (username, pass_hash, salt, force_pw_change) VALUES (?, ?, ?, ?)')
    .run(process.env.ADMIN_USERNAME || 'admin', hash, salt, isDefault);
  console.log(isDefault
    ? 'Seeded default admin (admin / candid2026) — a password change will be REQUIRED at first login.'
    : 'Seeded admin user from ADMIN_PASSWORD env var.');
}

// Existing databases: if any account still uses the well-known default, force a change
for (const a of db.prepare('SELECT * FROM admins WHERE force_pw_change = 0').all()) {
  try {
    if (verifyPassword('candid2026', a.salt, a.pass_hash)) {
      db.prepare('UPDATE admins SET force_pw_change = 1 WHERE id = ?').run(a.id);
      console.log(`Admin "${a.username}" is still on the default password — change will be required at next login.`);
    }
  } catch { /* ignore */ }
}

module.exports = { db, hashPassword, verifyPassword };
