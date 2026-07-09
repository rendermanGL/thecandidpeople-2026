// Availability calendar + timeslot picker + contact form
(function () {
  const grid = document.getElementById('cal-grid');
  const title = document.getElementById('cal-title');
  const slotWrap = document.getElementById('slot-wrap');
  const slotGrid = document.getElementById('slot-grid');
  const slotTitle = document.getElementById('slot-title');
  const form = document.getElementById('contact-form');
  const status = document.getElementById('form-status');
  const pickedBox = document.getElementById('picked-date');
  const pickedText = document.getElementById('picked-date-text');

  const now = new Date();
  let year = now.getFullYear(), month = now.getMonth(); // 0-based
  let selectedDate = null, selectedStart = null;
  let busy = {}, rules = { open: 540, close: 1080, session: 120, step: 60 };

  const pad = n => String(n).padStart(2, '0');
  const todayStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const fmtMin = m => `${Math.floor(m / 60)}:${pad(m % 60)}`;

  function startsFor(dateStr) {
    const intervals = busy[dateStr] || [];
    const starts = [];
    for (let s = rules.open; s + rules.session <= rules.close; s += rules.step) {
      const clash = intervals.some(([bs, be]) => s < be && s + rules.session > bs);
      starts.push({ s, free: !clash });
    }
    return starts;
  }
  const dayFull = dateStr => startsFor(dateStr).every(x => !x.free);

  async function render() {
    const mStr = `${year}-${pad(month + 1)}`;
    title.textContent = `${MONTHS[month]} ${year}`;
    try {
      const r = await fetch(`/api/availability?month=${mStr}`);
      const j = await r.json();
      busy = j.busy || {};
      rules = { open: j.open, close: j.close, session: j.session, step: j.step };
    } catch { busy = {}; }

    grid.innerHTML = '';
    ['Mo','Tu','We','Th','Fr','Sa','Su'].forEach(d => {
      const el = document.createElement('div'); el.className = 'dow'; el.textContent = d; grid.appendChild(el);
    });
    const offset = (new Date(year, month, 1).getDay() + 6) % 7; // Monday-start
    for (let i = 0; i < offset; i++) grid.appendChild(document.createElement('div'));
    const days = new Date(year, month + 1, 0).getDate();
    for (let d = 1; d <= days; d++) {
      const dateStr = `${mStr}-${pad(d)}`;
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'cal-day'; btn.textContent = d;
      if (dateStr <= todayStr) {
        btn.disabled = true;
      } else if (dayFull(dateStr)) {
        btn.classList.add('booked'); btn.disabled = true; btn.title = 'Fully booked';
      } else {
        btn.classList.add('free');
        if (dateStr === selectedDate) btn.classList.add('selected');
        btn.addEventListener('click', () => {
          if (selectedDate === dateStr) { clearSelection(); render(); return; }
          selectedDate = dateStr; selectedStart = null;
          updatePicked(); render();
        });
      }
      grid.appendChild(btn);
    }
    renderSlots();
  }

  function renderSlots() {
    if (!selectedDate) { slotWrap.hidden = true; return; }
    slotWrap.hidden = false;
    const [y, m, d] = selectedDate.split('-').map(Number);
    slotTitle.textContent = `${d} ${MONTHS[m - 1]} ${y} — pick a start time (sessions are 2 hours)`;
    slotGrid.innerHTML = '';
    startsFor(selectedDate).forEach(({ s, free }) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'slot';
      b.textContent = fmtMin(s);
      if (!free) { b.disabled = true; b.classList.add('taken'); b.title = 'Unavailable'; }
      else {
        if (s === selectedStart) b.classList.add('selected');
        b.addEventListener('click', () => {
          selectedStart = (selectedStart === s) ? null : s;
          updatePicked(); renderSlots();
        });
      }
      slotGrid.appendChild(b);
    });
  }

  function clearSelection() { selectedDate = null; selectedStart = null; updatePicked(); }

  function updatePicked() {
    if (selectedDate && selectedStart != null) {
      const [y, m, d] = selectedDate.split('-').map(Number);
      pickedText.textContent = `${d} ${MONTHS[m - 1]} ${y}, ${fmtMin(selectedStart)}–${fmtMin(selectedStart + rules.session)}`;
      pickedBox.hidden = false;
    } else if (selectedDate) {
      const [y, m, d] = selectedDate.split('-').map(Number);
      pickedText.textContent = `${d} ${MONTHS[m - 1]} ${y} — now pick a time below`;
      pickedBox.hidden = false;
    } else pickedBox.hidden = true;
  }

  document.getElementById('cal-prev').addEventListener('click', () => {
    month--; if (month < 0) { month = 11; year--; } render();
  });
  document.getElementById('cal-next').addEventListener('click', () => {
    month++; if (month > 11) { month = 0; year++; } render();
  });
  document.getElementById('clear-date').addEventListener('click', () => { clearSelection(); render(); });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    status.textContent = ''; status.className = '';
    if (selectedDate && selectedStart == null) {
      status.textContent = 'Please pick a time slot for your chosen date, or clear the date.';
      status.className = 'err';
      return;
    }
    const data = Object.fromEntries(new FormData(form).entries());
    if (selectedDate && selectedStart != null) { data.date = selectedDate; data.start = selectedStart; }
    const btn = form.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const r = await fetch('/api/contact', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data)
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Something went wrong.');
      form.reset(); clearSelection(); render();
      status.textContent = 'Thank you! Your message is on its way — we’ll reply within 48 hours.';
      status.className = 'ok';
    } catch (err) {
      status.textContent = err.message;
      status.className = 'err';
      render(); // refresh availability in case the slot was just taken
    } finally {
      btn.disabled = false; btn.textContent = 'Send message';
    }
  });

  render();
})();
