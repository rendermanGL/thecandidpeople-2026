// Quill blog editor (https://quilljs.com)
(function () {
  const $ = s => document.querySelector(s);
  const initial = JSON.parse(document.getElementById('post-content-data').textContent || '""');

  const quill = new Quill('#quill-editor', {
    theme: 'snow',
    placeholder: 'Write your story…',
    modules: {
      toolbar: [
        [{ header: [2, 3, false] }],
        ['bold', 'italic', 'underline', 'strike'],
        [{ color: [] }, { background: [] }],
        ['blockquote', 'code-block'],
        [{ list: 'ordered' }, { list: 'bullet' }],
        [{ align: [] }],
        ['link', 'image', 'video'],
        ['clean']
      ]
    }
  });
  if (initial) quill.clipboard.dangerouslyPasteHTML(initial);

  // Custom image handler: upload to the server, insert the URL
  // (default Quill behaviour embeds huge base64 blobs, which the server rejects)
  quill.getModule('toolbar').addHandler('image', () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/webp,image/gif';
    input.onchange = () => {
      const file = input.files && input.files[0];
      if (!file) return;
      if (file.size > 25 * 1024 * 1024) { alert('Image too large (max 25 MB).'); return; }
      const st = $('#save-status');
      st.textContent = 'Uploading image…';
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const r = await fetch('/api/admin/upload-image', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ filename: file.name, data: reader.result })
          });
          const j = await r.json();
          if (!r.ok) throw new Error(j.error || 'Upload failed');
          const range = quill.getSelection(true);
          quill.insertEmbed(range.index, 'image', j.url, 'user');
          quill.setSelection(range.index + 1);
          st.textContent = '';
        } catch (err) { st.textContent = err.message; }
      };
      reader.readAsDataURL(file);
    };
    input.click();
  });

  const slugify = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120);
  $('#post-title').addEventListener('input', () => {
    if (!$('#post-slug').dataset.touched) $('#post-slug').value = slugify($('#post-title').value);
  });
  $('#post-slug').addEventListener('input', () => { $('#post-slug').dataset.touched = '1'; });

  async function save(publish) {
    const st = $('#save-status');
    st.textContent = 'Saving…';
    try {
      const r = await fetch('/api/admin/posts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: $('#post-id').value || null,
          title: $('#post-title').value,
          slug: $('#post-slug').value,
          excerpt: $('#post-excerpt').value,
          cover: $('#post-cover').value,
          content: quill.getSemanticHTML(),
          publish
        })
      });
      const j = await r.json();
      if (r.status === 401) { location.href = '/admin'; return; }
      if (!r.ok) throw new Error(j.error || 'Save failed');
      if (!$('#post-id').value) {
        history.replaceState(null, '', `/admin/blog/edit/${j.id}`);
        $('#post-id').value = j.id;
      }
      $('#post-slug').value = j.slug;
      const pill = $('#post-status');
      pill.textContent = j.status; pill.className = `status-pill ${j.status}`;
      st.textContent = publish ? 'Published ✓' : 'Draft saved ✓';
      setTimeout(() => { st.textContent = ''; }, 2500);
    } catch (err) { st.textContent = err.message; }
  }

  $('#btn-save').addEventListener('click', () => save(false));
  $('#btn-publish').addEventListener('click', () => save(true));
  const unpub = $('#btn-unpublish');
  if (unpub) unpub.addEventListener('click', async () => {
    await save(false);
    await fetch(`/api/admin/posts/${$('#post-id').value}/unpublish`, { method: 'POST' });
    location.reload();
  });
  const delBtn = $('#btn-delete');
  if (delBtn) delBtn.addEventListener('click', async () => {
    if (!confirm('Delete this post permanently?')) return;
    await fetch(`/api/admin/posts/${$('#post-id').value}`, { method: 'DELETE' });
    location.href = '/admin/dashboard#blog';
  });
})();
