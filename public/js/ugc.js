// UGC portfolio: category filters and the lightbox (real video, external link, or sample-slot note).
(function () {
  const grid = document.getElementById('ugc-grid');
  const lb = document.getElementById('ugc-lb');
  const panel = lb && lb.querySelector('.ugc-lb-panel');
  const filters = document.getElementById('ugc-filters');
  if (!grid || !lb || !panel) return;

  const closeBtn = lb.querySelector('.ugc-lb-close');
  let current = null;
  let lastFocus = null;

  function safeMedia(src) {
    if (typeof src !== 'string' || !src.startsWith('/media/ugc/')) return '';
    if (/[\\?#]|\.\./.test(src)) return '';
    return src;
  }
  function safeStill(src) {
    if (typeof src !== 'string') return '';
    if (!(src.startsWith('/images/') || src.startsWith('/media/ugc/'))) return '';
    if (/[\\?#]|\.\./.test(src)) return '';
    return src;
  }
  function safeExternal(url) {
    try {
      const u = new URL(url);
      if (u.protocol !== 'https:') return '';
      const host = u.hostname.toLowerCase().replace(/\.$/, '');
      const ok = ['instagram.com', 'tiktok.com', 'youtube.com', 'youtu.be']
        .some(h => host === h || host.endsWith('.' + h));
      return ok ? u.href : '';
    } catch { return ''; }
  }
  function platform(url) {
    const host = new URL(url).hostname.toLowerCase();
    if (host.endsWith('instagram.com')) return 'Instagram';
    if (host.endsWith('tiktok.com')) return 'TikTok';
    if (host === 'youtu.be' || host.endsWith('youtube.com')) return 'YouTube';
    return 'the original post';
  }
  function add(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function clearPanel() {
    panel.querySelectorAll('video').forEach(video => {
      video.pause();
      video.removeAttribute('src');
      video.load();
    });
    panel.replaceChildren();
  }

  function closeLb() {
    clearPanel();
    lb.hidden = true;
    document.body.style.overflow = '';
    if (lastFocus) lastFocus.focus();
  }

  function render(card) {
    clearPanel();
    const kind = card.dataset.kind;
    const title = card.dataset.title || 'Video';
    const label = card.dataset.label || '';
    const brand = card.dataset.brand || '';
    const caption = card.dataset.caption || '';
    const facts = [
      ['Content style', card.dataset.style || ''],
      ['Deliverables', card.dataset.deliverables || ''],
      ['Skills', card.dataset.skills || '']
    ].filter(([, value]) => value);
    const still = safeStill(card.dataset.poster || '');
    const src = safeMedia(card.dataset.src || '');
    const external = safeExternal(card.dataset.external || '');

    if (kind === 'video' && src) {
      const video = document.createElement('video');
      video.controls = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.preload = 'metadata';
      if (still) video.poster = still;
      video.src = src;
      video.addEventListener('loadeddata', () => { video.play().catch(() => {}); }, { once: true });
      panel.appendChild(video);
    } else if (still && kind !== 'video') {
      const img = document.createElement('img');
      img.className = 'ugc-lb-still';
      img.alt = '';
      img.src = still;
      panel.appendChild(img);
    }

    const copy = add('div', 'ugc-lb-copy');
    const kicker = add('p', 'ugc-kicker', kind === 'placeholder' ? 'Sample slot' : label);
    const heading = add('h2', null, title);
    heading.id = 'ugc-lb-title';
    copy.append(kicker, heading);
    function appendFacts(example) {
      if (!facts.length) return;
      if (example) copy.appendChild(add('p', 'ugc-facts-label', 'Example context'));
      const list = add('dl', 'ugc-facts');
      for (const [name, value] of facts) {
        list.append(add('dt', null, name), add('dd', null, value));
      }
      copy.appendChild(list);
    }
    if (kind === 'placeholder') {
      copy.appendChild(add('p', null,
        'This card is a layout preview, not a published video. It shows how a vertical video will sit in the portfolio. Published videos replace these sample slots automatically.'));
      if (label) copy.appendChild(add('p', null, label));
      appendFacts(true);
    } else if (kind === 'link') {
      if (brand) copy.appendChild(add('p', null, brand));
      if (caption) copy.appendChild(add('p', null, caption));
      appendFacts(false);
      copy.appendChild(add('p', null, external
        ? `This video lives on ${platform(external)}.`
        : 'This video does not have a file attached yet.'));
      if (external) {
        const link = add('a', 'btn', `Watch on ${platform(external)}`);
        link.href = external;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        copy.appendChild(link);
      }
    } else {
      if (brand) copy.appendChild(add('p', null, brand));
      if (caption) copy.appendChild(add('p', null, caption));
      appendFacts(false);
      if (!src) copy.appendChild(add('p', null, 'This video could not be opened.'));
      if (external) {
        const link = add('a', null, `Also on ${platform(external)}`);
        link.href = external;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        const line = add('p');
        line.appendChild(link);
        copy.appendChild(line);
      }
    }
    panel.appendChild(copy);
  }

  function openFrom(card) {
    current = card;
    lastFocus = document.activeElement;
    render(card);
    lb.hidden = false;
    document.body.style.overflow = 'hidden';
    closeBtn.focus();
  }

  function step(dir) {
    const cards = [...grid.querySelectorAll('.ugc-card')].filter(card => !card.hidden);
    const index = cards.indexOf(current);
    if (index < 0) return;
    const next = cards[index + dir];
    if (next) openFrom(next);
  }

  grid.addEventListener('click', e => {
    const card = e.target.closest('.ugc-card');
    if (card) openFrom(card);
  });
  closeBtn.addEventListener('click', closeLb);
  lb.addEventListener('click', e => { if (e.target === lb) closeLb(); });
  document.addEventListener('keydown', e => {
    if (lb.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); closeLb(); }
    if (e.key === 'ArrowRight') step(1);
    if (e.key === 'ArrowLeft') step(-1);
  });

  let touchX = null;
  lb.addEventListener('touchstart', e => { touchX = e.touches[0].clientX; }, { passive: true });
  lb.addEventListener('touchend', e => {
    if (touchX == null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    if (Math.abs(dx) > 40) step(dx < 0 ? 1 : -1);
    touchX = null;
  }, { passive: true });

  if (filters) {
    filters.addEventListener('click', e => {
      const button = e.target.closest('button[data-filter]');
      if (!button) return;
      filters.querySelectorAll('button').forEach(item => {
        const on = item === button;
        item.classList.toggle('active', on);
        item.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      const cat = button.dataset.filter;
      let shown = 0;
      grid.querySelectorAll('.ugc-card').forEach(card => {
        const show = cat === 'all' || card.dataset.category === cat;
        card.hidden = !show;
        if (show) shown += 1;
      });
      const empty = document.getElementById('ugc-empty');
      if (empty) empty.hidden = shown !== 0;
      if (current && current.hidden) closeLb();
    });
  }
})();
