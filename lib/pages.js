const { esc, fmtDate, layout, SITE, CATEGORIES } = require('./render');
const { visibleImages } = require('./site');
const { CATEGORIES: UGC_CATEGORIES, PLACEHOLDERS, categoryLabel } = require('./ugc');

// Justified grid item — flex-grow/basis proportional to aspect ratio =>
// rows fill the full width with uniform height and no gaps, no cropping.
// basis multiplier tuned for ~4 images per row on a wide screen.
function gridItem(cat, img, i) {
  const st = `flex-grow:${(img.ar * 100).toFixed(2)};flex-basis:${(img.ar * 330).toFixed(0)}px;aspect-ratio:${img.w}/${img.h}`;
  return `
    <a class="g-item" style="${st}" href="/images/${cat.slug}/full/${img.file}">
      <img src="/images/${cat.slug}/thumb/${img.file}" alt="${esc(cat.label)} photograph ${i + 1}" loading="lazy">
    </a>`;
}

const LIGHTBOX = `
  <div class="lightbox" id="lightbox" aria-hidden="true">
    <button class="lb-close" aria-label="Close">&times;</button>
    <button class="lb-prev" aria-label="Previous">&#8249;</button>
    <figure class="lb-frame"><img id="lb-img" src="" alt=""></figure>
    <button class="lb-next" aria-label="Next">&#8250;</button>
  </div>`;

function home() {
  const groups = CATEGORIES.map(c => {
    const imgs = visibleImages(c.slug);
    return `
  <section class="group" id="g-${c.slug}">
    <h2 class="group-head">${esc(c.label)}</h2>
    <div class="jgrid">${imgs.map((im, i) => gridItem(c, im, i)).join('')}</div>
  </section>`;
  }).join('');

  const jsonLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'ProfessionalService',
    name: SITE.name,
    description: SITE.description,
    url: SITE.url,
    email: SITE.email,
    sameAs: [SITE.instagram],
    knowsAbout: CATEGORIES.map(c => `${c.label} photography`)
  });
  return layout({
    title: null, path: '/',
    body: `${groups}${LIGHTBOX}`,
    extraHead: `<script type="application/ld+json">${jsonLd}</script>`,
    extraScripts: '<script src="/js/gallery.js"></script>'
  });
}

function gallery(cat) {
  const imgs = visibleImages(cat.slug);
  return layout({
    title: `${cat.label} Photography`, path: `/portfolio/${cat.slug}`,
    description: `${cat.label} photography by The Candid People. ${cat.blurb}`,
    ogImage: `/images/${cat.slug}/full/${cat.cover}`,
    body: `
  <section class="group">
    <h2 class="group-head">${esc(cat.label)}</h2>
    <div class="jgrid">${imgs.map((im, i) => gridItem(cat, im, i)).join('')}</div>
  </section>
  ${LIGHTBOX}`,
    extraScripts: '<script src="/js/gallery.js"></script>'
  });
}

function about() {
  return layout({
    title: 'Who we are?', path: '/about',
    description: 'The story behind The Candid People: freezing the slivers of life that matter most, translated through the lens of Preethi Thomas.',
    ogImage: '/images/family/full/family-45.jpg',
    body: `
  <article class="story">

    <section class="story-hero">
      <img src="/images/family/full/family-45.jpg" alt="A family in silhouette">
      <div class="story-hero-overlay">
        <p class="story-kicker">Who we are?</p>
        <h1>Some moments only<br>happen once.</h1>
        <p class="story-sub">We exist to make sure they last forever.</p>
      </div>
    </section>

    <section class="story-block reveal">
      <p class="story-lead">Photography has always been a way to capture the essence of time,
      to freeze it in place so it can be enjoyed for years to come.
      <strong>The Candid People</strong> is a living embodiment of that feeling.</p>
    </section>

    <section class="story-split reveal">
      <figure class="story-portrait">
        <img src="/images/preethi.jpg" alt="Preethi Thomas, the photographer behind The Candid People">
        <figcaption>Preethi Thomas</figcaption>
      </figure>
      <div class="story-split-text">
        <h2>An empathetic eye</h2>
        <p>That emotion, the instinct to hold on to what matters, is translated through the lens of
        <span class="accent glow-text">Preethi Thomas</span>. The philosophy is simple: freeze the slivers
        of the most important, romantic, beautiful, nurturing moments in people's lives.</p>
        <p>Moments we can never replicate. Moments that will never carry the same joy and pure love twice.
        And from them, create a still that lasts longer than ourselves.</p>
      </div>
    </section>

    <section class="story-why reveal">
      <h2 class="group-head">Why we do this</h2>
      <div class="story-trio">
        <figure>
          <img src="/images/newborn/thumb/newborn-10.jpg" alt="A newborn cradled in a parent's hands" loading="lazy">
          <figcaption>The nurturing</figcaption>
        </figure>
        <figure>
          <img src="/images/cake-smash/thumb/cake-smash-12.jpg" alt="A first birthday, gloriously messy" loading="lazy">
          <figcaption>The joy</figcaption>
        </figure>
        <figure>
          <img src="/images/family/thumb/family-29.jpg" alt="A family wrapped together" loading="lazy">
          <figcaption>The togetherness</figcaption>
        </figure>
      </div>
    </section>

    <section class="story-block reveal">
      <p class="story-lead">Photographs are meant to live longer than us. They are meant to be visited
      in a quieter time: passed around a table, found again in a drawer, opened on an anniversary.</p>
      <blockquote class="story-quote">Time is fleeting.<br>Let The Candid People help you capture it before it's gone.</blockquote>
      <a class="btn glow" href="/contact">Book now!</a>
    </section>

  </article>`
  });
}

function blogList(posts) {
  const cards = posts.length ? posts.map(p => `
    <a class="post-card reveal" href="/blog/${esc(p.slug)}">
      ${p.cover ? `<img src="${esc(p.cover)}" alt="" loading="lazy">` : ''}
      <div class="post-card-body">
        <time>${fmtDate(p.published_at)}</time>
        <h3>${esc(p.title)}</h3>
        <p>${esc(p.excerpt)}</p>
      </div>
    </a>`).join('')
    : '<p class="empty">No stories yet — check back soon.</p>';
  return layout({
    title: 'Blog', path: '/blog',
    description: 'Stories, sessions and behind-the-scenes from The Candid People.',
    body: `
  <div class="page-pad">
    <section class="page-head"><h1>Journal</h1><p>Stories from behind the camera.</p></section>
    <div class="post-grid">${cards}</div>
  </div>`
  });
}

function blogPost(post) {
  return layout({
    title: post.title, path: '/blog',
    description: post.excerpt || SITE.description,
    ogImage: post.cover || undefined,
    extraHead: '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/quill@2.0.3/dist/quill.core.css">',
    body: `
  <div class="page-pad">
    <article class="blog-post">
      <header class="page-head">
        <time>${fmtDate(post.published_at)}</time>
        <h1>${esc(post.title)}</h1>
      </header>
      ${post.cover ? `<img class="post-cover" src="${esc(post.cover)}" alt="">` : ''}
      <div class="post-body ql-editor">${post.content}</div>
      <footer class="post-footer"><a href="/blog">&larr; Back to the journal</a></footer>
    </article>
  </div>`
  });
}

function contact() {
  const options = CATEGORIES.map(c => `<option value="${esc(c.label)}">${esc(c.label)}</option>`).join('')
    + '<option>UGC / brand video</option>';
  return layout({
    title: 'Contact & Booking', path: '/contact',
    description: 'Contact The Candid People — check available dates and book your photography session.',
    body: `
  <div class="page-pad">
    <section class="page-head"><h1>Contact us</h1>
      <p>Pick an available date, tell us your story, and we'll get back to you within 48 hours.</p>
    </section>
    <div class="contact-wrap">
      <section class="cal-panel reveal">
        <h2>Availability</h2>
        <div class="cal-head">
          <button id="cal-prev" aria-label="Previous month">&#8249;</button>
          <span id="cal-title"></span>
          <button id="cal-next" aria-label="Next month">&#8250;</button>
        </div>
        <div class="cal-grid" id="cal-grid"></div>
        <div class="cal-legend">
          <span><i class="dot free"></i> Available</span>
          <span><i class="dot booked"></i> Fully booked</span>
          <span><i class="dot selected"></i> Your pick</span>
        </div>
        <div id="slot-wrap" hidden>
          <p class="slot-title" id="slot-title"></p>
          <div class="slot-grid" id="slot-grid"></div>
        </div>
        <p class="cal-note">Picking a date and time is optional — you can also just send us a custom request in the message.
        Selected slots are held as a booking request until we confirm.</p>
      </section>
      <section class="form-panel reveal">
        <h2>Your message</h2>
        <form id="contact-form" novalidate>
          <label class="hp-field" aria-hidden="true">Website
            <input name="website" tabindex="-1" autocomplete="off"></label>
          <div id="picked-date" class="picked-date" hidden>
            Requested date: <strong id="picked-date-text"></strong>
            <button type="button" id="clear-date" aria-label="Clear date">&times;</button>
          </div>
          <label>Name <input name="name" required maxlength="120" autocomplete="name"></label>
          <label>Email <input name="email" type="email" required maxlength="200" autocomplete="email"></label>
          <label>Phone <input name="phone" maxlength="40" autocomplete="tel"></label>
          <label>Session type
            <select name="session_type"><option value="">— choose —</option>${options}<option>Other</option></select>
          </label>
          <label>Message <textarea name="message" rows="6" required maxlength="4000"
            placeholder="Tell us about your session — who, where, and what you have in mind."></textarea></label>
          <button class="btn glow" type="submit">Send message</button>
          <p id="form-status" role="status"></p>
        </form>
      </section>
    </div>
  </div>`,
    extraScripts: '<script src="/js/contact.js"></script>'
  });
}

function ugcCard(item, index) {
  const placeholder = item.kind === 'placeholder';
  const img = item.image || item.thumb;
  const label = item.label || categoryLabel(item.category);
  const foot = placeholder
    ? `<strong>${esc(item.title)}</strong><span>Sample slot</span>`
    : `<strong>${esc(item.title)}</strong><span>${esc(item.brand || label)}</span>`;
  const poster = item.thumb || item.image || '';
  return `
    <button type="button" class="ugc-card" data-kind="${esc(item.kind)}"
      data-category="${esc(item.category)}" data-label="${esc(label)}"
      data-title="${esc(item.title)}" data-brand="${esc(item.brand || '')}"
      data-caption="${esc(item.caption || '')}"
      data-style="${esc(item.content_style || '')}"
      data-deliverables="${esc(item.deliverables || '')}"
      data-skills="${esc(item.skills || '')}"
      data-src="${esc(item.video || '')}"
      data-poster="${esc(poster)}" data-external="${esc(item.external_url || '')}"
      aria-label="${esc(placeholder ? `Sample slot: ${item.title}` : `Play ${item.title}`)}">
      ${img
        ? `<img src="${esc(img)}" alt="" loading="${index < 4 ? 'eager' : 'lazy'}" decoding="async">`
        : '<span class="ugc-fallback" aria-hidden="true"></span>'}
      ${placeholder ? '<span class="ugc-badge">Coming soon</span>' : ''}
      <span class="ugc-play" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="18" height="18"><path d="M9 7.2v9.6l8.2-4.8L9 7.2z" fill="currentColor"/></svg>
      </span>
      <span class="ugc-meta">${foot}</span>
    </button>`;
}

function ugc({ comingSoon, videos }) {
  const published = (videos || []).filter(v => v.video || v.external_url);
  const usingPlaceholders = published.length === 0;
  const items = usingPlaceholders
    ? PLACEHOLDERS.map(p => ({
        ...p,
        kind: 'placeholder',
        label: categoryLabel(p.category),
        brand: '',
        caption: '',
        video: '',
        thumb: '',
        external_url: ''
      }))
    : published.map(v => ({ ...v, kind: v.video ? 'video' : 'link', image: v.thumb }));

  const lead = 'Vertical videos for food, coffee, and the tables people gather around. Recipes, café drinks, restaurant visits, kitchen products, and seasonal stories for brands that want to feel human.';
  const offers = `<ul class="ugc-offers">${UGC_CATEGORIES.map(c => `<li>${esc(c.label)}</li>`).join('')}</ul>`;
  const intro = comingSoon ? `
    <section class="ugc-banner">
      <p class="ugc-kicker">User-generated content</p>
      <p class="ugc-soon-flag">Coming soon</p>
      <h1>UGC Portfolio</h1>
      <p class="ugc-sub"><span>Products in real life, </span><span>told the candid way.</span></p>
      <p class="ugc-lead">${lead}</p>
      ${offers}
      <a class="btn" href="/contact">Brand inquiries</a>
    </section>` : `
    <section class="page-head">
      <p class="ugc-kicker">User-generated content</p>
      <h1>UGC Portfolio</h1>
      <p class="ugc-sub"><span>Products in real life, </span><span>told the candid way.</span></p>
      <p>${lead}</p>
      ${offers}
      <p class="ugc-cta-row"><a class="btn" href="/contact">Brand inquiries</a></p>
    </section>`;

  const filters = [
    '<button type="button" class="active" data-filter="all" aria-pressed="true">All</button>',
    ...UGC_CATEGORIES.map(c =>
      `<button type="button" data-filter="${esc(c.slug)}" aria-pressed="false">${esc(c.label)}</button>`)
  ].join('');

  const sampleNote = usingPlaceholders
    ? `<p class="ugc-sample-note">The cards below are sample slots, so the vertical layout can be reviewed before any videos are published. Real videos replace this grid automatically.</p>`
    : '';

  return layout({
    title: 'UGC',
    path: '/ugc',
    description: 'UGC by The Candid People: vertical videos for food, coffee, restaurants, kitchen products, and seasonal stories.',
    ogImage: '/images/family/full/family-08.jpg',
    body: `
  <div class="page-pad ugc-page">
    ${intro}
    ${sampleNote}
    <div class="ugc-filters" id="ugc-filters" role="group" aria-label="Filter by category">${filters}</div>
    <div class="ugc-grid" id="ugc-grid">${items.map(ugcCard).join('')}</div>
    <p class="ugc-empty" id="ugc-empty" hidden>Nothing in this category yet.</p>
    <section class="ugc-close">
      <h2>Let's create something together</h2>
      <p>Recipes, coffee, restaurant visits, kitchen products, and seasonal stories. Tell us what you have in mind.</p>
      <a class="btn" href="/contact">Brand inquiries</a>
    </section>
    <div class="ugc-lb" id="ugc-lb" hidden>
      <div class="ugc-lb-shell">
        <button type="button" class="ugc-lb-close" aria-label="Close">&times;</button>
        <div class="ugc-lb-panel" role="dialog" aria-modal="true" aria-labelledby="ugc-lb-title"></div>
      </div>
    </div>
  </div>`,
    extraScripts: '<script src="/js/ugc.js" defer></script>'
  });
}

function notFound() {
  return layout({
    title: 'Page not found', path: '',
    body: `<div class="page-pad"><section class="page-head"><h1>Lost the light</h1>
    <p>That page doesn't exist. <a href="/">Head back home</a>.</p></section></div>`
  });
}

module.exports = { home, gallery, about, blogList, blogPost, contact, ugc, notFound };
