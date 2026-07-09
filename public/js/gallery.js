// Lightbox with fade transitions (fix: class-driven visibility, never fights CSS display)
(function () {
  const items = Array.from(document.querySelectorAll('.g-item'));
  const lb = document.getElementById('lightbox');
  const img = document.getElementById('lb-img');
  const frame = lb && lb.querySelector('.lb-frame');
  if (!lb || !items.length) return;
  let idx = 0;

  function setImage(src) {
    frame.classList.remove('loaded');         // fade out white frame + image
    const pre = new Image();
    pre.onload = () => { img.src = src; requestAnimationFrame(() => frame.classList.add('loaded')); };
    pre.onerror = () => { img.src = src; frame.classList.add('loaded'); };
    pre.src = src;
  }

  function show(i) {
    idx = (i + items.length) % items.length;
    if (!lb.classList.contains('open')) {
      lb.classList.add('open');               // overlay fades in via CSS
      document.body.style.overflow = 'hidden';
    }
    setImage(items[idx].href);
    [idx + 1, idx - 1].forEach(j => {         // preload neighbours
      const n = new Image();
      n.src = items[(j + items.length) % items.length].href;
    });
  }

  function close() {
    lb.classList.remove('open');              // fades back to the collection
    frame.classList.remove('loaded');
    document.body.style.overflow = '';
    setTimeout(() => { if (!lb.classList.contains('open')) img.src = ''; }, 450);
  }

  items.forEach((a, i) => a.addEventListener('click', e => { e.preventDefault(); show(i); }));
  lb.querySelector('.lb-close').addEventListener('click', close);
  lb.querySelector('.lb-prev').addEventListener('click', e => { e.stopPropagation(); show(idx - 1); });
  lb.querySelector('.lb-next').addEventListener('click', e => { e.stopPropagation(); show(idx + 1); });
  lb.addEventListener('click', e => { if (e.target === lb) close(); });   // click backdrop = close
  document.addEventListener('keydown', e => {
    if (!lb.classList.contains('open')) return;
    if (e.key === 'Escape') close();
    if (e.key === 'ArrowLeft') show(idx - 1);
    if (e.key === 'ArrowRight') show(idx + 1);
  });

  // touch swipe
  let x0 = null;
  lb.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  lb.addEventListener('touchend', e => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    if (Math.abs(dx) > 40) show(idx + (dx < 0 ? 1 : -1));
    x0 = null;
  }, { passive: true });
})();
