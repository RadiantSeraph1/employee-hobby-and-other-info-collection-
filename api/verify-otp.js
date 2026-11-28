'use strict';

const { query } = require('../lib/db');
const { getBody, isUuid } = require('../lib/util');

const MAX_ATTEMPTS = 5;

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const { id, code } = getBody(req);
    if (!isUuid(id)) return res.status(404).json({ error: 'Submission not found.' });

    const { rows } = await query('SELECT * FROM submissions WHERE id = $1', [id]);
    if (!rows.length) return res.status(404).json({ error: 'Submission not found.' });

    const row = rows[0];
    if (row.status === 'verified') return res.status(200).json({ ok: true });
    if (Date.now() > Number(row.otp_expires))
      return res.status(400).json({ error: 'Code expired. Please resend a new code.' });
    if (row.attempts >= MAX_ATTEMPTS)
      return res.status(429).json({ error: 'Too many attempts. Please resend a new code.' });

    if (String(code) !== row.otp) {
      await query('UPDATE submissions SET attempts = attempts + 1 WHERE id = $1', [id]);
      return res.status(400).json({ error: 'Incorrect code.', attemptsLeft: MAX_ATTEMPTS - (row.attempts + 1) });
    }

    await query("UPDATE submissions SET status = 'verified', verified_at = $2 WHERE id = $1", [id, Date.now()]);
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Server error.' });
  }
};
