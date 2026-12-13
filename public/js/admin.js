// Admin dashboard: messages, timeslot calendar (month + week), blog list, portfolio, settings
(function () {
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const pad = n => String(n).padStart(2, '0');
  const fmtD = d => { const [y, m, dd] = d.split('-'); return `${Number(dd)} ${MONTHS[m - 1]} ${y}`; };
  const fmtMin = m => `${Math.floor(m / 60)}:${pad(m % 60)}`;
  const OPEN = 540, CLOSE = 1080, STEP = 60, SESSION = 120;

  async function api(url, opts) {
    const r = await fetch(url, opts);
    if (r.status === 401) { location.href = '/admin'; throw new Error('logged out'); }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Request failed');
    return j;
  }
  const post = (url, body) => api(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const del = url => api(url, { method: 'DELETE' });

  /* Tabs */
  document.querySelectorAll('.admin-nav button').forEach(b => b.addEventListener('click', () => {
    document.querySelectorAll('.admin-nav button').forEach(x => x.classList.remove('active'));
    document.querySelectorAll('.tab').forEach(x => x.classList.remove('active'));
    b.classList.add('active');
    $('#tab-' + b.dataset.tab).classList.add('active');
    location.hash = b.dataset.tab;
    b.scrollIntoView({ inline: 'center', block: 'nearest' });
  }));
  if (location.hash) {
    const b = document.querySelector(`.admin-nav button[data-tab="${location.hash.slice(1)}"]`);
    if (b) b.click();
  }

  /* Modal helper */
  function modal(html, className) {
    const root = $('#modal-root');
    root.innerHTML = `<div class="modal-overlay"><div class="modal${className ? ' ' + className : ''}">${html}</div></div>`;
    root.querySelector('.modal-overlay').addEventListener('click', e => { if (e.target.classList.contains('modal-overlay')) root.innerHTML = ''; });
    return root;
  }
  const closeModal = () => { $('#modal-root').innerHTML = ''; };

  /* ---------- Messages ---------- */
  let messages = [];
  async function loadMessages() {
    messages = await api('/api/admin/messages');
    const unread = messages.filter(m => m.status === 'new').length;
    const badge = $('#badge-new');
    badge.hidden = !unread; badge.textContent = unread;
    renderMessages();
  }
  function renderMessages() {
    const f = $('#msg-filter').value;
    const list = messages.filter(m =>
      f === 'new' ? m.status === 'new' : f === 'with-date' ? m.requested_date : true);
    $('#msg-list').innerHTML = list.length ? list.map(m => {
      const slotTag = m.requested_date
        ? `<span class="tag ${m.booking_status || 'pending'}">${fmtD(m.requested_date)}${m.booking_start != null ? ` · ${fmtMin(m.booking_start)}–${fmtMin(m.booking_end)}` : ''} · ${m.booking_status || 'released'}</span>`
        : `<span class="tag custom">Custom request — no date</span>`;
      return `
      <div class="card ${m.status === 'new' ? 'unread' : ''}">
        <div class="card-top">
          <strong>${esc(m.name)}</strong>
          <span class="meta">${esc(m.email)}${m.phone ? ' · ' + esc(m.phone) : ''}</span>
          <span class="meta">${esc((m.created_at || '').slice(0, 16))}</span>
          ${m.status === 'new' ? '<span class="tag new">new</span>' : ''}
          ${m.session_type ? `<span class="tag date">${esc(m.session_type)}</span>` : ''}
          ${slotTag}
        </div>
        <div class="msg-body">${esc(m.message)}</div>
        <div class="card-actions">
          ${m.status === 'new' ? `<button class="btn small ghost" data-act="read" data-id="${m.id}">Mark read</button>` : ''}
          ${m.booking_id && m.booking_status === 'pending' ? `
            <button class="btn small" data-act="confirm" data-id="${m.booking_id}">Confirm booking</button>
            <button class="btn small warn" data-act="release" data-id="${m.booking_id}">Release slot</button>` : ''}
          ${m.booking_id && m.booking_status === 'booked' ? `
            <button class="btn small warn" data-act="release" data-id="${m.booking_id}">Cancel booking</button>` : ''}
          <a class="btn small ghost" href="mailto:${esc(m.email)}">Reply by email</a>
          <button class="btn small danger" data-act="delmsg" data-id="${m.id}">Delete</button>
        </div>
      </div>`;
    }).join('') : '<p class="hint">No messages here yet.</p>';
  }
  $('#msg-filter').addEventListener('change', renderMessages);
  $('#msg-list').addEventListener('click', async e => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const id = b.dataset.id;
    try {
      if (b.dataset.act === 'read') await post(`/api/admin/messages/${id}/read`);
      if (b.dataset.act === 'confirm') await post(`/api/admin/bookings/${id}/confirm`);
      if (b.dataset.act === 'release') { if (!confirm('Release this slot?')) return; await del(`/api/admin/bookings/${id}`); }
      if (b.dataset.act === 'delmsg') { if (!confirm('Delete this message? Pending slot requests attached to it are released too.')) return; await del(`/api/admin/messages/${id}`); }
      await loadMessages(); refreshCal();
    } catch (err) { alert(err.message); }
  });

  /* ---------- Calendar (shared helpers) ---------- */
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const kindOf = b => b.kind === 'admin' ? 'admin' : (b.status === 'pending' ? 'pending' : 'booked');
  const KIND_RANK = { pending: 3, booked: 2, admin: 1 };
  const bookingLabel = b =>
    `${fmtMin(b.start_min)}–${fmtMin(b.end_min)} · ` +
    (b.kind === 'admin' ? (b.note || 'Blocked') : `${b.client_name || 'Customer'} (${b.status})`);

  function refreshCal() { renderCal(); renderWeek(); }

  /* ---------- Month view ---------- */
  let year = now.getFullYear(), month = now.getMonth();
  async function renderCal() {
    const mStr = `${year}-${pad(month + 1)}`;
    $('#acal-title').textContent = `${MONTHS[month]} ${year}`;
    const bookings = await api(`/api/admin/bookings?month=${mStr}`);
    const byDate = {};
    bookings.forEach(b => { (byDate[b.date] = byDate[b.date] || []).push(b); });
    const grid = $('#acal-grid');
    grid.innerHTML = '';
    ['Mo','Tu','We','Th','Fr','Sa','Su'].forEach(d => {
      const el = document.createElement('div'); el.className = 'dow'; el.textContent = d; grid.appendChild(el);
    });
    const offset = (new Date(year, month, 1).getDay() + 6) % 7;
    for (let i = 0; i < offset; i++) grid.appendChild(document.createElement('div'));
    const days = new Date(year, month + 1, 0).getDate();
    for (let d = 1; d <= days; d++) {
      const dateStr = `${mStr}-${pad(d)}`;
      const list = byDate[dateStr] || [];
      const btn = document.createElement('button');
      btn.className = 'cal-day'; btn.textContent = d;
      if (list.length) {
        const top = list.map(kindOf).sort((a, b2) => KIND_RANK[b2] - KIND_RANK[a])[0];
        btn.classList.add(top);
        btn.title = list.map(bookingLabel).join('\n');
        btn.appendChild(Object.assign(document.createElement('span'), { className: 'day-dots', textContent: list.length }));
      }
      if (dateStr < todayStr && !list.length) btn.disabled = true;
      else btn.addEventListener('click', () => openDay(dateStr));
      grid.appendChild(btn);
    }
  }
  $('#acal-prev').addEventListener('click', () => { month--; if (month < 0) { month = 11; year--; } renderCal(); });
  $('#acal-next').addEventListener('click', () => { month++; if (month > 11) { month = 0; year++; } renderCal(); });

  /* ---------- Week view ---------- */
  function mondayOf(d) { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; }
  let weekStart = mondayOf(new Date());
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  async function renderWeek() {
    if ($('#week-view').hidden) return;
    const from = iso(weekStart);
    const end = new Date(weekStart); end.setDate(end.getDate() + 6);
    const to = iso(end);
    $('#week-title').textContent = `${fmtD(from)} — ${fmtD(to)}`;
    const bookings = await api(`/api/admin/bookings?from=${from}&to=${to}`);
    const byDate = {};
    bookings.forEach(b => { (byDate[b.date] = byDate[b.date] || []).push(b); });

    const grid = $('#week-grid');
    grid.innerHTML = '';
    grid.appendChild(document.createElement('div')); // corner
    const dayNames = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
    const dates = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(weekStart); d.setDate(d.getDate() + i);
      dates.push(iso(d));
      const h = document.createElement('div');
      h.className = 'wk-dayhead' + (iso(d) === todayStr ? ' today' : '');
      h.innerHTML = `${dayNames[i]}<br><span>${d.getDate()}</span>`;
      grid.appendChild(h);
    }
    for (let t = OPEN; t < CLOSE; t += STEP) {
      const lab = document.createElement('div');
      lab.className = 'wk-time'; lab.textContent = fmtMin(t);
      grid.appendChild(lab);
      dates.forEach(dateStr => {
        const cell = document.createElement('button');
        cell.className = 'wk-cell';
        const cover = (byDate[dateStr] || []).find(b => b.start_min <= t && b.end_min > t);
        if (cover) {
          cell.classList.add(kindOf(cover));
          cell.title = bookingLabel(cover);
        } else if (dateStr <= todayStr) {
          cell.disabled = true;
        }
        cell.addEventListener('click', () => openDay(dateStr));
        grid.appendChild(cell);
      });
    }
  }
  $('#week-prev').addEventListener('click', () => { weekStart.setDate(weekStart.getDate() - 7); renderWeek(); });
  $('#week-next').addEventListener('click', () => { weekStart.setDate(weekStart.getDate() + 7); renderWeek(); });
  $('#view-month').addEventListener('click', () => {
    $('#view-month').classList.add('active'); $('#view-week').classList.remove('active');
    $('#month-view').hidden = false; $('#week-view').hidden = true; renderCal();
  });
  $('#view-week').addEventListener('click', () => {
    $('#view-week').classList.add('active'); $('#view-month').classList.remove('active');
    $('#week-view').hidden = false; $('#month-view').hidden = true; renderWeek();
  });

  /* ---------- Day manager modal ---------- */
  async function openDay(dateStr) {
    const bookings = await api(`/api/admin/bookings?from=${dateStr}&to=${dateStr}`);
    const hourOpts = [];
    for (let t = OPEN; t <= CLOSE; t += STEP) hourOpts.push(t);
    const list = bookings.length ? bookings.map(b => `
      <div class="day-booking ${kindOf(b)}">
        <span>${fmtMin(b.start_min)}–${fmtMin(b.end_min)}</span>
        <span class="db-who">${b.kind === 'admin' ? esc(b.note || 'Blocked by you') : `${esc(b.client_name || 'Customer')} · ${b.status}${b.client_email ? ` · ${esc(b.client_email)}` : ''}`}</span>
        <span class="db-actions">
          ${b.status === 'pending' ? `<button class="btn small" data-confirm="${b.id}">Confirm</button>` : ''}
          <button class="btn small danger" data-remove="${b.id}">${b.status === 'pending' ? 'Release' : 'Remove'}</button>
        </span>
      </div>`).join('') : '<p class="hint">Nothing booked on this day.</p>';

    const isPast = dateStr <= todayStr;
    const root = modal(`
      <h3>${fmtD(dateStr)}</h3>
      ${list}
      ${isPast ? '' : `
      <div class="block-form">
        <h4>Block time</h4>
        <div class="block-row">
          <label>From <select id="bk-from">${hourOpts.slice(0, -1).map(t => `<option value="${t}">${fmtMin(t)}</option>`).join('')}</select></label>
          <label>To <select id="bk-to">${hourOpts.slice(1).map(t => `<option value="${t}" ${t === OPEN + SESSION ? 'selected' : ''}>${fmtMin(t)}</option>`).join('')}</select></label>
        </div>
        <label>Note <input id="bk-note" maxlength="200" placeholder="e.g. Sharma family shoot, editing day…"></label>
        <div class="card-actions">
          <button class="btn" id="bk-save">Block range</button>
          <button class="btn ghost" id="bk-day">Block whole day</button>
          <button class="btn ghost" id="bk-cancel">Close</button>
        </div>
      </div>`}
      ${isPast ? '<div class="card-actions"><button class="btn ghost" id="bk-cancel">Close</button></div>' : ''}
    `);
    root.querySelector('#bk-cancel').onclick = closeModal;
    root.querySelectorAll('[data-confirm]').forEach(b => b.onclick = async () => {
      await post(`/api/admin/bookings/${b.dataset.confirm}/confirm`); closeModal(); refreshCal(); loadMessages();
    });
    root.querySelectorAll('[data-remove]').forEach(b => b.onclick = async () => {
      if (!confirm('Remove this booking?')) return;
      await del(`/api/admin/bookings/${b.dataset.remove}`); closeModal(); refreshCal(); loadMessages();
    });
    const save = root.querySelector('#bk-save');
    if (save) {
      save.onclick = async () => {
        const s = Number(root.querySelector('#bk-from').value), e = Number(root.querySelector('#bk-to').value);
        if (s >= e) { alert('"From" must be before "To".'); return; }
        try {
          await post('/api/admin/bookings', { date: dateStr, start_min: s, end_min: e, note: root.querySelector('#bk-note').value });
          closeModal(); refreshCal();
        } catch (err) { alert(err.message); }
      };
      root.querySelector('#bk-day').onclick = async () => {
        try {
          await post('/api/admin/bookings', { date: dateStr, start_min: OPEN, end_min: CLOSE, note: root.querySelector('#bk-note').value || 'Blocked (full day)' });
          closeModal(); refreshCal();
        } catch (err) { alert(err.message); }
      };
    }
  }

  /* ---------- Blog ---------- */
  async function loadPosts() {
    const posts = await api('/api/admin/posts');
    $('#post-list').innerHTML = posts.length ? posts.map(p => `
      <div class="card">
        <div class="card-top">
          <strong>${esc(p.title)}</strong>
          <span class="tag ${p.status === 'published' ? 'booked' : 'pending'}">${p.status}</span>
          <span class="meta">/blog/${esc(p.slug)}</span>
          <span class="meta">updated ${esc((p.updated_at || '').slice(0, 10))}</span>
        </div>
        <div class="card-actions">
          <a class="btn small" href="/admin/blog/edit/${p.id}">Edit</a>
          ${p.status === 'published'
            ? `<a class="btn small ghost" href="/blog/${esc(p.slug)}" target="_blank">View ↗</a>
               <button class="btn small warn" data-act="unpub" data-id="${p.id}">Unpublish</button>`
            : `<button class="btn small" data-act="pub" data-id="${p.id}">Publish</button>`}
          <button class="btn small danger" data-act="delpost" data-id="${p.id}">Delete</button>
        </div>
      </div>`).join('') : '<p class="hint">No posts yet — write your first story.</p>';
  }
  $('#post-list').addEventListener('click', async e => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    try {
      if (b.dataset.act === 'unpub') await post(`/api/admin/posts/${b.dataset.id}/unpublish`);
      if (b.dataset.act === 'pub') await post(`/api/admin/posts/${b.dataset.id}/publish`);
      if (b.dataset.act === 'delpost') { if (!confirm('Delete this post permanently?')) return; await del(`/api/admin/posts/${b.dataset.id}`); }
      loadPosts();
    } catch (err) { alert(err.message); }
  });

  /* ---------- Portfolio visibility ---------- */
  async function loadPhotos() {
    const cats = await api('/api/admin/photos');
    $('#photo-manager').innerHTML = cats.map(c => `
      <section class="pm-group">
        <h2>${esc(c.label)} <span class="meta">${c.photos.filter(p => !p.hidden).length}/${c.photos.length} visible</span></h2>
        <div class="pm-grid">
          ${c.photos.map(p => `
          <button class="pm-item ${p.hidden ? 'hidden-photo' : ''}" data-cat="${esc(c.category)}" data-file="${esc(p.file)}"
                  title="${p.hidden ? 'Hidden — click to show' : 'Visible — click to hide'}">
            <img src="/images/${esc(c.category)}/thumb/${esc(p.file)}" alt="" loading="lazy">
            <span class="pm-state">${p.hidden ? 'hidden' : ''}</span>
          </button>`).join('')}
        </div>
      </section>`).join('');
  }
  $('#photo-manager').addEventListener('click', async e => {
    const b = e.target.closest('.pm-item');
    if (!b) return;
    const willHide = !b.classList.contains('hidden-photo');
    b.classList.toggle('hidden-photo', willHide);
    b.querySelector('.pm-state').textContent = willHide ? 'hidden' : '';
    try {
      await post('/api/admin/photos/toggle', { category: b.dataset.cat, file: b.dataset.file, hidden: willHide });
      const grp = b.closest('.pm-group');
      const total = grp.querySelectorAll('.pm-item').length;
      const visible = total - grp.querySelectorAll('.pm-item.hidden-photo').length;
      grp.querySelector('h2 .meta').textContent = `${visible}/${total} visible`;
    } catch (err) {
      b.classList.toggle('hidden-photo', !willHide);
      alert(err.message);
    }
  });

  /* ---------- Settings ---------- */
  $('#pw-form').addEventListener('submit', async e => {
    e.preventDefault();
    const st = $('#pw-status');
    const data = Object.fromEntries(new FormData(e.target).entries());
    st.textContent = ''; st.className = '';
    if (data.next !== data.repeat) { st.textContent = 'New passwords do not match.'; st.className = 'err'; return; }
    try {
      await post('/api/admin/password', data);
      st.textContent = 'Password updated.'; st.className = 'ok'; e.target.reset();
    } catch (err) { st.textContent = err.message; st.className = 'err'; }
  });

  /* ---------- UGC ---------- */
  let ugcVideos = [];
  let ugcCategories = [];
  let ugcLoad = 0;
  let ugcBusy = false;

  function ugcLabel(slug) {
    const found = ugcCategories.find(c => c.slug === slug);
    return found ? found.label : slug;
  }
  function uploadForm(url, fd, bar, label) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url);
      xhr.upload.onprogress = e => {
        if (!e.lengthComputable) return;
        const pct = Math.min(100, Math.round(e.loaded / e.total * 100));
        if (bar) {
          bar.style.width = pct + '%';
          const wrap = bar.parentElement;
          if (wrap) wrap.setAttribute('aria-valuenow', String(pct));
        }
        if (label) label.textContent = pct < 100 ? `Uploading ${pct}%` : 'Saving…';
      };
      xhr.onload = () => {
        let body = {};
        try { body = JSON.parse(xhr.responseText || '{}'); } catch { /* ignore */ }
        if (xhr.status === 401) { location.href = '/admin'; reject(new Error('logged out')); return; }
        if (xhr.status >= 200 && xhr.status < 300) resolve(body);
        else reject(new Error(body.error || 'Upload failed'));
      };
      xhr.onerror = () => reject(new Error('Upload failed. Check your connection and try again.'));
      xhr.send(fd);
    });
  }
  function capturePoster(file) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const url = URL.createObjectURL(file);
      const video = document.createElement('video');
      video.muted = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.src = url;
      video.style.cssText = 'position:fixed;left:-9999px;width:2px;height:2px;opacity:0';
      document.body.appendChild(video);
      const finish = (err, blob) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        video.pause();
        video.removeAttribute('src');
        video.load();
        video.remove();
        if (err) reject(err); else resolve(blob);
      };
      const timer = setTimeout(() => finish(new Error('timeout')), 8000);
      const draw = () => {
        const w = video.videoWidth, h = video.videoHeight;
        if (!w || !h) return finish(new Error('nodim'));
        const scale = Math.min(1, 900 / Math.max(w, h));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(2, Math.round(w * scale));
        canvas.height = Math.max(2, Math.round(h * scale));
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(blob => blob ? finish(null, blob) : finish(new Error('blob')), 'image/jpeg', 0.82);
      };
      video.addEventListener('error', () => finish(new Error('video')));
      video.addEventListener('loadeddata', () => {
        const t = Number.isFinite(video.duration) ? Math.min(0.4, Math.max(0, video.duration * 0.12)) : 0;
        if (t > 0) {
          const onSeeked = () => { video.removeEventListener('seeked', onSeeked); draw(); };
          video.addEventListener('seeked', onSeeked);
          try { video.currentTime = t; } catch { draw(); }
        } else draw();
      }, { once: true });
    });
  }
  function showUgcPreview() {
    const form = $('#ugc-form');
    const box = $('#ugc-preview');
    const thumb = form.querySelector('input[name="thumb"]').files[0];
    const video = form.querySelector('input[name="video"]').files[0];
    box.replaceChildren();
    const file = thumb && thumb.size ? thumb : (video && video.size ? video : null);
    if (!file) { box.hidden = true; return; }
    box.hidden = false;
    const image = file.type.startsWith('image/') || /\.(jpe?g|png|webp)$/i.test(file.name);
    if (image) {
      const img = document.createElement('img');
      img.alt = '';
      img.src = URL.createObjectURL(file);
      box.appendChild(img);
    } else {
      const el = document.createElement('video');
      el.muted = true;
      el.playsInline = true;
      el.preload = 'metadata';
      el.src = URL.createObjectURL(file);
      box.appendChild(el);
    }
    const note = document.createElement('p');
    note.textContent = thumb && thumb.size
      ? 'This cover will be used.'
      : 'A cover frame is captured from the video when you save.';
    box.appendChild(note);
  }
  function ugcRow(v, index, total) {
    const thumb = v.thumb_url
      ? `<img src="${esc(v.thumb_url)}" alt="">`
      : '<span class="ugc-row-fallback" aria-hidden="true"></span>';
    return `
      <article class="ugc-row">
        ${thumb}
        <div>
          <div class="card-top">
            <strong>${esc(v.title)}</strong>
            <span class="tag ${esc(v.status)}">${esc(v.status)}</span>
            <span class="tag date">${esc(ugcLabel(v.category))}</span>
            ${v.brand ? `<span class="meta">${esc(v.brand)}</span>` : ''}
            <span class="meta">${v.has_video ? 'video file' : 'no video file'}</span>
            ${v.external_url ? '<span class="meta">link attached</span>' : ''}
          </div>
          ${v.caption ? `<p class="ugc-row-caption">${esc(v.caption)}</p>` : ''}
          ${[v.content_style, v.deliverables, v.skills].filter(Boolean).length
            ? `<p class="ugc-row-caption">${esc([v.content_style, v.deliverables, v.skills].filter(Boolean).join(' · '))}</p>`
            : ''}
          <div class="card-actions">
            <button class="btn small ghost" data-act="up" data-id="${v.id}" ${index === 0 ? 'disabled' : ''}>Move up</button>
            <button class="btn small ghost" data-act="down" data-id="${v.id}" ${index === total - 1 ? 'disabled' : ''}>Move down</button>
            <button class="btn small" data-act="edit" data-id="${v.id}">Edit</button>
            ${v.status === 'published'
              ? `<button class="btn small warn" data-act="unpub" data-id="${v.id}">Unpublish</button>`
              : `<button class="btn small" data-act="pub" data-id="${v.id}">Publish</button>`}
            <button class="btn small danger" data-act="del" data-id="${v.id}">Delete</button>
          </div>
        </div>
      </article>`;
  }
  async function loadUgc() {
    const token = ++ugcLoad;
    const data = await api('/api/admin/ugc');
    if (token !== ugcLoad) return;
    ugcVideos = data.videos || [];
    ugcCategories = data.categories || [];
    const soon = $('#ugc-soon');
    if (soon) soon.checked = !!data.coming_soon;
    const list = $('#ugc-list');
    list.innerHTML = ugcVideos.length
      ? ugcVideos.map((v, i) => ugcRow(v, i, ugcVideos.length)).join('')
      : '<p class="hint">No videos yet. Add your first video above. It stays a draft until you publish it.</p>';
  }
  async function buildUgcForm(form, publish) {
    const videoInput = form.querySelector('input[name="video"]');
    const thumbInput = form.querySelector('input[name="thumb"]');
    const urlInput = form.querySelector('input[name="external_url"]');
    const video = videoInput && videoInput.files[0];
    const thumb = thumbInput && thumbInput.files[0];
    const external = urlInput ? urlInput.value.trim() : '';
    if (video && video.size > 100 * 1024 * 1024) throw new Error('That video is over 100 MB. Export a smaller file and try again.');
    if (video && video.size && !/\.(mp4|mov|webm)$/i.test(video.name)) throw new Error('Use an MP4, MOV, or WebM video.');
    if (thumb && thumb.size && !/\.(jpe?g|png|webp)$/i.test(thumb.name)) throw new Error('Cover images need to be JPG, PNG, or WEBP.');
    if (external && !/^https:\/\//i.test(external)) throw new Error('Links need to start with https://');
    const fd = new FormData(form);
    if (!video || !video.size) fd.delete('video');
    if (!thumb || !thumb.size) fd.delete('thumb');
    if (urlInput) fd.set('external_url', external);
    if (publish != null) fd.set('publish', publish ? '1' : '0');
    else fd.delete('publish');
    if (video && video.size && (!thumb || !thumb.size)) {
      try {
        const blob = await capturePoster(video);
        if (blob) fd.set('thumb', blob, 'poster.jpg');
      } catch { /* a cover is optional */ }
    }
    return fd;
  }
  function openUgcEdit(id) {
    const v = ugcVideos.find(item => item.id === Number(id));
    if (!v) return;
    const options = ugcCategories.map(c =>
      `<option value="${esc(c.slug)}"${c.slug === v.category ? ' selected' : ''}>${esc(c.label)}</option>`).join('');
    const root = modal(`
      <h3>Edit video</h3>
      <p class="hint">${v.has_video ? 'A video file is saved.' : 'No video file yet.'}
        ${v.has_thumb ? 'A cover image is saved.' : 'No cover image yet.'}
        Upload a new file only to replace what is saved.</p>
      <form id="ugc-edit-form" autocomplete="off">
        <label>Title <input type="text" name="title" required maxlength="160" value="${esc(v.title)}"></label>
        <label>Brand <input type="text" name="brand" maxlength="120" value="${esc(v.brand || '')}"></label>
        <label>Category <select name="category" required>${options}</select></label>
        <label>Caption <textarea name="caption" rows="3" maxlength="600">${esc(v.caption || '')}</textarea></label>
        <label>Content style <span class="opt">(optional)</span>
          <input type="text" name="content_style" maxlength="160" value="${esc(v.content_style || '')}" placeholder="Recipe storytelling, product demo, unboxing"></label>
        <label>Deliverables <span class="opt">(optional)</span>
          <input type="text" name="deliverables" maxlength="160" value="${esc(v.deliverables || '')}" placeholder="30-sec vertical video"></label>
        <label>Skills <span class="opt">(optional)</span>
          <input type="text" name="skills" maxlength="240" value="${esc(v.skills || '')}" placeholder="Product placement, styling, preparation, editing"></label>
        <label>Replace video <input name="video" type="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm"></label>
        <label>Replace cover <input name="thumb" type="file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"></label>
        <label>Instagram, TikTok, or YouTube link
          <input name="external_url" type="url" maxlength="500" value="${esc(v.external_url || '')}" placeholder="https://"></label>
        <div class="ugc-progress" id="ugc-edit-progress" hidden role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
          <span id="ugc-edit-bar"></span>
        </div>
        <p id="ugc-edit-status" role="status"></p>
        <div class="card-actions">
          <button class="btn" type="submit">Save changes</button>
          <button class="btn ghost" type="button" data-close>Cancel</button>
        </div>
      </form>`, 'ugc-modal');
    root.querySelector('[data-close]').addEventListener('click', closeModal);
    root.querySelector('#ugc-edit-form').addEventListener('submit', async e => {
      e.preventDefault();
      if (ugcBusy) return;
      const form = e.target;
      const status = root.querySelector('#ugc-edit-status');
      const external = form.querySelector('input[name="external_url"]').value.trim();
      const video = form.querySelector('input[name="video"]').files[0];
      if (!v.has_video && (!video || !video.size) && !external) {
        status.textContent = 'Add a video file or an Instagram, TikTok, or YouTube link.';
        status.className = 'err';
        return;
      }
      ugcBusy = true;
      form.querySelectorAll('button').forEach(b => { b.disabled = true; });
      const bar = root.querySelector('#ugc-edit-bar');
      const wrap = root.querySelector('#ugc-edit-progress');
      wrap.hidden = false;
      status.className = '';
      try {
        const fd = await buildUgcForm(form, null);
        status.textContent = 'Saving…';
        await uploadForm(`/api/admin/ugc/${v.id}`, fd, bar, status);
        closeModal();
        await loadUgc();
      } catch (err) {
        status.textContent = err.message;
        status.className = 'err';
        form.querySelectorAll('button').forEach(b => { b.disabled = false; });
        wrap.hidden = true;
      } finally {
        ugcBusy = false;
      }
    });
  }

  const ugcForm = $('#ugc-form');
  if (ugcForm) {
    ugcForm.querySelector('input[name="video"]').addEventListener('change', showUgcPreview);
    ugcForm.querySelector('input[name="thumb"]').addEventListener('change', showUgcPreview);
    ugcForm.addEventListener('submit', async e => {
      e.preventDefault();
      if (ugcBusy) return;
      const status = $('#ugc-status');
      const publish = !!(e.submitter && e.submitter.dataset.publish === '1');
      const video = ugcForm.querySelector('input[name="video"]').files[0];
      const external = ugcForm.querySelector('input[name="external_url"]').value.trim();
      status.className = '';
      if ((!video || !video.size) && !external) {
        status.textContent = 'Add a video file or an Instagram, TikTok, or YouTube link.';
        status.className = 'err';
        return;
      }
      ugcBusy = true;
      ugcForm.querySelectorAll('button').forEach(b => { b.disabled = true; });
      const bar = $('#ugc-progress-bar');
      const wrap = $('#ugc-progress');
      wrap.hidden = false;
      bar.style.width = '0%';
      try {
        if (video && video.size && !ugcForm.querySelector('input[name="thumb"]').files[0]) {
          status.textContent = 'Preparing a cover frame…';
        }
        const fd = await buildUgcForm(ugcForm, publish);
        await uploadForm('/api/admin/ugc', fd, bar, status);
        ugcForm.reset();
        $('#ugc-preview').hidden = true;
        $('#ugc-preview').replaceChildren();
        status.textContent = publish
          ? 'Published. It is on the UGC page now.'
          : 'Saved as a draft. It stays off the public page until you publish it.';
        status.className = 'ok';
        await loadUgc();
      } catch (err) {
        status.textContent = err.message;
        status.className = 'err';
      } finally {
        ugcBusy = false;
        wrap.hidden = true;
        ugcForm.querySelectorAll('button').forEach(b => { b.disabled = false; });
      }
    });
  }
  const ugcSoon = $('#ugc-soon');
  if (ugcSoon) {
    ugcSoon.addEventListener('change', async e => {
      const on = e.target.checked;
      const st = $('#ugc-soon-status');
      st.textContent = 'Saving…';
      st.className = 'hint';
      try {
        await post('/api/admin/ugc/settings', { coming_soon: on });
        st.textContent = on
          ? 'The Coming Soon banner is visible on the UGC page.'
          : 'The Coming Soon banner is hidden. The portfolio grid is unchanged.';
        st.className = 'hint ok';
      } catch (err) {
        e.target.checked = !on;
        st.textContent = err.message;
        st.className = 'hint err';
      }
    });
  }
  const ugcList = $('#ugc-list');
  if (ugcList) {
    ugcList.addEventListener('click', async e => {
      const b = e.target.closest('button[data-act]');
      if (!b || ugcBusy) return;
      const id = Number(b.dataset.id);
      try {
        if (b.dataset.act === 'edit') { openUgcEdit(id); return; }
        if (b.dataset.act === 'up') await post('/api/admin/ugc/reorder', { id, direction: 'up' });
        if (b.dataset.act === 'down') await post('/api/admin/ugc/reorder', { id, direction: 'down' });
        if (b.dataset.act === 'pub') await post(`/api/admin/ugc/${id}/publish`);
        if (b.dataset.act === 'unpub') await post(`/api/admin/ugc/${id}/unpublish`);
        if (b.dataset.act === 'del') {
          if (!confirm('Delete this video permanently? The file will be removed from the server.')) return;
          await del(`/api/admin/ugc/${id}`);
        }
        await loadUgc();
      } catch (err) { alert(err.message); }
    });
  }

  loadMessages(); renderCal(); loadPosts(); loadPhotos();
  loadUgc().catch(err => { const el = $('#ugc-list'); if (el) el.textContent = err.message; });
})();
