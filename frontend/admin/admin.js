const API_BASE = window.location.hostname === 'localhost'
  ? `http://localhost:${window.location.port || 3000}`
  : 'https://studyvault-api.onrender.com';

// ── ESCAPE HELPERS (XSS) ─────────────────────────────
function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

let adminUser = null;
let adminToken = null;
let allAdminPapers = [];
let adminPage = 1;
let adminTotalPages = 1;
let adminTotal = 0;
let adminSearch = '';
let searchTimer = null;

// ── AUTH ──────────────────────────────────────────────
firebase.auth().onAuthStateChanged(async (user) => {
  if (user) {
    adminUser = user;
    adminToken = await user.getIdToken();
    // Verify admin access
    try {
      const res = await apiFetch('/api/admin/stats');
      if (!res.ok) {
        document.getElementById('authRestricted').style.display = 'block';
        document.getElementById('authError').textContent = '';
        firebase.auth().signOut();
        return;
      }
      document.getElementById('authGate').classList.add('hidden');
      document.getElementById('dashboard').classList.remove('hidden');
      document.getElementById('authRestricted').style.display = 'none';
      document.getElementById('authError').textContent = '';
      const avImg = document.getElementById('adminAvatar');
      const avCircle = document.getElementById('adminAvatarCircle');
      if (user.photoURL) {
        avImg.src = user.photoURL;
        avImg.hidden = false;
        avCircle.hidden = true;
      } else {
        avCircle.textContent = (user.displayName || 'A').charAt(0).toUpperCase();
        avCircle.hidden = false;
        avImg.hidden = true;
      }
      document.getElementById('adminWelcomeName').textContent = user.displayName || 'Admin';
      document.getElementById('adminWelcomeEmail').textContent = user.email || '';
      loadDashboard();
    } catch (e) {
      document.getElementById('authError').textContent = 'Failed to verify admin access. Only authorized admins can sign in here.';
      firebase.auth().signOut();
    }
  } else {
    adminUser = null;
    adminToken = null;
    document.getElementById('authGate').classList.remove('hidden');
    document.getElementById('dashboard').classList.add('hidden');
  }
});

function adminSignIn() {
  const provider = new firebase.auth.GoogleAuthProvider();
  firebase.auth().signInWithPopup(provider).catch(err => {
    if (err.code !== 'auth/popup-closed-by-user') {
      document.getElementById('authError').textContent = 'Sign in failed. Try again.';
    }
  });
}

// ── ADMIN PROFILE ─────────────────────────────────────
function openAdminProfile() {
  if (!adminUser) return;
  const av = document.getElementById('adminProfileAvatar');
  const avc = document.getElementById('adminProfileAvatarCircle');
  if (adminUser.photoURL) {
    av.src = adminUser.photoURL;
    av.hidden = false;
    avc.hidden = true;
  } else {
    avc.textContent = (adminUser.displayName || 'A').charAt(0).toUpperCase();
    avc.hidden = false;
    av.hidden = true;
  }
  document.getElementById('adminProfileName').textContent = adminUser.displayName || 'Admin';
  document.getElementById('adminProfileEmail').textContent = adminUser.email || '';
  document.getElementById('adminProfileModal').classList.add('open');
}

function closeAdminProfile() {
  document.getElementById('adminProfileModal').classList.remove('open');
}

async function apiFetch(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (adminToken) headers['Authorization'] = `Bearer ${adminToken}`;
  if (options.body && typeof options.body === 'object' && !(options.body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(options.body);
  }
  return fetch(`${API_BASE}${path}`, { ...options, headers });
}

// ── DASHBOARD ─────────────────────────────────────────
async function loadDashboard() {
  await Promise.all([loadStats(), loadAdminPapers()]);
}

async function loadStats() {
  try {
    const res = await apiFetch('/api/admin/stats');
    const data = await res.json();
    document.getElementById('sTotalPapers').textContent = data.totalPapers || 0;
    document.getElementById('sPending').textContent = data.pendingCount || 0;
    document.getElementById('sDownloads').textContent = (data.totalDownloads || 0).toLocaleString();
    document.getElementById('sUsers').textContent = data.totalUsers || 0;
    document.getElementById('sReviews').textContent = data.totalReviews || 0;
    document.getElementById('sFeedback').textContent = (data.totalFeedback || 0) + (data.totalContacts || 0);
  } catch (e) {
    showToast('Failed to load stats.');
  }
}

// ── PAPERS ────────────────────────────────────────────
async function loadAdminPapers(page = 1) {
  const status = document.getElementById('statusFilter').value;
  const tbody = document.getElementById('papersTableBody');
  tbody.innerHTML = '<tr><td colspan="8" class="table-loading">Loading papers...</td></tr>';
  try {
    const params = new URLSearchParams({ status, page, q: adminSearch });
    const res = await apiFetch(`/api/admin/papers?${params}`);
    if (!res.ok) {
      tbody.innerHTML = '<tr><td colspan="8" class="table-loading">Failed to load papers.</td></tr>';
      return;
    }
    const json = await res.json();
    allAdminPapers = Array.isArray(json) ? json : (json.data || []);
    adminPage = page;
    if (json.pagination) {
      adminTotalPages = json.pagination.totalPages || 1;
      adminTotal = json.pagination.total || allAdminPapers.length;
    } else {
      adminTotalPages = 1;
      adminTotal = allAdminPapers.length;
    }
    renderAdminPapers(allAdminPapers);
    renderAdminPagination();
  } catch (e) {
    tbody.innerHTML = '<tr><td colspan="8" class="table-loading">Failed to load papers.</td></tr>';
  }
}

function filterAdminPapers() {
  adminSearch = document.getElementById('paperSearch').value.trim();
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => loadAdminPapers(1), 350);
}

function changeAdminPage(page) {
  if (page < 1 || page > adminTotalPages) return;
  loadAdminPapers(page);
  document.getElementById('papersTableWrap').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function renderAdminPagination() {
  const el = document.getElementById('papersPagination');
  if (!el) return;
  if (adminTotalPages <= 1 && adminTotal === 0) {
    el.innerHTML = '';
    return;
  }
  const pages = [];
  const start = Math.max(1, adminPage - 2);
  const end = Math.min(adminTotalPages, start + 4);
  for (let i = start; i <= end; i++) {
    pages.push(`<button class="pager-btn ${i === adminPage ? 'pager-active' : ''}" onclick="changeAdminPage(${i})">${i}</button>`);
  }
  el.innerHTML = `
    <div class="pager-info">Page ${adminPage} of ${adminTotalPages} &middot; ${adminTotal} papers</div>
    <div class="pager-controls">
      <button class="pager-btn" onclick="changeAdminPage(${adminPage - 1})" ${adminPage <= 1 ? 'disabled' : ''}>&#8592; Prev</button>
      ${pages.join('')}
      <button class="pager-btn" onclick="changeAdminPage(${adminPage + 1})" ${adminPage >= adminTotalPages ? 'disabled' : ''}>Next &#8594;</button>
    </div>`;
}

function renderAdminPapers(papers) {
  const tbody = document.getElementById('papersTableBody');
  if (!papers.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="table-loading">No papers found.</td></tr>';
    return;
  }
  tbody.innerHTML = papers.map(p => {
    const previewUrl = (p.downloadURL || '').replace('/fl_attachment/', '/');
    return `
    <tr>
      <td class="table-title" data-label="Title" title="${escAttr(p.title || '')}">${esc(p.title) || 'Untitled'}</td>
      <td data-label="Course">${esc(p.course) || '-'}</td>
      <td data-label="Type">${esc(p.type) || '-'}</td>
      <td data-label="Year">${esc(p.year) || '-'}</td>
      <td data-label="Status"><span class="status-badge status-${esc(p.status) || 'pending'}">${esc(p.status) || 'pending'}</span></td>
      <td data-label="Downloads">${p.downloads || 0}</td>
      <td data-label="Uploaded By">${esc(p.uploaderName) || '-'}</td>
      <td data-label="Actions">
        <div class="table-actions">
          ${p.downloadURL ? `<button class="btn-sm btn-preview" data-url="${escAttr(previewUrl)}" data-title="${escAttr(p.title || '')}" onclick="openPreview(this)" title="Preview">&#128065; Preview</button>` : ''}
          <button class="btn-sm btn-edit" data-edit-id="${p.id}" data-title="${escAttr(p.title || '')}" data-type="${escAttr(p.type || '')}" data-course="${escAttr(p.course || '')}" data-univ="${escAttr(p.university || p.univ || '')}" data-year="${escAttr(p.year || '')}" onclick="openEditPaper(this)">Edit</button>
          ${p.status !== 'approved' ? `<button class="btn-sm btn-approve" onclick="approvePaper('${p.id}')">Approve</button>` : ''}
          ${p.status !== 'rejected' ? `<button class="btn-sm btn-reject" onclick="rejectPaper('${p.id}')">Reject</button>` : ''}
          <button class="btn-sm btn-delete" onclick="deletePaper('${p.id}')">Delete</button>
        </div>
      </td>
    </tr>
  `;}).join('');
}

function escAttr(str) {
  return String(str).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function fmtDate(t) {
  if (!t) return '-';
  let d = null;
  if (typeof t === 'object' && t.seconds != null)        d = new Date(t.seconds * 1000);
  else if (typeof t === 'object' && t._seconds != null)  d = new Date(t._seconds * 1000);
  else if (typeof t === 'string')                        d = new Date(t);
  else                                                   d = new Date(t);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString();
}

// ── EDIT PAPER ────────────────────────────────────────
let editingPaperId = null;

function openEditPaper(btn) {
  editingPaperId = btn.dataset.editId;
  document.getElementById('editTitle').value = btn.dataset.title;
  document.getElementById('editType').value  = btn.dataset.type;
  document.getElementById('editCourse').value = btn.dataset.course;
  document.getElementById('editUniv').value  = btn.dataset.univ;
  document.getElementById('editYear').value  = btn.dataset.year;
  document.getElementById('editPaperModal').classList.add('open');
}

function closeEditPaper() {
  editingPaperId = null;
  document.getElementById('editPaperModal').classList.remove('open');
}

async function saveEditPaper() {
  const title = document.getElementById('editTitle').value.trim();
  const type = document.getElementById('editType').value;
  const course = document.getElementById('editCourse').value;
  const university = document.getElementById('editUniv').value.trim();
  const year = document.getElementById('editYear').value.trim();
  if (!title || !course) { showToast('Title and course are required.'); return; }
  try {
    await apiFetch(`/api/admin/papers/${editingPaperId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, type, course, university, year })
    });
    closeEditPaper();
    loadAdminPapers(adminPage);
    showToast('Paper updated.');
  } catch (e) { showToast('Failed to update.'); }
}

async function approvePaper(id) {
  try {
    await apiFetch(`/api/admin/papers/${id}/approve`, { method: 'PATCH' });
    showToast('Paper approved.');
    loadAdminPapers(adminPage);
  } catch (e) { showToast('Failed.'); }
}

async function rejectPaper(id) {
  document.getElementById('rejectReason').value = '';
  document.getElementById('rejectPaperId').value = id;
  document.getElementById('rejectModal').classList.add('open');
}

function closeRejectModal() {
  document.getElementById('rejectModal').classList.remove('open');
}

async function confirmRejectPaper() {
  const id = document.getElementById('rejectPaperId').value;
  const reason = document.getElementById('rejectReason').value.trim();
  if (!id) return;
  try {
    const res = await apiFetch(`/api/admin/papers/${id}/reject`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason })
    });
    if (!res.ok) throw new Error();
    closeRejectModal();
    showToast('Paper rejected.');
    loadAdminPapers(adminPage);
  } catch (e) { showToast('Failed.'); }
}

async function deletePaper(id) {
  if (!confirm('Are you sure you want to delete this paper?')) return;
  try {
    await apiFetch(`/api/admin/papers/${id}`, { method: 'DELETE' });
    showToast('Paper deleted.');
    loadAdminPapers(adminPage);
  } catch (e) { showToast('Failed.'); }
}

// ── PREVIEW ─────────────────────────────────────────
function openPreview(btn) {
  document.getElementById('previewTitle').textContent = btn.dataset.title || 'Preview';
  document.getElementById('previewFrame').src = btn.dataset.url || '';
  document.getElementById('previewDownload').href = btn.dataset.url || '';
  document.getElementById('previewModal').classList.add('open');
}

function closePreview() {
  document.getElementById('previewFrame').src = '';
  document.getElementById('previewModal').classList.remove('open');
}

// ── REVIEW VIEW ─────────────────────────────────────
function openReviewView(btn) {
  document.getElementById('reviewViewName').textContent = btn.dataset.name || 'Anonymous';
  document.getElementById('reviewViewStars').innerHTML =
    '&#9733;'.repeat(parseInt(btn.dataset.stars) || 0) + '&#9734;'.repeat(5 - (parseInt(btn.dataset.stars) || 0));
  document.getElementById('reviewViewMsg').textContent = btn.dataset.msg || '';
  document.getElementById('reviewViewStatus').innerHTML =
    `<span class="status-badge status-${escAttr(btn.dataset.status || 'pending')}">${esc(btn.dataset.status) || 'pending'}</span>`;
  document.getElementById('reviewViewModal').classList.add('open');
}

function closeReviewView() {
  document.getElementById('reviewViewModal').classList.remove('open');
}

// ── TABS ──────────────────────────────────────────────
function switchTab(tab) {
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelector(`.tab[data-tab="${tab}"]`).classList.add('active');

  document.getElementById('papersTab').classList.toggle('hidden', tab !== 'papers');
  document.getElementById('usersTab').classList.toggle('hidden', tab !== 'users');
  document.getElementById('reviewsTab').classList.toggle('hidden', tab !== 'reviews');
  document.getElementById('reportsTab').classList.toggle('hidden', tab !== 'reports');
  document.getElementById('bulkTab').classList.toggle('hidden', tab !== 'bulk');
  document.getElementById('paperFilters').classList.toggle('hidden', tab !== 'papers');

  if (tab === 'users') loadAdminUsers();
  if (tab === 'reviews') loadAdminReviews();
  if (tab === 'reports') loadAdminReports();
  if (tab === 'bulk') initBulkImport();
}

// ── ADMIN BULK CATALOG IMPORT ─────────────────────────
let bulkManifest = [];
let bulkManifestLoaded = false;

async function initBulkImport() {
  if (bulkManifestLoaded) { updateBulkImportSummary(); return; }
  const summary = document.getElementById('bulkImportSummary');
  try {
    const res = await fetch('import-manifest.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('Could not load the import manifest.');
    const data = await res.json();
    bulkManifest = data.items || [];
    bulkManifestLoaded = true;
    updateBulkImportSummary();
  } catch (err) { summary.textContent = err.message; }
}

function getBulkFileMap(inputId) {
  return new Map(Array.from(document.getElementById(inputId).files || []).map(file => [file.name.toLowerCase(), file]));
}

function getBulkSelection() {
  const source = getBulkFileMap('bulkSourceFolder');
  const optimized = getBulkFileMap('bulkOptimizedFolder');
  return bulkManifest.map(item => ({ item, file: optimized.get((item.uploadFileName || item.fileName).toLowerCase()) || source.get(item.fileName.toLowerCase()) || null }))
    .filter(entry => entry.file);
}

function updateBulkImportSummary() {
  if (!bulkManifestLoaded) return;
  const selection = getBulkSelection();
  const missing = bulkManifest.length - selection.length;
  const tooLarge = selection.filter(({ file }) => file.size > 30 * 1024 * 1024).length;
  document.getElementById('bulkImportSummary').textContent = `${selection.length} of ${bulkManifest.length} catalog files found` +
    `${missing ? ` · ${missing} missing` : ''}${tooLarge ? ` · ${tooLarge} still over 30 MB` : ''}. Scanned review PDFs are excluded.`;
  document.getElementById('bulkStartButton').disabled = !adminUser || selection.length === 0 || tooLarge > 0;
}

document.getElementById('bulkSourceFolder')?.addEventListener('change', updateBulkImportSummary);
document.getElementById('bulkOptimizedFolder')?.addEventListener('change', updateBulkImportSummary);

function resetBulkImport() {
  document.getElementById('bulkSourceFolder').value = '';
  document.getElementById('bulkOptimizedFolder').value = '';
  document.getElementById('bulkImportProgress').textContent = '';
  document.getElementById('bulkImportLog').replaceChildren();
  updateBulkImportSummary();
}

async function startBulkImport() {
  const selection = getBulkSelection();
  if (!adminUser || !selection.length || selection.some(({ file }) => file.size > 30 * 1024 * 1024)) return;
  const button = document.getElementById('bulkStartButton');
  const progress = document.getElementById('bulkImportProgress');
  const log = document.getElementById('bulkImportLog');
  button.disabled = true;
  button.textContent = 'Uploading…';
  let uploaded = 0;
  let skipped = 0;
  const failed = [];
  try {
    for (let offset = 0; offset < selection.length; offset += 10) {
      const batch = selection.slice(offset, offset + 10);
      progress.textContent = `Uploading batch ${Math.floor(offset / 10) + 1} · ${uploaded} of ${selection.length} complete`;
      const form = new FormData();
      form.append('metadata', JSON.stringify(batch.map(({ item }) => item)));
      batch.forEach(({ item, file }) => form.append('files', file, item.fileName));
      const token = await adminUser.getIdToken();
      const res = await fetch(`${API_BASE}/api/papers/bulk`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form });
      const result = await res.json().catch(() => ({}));
      if (!res.ok && res.status !== 207) throw new Error(result.error || `Batch failed (${res.status}).`);
      uploaded += (result.created || []).length;
      skipped += (result.skipped || []).length;
      (result.failed || []).forEach(entry => failed.push(entry));
      (result.created || []).forEach(entry => { const row = document.createElement('div'); row.textContent = `Added: ${entry.title}`; log.appendChild(row); });
      (result.failed || []).forEach(entry => { const row = document.createElement('div'); row.className = 'bulk-import-error'; row.textContent = `Failed: ${entry.fileName} — ${entry.error}`; log.appendChild(row); });
    }
    progress.textContent = `Import finished: ${uploaded} uploaded, ${skipped} already present, ${failed.length} failed.`;
  } catch (err) {
    progress.textContent = `Paused after ${uploaded} uploads: ${err.message}. Retry safely; already imported files are detected by content hash.`;
  } finally {
    button.textContent = 'Upload approved catalog';
    updateBulkImportSummary();
  }
}

// ── REPORTS ───────────────────────────────────────────
async function loadAdminReports() {
  try {
    const res = await apiFetch('/api/admin/reports?status=all');
    const reports = await res.json();
    const tbody = document.getElementById('reportsTableBody');
    if (!reports.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="table-loading">No reports yet.</td></tr>';
      return;
    }
    const fmtTime = (t) => {
      if (!t) return '';
      let ts = null;
      if (typeof t === 'object' && t.seconds != null)       ts = t.seconds * 1000;
      else if (typeof t === 'object' && t._seconds != null) ts = t._seconds * 1000;
      else if (typeof t === 'string')                       ts = Date.parse(t);
      if (!ts || isNaN(ts)) return '';
      return new Date(ts).toLocaleString();
    };
    tbody.innerHTML = reports.map(r => `
      <tr>
        <td class="table-title" data-label="Paper">${esc(r.paperTitle) || 'Untitled'}</td>
        <td data-label="Reporter">${esc(r.reporterEmail) || 'Anonymous'}</td>
        <td class="table-title" data-label="Reason">
          <div>${esc(r.reason) || '-'}</div>
          <div class="table-sub">${fmtTime(r.createdAt)}</div>
        </td>
        <td data-label="Status"><span class="status-badge status-${esc(r.status) || 'open'}">${esc(r.status) || 'open'}</span></td>
        <td data-label="Actions">
          <div class="table-actions">
            ${r.status !== 'resolved' ? `<button class="btn-sm btn-approve" onclick="resolveReport('${r.id}')">Resolve</button>` : ''}
            <button class="btn-sm btn-delete" onclick="deleteReport('${r.id}')">Delete</button>
          </div>
        </td>
      </tr>
    `).join('');
  } catch (e) {
    document.getElementById('reportsTableBody').innerHTML =
      '<tr><td colspan="5" class="table-loading">Failed to load reports.</td></tr>';
  }
}

async function resolveReport(id) {
  try {
    await apiFetch(`/api/admin/reports/${id}/resolve`, { method: 'PATCH' });
    showToast('Report resolved.');
    loadAdminReports();
  } catch (e) { showToast('Failed.'); }
}

async function deleteReport(id) {
  if (!confirm('Delete this report?')) return;
  try {
    await apiFetch(`/api/admin/reports/${id}`, { method: 'DELETE' });
    showToast('Report deleted.');
    loadAdminReports();
  } catch (e) { showToast('Failed.'); }
}

// ── DOWNLOAD HISTORY CLEANUP ──────────────────────────
async function clearDownloadHistory() {
  const days = prompt('Delete download history older than how many days? (0 = all history)', '30');
  if (days === null) return;
  const n = parseInt(days);
  if (isNaN(n) || n < 0) { showToast('Enter a valid number of days.'); return; }
  if (!confirm(`Delete download history ${n === 0 ? 'entries' : 'older than ' + n + ' days'}? This cannot be undone.`)) return;
  try {
    const q = n > 0 ? `?olderThanDays=${n}` : '';
    const res = await apiFetch(`/api/admin/downloads${q}`, { method: 'DELETE' });
    const data = await res.json();
    showToast(`Deleted ${data.deleted || 0} history entr${data.deleted === 1 ? 'y' : 'ies'}.`);
  } catch (e) { showToast('Failed.'); }
}

async function loadAdminUsers() {
  try {
    const res = await apiFetch('/api/admin/users');
    const users = await res.json();
    const tbody = document.getElementById('usersTableBody');
    if (!users.length) {
      tbody.innerHTML = '<tr><td colspan="3" class="table-loading">No users yet.</td></tr>';
      return;
    }
    tbody.innerHTML = users.map(u => `
      <tr>
        <td data-label="Name">${esc(u.name) || '-'}</td>
        <td data-label="Email">${esc(u.email) || '-'}</td>
        <td data-label="Joined">${fmtDate(u.joinedAt)}</td>
      </tr>
    `).join('');
  } catch (e) {
    document.getElementById('usersTableBody').innerHTML =
      '<tr><td colspan="3" class="table-loading">Failed to load users.</td></tr>';
  }
}

async function loadAdminReviews() {
  try {
    const res = await apiFetch('/api/admin/reviews');
    const reviews = await res.json();
    const tbody = document.getElementById('reviewsTableBody');
    if (!reviews.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="table-loading">No reviews yet.</td></tr>';
      return;
    }
    tbody.innerHTML = reviews.map(r => `
      <tr>
        <td data-label="Name">${esc(r.name) || '-'}</td>
        <td data-label="Stars">${'&#9733;'.repeat(r.stars)}${'&#9734;'.repeat(5 - r.stars)}</td>
        <td class="table-title" data-label="Message">${esc(r.message) || ''}</td>
        <td data-label="Status"><span class="status-badge status-${esc(r.status) || 'pending'}">${esc(r.status) || 'pending'}</span></td>
        <td data-label="Actions">
          <div class="table-actions">
            <button class="btn-sm btn-preview" data-name="${escAttr(r.name || '')}" data-stars="${r.stars || 0}" data-msg="${escAttr(r.message || '')}" data-status="${escAttr(r.status || 'pending')}" onclick="openReviewView(this)" title="View full review">&#128065; View</button>
            ${r.status !== 'approved' ? `<button class="btn-sm btn-approve" onclick="approveReview('${r.id}')">Approve</button>` : ''}
            ${r.status !== 'rejected' ? `<button class="btn-sm btn-reject" onclick="rejectReview('${r.id}')">Reject</button>` : ''}
            <button class="btn-sm btn-delete" onclick="deleteReview('${r.id}')">Delete</button>
          </div>
        </td>
      </tr>
    `).join('');
  } catch (e) {
    document.getElementById('reviewsTableBody').innerHTML =
      '<tr><td colspan="5" class="table-loading">Failed to load reviews.</td></tr>';
  }
}

async function approveReview(id) {
  try {
    await apiFetch(`/api/admin/reviews/${id}/approve`, { method: 'PATCH' });
    showToast('Review approved.');
    loadAdminReviews();
  } catch (e) { showToast('Failed.'); }
}

async function rejectReview(id) {
  try {
    await apiFetch(`/api/admin/reviews/${id}/reject`, { method: 'PATCH' });
    showToast('Review rejected.');
    loadAdminReviews();
  } catch (e) { showToast('Failed.'); }
}

async function deleteReview(id) {
  if (!confirm('Delete this review?')) return;
  try {
    await apiFetch(`/api/admin/reviews/${id}`, { method: 'DELETE' });
    showToast('Review deleted.');
    loadAdminReviews();
  } catch (e) { showToast('Failed.'); }
}

// ── TOAST ─────────────────────────────────────────────
let toastTimer;
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}
