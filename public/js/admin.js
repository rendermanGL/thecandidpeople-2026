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
  }));
  if (location.hash) {
    const b = document.querySelector(`.admin-nav button[data-tab="${location.hash.slice(1)}"]`);
    if (b) b.click();
  }

  /* Modal helper */
  function modal(html) {
    const root = $('#modal-root');
    root.innerHTML = `<div class="modal-overlay"><div class="modal">${html}</div></div>`;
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

  loadMessages(); renderCal(); loadPosts(); loadPhotos();
})();
