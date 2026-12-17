// ===== IndexedDB =====
let db;
const state = { bucket: null, path: '', query: '' };
const ALLOWED = ['pdf', 'docx', 'xlsx', 'jpg', 'jpeg'];

const DEFAULTS = {
  'bucket-akademik': ['Data_Mahasiswa', 'Data_Nilai', 'Kartu_Rencana_Studi', 'Transkrip_Nilai'],
  'bucket-dosen': ['Data_Dosen', 'RPS', 'Materi_Pengajaran'],
  'bucket-materi': ['Materi_Kuliah', 'Modul_Praktikum', 'Tugas_dan_Soal'],
  'bucket-administrasi': ['Surat_Masuk', 'Surat_Keluar', 'Laporan_Keuangan'],
  'bucket-arsip': ['Arsip_Nilai', 'Arsip_Kelulusan', 'Arsip_Dokumen']
};

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('bucketStorageDB', 1);
    req.onupgradeneeded = e => {
      const d = e.target.result;
      d.createObjectStore('buckets', { keyPath: 'name' });
      const items = d.createObjectStore('items', { keyPath: 'id', autoIncrement: true });
      items.createIndex('bucket', 'bucket', { unique: false });
    };
    req.onsuccess = e => resolve(e.target.result);
    req.onerror = () => reject(req.error);
  });
}

function tx(store, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const r = fn(t.objectStore(store));
    t.oncomplete = () => resolve(r && r.result);
    t.onerror = () => reject(t.error);
  });
}

const getBuckets = () => tx('buckets', 'readonly', s => s.getAll());
const addBucket = name => tx('buckets', 'readwrite', s => s.put({ name }));
const getItems = bucket => tx('items', 'readonly', s => s.index('bucket').getAll(bucket));
const addItem = item => tx('items', 'readwrite', s => s.add(item));

function runDelete(storeNames, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(storeNames, 'readwrite');
    fn(t);
    t.oncomplete = resolve;
    t.onerror = () => reject(t.error);
  });
}

async function removeBucket(name) {
  const items = await getItems(name);
  await runDelete(['buckets', 'items'], t => {
    t.objectStore('buckets').delete(name);
    items.forEach(i => t.objectStore('items').delete(i.id));
  });
}

async function removeItem(item) {
  const all = await getItems(state.bucket);
  const prefix = item.path + item.name + '/';
  const ids = all
    .filter(i => i.id === item.id || (item.type === 'folder' && i.path.startsWith(prefix)))
    .map(i => i.id);
  await runDelete('items', t => ids.forEach(id => t.objectStore('items').delete(id)));
}

async function seed() {
  if ((await getBuckets()).length) return;
  for (const [name, folders] of Object.entries(DEFAULTS)) {
    await addBucket(name);
    for (const f of folders) {
      await addItem({ bucket: name, path: '', name: f, type: 'folder', size: 0, created: Date.now() });
    }
  }
}

// ===== Helpers =====
const $ = id => document.getElementById(id);
const fmt = b => b < 1024 ? b + ' B' : b < 1048576 ? (b / 1024).toFixed(1) + ' KB' : (b / 1048576).toFixed(1) + ' MB';
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ===== Render =====
async function renderSidebar() {
  const buckets = await getBuckets();
  let total = 0;
  const html = [];
  for (const b of buckets) {
    const files = (await getItems(b.name)).filter(i => i.type === 'file');
    total += files.reduce((a, f) => a + f.size, 0);
    html.push(`<li class="${b.name === state.bucket ? 'active' : ''}" data-b="${esc(b.name)}"><span>${esc(b.name)}</span><small>${files.length}</small></li>`);
  }
  $('bucketList').innerHTML = html.join('');
  $('totalInfo').textContent = `Total terpakai: ${fmt(total)} / ${buckets.length} bucket`;
}

async function renderMain() {
  if (!state.bucket) {
    $('crumb').innerHTML = '';
    $('dropzone').textContent = 'Belum ada bucket.';
    $('content').innerHTML = '<div class="empty">Buat bucket dulu lewat tombol "Buat bucket".</div>';
    return;
  }
  const all = await getItems(state.bucket);
  const q = state.query.trim().toLowerCase();
  const list = (q ? all.filter(i => i.name.toLowerCase().includes(q)) : all.filter(i => i.path === state.path))
    .sort((a, b) => a.type === b.type ? a.name.localeCompare(b.name) : (a.type === 'folder' ? -1 : 1));

  // breadcrumb
  let crumb = `<a data-p="">${esc(state.bucket)}</a>`;
  let acc = '';
  state.path.split('/').filter(Boolean).forEach(p => {
    acc += p + '/';
    crumb += ` / <a data-p="${esc(acc)}">${esc(p)}</a>`;
  });
  $('crumb').innerHTML = crumb;
  $('dropzone').innerHTML = `Seret file ke sini untuk mengunggah ke <b>${esc(state.bucket)}/${esc(state.path)}</b>`;

  if (!list.length) {
    $('content').innerHTML = `<div class="empty">${q ? `Tidak ada hasil untuk "${esc(q)}".` : 'Folder ini kosong. Unggah file atau buat folder baru.'}</div>`;
    return;
  }

  const head = `<div class="row head"><span>Nama</span><span class="loc">Lokasi</span><span class="size">Ukuran</span><span class="date">Tanggal</span><span>Aksi</span></div>`;
  const rows = list.map(i => {
    const isF = i.type === 'folder';
    return `<div class="row" data-id="${i.id}">
      <span class="name" data-act="${isF ? 'open' : 'view'}">${isF ? '📁' : '📄'} ${esc(i.name)}</span>
      <span class="loc">${esc(state.bucket + '/' + i.path)}</span>
      <span class="size">${isF ? '-' : fmt(i.size)}</span>
      <span class="date">${new Date(i.created).toLocaleDateString('id-ID')}</span>
      <span>${isF ? '' : '<button class="link" data-act="download">Unduh</button>'}<button class="link del" data-act="delete">Hapus</button></span>
    </div>`;
  }).join('');
  $('content').innerHTML = head + rows;
}

async function refresh() {
  await renderSidebar();
  await renderMain();
}

// ===== Actions =====
async function uploadFiles(fileList) {
  if (!state.bucket) return alert('Pilih bucket dulu.');
  const rejected = [];
  for (const f of Array.from(fileList)) {
    const ext = f.name.split('.').pop().toLowerCase();
    if (!ALLOWED.includes(ext)) { rejected.push(f.name); continue; }
    await addItem({ bucket: state.bucket, path: state.path, name: f.name, type: 'file', size: f.size, mime: f.type, blob: f, created: Date.now() });
  }
  if (rejected.length) alert('Format tidak didukung (hanya PDF, DOCX, XLSX, JPG):\n' + rejected.join('\n'));
  refresh();
}

$('btnNewBucket').onclick = async () => {
  let name = prompt('Nama bucket baru:');
  if (!name) return;
  name = name.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!name) return alert('Nama tidak valid.');
  if ((await getBuckets()).some(b => b.name === name)) return alert('Bucket sudah ada.');
  await addBucket(name);
  state.bucket = name; state.path = ''; state.query = ''; $('search').value = '';
  refresh();
};

$('btnNewFolder').onclick = async () => {
  if (!state.bucket) return;
  let name = prompt('Nama folder baru:');
  if (!name) return;
  name = name.trim().replace(/\s+/g, '_');
  if (!name || name.includes('/')) return alert('Nama folder tidak valid.');
  const items = await getItems(state.bucket);
  if (items.some(i => i.path === state.path && i.name === name)) return alert('Nama sudah dipakai.');
  await addItem({ bucket: state.bucket, path: state.path, name, type: 'folder', size: 0, created: Date.now() });
  refresh();
};

$('btnUpload').onclick = () => $('fileInput').click();
$('fileInput').onchange = async () => {
  await uploadFiles($('fileInput').files);
  $('fileInput').value = '';
};

$('btnDelBucket').onclick = async () => {
  if (!state.bucket) return;
  if (!confirm(`Hapus bucket "${state.bucket}" beserta seluruh isinya?`)) return;
  await removeBucket(state.bucket);
  const b = await getBuckets();
  state.bucket = b[0] ? b[0].name : null;
  state.path = '';
  refresh();
};

$('search').oninput = e => { state.query = e.target.value; renderMain(); };

$('bucketList').onclick = e => {
  const li = e.target.closest('li');
  if (!li) return;
  state.bucket = li.dataset.b; state.path = ''; state.query = ''; $('search').value = '';
  refresh();
};

$('crumb').onclick = e => {
  const a = e.target.closest('a');
  if (!a) return;
  state.path = a.dataset.p; state.query = ''; $('search').value = '';
  refresh();
};

$('content').onclick = async e => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const id = Number(btn.closest('.row').dataset.id);
  const item = (await getItems(state.bucket)).find(i => i.id === id);
  if (!item) return;
  const act = btn.dataset.act;

  if (act === 'open') {
    state.path = item.path + item.name + '/'; state.query = ''; $('search').value = '';
  } else if (act === 'view') {
    window.open(URL.createObjectURL(item.blob), '_blank'); return;
  } else if (act === 'download') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(item.blob); a.download = item.name; a.click(); return;
  } else if (act === 'delete') {
    if (!confirm(`Hapus "${item.name}"?`)) return;
    await removeItem(item);
  }
  refresh();
};

// drag & drop
['dropzone', 'content'].forEach(id => {
  const el = $(id);
  el.addEventListener('dragover', e => { e.preventDefault(); $('dropzone').classList.add('over'); });
  el.addEventListener('dragleave', () => $('dropzone').classList.remove('over'));
  el.addEventListener('drop', e => {
    e.preventDefault();
    $('dropzone').classList.remove('over');
    uploadFiles(e.dataTransfer.files);
  });
});

// ===== Init =====
(async () => {
  db = await openDB();
  await seed();
  const b = await getBuckets();
  state.bucket = b[0] ? b[0].name : null;
  refresh();
})();