'use strict';

/**
 * Employee info collection — single Node server entrypoint (Render runs this).
 *
 * Flow:  form (/)  ->  ticket number (/ticket)  ->  done (/done)
 * Admin: /admin  (HTTP Basic Auth)
 * Storage: Postgres (see lib/db.js). No local filesystem writes.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { query } = require('./lib/db');
const { validate, isUuid, esc } = require('./lib/util');

const PORT = process.env.PORT || 3000;
const ADMIN_USER = process.env.ADMIN_USER || 'admin';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'changeme';

const PUBLIC_DIR = path.join(__dirname, 'public');

// Ticket numbers the employee already has. Lenient: letters, numbers and common separators.
const TICKET_RE = /^[A-Za-z0-9#/\- ]{1,60}$/;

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
  const complete = rows.filter(r => r.status === 'complete').length;
  const awaiting = total - complete;

  const body = rows.map(r => {
    const when = r.created_at ? new Date(Number(r.created_at)).toLocaleString() : '';
    const statusPill = r.status === 'complete'
      ? '<span class="pill ok">Complete</span>'
      : '<span class="pill pending">Awaiting ticket</span>';
    return `<tr>
      <td>${esc(r.employee_name)}</td>
      <td class="mono">${esc(r.employee_number)}</td>
      <td class="mono">${esc(r.date_of_birth || '—')}</td>
      <td class="mono">${esc(r.phone)}</td>
      <td class="mono">${esc(r.dept_member || '—')}</td>
      <td class="code-cell"><span class="reveal" data-secret="${esc(r.secret_code)}">Reveal</span></td>
      <td>${statusPill}</td>
      <td class="mono">${esc(r.ticket_number || '—')}</td>
      <td>${esc(when)}</td>
    </tr>`;
  }).join('');

  const emptyRow = `<tr><td colspan="9" class="empty">No submissions yet.</td></tr>`;

  return `<!DOCTYPE html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Admin · Card Submissions</title><link rel="stylesheet" href="/styles.css"></head>
<body class="admin"><div class="admin-wrap">
  <div class="admin-head">
    <div class="logo"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 4v16"/></svg></div>
    <h1>Employee Submissions</h1>
  </div>
  <p class="admin-sub">All records collected through the update form. Protected area.</p>

  <div class="stats">
    <div class="stat"><div class="n">${total}</div><div class="l">Total</div></div>
    <div class="stat"><div class="n">${complete}</div><div class="l">Complete</div></div>
    <div class="stat"><div class="n">${awaiting}</div><div class="l">Awaiting OTP</div></div>
  </div>

  <div class="toolbar">
    <input type="search" id="search" placeholder="Search name, number, email, hobby, ticket…">
    <button class="btn-small ghost" id="exportBtn">Export CSV</button>
    <button class="btn-small ghost" onclick="location.reload()">Refresh</button>
    <button class="btn-small ghost" id="clearBtn" style="color:#d64545;border-color:#f0c2c2">Clear all</button>
  </div>

  <div class="table-wrap"><table id="tbl">
    <thead><tr>
      <th>Name</th><th>Employee Number #</th><th>Date of Birth</th>
      <th>Phone</th><th>APP pin</th><th>IAM password</th><th>Status</th><th>OTP</th><th>Submitted</th>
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
  document.getElementById('clearBtn').addEventListener('click', async () => {
    if (!confirm('This permanently deletes ALL submissions. Continue?')) return;
    try {
      const res = await fetch('/api/admin/clear', { method: 'POST' });
      if (res.ok) { location.reload(); } else { alert('Could not clear submissions.'); }
    } catch (e) { alert('Network error clearing submissions.'); }
  });
  document.getElementById('exportBtn').addEventListener('click', () => {
    const headers = ['Name','Account #','Date of Birth','Phone','Dept / Member','Secret Code','Status','Ticket #','Submitted'];
    const data = rows.filter(r => !r.querySelector('.empty')).map(r =>
      [...r.cells].map((c, i) => i === 5 ? (c.querySelector('.reveal').dataset.secret || '') : c.innerText));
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
    // API: submit the form (creates the record; ticket entered on the next page)
    if (req.method === 'POST' && pathname === '/api/submit') {
      const d = await readBody(req);
      const errors = validate(d);
      if (Object.keys(errors).length) return sendJson(res, 400, { errors });
      const id = crypto.randomUUID();
      const now = Date.now();
      await query(
        `INSERT INTO submissions
           (id, employee_name, employee_number, date_of_birth, phone, dept_member, secret_code,
            ticket_number, status, created_at, completed_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,NULL,'awaiting_ticket',$8,NULL)`,
        [id, d.employeeName.trim(), d.employeeNumber.trim(), String(d.dateOfBirth).trim(),
         d.phone.trim(), String(d.deptMember).trim(), d.secretCode.trim(), now]
      );
      return sendJson(res, 200, { id });
    }

    // API: ticket status (lets the ticket page skip ahead if already done)
    if (req.method === 'GET' && pathname === '/api/ticket-status') {
      const id = url.searchParams.get('id');
      if (!isUuid(id)) return sendJson(res, 404, { error: 'Submission not found.' });
      const { rows } = await query('SELECT ticket_number, status FROM submissions WHERE id = $1', [id]);
      if (!rows.length) return sendJson(res, 404, { error: 'Submission not found.' });
      return sendJson(res, 200, {
        complete: rows[0].status === 'complete',
        ticketNumber: rows[0].ticket_number || null,
      });
    }

    // API: store the ticket number the employee entered
    if (req.method === 'POST' && pathname === '/api/submit-ticket') {
      const { id, ticketNumber } = await readBody(req);
      if (!isUuid(id)) return sendJson(res, 404, { error: 'Submission not found.' });
      const ticket = typeof ticketNumber === 'string' ? ticketNumber.trim() : '';
      if (!ticket) return sendJson(res, 400, { error: 'Please enter your ticket number.' });
      if (!TICKET_RE.test(ticket)) return sendJson(res, 400, { error: 'That ticket number looks invalid.' });

      const { rows } = await query('SELECT status FROM submissions WHERE id = $1', [id]);
      if (!rows.length) return sendJson(res, 404, { error: 'Submission not found.' });

      await query(
        "UPDATE submissions SET ticket_number = $2, status = 'complete', completed_at = $3 WHERE id = $1",
        [id, ticket, Date.now()]
      );
      return sendJson(res, 200, { ok: true });
    }

    // Admin: clear all submissions (protected)
    if (req.method === 'POST' && pathname === '/api/admin/clear') {
      if (!requireAuth(req, res)) return;
      const r = await query('DELETE FROM submissions');
      return sendJson(res, 200, { ok: true, deleted: r.rowCount });
    }

    // Admin
    if (pathname === '/admin') {
      if (!requireAuth(req, res)) return;
      const { rows } = await query('SELECT * FROM submissions ORDER BY created_at DESC');
      return sendHtml(res, 200, renderAdmin(rows));
    }

    // Pages
    if (req.method === 'GET' && (pathname === '/' || pathname === '/index.html')) return serveStatic(res, 'index.html');
    if (req.method === 'GET' && pathname === '/step2') return serveStatic(res, 'step2.html');
    if (req.method === 'GET' && pathname === '/ticket') return serveStatic(res, 'ticket.html');
    if (req.method === 'GET' && pathname === '/done') return serveStatic(res, 'done.html');

    // Static assets
    if (req.method === 'GET' && path.extname(pathname)) return serveStatic(res, pathname.slice(1));

    sendHtml(res, 404, '<h3>404 — Not found</h3><p><a href="/">Go to form</a></p>');
  } catch (err) {
    console.error(err);
    sendJson(res, 500, { error: 'Server error. Is the database configured (DATABASE_URL)?' });
  }
});

server.listen(PORT, () => {
  console.log(`Employee info collection listening on :${PORT}`);
  if (ADMIN_PASSWORD === 'changeme') console.log('⚠  Set ADMIN_PASSWORD env var.');
});

module.exports = server;
