'use strict';

const { query } = require('../lib/db');
const { isUuid } = require('../lib/util');

module.exports = async (req, res) => {
  try {
    const id = req.query.id;
    if (!isUuid(id)) return res.status(404).json({ error: 'Submission not found.' });

    const { rows } = await query('SELECT otp, status FROM submissions WHERE id = $1', [id]);
    if (!rows.length) return res.status(404).json({ error: 'Submission not found.' });

    const row = rows[0];
    return res.status(200).json({
      verified: row.status === 'verified',
      demoOtp: row.status === 'verified' ? null : row.otp, // DEMO ONLY — no SMS/email gateway
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ error: 'Server error.' });
  }
};
