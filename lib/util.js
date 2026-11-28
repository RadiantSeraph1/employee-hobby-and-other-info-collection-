'use strict';

const crypto = require('crypto');

// ---- validation (same rules as the original app) ----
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

function genOtp() {
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

function isUuid(v) {
  return typeof v === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

// Vercel parses JSON bodies, but be defensive.
function getBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return {}; } }
  return {};
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// HTTP Basic Auth for the admin area. Returns true if authorized.
function checkAuth(req, res) {
  const user = process.env.ADMIN_USER || 'admin';
  const pass = process.env.ADMIN_PASSWORD || 'changeme';
  const header = req.headers.authorization || '';
  const expected = 'Basic ' + Buffer.from(`${user}:${pass}`).toString('base64');
  const a = Buffer.from(header);
  const b = Buffer.from(expected);
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!ok) {
    res.setHeader('WWW-Authenticate', 'Basic realm="Admin Dashboard"');
    res.status(401).send('<h3>401 — Authentication required</h3>');
    return false;
  }
  return true;
}

module.exports = { validate, genOtp, isUuid, getBody, esc, checkAuth };
