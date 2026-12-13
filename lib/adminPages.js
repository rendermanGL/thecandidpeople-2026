const { esc } = require('./render');
const { CATEGORIES: UGC_CATEGORIES } = require('./ugc');

function adminShell(title, body, extra = '') {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(title)} — The Candid People Admin</title>
  <meta name="robots" content="noindex,nofollow">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:wght@500;600&family=DM+Sans:opsz,wght@9..40,300;9..40,400;9..40,500;9..40,600&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/css/admin.css">
</head>
<body>
${body}
${extra}
</body>
</html>`;
}

function loginPage(error) {
  return adminShell('Login', `
  <div class="login-wrap">
    <form class="login-card" method="POST" action="/admin/login">
      <h1><span>the</span> Candid People</h1>
      <h2>Admin login</h2>
      ${error ? `<p class="error">${esc(error)}</p>` : ''}
      <label>Username <input name="username" required autofocus autocomplete="username"></label>
      <label>Password <input name="password" type="password" required autocomplete="current-password"></label>
      <button type="submit">Sign in</button>
    </form>
  </div>`);
}

function changePasswordPage(error) {
  return adminShell('Change password', `
  <div class="login-wrap">
    <form class="login-card" method="POST" action="/admin/change-password">
      <h1><span>the</span> Candid People</h1>
      <h2>Set a new password</h2>
      <p class="hint" style="margin-bottom:1rem">This account is still using the default password.
      Pick a strong one (12+ characters) before continuing — this is required.</p>
      ${error ? `<p class="error">${esc(error)}</p>` : ''}
      <label>Current password <input name="current" type="password" required autocomplete="current-password"></label>
      <label>New password <input name="next" type="password" required minlength="12" autocomplete="new-password"></label>
      <label>Repeat new password <input name="repeat" type="password" required minlength="12" autocomplete="new-password"></label>
      <button type="submit">Save and continue</button>
    </form>
  </div>`);
}

function dashboard(username, prevLogin, opts = {}) {
  const soonOn = opts.ugcComingSoon !== false;
  const ugcOptions = UGC_CATEGORIES.map(c => `<option value="${esc(c.slug)}">${esc(c.label)}</option>`).join('');
  return adminShell('Dashboard', `
  <header class="admin-header">
    <span class="admin-logo"><span>the</span> Candid People <em>admin</em></span>
    <nav class="admin-nav">
      <button data-tab="messages" class="active">Messages <span id="badge-new" class="badge" hidden></span></button>
      <button data-tab="calendar">Calendar</button>
      <button data-tab="blog">Blog</button>
      <button data-tab="portfolio">Portfolio</button>
      <button data-tab="ugc">UGC</button>
      <button data-tab="settings">Settings</button>
    </nav>
    <div class="admin-user">
      <a href="/" target="_blank">View site ↗</a>
      <span>${esc(username)}</span>
      <a href="/admin/logout">Log out</a>
    </div>
  </header>
  <main class="admin-main">
    <section id="tab-messages" class="tab active">
      <h1>Messages</h1>
      <div class="filter-row">
        <select id="msg-filter">
          <option value="all">All messages</option>
          <option value="new">Unread</option>
          <option value="with-date">With booking request</option>
        </select>
      </div>
      <div id="msg-list" class="card-list">Loading…</div>
    </section>

    <section id="tab-calendar" class="tab">
      <div class="row-between">
        <h1>Booking calendar</h1>
        <div class="view-toggle">
          <button id="view-month" class="active">Month</button>
          <button id="view-week">Week</button>
        </div>
      </div>
      <p class="hint">Sessions run 9:00–18:00. Click a day to see its time slots — block an hour, a range, or the
        whole day. Amber slots are customer requests (confirm or release), red are confirmed customer bookings,
        grey are your own blocks.</p>

      <div id="month-view">
        <div class="cal-head">
          <button id="acal-prev">&#8249;</button>
          <span id="acal-title"></span>
          <button id="acal-next">&#8250;</button>
        </div>
        <div class="cal-grid admin-cal" id="acal-grid"></div>
      </div>

      <div id="week-view" hidden>
        <div class="cal-head">
          <button id="week-prev">&#8249;</button>
          <span id="week-title"></span>
          <button id="week-next">&#8250;</button>
        </div>
        <div class="week-grid" id="week-grid"></div>
      </div>

      <div class="cal-legend">
        <span><i class="dot pending"></i> Customer request (pending)</span>
        <span><i class="dot booked"></i> Customer booked</span>
        <span><i class="dot admin"></i> Blocked by you</span>
        <span><i class="dot free"></i> Free</span>
      </div>
    </section>

    <section id="tab-blog" class="tab">
      <div class="row-between">
        <h1>Blog posts</h1>
        <a class="btn" href="/admin/blog/new">+ New post</a>
      </div>
      <div id="post-list" class="card-list">Loading…</div>
    </section>

    <section id="tab-portfolio" class="tab">
      <h1>Portfolio visibility</h1>
      <p class="hint">Click a photo to hide it from the client-side site, click again to show it.
        Hidden photos stay on disk — nothing is deleted.</p>
      <div id="photo-manager">Loading…</div>
    </section>

    <section id="tab-ugc" class="tab">
      <div class="row-between">
        <h1>UGC videos</h1>
        <a class="btn ghost" href="/ugc" target="_blank" rel="noopener">View page ↗</a>
      </div>
      <p class="hint">Upload vertical videos for the UGC page. MP4, MOV, or WebM, up to 100 MB.
        Files stay on this server, with the site database. Drafts stay off the public page until you publish them.</p>
      <label class="soon-row">
        <input type="checkbox" id="ugc-soon"${soonOn ? ' checked' : ''}>
        <span><strong>Coming soon banner.</strong> Show the Coming Soon introduction on the public UGC page. The portfolio grid stays up either way.</span>
      </label>
      <p id="ugc-soon-status" class="hint" role="status"></p>
      <form id="ugc-form" class="ugc-form" autocomplete="off">
        <h2>Add a video</h2>
        <div class="two-col">
          <label>Title
            <input type="text" name="title" required maxlength="160" placeholder="Saturday morning, unposed">
          </label>
          <label>Brand <span class="opt">(optional)</span>
            <input type="text" name="brand" maxlength="120" placeholder="The brand this was made for">
          </label>
        </div>
        <label>Category
          <select name="category" required>
            <option value="">Choose a category</option>
            ${ugcOptions}
          </select>
        </label>
        <label>Caption <span class="opt">(optional)</span>
          <textarea name="caption" rows="3" maxlength="600" placeholder="A line about the video."></textarea>
        </label>
        <p class="hint">Optional context for brands. Leave any of these blank.</p>
        <label>Content style <span class="opt">(optional)</span>
          <input type="text" name="content_style" maxlength="160" placeholder="Recipe storytelling, product demo, unboxing">
        </label>
        <div class="two-col">
          <label>Deliverables <span class="opt">(optional)</span>
            <input type="text" name="deliverables" maxlength="160" placeholder="30-sec vertical video">
          </label>
          <label>Skills <span class="opt">(optional)</span>
            <input type="text" name="skills" maxlength="240" placeholder="Product placement, styling, preparation, editing">
          </label>
        </div>
        <div class="two-col">
          <label>Video file
            <input name="video" type="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm">
          </label>
          <label>Cover image <span class="opt">(optional)</span>
            <input name="thumb" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp">
          </label>
        </div>
        <p class="hint">If you skip the cover, the browser grabs a frame from the video. Vertical 9:16 looks best.</p>
        <label>Or an Instagram, TikTok, or YouTube link <span class="opt">(instead of a file)</span>
          <input name="external_url" type="url" maxlength="500" placeholder="https://www.instagram.com/reel/...">
        </label>
        <div id="ugc-preview" class="ugc-preview" hidden></div>
        <div class="ugc-progress" id="ugc-progress" hidden role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
          <span id="ugc-progress-bar"></span>
        </div>
        <div class="editor-actions">
          <button class="btn ghost" type="submit" data-publish="0">Save as draft</button>
          <button class="btn" type="submit" data-publish="1">Publish</button>
          <span id="ugc-status" role="status"></span>
        </div>
      </form>
      <h2>Library</h2>
      <div id="ugc-list" class="ugc-admin-list">Loading…</div>
    </section>

    <section id="tab-settings" class="tab">
      <h1>Settings</h1>
      <p class="hint">Previous sign-in: <strong>${prevLogin ? esc(prevLogin.replace('T', ' ').slice(0, 16)) + ' (UTC)' : 'first session'}</strong>
      — if that time looks unfamiliar, change your password immediately.</p>
      <form id="pw-form" class="settings-card">
        <h2>Change password</h2>
        <label>Current password <input type="password" name="current" required autocomplete="current-password"></label>
        <label>New password <input type="password" name="next" required minlength="12" autocomplete="new-password"></label>
        <label>Repeat new password <input type="password" name="repeat" required minlength="12" autocomplete="new-password"></label>
        <button type="submit">Update password</button>
        <p id="pw-status" role="status"></p>
      </form>
    </section>
  </main>
  <div id="modal-root"></div>`,
  '<script src="/js/admin.js"></script>');
}

function editor(post) {
  const p = post || { id: '', title: '', slug: '', excerpt: '', cover: '', content: '', status: 'draft' };
  return adminShell(p.id ? 'Edit post' : 'New post', `
  <header class="admin-header">
    <span class="admin-logo"><span>the</span> Candid People <em>admin</em></span>
    <div class="admin-user"><a href="/admin/dashboard#blog">← Back to dashboard</a></div>
  </header>
  <main class="admin-main editor-main">
    <div class="row-between">
      <h1>${p.id ? 'Edit post' : 'New post'}</h1>
      <span id="post-status" class="status-pill ${p.status}">${p.status}</span>
    </div>
    <input type="hidden" id="post-id" value="${p.id}">
    <label class="field">Title
      <input id="post-title" maxlength="200" value="${esc(p.title)}" placeholder="A story worth telling">
    </label>
    <div class="two-col">
      <label class="field">Slug (URL)
        <input id="post-slug" maxlength="200" value="${esc(p.slug)}" placeholder="auto-generated-from-title">
      </label>
      <label class="field">Cover image URL
        <input id="post-cover" maxlength="500" value="${esc(p.cover)}" placeholder="/images/family/full/family-01.jpg">
      </label>
    </div>
    <label class="field">Excerpt (shown on cards + SEO description)
      <textarea id="post-excerpt" rows="2" maxlength="300">${esc(p.excerpt)}</textarea>
    </label>
    <div class="field"><span class="field-label">Content</span>
      <div id="quill-editor"></div>
    </div>
    <div class="editor-actions">
      <button class="btn ghost" id="btn-save">Save draft</button>
      <button class="btn" id="btn-publish">${p.status === 'published' ? 'Save & keep published' : 'Publish'}</button>
      ${p.status === 'published' ? '<button class="btn warn" id="btn-unpublish">Unpublish</button>' : ''}
      ${p.id ? '<button class="btn danger" id="btn-delete">Delete</button>' : ''}
      <span id="save-status" role="status"></span>
    </div>
  </main>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/quill@2.0.3/dist/quill.snow.css">
  <script src="https://cdn.jsdelivr.net/npm/quill@2.0.3/dist/quill.js"></script>
  <script id="post-content-data" type="application/json">${JSON.stringify(p.content || '').replace(/</g, '\\u003c')}</script>
  <script src="/js/editor.js"></script>`);
}

module.exports = { loginPage, dashboard, editor, changePasswordPage };
