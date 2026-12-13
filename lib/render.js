const { SITE, CATEGORIES } = require('./site');

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z');
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

// Sidebar layout — fixed nav on the left, content fills the rest
function layout({ title, description, path = '/', ogImage, body, extraHead = '', extraScripts = '' }) {
  const fullTitle = title ? `${title} — ${SITE.name}` : `${SITE.name} — Photography`;
  const desc = description || SITE.description;
  const ogPath = ogImage || '/images/family/full/family-08.jpg';
  const og = ogPath.startsWith('http') ? ogPath : SITE.url + ogPath; // social previews need absolute URLs
  const canonical = SITE.url + path;

  const catLinks = CATEGORIES.map(c => {
    const href = path === '/' ? `#g-${c.slug}` : `/#g-${c.slug}`;
    return `<a href="${href}" data-group="${c.slug}">${esc(c.label)}</a>`;
  }).join('');

  const pageLinks = [
    ['/ugc', 'UGC'],
    ['/about', 'Who we are?'],
    ['/blog', 'Blog'],
    ['/contact', 'Book now!']
  ].map(([href, label]) =>
    `<a href="${href}" class="${path.startsWith(href) ? 'active' : ''}">${label}</a>`).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${esc(fullTitle)}</title>
  <meta name="description" content="${esc(desc)}">
  <meta property="og:title" content="${esc(fullTitle)}">
  <meta property="og:description" content="${esc(desc)}">
  <meta property="og:image" content="${esc(og)}">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${esc(canonical)}">
  <meta name="twitter:card" content="summary_large_image">
  <link rel="canonical" href="${esc(canonical)}">
  <meta name="theme-color" content="${SITE.brand}">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garamond:ital,wght@0,400;0,500;0,600;1,500&family=DM+Sans:ital,opsz,wght@0,9..40,300;0,9..40,400;0,9..40,500;0,9..40,600;1,9..40,400&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="/css/style.css">
  ${extraHead}
</head>
<body>
  <button class="nav-toggle" aria-label="Menu">
    <span></span><span></span><span></span>
  </button>
  <aside class="sidebar">
    <a class="logo" href="/">
      <span class="logo-the">the</span>
      <span class="logo-main">Candid People</span>
    </a>
    <p class="side-tag">HONEST, UNPOSED<br>PHOTOGRAPHY</p>
    <nav class="side-nav">
      ${catLinks}
    </nav>
    <nav class="side-nav side-pages">
      ${pageLinks}
    </nav>
    <div class="side-foot">
      <div class="side-social">
        <a href="${SITE.instagram}" target="_blank" rel="noopener" aria-label="Instagram" title="Instagram">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" width="19" height="19"><rect x="2.5" y="2.5" width="19" height="19" rx="5.2"/><circle cx="12" cy="12" r="4.4"/><circle cx="17.4" cy="6.6" r="1.1" fill="currentColor" stroke="none"/></svg>
        </a>
        <a href="mailto:${SITE.email}" aria-label="Email" title="${esc(SITE.email)}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" width="19" height="19"><rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/><path d="M3.5 6.5 12 13l8.5-6.5"/></svg>
        </a>
      </div>
      <p class="copyright">© ${new Date().getFullYear()} ${esc(SITE.name)}<br>All rights reserved</p>
    </div>
  </aside>
  <main class="content">${body}</main>
  <script src="/js/fx.js" defer></script>
  ${extraScripts}
</body>
</html>`;
}

module.exports = { esc, fmtDate, layout, SITE, CATEGORIES };
