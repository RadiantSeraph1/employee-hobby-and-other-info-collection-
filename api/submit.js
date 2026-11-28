'use strict';

const crypto = require('crypto');
const { query } = require('../lib/db');
const { validate, genOtp, getBody } = require('../lib/util');

const OTP_TTL_MS = 10 * 60 * 1000;

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const d = getBody(req);
    const errors = validate(d);
    if (Object.keys(errors).length) return res.status(400).json({ errors });

    const id = crypto.randomUUID();
    const otp = genOtp();
    const now = Date.now();

    await query(
      `INSERT INTO submissions
         (id, employee_name, employee_number, hobby, age, phone, email, secret_code,
          otp, otp_expires, attempts, status, created_at, verified_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,0,'pending_otp',$11,NULL)`,
      [
        id,
        d.employeeName.trim(),
        d.employeeNumber.trim(),
        d.hobby.trim(),
        parseInt(String(d.age).trim(), 10),
        d.phone.trim(),
        d.email.trim(),
        d.secretCode.trim(),
        otp,
        now + OTP_TTL_MS,
        now,
      ]
    );

    console.log(`[OTP] <${d.email}> code=${otp} (demo delivery)`);
    return res.status(200).json({ id });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Server error. Is the database configured?' });
  }
};
