'use strict';

const { query } = require('../lib/db');
const { esc, checkAuth } = require('../lib/util');

module.exports = async (req, res) => {
  if (!checkAuth(req, res)) return;
  try {
    const { rows } = await query('SELECT * FROM submissions ORDER BY created_at DESC');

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

    const html = `<!DOCTYPE html><html lang="en"><head>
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
    rows.forEach(r => {
      if (r.querySelector('.empty')) return;
      r.style.display = r.innerText.toLowerCase().includes(q) ? '' : 'none';
    });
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

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(200).send(html);
  } catch (err) {
    console.error(err);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.status(500).send('<h3>Server error</h3><p>Is the database configured? Check Vercel env vars.</p>');
  }
};
