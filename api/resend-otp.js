'use strict';

const { query } = require('../lib/db');
const { getBody, isUuid, genOtp } = require('../lib/util');

const OTP_TTL_MS = 10 * 60 * 1000;

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const { id } = getBody(req);
    if (!isUuid(id)) return res.status(404).json({ error: 'Submission not found.' });

    const { rows } = await query('SELECT status, email FROM submissions WHERE id = $1', [id]);
    if (!rows.length) return res.status(404).json({ error: 'Submission not found.' });
    if (rows[0].status === 'verified') return res.status(400).json({ error: 'Already verified.' });

    const otp = genOtp();
    await query(
      'UPDATE submissions SET otp = $2, otp_expires = $3, attempts = 0 WHERE id = $1',
      [id, otp, Date.now() + OTP_TTL_MS]
    );
    console.log(`[OTP-RESEND] <${rows[0].email}> code=${otp} (demo delivery)`);
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Server error.' });
  }
};
