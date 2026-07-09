const crypto = require('node:crypto');
const { db, verifyPassword } = require('./db');

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

function login(username, password) {
  const admin = db.prepare('SELECT * FROM admins WHERE username = ?').get(username);
  if (!admin) return null;
  try {
    if (!verifyPassword(password, admin.salt, admin.pass_hash)) return null;
  } catch { return null; }
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token, admin_id, expires) VALUES (?, ?, ?)')
    .run(token, admin.id, Date.now() + SESSION_TTL_MS);
  db.prepare('UPDATE admins SET prev_login = last_login, last_login = ? WHERE id = ?')
    .run(new Date().toISOString(), admin.id);
  return token;
}

function logout(token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

// Kill every other session for this admin (after a password change)
function invalidateOtherSessions(adminId, keepToken) {
  db.prepare('DELETE FROM sessions WHERE admin_id = ? AND token != ?').run(adminId, keepToken || '');
}

function getAdmin(token) {
  if (!token) return null;
  db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
  const row = db.prepare(
    `SELECT a.id, a.username, a.force_pw_change, a.prev_login
     FROM sessions s JOIN admins a ON a.id = s.admin_id
     WHERE s.token = ? AND s.expires > ?`
  ).get(token, Date.now());
  return row || null;
}

// Express middleware. While a password change is required, the only reachable
// admin surfaces are the change-password page and the password API itself.
function requireAdmin(req, res, next) {
  const admin = getAdmin(req.cookies.tcp_session);
  const url = req.originalUrl || req.path;
  if (!admin) {
    if (url.startsWith('/api/')) return res.status(401).json({ error: 'Not authenticated' });
    return res.redirect('/admin');
  }
  if (admin.force_pw_change &&
      !url.startsWith('/admin/change-password') &&
      !url.startsWith('/api/admin/password') &&
      !url.startsWith('/admin/logout')) {
    if (url.startsWith('/api/')) return res.status(403).json({ error: 'Password change required. Reload the page.' });
    return res.redirect('/admin/change-password');
  }
  req.admin = admin;
  next();
}

module.exports = { login, logout, getAdmin, requireAdmin, invalidateOtherSessions };
