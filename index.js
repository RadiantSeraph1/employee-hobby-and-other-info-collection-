'use strict';

/**
 * Employee info collection — single Node server entrypoint (Vercel runs this).
 *
 * Flow:  form (/)  ->  OTP verify (/otp)  ->  done (/done)
 * Admin: /admin  (HTTP Basic Auth)
 * Storage: Postgres (see lib/db.js). No local filesystem writes, so it runs
 * fine on Vercel's read-only serverless filesystem.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { query } = require('./lib/db');
const { validate, genOtp, isUuid, esc } = require('./lib/util');

const PORT = process.env.PORT || 3000;
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'changeme';
const OTP_TTL_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 5;

const PUBLIC_DIR = path.join(__dirname, 'public');

// ---- http helpers ----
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

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon' };
function serveStatic(res, file) {
  const full = path.join(PUBLIC_DIR, file);
  if (!full.startsWith(PUBLIC_DIR) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
    return sendHtml(res, 404, '<h3>404 — Not found</h3><p><a href="/">Go to form</a></p>');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(full)] || 'application/octet-stream' });
  fs.createReadStream(full).pipe(res);
}

function requireAuth(req, res) {
  const header = req.headers['authorization'] || '';
  const expected = 'Basic ' + Buffer.from(`${ADMIN_USER}:${ADMIN_PASSWORD}`).toString('base64');
  const a = Buffer.from(header); const b = Buffer.from(expected);
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!ok) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Admin Dashboard"', 'Content-Type': 'text/html' });
    res.end('<h3>401 — Authentication required</h3>');
    return false;
  }
  return true;
}

// ---- admin dashboard ----
function renderAdmin(rows) {
  const total = rows.length;
  const verified = rows.filter(r => r.status === 'verified').length;
  const pending = total - verified;

  const body = rows.map(r => {
    const when = r.created_at ? new Date(Number(r.created_at)).toLocaleString() : '';
    const statusPill = r.status === 'verified'
      ? '<span class="pill ok">Verified</span>'
      : '<span class="pill pending">Pending OTP</span>';
    return `<tr>
      <td>${esc(r.employee_name)}</td>
      <td class="mono">${esc(r.employee_number)}</td>
      <td>${esc(r.hobby)}</td>
      <td>${esc(r.age)}</td>
      <td class="mono">${esc(r.phone)}</td>
      <td>${esc(r.email)}</td>
      <td class="code-cell"><span class="reveal" data-secret="${esc(r.secret_code)}">Reveal</span></td>
      <td>${statusPill}</td>
      <td class="mono">${esc(r.otp)}</td>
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
  document.querySelectorAll('.reveal').forEach(el => {
    el.addEventListener('click', () => {
      if (el.dataset.shown) { el.textContent = 'Reveal'; delete el.dataset.shown; }
      else { el.textContent = el.dataset.secret || '(empty)'; el.dataset.shown = '1'; }
    });
  });
  const search = document.getElementById('search');
  const rows = [...document.querySelectorAll('#tbl tbody tr')];
  search.addEventListener('input', () => {
    const q = search.value.toLowerCase();
    rows.forEach(r => { if (r.querySelector('.empty')) return; r.style.display = r.innerText.toLowerCase().includes(q) ? '' : 'none'; });
  });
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
  document.getElementById('exportBtn').addEventListener('click', () => {
    const headers = ['Name','Employee #','Hobby','Age','Phone','Email','Secret Code','Status','OTP','Submitted'];
    const data = rows.filter(r => !r.querySelector('.empty')).map(r =>
      [...r.cells].map((c, i) => i === 6 ? (c.querySelector('.reveal').dataset.secret || '') : c.innerText));
    const csv = [headers, ...data].map(row => row.map(v => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'employee-submissions.csv'; a.click();
  });
</script>
</body></html>`;
}

// ---- router ----
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const { pathname } = url;

  try {
    // API: submit
    if (req.method === 'POST' && pathname === '/api/submit') {
      const d = await readBody(req);
      const errors = validate(d);
      if (Object.keys(errors).length) return sendJson(res, 400, { errors });
      const id = crypto.randomUUID();
      const otp = genOtp();
      const now = Date.now();
      await query(
        `INSERT INTO submissions
           (id, employee_name, employee_number, hobby, age, phone, email, secret_code,
            otp, otp_expires, attempts, status, created_at, verified_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,'pending_otp',$11,NULL)`,
        [id, d.employeeName.trim(), d.employeeNumber.trim(), d.hobby.trim(),
         parseInt(String(d.age).trim(), 10), d.phone.trim(), d.email.trim(),
         d.secretCode.trim(), otp, now + OTP_TTL_MS, now]
      );
      console.log(`[OTP] <${d.email.trim()}> code=${otp} (demo delivery)`);
      return sendJson(res, 200, { id });
    }

    // API: OTP status (+ demo code)
    if (req.method === 'GET' && pathname === '/api/otp-status') {
      const id = url.searchParams.get('id');
      if (!isUuid(id)) return sendJson(res, 404, { error: 'Submission not found.' });
      const { rows } = await query('SELECT otp, status FROM submissions WHERE id = $1', [id]);
      if (!rows.length) return sendJson(res, 404, { error: 'Submission not found.' });
      const row = rows[0];
      return sendJson(res, 200, {
        verified: row.status === 'verified',
        demoOtp: row.status === 'verified' ? null : row.otp,
      });
    }

    // API: verify OTP
    if (req.method === 'POST' && pathname === '/api/verify-otp') {
      const { id, code } = await readBody(req);
      if (!isUuid(id)) return sendJson(res, 404, { error: 'Submission not found.' });
      const { rows } = await query('SELECT * FROM submissions WHERE id = $1', [id]);
      if (!rows.length) return sendJson(res, 404, { error: 'Submission not found.' });
      const row = rows[0];
      if (row.status === 'verified') return sendJson(res, 200, { ok: true });
      if (Date.now() > Number(row.otp_expires)) return sendJson(res, 400, { error: 'Code expired. Please resend a new code.' });
      if (row.attempts >= MAX_ATTEMPTS) return sendJson(res, 429, { error: 'Too many attempts. Please resend a new code.' });
      if (String(code) !== row.otp) {
        await query('UPDATE submissions SET attempts = attempts + 1 WHERE id = $1', [id]);
        return sendJson(res, 400, { error: 'Incorrect code.', attemptsLeft: MAX_ATTEMPTS - (row.attempts + 1) });
      }
      await query("UPDATE submissions SET status = 'verified', verified_at = $2 WHERE id = $1", [id, Date.now()]);
      return sendJson(res, 200, { ok: true });
    }

    // API: resend OTP
    if (req.method === 'POST' && pathname === '/api/resend-otp') {
      const { id } = await readBody(req);
      if (!isUuid(id)) return sendJson(res, 404, { error: 'Submission not found.' });
      const { rows } = await query('SELECT status, email FROM submissions WHERE id = $1', [id]);
      if (!rows.length) return sendJson(res, 404, { error: 'Submission not found.' });
      if (rows[0].status === 'verified') return sendJson(res, 400, { error: 'Already verified.' });
      const otp = genOtp();
      await query('UPDATE submissions SET otp = $2, otp_expires = $3, attempts = 0 WHERE id = $1',
        [id, otp, Date.now() + OTP_TTL_MS]);
      console.log(`[OTP-RESEND] <${rows[0].email}> code=${otp} (demo delivery)`);
      return sendJson(res, 200, { ok: true });
    }

    // Admin
    if (pathname === '/admin') {
      if (!requireAuth(req, res)) return;
      const { rows } = await query('SELECT * FROM submissions ORDER BY created_at DESC');
      return sendHtml(res, 200, renderAdmin(rows));
    }

    // Pages
    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) return serveStatic(res, 'index.html');
    if (req.method === 'GET' && pathname === '/otp') return serveStatic(res, 'otp.html');
    if (req.method === 'GET' && pathname === '/done') return serveStatic(res, 'done.html');

    // Static assets
    if (req.method === 'GET' && path.extname(pathname)) return serveStatic(res, pathname.slice(1));

    sendHtml(res, 404, '<h3>404 — Not found</h3><p><a href="/">Go to form</a></p>');
  } catch (err) {
    console.error(err);
    sendJson(res, 500, { error: 'Server error. Is the database configured (POSTGRES_URL / DATABASE_URL)?' });
  }
});

server.listen(PORT, () => {
  console.log(`Employee info collection listening on :${PORT}`);
  if (ADMIN_PASSWORD === 'changeme') console.log('⚠  Set ADMIN_PASSWORD env var.');
});

module.exports = server;
