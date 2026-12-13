// UGC videos live in data/uploads/ugc, next to data/site.db.
// That directory is gitignored, so a Hostinger deploy of the repo does not wipe uploads.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const busboy = require('busboy');
const { db } = require('./db');

const UGC_DIR = path.join(__dirname, '..', 'data', 'uploads', 'ugc');
const TMP_DIR = path.join(__dirname, '..', 'data', 'uploads', 'ugc-tmp');
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const MAX_THUMB_BYTES = 8 * 1024 * 1024;
// Busboy marks a file as truncated when it lands exactly on the limit, so allow a little headroom
// and enforce 100 MB ourselves from the finished file size.
const PARSE_LIMIT = MAX_VIDEO_BYTES + 1024 * 1024;

const CATEGORIES = [
  { slug: 'food-recipes', label: 'Food & Recipes' },
  { slug: 'coffee-beverages', label: 'Coffee & Beverages' },
  { slug: 'restaurants-hospitality', label: 'Restaurants & Hospitality' },
  { slug: 'kitchen-home', label: 'Kitchen & Home' },
  { slug: 'lifestyle-seasonal', label: 'Lifestyle & Seasonal' }
];

const PLACEHOLDERS = [
  {
    category: 'food-recipes', title: 'On the stand', image: '/images/food/thumb/food-32.jpg',
    content_style: 'Recipe storytelling', deliverables: '30-sec vertical video', skills: 'Preparation, styling, plating'
  },
  {
    category: 'coffee-beverages', title: 'Cardamom chai', image: '/images/food/thumb/food-05.jpg',
    content_style: 'Recipe storytelling', deliverables: '30-sec vertical video', skills: 'Preparation, styling'
  },
  {
    category: 'restaurants-hospitality', title: 'The lunch plate', image: '/images/food/thumb/food-15.jpg',
    content_style: 'Aesthetic B-roll', deliverables: '30-sec vertical video', skills: 'Styling, plating'
  },
  {
    category: 'kitchen-home', title: 'Fresh loaf', image: '/images/food/thumb/food-08.jpg',
    content_style: 'Product demo', deliverables: '30-sec vertical video', skills: 'Preparation, product placement'
  },
  {
    category: 'lifestyle-seasonal', title: 'Holiday cookies', image: '/images/food/thumb/food-18.jpg',
    content_style: 'Aesthetic B-roll', deliverables: '30-sec vertical video', skills: 'Styling, gifting'
  },
  {
    category: 'food-recipes', title: 'Rose cake', image: '/images/food/thumb/food-01.jpg',
    content_style: 'Aesthetic B-roll', deliverables: '15-sec vertical video', skills: 'Styling, plating'
  },
  {
    category: 'coffee-beverages', title: 'A cold pour', image: '/images/food/thumb/food-03.jpg',
    content_style: 'Aesthetic B-roll', deliverables: '15-sec vertical video', skills: 'Product placement, styling'
  },
  {
    category: 'restaurants-hospitality', title: 'From the pass', image: '/images/food/thumb/food-12.jpg',
    content_style: 'Voiceover', deliverables: '30-sec vertical video', skills: 'Styling, preparation'
  },
  {
    category: 'kitchen-home', title: 'Lid off', image: '/images/food/thumb/food-22.jpg',
    content_style: 'Unboxing', deliverables: '20-sec vertical video', skills: 'Product placement, styling'
  },
  {
    category: 'lifestyle-seasonal', title: 'Family moments', image: '/images/family/thumb/family-08.jpg',
    content_style: 'Voiceover', deliverables: '30-sec vertical video', skills: 'Styling, editing'
  }
];

const MIME = {
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp'
};

const URL_HOSTS = ['instagram.com', 'tiktok.com', 'youtube.com', 'youtu.be'];

class UgcError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

function ensureDirs() {
  fs.mkdirSync(UGC_DIR, { recursive: true });
  fs.mkdirSync(TMP_DIR, { recursive: true });
}

function sweepTmp() {
  try {
    const now = Date.now();
    for (const name of fs.readdirSync(TMP_DIR)) {
      const full = path.join(TMP_DIR, name);
      const st = fs.statSync(full);
      if (now - st.mtimeMs > 24 * 60 * 60 * 1000) fs.rmSync(full, { force: true });
    }
  } catch { /* a missing tmp dir is created on the next upload */ }
}

try {
  ensureDirs();
  sweepTmp();
} catch (err) {
  console.error('Could not prepare the UGC upload directory:', err.message);
}

function categoryLabel(slug) {
  const found = CATEGORIES.find(c => c.slug === slug);
  return found ? found.label : slug;
}

function safeName(raw) {
  const name = String(raw || '');
  if (!/^[a-z0-9][a-z0-9._-]{0,80}$/i.test(name)) return null;
  if (name.includes('..')) return null;
  return name;
}

function resolveStored(name) {
  const safe = safeName(name);
  if (!safe) return null;
  const root = path.resolve(UGC_DIR);
  const full = path.resolve(root, safe);
  if (!full.startsWith(root + path.sep)) return null;
  return full;
}

function mediaUrl(name) {
  return safeName(name) ? `/media/ugc/${name}` : '';
}

function unlinkStored(name) {
  const full = resolveStored(name);
  if (!full) return;
  try { fs.rmSync(full, { force: true }); } catch { /* already gone */ }
}

function isComingSoon() {
  const row = db.prepare(`SELECT value FROM site_settings WHERE key = 'ugc_coming_soon'`).get();
  return !row || row.value !== '0';
}

function setComingSoon(on) {
  db.prepare(
    `INSERT INTO site_settings (key, value) VALUES ('ugc_coming_soon', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`
  ).run(on ? '1' : '0');
}

function toAdmin(row) {
  return {
    id: row.id,
    title: row.title,
    brand: row.brand,
    category: row.category,
    caption: row.caption,
    content_style: row.content_style || '',
    deliverables: row.deliverables || '',
    skills: row.skills || '',
    external_url: row.external_url || '',
    status: row.status,
    sort_order: row.sort_order,
    has_video: !!row.video_filename,
    has_thumb: !!row.thumb_filename,
    video_url: mediaUrl(row.video_filename),
    thumb_url: mediaUrl(row.thumb_filename),
    created_at: row.created_at,
    updated_at: row.updated_at
  };
}

function toPublic(row) {
  return {
    id: row.id,
    title: row.title,
    brand: row.brand || '',
    category: row.category,
    label: categoryLabel(row.category),
    caption: row.caption || '',
    content_style: row.content_style || '',
    deliverables: row.deliverables || '',
    skills: row.skills || '',
    video: mediaUrl(row.video_filename),
    thumb: mediaUrl(row.thumb_filename),
    external_url: row.external_url || ''
  };
}

function listAdmin() {
  return db.prepare(`SELECT * FROM ugc_videos ORDER BY sort_order ASC, id ASC`).all().map(toAdmin);
}

function listPublished() {
  return db.prepare(
    `SELECT * FROM ugc_videos WHERE status = 'published' ORDER BY sort_order ASC, id ASC`
  ).all().map(toPublic).filter(v => v.video || v.external_url);
}

function cleanTitle(value) {
  const title = String(value || '').replace(/\s+/g, ' ').trim();
  if (!title) throw new UgcError('A title is required.');
  if (title.length > 160) throw new UgcError('Titles need to be 160 characters or fewer.');
  return title;
}

function cleanBrand(value) {
  const brand = String(value || '').replace(/\s+/g, ' ').trim();
  if (brand.length > 120) throw new UgcError('Brand names need to be 120 characters or fewer.');
  return brand;
}

function cleanCaption(value) {
  const caption = String(value || '').replace(/\r\n/g, '\n').trim();
  if (caption.length > 600) throw new UgcError('Captions need to be 600 characters or fewer.');
  return caption;
}

function cleanLine(value, max, label) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  if (text.length > max) throw new UgcError(`${label} needs to be ${max} characters or fewer.`);
  return text;
}

function cleanContext(fields) {
  return {
    content_style: cleanLine(fields.content_style, 160, 'Content style'),
    deliverables: cleanLine(fields.deliverables, 160, 'Deliverables'),
    skills: cleanLine(fields.skills, 240, 'Skills')
  };
}

function cleanCategory(value) {
  const slug = String(value || '').trim();
  if (!CATEGORIES.some(c => c.slug === slug)) throw new UgcError('Choose a category.');
  return slug;
}

function hostOk(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  return URL_HOSTS.some(allowed => host === allowed || host.endsWith('.' + allowed));
}

function cleanUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  let url;
  try { url = new URL(raw); } catch {
    throw new UgcError('That link is not a valid URL. Use a full https:// address.');
  }
  if (url.protocol !== 'https:') throw new UgcError('Links need to start with https://');
  if (url.username || url.password) throw new UgcError('That link is not valid.');
  if (!hostOk(url.hostname)) throw new UgcError('Use an Instagram, TikTok, or YouTube link.');
  const href = url.toString();
  if (href.length > 500) throw new UgcError('That link is too long.');
  return href;
}

function statusFrom(fields, fallback) {
  if (!fields || fields.publish == null || fields.publish === '') return fallback;
  if (fields.publish === '1' || fields.publish === 'true') return 'published';
  if (fields.publish === '0' || fields.publish === 'false') return 'draft';
  throw new UgcError('Unknown publish value.');
}

function sniffImage(head) {
  if (head[0] === 0xFF && head[1] === 0xD8 && head[2] === 0xFF) return 'jpg';
  if (head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4E && head[3] === 0x47) return 'png';
  if (head.slice(0, 4).toString('latin1') === 'RIFF' && head.slice(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

function sniffVideo(head, originalName) {
  const at = head.indexOf('ftyp');
  if (at >= 4 && at <= 12) {
    const brand = head.slice(at + 4, at + 8).toString('latin1');
    const mov = /\.mov$/i.test(originalName || '') || brand.startsWith('qt');
    return mov ? 'mov' : 'mp4';
  }
  if (head[0] === 0x1A && head[1] === 0x45 && head[2] === 0xDF && head[3] === 0xA3) return 'webm';
  return null;
}

function readHead(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(32);
    const n = fs.readSync(fd, buf, 0, 32, 0);
    return buf.subarray(0, n);
  } finally {
    fs.closeSync(fd);
  }
}

function newStoredName(prefix, ext) {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(6).toString('hex')}.${ext}`;
}

function discardTemp(file) {
  if (!file || file.moved) return;
  file.moved = true;
  try { fs.rmSync(file.tmp, { force: true }); } catch { /* ignore */ }
}

function takeTemp(file, kind) {
  if (!file) return null;
  try {
    if (file.tooBig) {
      throw new UgcError(kind === 'video'
        ? 'That video is over 100 MB. Export a smaller file and try again.'
        : 'Cover images must be under 8 MB.');
    }
    let stat;
    try { stat = fs.statSync(file.tmp); } catch { return null; }
    if (!stat.size) return null;
    if (kind === 'video' && stat.size > MAX_VIDEO_BYTES) {
      throw new UgcError('That video is over 100 MB. Export a smaller file and try again.');
    }
    if (kind === 'thumb' && stat.size > MAX_THUMB_BYTES) {
      throw new UgcError('Cover images must be under 8 MB.');
    }
    const head = readHead(file.tmp);
    const ext = kind === 'video' ? sniffVideo(head, file.filename) : sniffImage(head);
    if (!ext || !MIME[ext]) {
      throw new UgcError(kind === 'video'
        ? 'Use an MP4, MOV, or WebM video.'
        : 'Cover images need to be JPG, PNG, or WEBP.');
    }
    const name = newStoredName(kind === 'video' ? 'v' : 't', ext);
    const dest = path.join(UGC_DIR, name);
    fs.renameSync(file.tmp, dest);
    file.moved = true;
    return name;
  } finally {
    if (file && !file.moved) {
      try { fs.rmSync(file.tmp, { force: true }); } catch { /* ignore */ }
    }
  }
}

function readMultipart(req) {
  const type = String(req.headers['content-type'] || '');
  if (!/^multipart\/form-data\b/i.test(type)) {
    return Promise.reject(new UgcError('Upload the video as a file, not as JSON.'));
  }
  ensureDirs();
  return new Promise((resolve, reject) => {
    let settled = false;
    const fields = {};
    const files = {};
    const writes = [];
    const fail = (err) => {
      if (settled) return;
      settled = true;
      for (const file of Object.values(files)) discardTemp(file);
      reject(err instanceof UgcError ? err : new UgcError('Could not read that upload. Please try again.'));
    };
    let bb;
    try {
      bb = busboy({
        headers: req.headers,
        limits: { files: 4, fileSize: PARSE_LIMIT, fields: 24, fieldSize: 16 * 1024, parts: 32 }
      });
    } catch {
      fail(new UgcError('Upload the video as a file, not as JSON.'));
      return;
    }
    bb.on('field', (name, val, info) => {
      if (info && info.valueTruncated) {
        fail(new UgcError('One of the text fields is too long.'));
        return;
      }
      if (fields[name] === undefined) fields[name] = val;
    });
    bb.on('file', (name, stream, info) => {
      if ((name !== 'video' && name !== 'thumb') || !info.filename || files[name]) {
        stream.resume();
        return;
      }
      const tmp = path.join(TMP_DIR, crypto.randomBytes(16).toString('hex'));
      const rec = { tmp, filename: info.filename, tooBig: false, moved: false };
      files[name] = rec;
      const out = fs.createWriteStream(tmp);
      stream.on('limit', () => { rec.tooBig = true; });
      stream.pipe(out);
      const pending = new Promise((res, rej) => {
        out.on('finish', res);
        out.on('error', rej);
        stream.on('error', rej);
      });
      pending.catch(() => fail(new UgcError('Could not store that file. Check that the server has free disk space.', 507)));
      writes.push(pending);
    });
    bb.on('error', () => fail(new UgcError('Could not read that upload. Please try again.')));
    bb.on('fieldsLimit', () => fail(new UgcError('That form is too large.')));
    bb.on('finish', () => {
      Promise.all(writes).then(() => {
        if (settled) {
          for (const file of Object.values(files)) discardTemp(file);
          return;
        }
        settled = true;
        resolve({ fields, video: files.video || null, thumb: files.thumb || null });
      }).catch(() => fail(new UgcError('Could not store that file. Check that the server has free disk space.', 507)));
    });
    req.on('aborted', () => fail(new UgcError('Upload was interrupted. Please try again.')));
    req.pipe(bb);
  });
}

function cleanupNew(videoName, thumbName, parsed) {
  if (videoName) unlinkStored(videoName);
  if (thumbName) unlinkStored(thumbName);
  if (parsed) {
    discardTemp(parsed.video);
    discardTemp(parsed.thumb);
  }
}

function createVideo(parsed) {
  let videoName = null;
  let thumbName = null;
  try {
    const fields = parsed.fields || {};
    const title = cleanTitle(fields.title);
    const brand = cleanBrand(fields.brand);
    const category = cleanCategory(fields.category);
    const caption = cleanCaption(fields.caption);
    const context = cleanContext(fields);
    const external = cleanUrl(fields.external_url);
    const status = statusFrom(fields, 'draft');
    videoName = takeTemp(parsed.video, 'video');
    thumbName = takeTemp(parsed.thumb, 'thumb');
    if (!videoName && !external) {
      throw new UgcError('Add a video file or an Instagram, TikTok, or YouTube link.');
    }
    const sort = Number(db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS n FROM ugc_videos').get().n) + 1;
    const info = db.prepare(
      `INSERT INTO ugc_videos
        (title, brand, category, caption, content_style, deliverables, skills,
         video_filename, thumb_filename, external_url, sort_order, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      title, brand, category, caption, context.content_style, context.deliverables, context.skills,
      videoName || '', thumbName || '', external, sort, status
    );
    return { id: Number(info.lastInsertRowid), status };
  } catch (err) {
    cleanupNew(videoName, thumbName, parsed);
    throw err;
  }
}

function updateVideo(id, parsed) {
  const existing = db.prepare('SELECT * FROM ugc_videos WHERE id = ?').get(id);
  if (!existing) throw new UgcError('That video was not found.', 404);
  let videoName = null;
  let thumbName = null;
  try {
    const fields = parsed.fields || {};
    const title = cleanTitle(fields.title);
    const brand = cleanBrand(fields.brand);
    const category = cleanCategory(fields.category);
    const caption = cleanCaption(fields.caption);
    const context = cleanContext(fields);
    const external = cleanUrl(fields.external_url);
    const status = statusFrom(fields, existing.status);
    videoName = takeTemp(parsed.video, 'video');
    thumbName = takeTemp(parsed.thumb, 'thumb');
    const nextVideo = videoName || existing.video_filename || '';
    const nextThumb = thumbName || existing.thumb_filename || '';
    if (!nextVideo && !external) {
      throw new UgcError('Add a video file or an Instagram, TikTok, or YouTube link.');
    }
    if (status === 'published' && !nextVideo && !external) {
      throw new UgcError('Add a video file or a link before publishing.');
    }
    db.prepare(
      `UPDATE ugc_videos
       SET title = ?, brand = ?, category = ?, caption = ?, content_style = ?, deliverables = ?, skills = ?,
           video_filename = ?, thumb_filename = ?, external_url = ?, status = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      title, brand, category, caption, context.content_style, context.deliverables, context.skills,
      nextVideo, nextThumb, external, status, id
    );
    if (videoName && existing.video_filename && existing.video_filename !== videoName) unlinkStored(existing.video_filename);
    if (thumbName && existing.thumb_filename && existing.thumb_filename !== thumbName) unlinkStored(existing.thumb_filename);
    return { id, status };
  } catch (err) {
    cleanupNew(videoName, thumbName, parsed);
    throw err;
  }
}

function setStatus(id, status) {
  if (status !== 'draft' && status !== 'published') throw new UgcError('Unknown status.');
  const row = db.prepare('SELECT id, video_filename, external_url FROM ugc_videos WHERE id = ?').get(id);
  if (!row) return false;
  if (status === 'published' && !row.video_filename && !row.external_url) {
    throw new UgcError('Add a video file or a link before publishing.');
  }
  db.prepare(`UPDATE ugc_videos SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(status, id);
  return true;
}

function removeVideo(id) {
  const row = db.prepare('SELECT * FROM ugc_videos WHERE id = ?').get(id);
  if (!row) return false;
  db.prepare('DELETE FROM ugc_videos WHERE id = ?').run(id);
  unlinkStored(row.video_filename);
  unlinkStored(row.thumb_filename);
  return true;
}

function moveVideo(id, direction) {
  if (direction !== 'up' && direction !== 'down') throw new UgcError('Unknown direction.');
  const ids = db.prepare('SELECT id FROM ugc_videos ORDER BY sort_order ASC, id ASC').all().map(r => r.id);
  const index = ids.indexOf(id);
  if (index < 0) throw new UgcError('That video was not found.', 404);
  const swapWith = direction === 'up' ? index - 1 : index + 1;
  if (swapWith < 0 || swapWith >= ids.length) return { moved: false };
  const current = ids[index];
  ids[index] = ids[swapWith];
  ids[swapWith] = current;
  db.exec('BEGIN');
  try {
    const stmt = db.prepare('UPDATE ugc_videos SET sort_order = ? WHERE id = ?');
    ids.forEach((vid, order) => stmt.run(order, vid));
    db.exec('COMMIT');
  } catch (err) {
    try { db.exec('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  }
  return { moved: true };
}

function fileAccess(name) {
  const rows = db.prepare(
    'SELECT status FROM ugc_videos WHERE video_filename = ? OR thumb_filename = ?'
  ).all(name, name);
  if (!rows.length) return 'missing';
  if (rows.some(r => r.status === 'published')) return 'public';
  return 'draft';
}

function parseRange(header, size) {
  if (!header) return null;
  const first = String(header).trim().split(',')[0].trim();
  const match = /^bytes=(\d*)-(\d*)$/i.exec(first);
  if (!match || (match[1] === '' && match[2] === '')) return null;
  let start;
  let end;
  if (match[1] === '') {
    const suffix = parseInt(match[2], 10);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(size - suffix, 0);
    end = size - 1;
  } else {
    start = parseInt(match[1], 10);
    end = match[2] === '' ? size - 1 : parseInt(match[2], 10);
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || start >= size) {
    return { unsatisfiable: true };
  }
  return { start, end: Math.min(end, size - 1) };
}

// Byte-range streaming so Safari, iOS, and desktop players can scrub.
function serveMedia(req, res) {
  const name = safeName(req.params.filename);
  if (!name) {
    res.status(400).type('text/plain').end('Bad filename');
    return;
  }
  const access = fileAccess(name);
  if (access === 'missing') {
    res.status(404).type('text/plain').end('Not found');
    return;
  }
  if (access === 'draft') {
    // Read-only session check. getAdmin() also deletes expired rows, which would write on every scrub.
    const token = req.cookies && req.cookies.tcp_session;
    const session = token && db.prepare(
      'SELECT 1 AS ok FROM sessions WHERE token = ? AND expires > ?'
    ).get(token, Date.now());
    if (!session) {
      res.status(404).type('text/plain').end('Not found');
      return;
    }
  }
  const full = resolveStored(name);
  const ext = name.split('.').pop().toLowerCase();
  const mime = MIME[ext];
  if (!full || !mime) {
    res.status(404).type('text/plain').end('Not found');
    return;
  }
  let stat;
  try { stat = fs.statSync(full); } catch {
    res.status(404).type('text/plain').end('Not found');
    return;
  }
  if (!stat.isFile()) {
    res.status(404).type('text/plain').end('Not found');
    return;
  }
  const size = stat.size;
  const range = parseRange(req.headers.range, size);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', `inline; filename="${name}"`);
  res.setHeader('Cache-Control', access === 'public' ? 'public, max-age=3600' : 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (range && range.unsatisfiable) {
    res.status(416).setHeader('Content-Range', `bytes */${size}`).end();
    return;
  }
  if (req.method === 'HEAD') {
    if (range) {
      res.status(206);
      res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
      res.setHeader('Content-Length', String(range.end - range.start + 1));
    } else {
      res.status(200);
      res.setHeader('Content-Length', String(size));
    }
    res.end();
    return;
  }
  let stream;
  if (range) {
    res.status(206);
    res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
    res.setHeader('Content-Length', String(range.end - range.start + 1));
    stream = fs.createReadStream(full, { start: range.start, end: range.end });
  } else {
    res.status(200);
    res.setHeader('Content-Length', String(size));
    stream = fs.createReadStream(full);
  }
  const done = () => { try { stream.destroy(); } catch { /* ignore */ } };
  res.on('close', done);
  stream.on('error', () => {
    if (!res.headersSent) res.status(500).end();
    else res.destroy();
  });
  stream.pipe(res);
}

function sendError(res, err) {
  if (res.headersSent) return;
  const status = err && Number.isInteger(err.status) ? err.status : 500;
  if (!err || !err.status) console.error(new Date().toISOString(), 'UGC', err && err.stack ? err.stack : err);
  res.status(status).json({
    error: err && err.status ? err.message : 'Something went wrong. Please try again.'
  });
}

module.exports = {
  CATEGORIES,
  PLACEHOLDERS,
  categoryLabel,
  isComingSoon,
  setComingSoon,
  listAdmin,
  listPublished,
  readMultipart,
  createVideo,
  updateVideo,
  setStatus,
  removeVideo,
  moveVideo,
  serveMedia,
  sendError
};
