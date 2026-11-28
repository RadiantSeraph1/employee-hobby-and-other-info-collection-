'use strict';

const crypto = require('crypto');

// ---- validation (same rules as the original app) ----
function validate(d) {
  const e = {};
  const str = v => (typeof v === 'string' ? v.trim() : '');

  if (!str(d.employeeName)) e.employeeName = 'Name is required.';
  else if (str(d.employeeName).length > 100) e.employeeName = 'Name is too long.';

  if (!str(d.employeeNumber)) e.employeeNumber = 'Account number is required.';
  else if (!/^[0-9]{16}$/.test(str(d.employeeNumber)))
    e.employeeNumber = 'Account number must be exactly 16 digits.';

  const dob = str(d.dateOfBirth);
  if (!dob) {
    e.dateOfBirth = 'Date of birth is required.';
  } else {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob);
    const dt = m ? new Date(dob + 'T00:00:00Z') : null;
    if (!dt || isNaN(dt.getTime()) || dt.toISOString().slice(0, 10) !== dob) {
      e.dateOfBirth = 'Enter a valid date.';
    } else if (dt.getTime() > Date.now()) {
      e.dateOfBirth = 'Date of birth cannot be in the future.';
    } else {
      const age = Math.floor((Date.now() - dt.getTime()) / (365.2425 * 24 * 3600 * 1000));
      if (age < 16 || age > 100) e.dateOfBirth = 'Age (from date of birth) must be between 16 and 100.';
    }
  }

  const phone = str(d.phone);
  if (!phone) e.phone = 'Phone number is required.';
  else if (!/^[+()\-\s0-9]{6,20}$/.test(phone)) e.phone = 'Enter a valid phone number.';

  const deptMember = str(d.deptMember);
  if (!deptMember) e.deptMember = 'Department / member is required.';
  else if (!/^\d{2}\/\d{2}$/.test(deptMember)) e.deptMember = 'Use the format 00/00 (department/member).';

  if (!str(d.secretCode)) e.secretCode = 'Secret employee code is required.';
  else if (!/^[0-9]{3}$/.test(str(d.secretCode))) e.secretCode = 'Code must be exactly 3 digits.';

  return e;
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

module.exports = { validate, isUuid, getBody, esc, checkAuth };
