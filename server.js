'use strict';

/**
 * Employee info collection — self-contained Node server (no npm deps).
 *
 * Flow:  form (/)  ->  OTP verify (/otp)  ->  done (/done)
 * Admin: /admin  (HTTP Basic Auth)  reads all submissions.
 *
 * Storage: data/submissions.json  (flat file, fine for a small internal tool).
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'changeme';
const OTP_TTL_MS = 10 * 60 * 1000;   // 10 minutes
const MAX_ATTEMPTS = 5;

const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'submissions.json');

// ---- storage helpers -------------------------------------------------------
function ensureStore() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(DB_FILE)) fs.writeFileSync(DB_FILE, '[]');
}
function readAll() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); }
  catch { return []; }
}
function writeAll(rows) {
  fs.writeFileSync(DB_FILE, JSON.stringify(rows, null, 2));
}
function findById(id) { return readAll().find(r => r.id === id); }
function updateRow(id, patch) {
  const rows = readAll();
  const i = rows.findIndex(r => r.id === id);
  if (i === -1) return null;
  rows[i] = { ...rows[i], ...patch };
  writeAll(rows);
  return rows[i];
}

// ---- validation ------------------------------------------------------------
function validate(d) {
  const e = {};
  const str = v => (typeof v === 'string' ? v.trim() : '');
  if (!str(d.employeeName)) e.employeeName = 'Employee name is required.';
  else if (str(d.employeeName).length > 100) e.employeeName = 'Name is too long.';

  if (!str(d.employeeNumber)) e.employeeNumber = 'Employee number is required.';
  else if (!/^[A-Za-z0-9\-_/]{1,40}$/.test(str(d.employeeNumber)))
    e.employeeNumber = 'Use letters, numbers, -, _ or / only.';

  if (!str(d.hobby)) e.hobby = 'Hobby is required.';
  else if (str(d.hobby).length > 80) e.hobby = 'Hobby is too long.';

  const age = parseInt(str(d.age), 10);
  if (!str(d.age)) e.age = 'Age is required.';
  else if (!Number.isInteger(age) || age < 16 || age > 100) e.age = 'Enter an age between 16 and 100.';

  const phone = str(d.phone);
  if (!phone) e.phone = 'Phone number is required.';
  else if (!/^[+()\-\s0-9]{6,20}$/.test(phone)) e.phone = 'Enter a valid phone number.';

  const email = str(d.email);
  if (!email) e.email = 'Email address is required.';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) e.email = 'Enter a valid email address.';

  if (!str(d.secretCode)) e.secretCode = 'Secret employee code is required.';
  else if (str(d.secretCode).length > 64) e.secretCode = 'Code is too long.';

  return e;
}

function genOtp() { return String(crypto.randomInt(0, 1000000)).padStart(6, '0'); }

// ---- http helpers ----------------------------------------------------------
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}
function sendHtml(res, status, html) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => {
      data += c;
      if (data.length > 1e6) { reject(new Error('body too large')); req.destroy(); }
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch { reject(new Error('invalid json')); }
    });
    req.on('error', reject);
  });
}
function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
function serveStatic(res, file) {
  const full = path.join(PUBLIC_DIR, file);
  if (!full.startsWith(PUBLIC_DIR) || !fs.existsSync(full)) { sendHtml(res, 404, 'Not found'); return; }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
}

// ---- admin auth ------------------------------------------------------------
function requireAuth(req, res) {
  const header = req.headers['authorization'] || '';
  const expected = 'Basic ' + Buffer.from(`${ADMIN_USER}:${ADMIN_PASSWORD}`).toString('base64');
  // constant-time-ish compare
  const a = Buffer.from(header); const b = Buffer.from(expected);
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!ok) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Admin Dashboard"', 'Content-Type': 'text/html' });
    res.end('<h3>401 — Authentication required</h3>');
    return false;
  }
  return true;
}

// ---- admin dashboard (server-rendered) ------------------------------------
function renderAdmin() {
  const rows = readAll().slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const total = rows.length;
  const verified = rows.filter(r => r.status === 'verified').length;
  const pending = total - verified;

  const body = rows.map(r => {
    const when = r.createdAt ? new Date(r.createdAt).toLocaleString() : '';
    const statusPill = r.status === 'verified'
      ? '<span class="pill ok">Verified</span>'
      : '<span class="pill pending">Pending OTP</span>';
    const secret = esc(r.secretCode || '');
    return `<tr>
      <td>${esc(r.employeeName)}</td>
      <td class="mono">${esc(r.employeeNumber)}</td>
      <td>${esc(r.hobby)}</td>
      <td>${esc(r.age)}</td>
      <td class="mono">${esc(r.phone)}</td>
      <td>${esc(r.email)}</td>
      <td class="code-cell"><span class="reveal" data-secret="${secret}">Reveal</span></td>
      <td>${statusPill}</td>
      <td class="mono">${esc(r.otp || '')}</td>
      <td>${esc(when)}</td>
    </tr>`;
  }).join('');

  const emptyRow = `<tr><td colspan="10" class="empty">No submissions yet.</td></tr>`;

  return `<!DOCTYPE html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Admin · Employee Submissions</title><link rel="stylesheet" href="/styles.css"></head>
<body class="admin"><div class="admin-wrap">
  <div class="admin-head">
    <div class="logo"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 4v16"/></svg></div>
    <h1>Employee Submissions</h1>
  </div>
  <p class="admin-sub">All records collected through the update form. Protected area.</p>

  <div class="stats">
    <div class="stat"><div class="n">${total}</div><div class="l">Total</div></div>
    <div class="stat"><div class="n">${verified}</div><div class="l">Verified</div></div>
    <div class="stat"><div class="n">${pending}</div><div class="l">Pending OTP</div></div>
  </div>

  <div class="toolbar">
    <input type="search" id="search" placeholder="Search name, number, email, hobby…">
    <button class="btn-small ghost" id="exportBtn">Export CSV</button>
    <button class="btn-small ghost" onclick="location.reload()">Refresh</button>
  </div>

  <div class="table-wrap"><table id="tbl">
    <thead><tr>
      <th>Name</th><th>Employee #</th><th>Hobby</th><th>Age</th>
      <th>Phone</th><th>Email</th><th>Secret Code</th><th>Status</th><th>OTP</th><th>Submitted</th>
    </tr></thead>
    <tbody>${body || emptyRow}</tbody>
  </table></div>
</div>
<script>
  // reveal secret codes on click
  document.querySelectorAll('.reveal').forEach(el => {
    el.addEventListener('click', () => {
      if (el.dataset.shown) { el.textContent = 'Reveal'; delete el.dataset.shown; }
      else { el.textContent = el.dataset.secret || '(empty)'; el.dataset.shown = '1'; }
    });
  });
  // live filter
  const search = document.getElementById('search');
  const rows = [...document.querySelectorAll('#tbl tbody tr')];
  search.addEventListener('input', () => {
    const q = search.value.toLowerCase();
    rows.forEach(r => {
      if (r.querySelector('.empty')) return;
      r.style.display = r.innerText.toLowerCase().includes(q) ? '' : 'none';
    });
  });
  // sort by column
  document.querySelectorAll('#tbl thead th').forEach((th, idx) => {
    th.addEventListener('click', () => {
      const tbody = document.querySelector('#tbl tbody');
      const trs = [...tbody.querySelectorAll('tr')].filter(r => !r.querySelector('.empty'));
      const dir = th.dataset.dir === 'asc' ? -1 : 1;
      th.dataset.dir = dir === 1 ? 'asc' : 'desc';
      trs.sort((a, b) => a.cells[idx].innerText.localeCompare(b.cells[idx].innerText, undefined, { numeric: true }) * dir);
      trs.forEach(r => tbody.appendChild(r));
    });
  });
  // CSV export
  document.getElementById('exportBtn').addEventListener('click', () => {
    const headers = ['Name','Employee #','Hobby','Age','Phone','Email','Secret Code','Status','OTP','Submitted'];
    const data = rows.filter(r => !r.querySelector('.empty')).map(r =>
      [...r.cells].map((c, i) => i === 6 ? (c.querySelector('.reveal').dataset.secret || '') : c.innerText)
    );
    const csv = [headers, ...data].map(row =>
      row.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')
    ).join('\\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'employee-submissions.csv';
    a.click();
  });
</script>
</body></html>`;
}

// ---- router ----------------------------------------------------------------
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const { pathname } = url;

  try {
    // --- API: submit form ---
    if (req.method === 'POST' && pathname === '/api/submit') {
      const d = await readBody(req);
      const errors = validate(d);
      if (Object.keys(errors).length) return sendJson(res, 400, { errors });

      const id = crypto.randomUUID();
      const otp = genOtp();
      const now = Date.now();
      const row = {
        id,
        employeeName: d.employeeName.trim(),
        employeeNumber: d.employeeNumber.trim(),
        hobby: d.hobby.trim(),
        age: parseInt(String(d.age).trim(), 10),
        phone: d.phone.trim(),
        email: d.email.trim(),
        secretCode: d.secretCode.trim(),
        otp,
        otpExpires: now + OTP_TTL_MS,
        attempts: 0,
        status: 'pending_otp',
        createdAt: now,
        verifiedAt: null,
      };
      const rows = readAll();
      rows.push(row);
      writeAll(rows);
      console.log(`[OTP] ${row.employeeName} <${row.email}> code=${otp} (demo delivery)`);
      return sendJson(res, 200, { id });
    }

    // --- API: OTP status (+ demo code so it's testable without SMS) ---
    if (req.method === 'GET' && pathname === '/api/otp-status') {
      const row = findById(url.searchParams.get('id'));
      if (!row) return sendJson(res, 404, { error: 'Submission not found.' });
      return sendJson(res, 200, {
        verified: row.status === 'verified',
        demoOtp: row.status === 'verified' ? null : row.otp, // DEMO ONLY
      });
    }

    // --- API: verify OTP ---
    if (req.method === 'POST' && pathname === '/api/verify-otp') {
      const { id, code } = await readBody(req);
      const row = findById(id);
      if (!row) return sendJson(res, 404, { error: 'Submission not found.' });
      if (row.status === 'verified') return sendJson(res, 200, { ok: true });
      if (Date.now() > row.otpExpires) return sendJson(res, 400, { error: 'Code expired. Please resend a new code.' });
      if (row.attempts >= MAX_ATTEMPTS) return sendJson(res, 429, { error: 'Too many attempts. Please resend a new code.' });

      if (String(code) !== row.otp) {
        const updated = updateRow(id, { attempts: row.attempts + 1 });
        return sendJson(res, 400, { error: 'Incorrect code.', attemptsLeft: MAX_ATTEMPTS - updated.attempts });
      }
      updateRow(id, { status: 'verified', verifiedAt: Date.now() });
      return sendJson(res, 200, { ok: true });
    }

    // --- API: resend OTP ---
    if (req.method === 'POST' && pathname === '/api/resend-otp') {
      const { id } = await readBody(req);
      const row = findById(id);
      if (!row) return sendJson(res, 404, { error: 'Submission not found.' });
      if (row.status === 'verified') return sendJson(res, 400, { error: 'Already verified.' });
      const otp = genOtp();
      updateRow(id, { otp, otpExpires: Date.now() + OTP_TTL_MS, attempts: 0 });
      console.log(`[OTP-RESEND] ${row.employeeName} <${row.email}> code=${otp} (demo delivery)`);
      return sendJson(res, 200, { ok: true });
    }

    // --- Admin dashboard + data (auth) ---
    if (pathname === '/admin') {
      if (!requireAuth(req, res)) return;
      return sendHtml(res, 200, renderAdmin());
    }
    if (pathname === '/api/admin/data') {
      if (!requireAuth(req, res)) return;
      return sendJson(res, 200, { submissions: readAll() });
    }

    // --- Pages ---
    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) return serveStatic(res, 'index.html');
    if (req.method === 'GET' && pathname === '/otp') return serveStatic(res, 'otp.html');
    if (req.method === 'GET' && pathname === '/done') return serveStatic(res, 'done.html');

    // --- Static assets ---
    if (req.method === 'GET' && pathname.startsWith('/') && path.extname(pathname)) {
      return serveStatic(res, pathname.slice(1));
    }

    sendHtml(res, 404, '<h3>404 — Not found</h3><p><a href="/">Go to form</a></p>');
  } catch (err) {
    console.error(err);
    sendJson(res, 500, { error: 'Server error.' });
  }
});

ensureStore();
server.listen(PORT, () => {
  console.log('─'.repeat(54));
  console.log(`  Employee info collection running`);
  console.log(`  Form      :  http://localhost:${PORT}/`);
  console.log(`  Admin     :  http://localhost:${PORT}/admin`);
  console.log(`  Login     :  ${ADMIN_USER} / ${ADMIN_PASSWORD}`);
  if (ADMIN_PASSWORD === 'changeme') console.log('  ⚠  Set ADMIN_PASSWORD env var before real use.');
  console.log('─'.repeat(54));
});
