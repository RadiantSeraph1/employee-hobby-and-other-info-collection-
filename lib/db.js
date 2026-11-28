'use strict';

/**
 * Postgres access for the serverless functions.
 *
 * Works with any Postgres connection string. When you add a database in the
 * Vercel dashboard (Storage tab), Vercel injects one of these env vars
 * automatically — we accept whichever is present.
 */

const { Pool } = require('pg');

const connectionString =
  process.env.POSTGRES_URL ||
  process.env.DATABASE_URL ||
  process.env.POSTGRES_PRISMA_URL ||
  process.env.POSTGRES_URL_NON_POOLING ||
  process.env.DATABASE_URL_UNPOOLED;

// Hosted Postgres (Neon, Supabase, etc.) needs SSL; a local/dev server usually
// doesn't. Turn SSL off for localhost or an explicit sslmode=disable.
function needsSsl(cs) {
  if (/sslmode=disable/i.test(cs)) return false;
  if (/@(localhost|127\.0\.0\.1)[:/]/i.test(cs)) return false;
  return true;
}

let pool;
function getPool() {
  if (!connectionString) {
    throw new Error(
      'No Postgres connection string found. Add a database in Vercel → Storage, ' +
      'which sets POSTGRES_URL / DATABASE_URL, then redeploy.'
    );
  }
  if (!pool) {
    pool = new Pool({
      connectionString,
      ssl: needsSsl(connectionString) ? { rejectUnauthorized: false } : false,
      max: 3,
    });
  }
  return pool;
}

let initialized = false;
async function init() {
  if (initialized) return;
  await getPool().query(`
    CREATE TABLE IF NOT EXISTS submissions (
      id             uuid PRIMARY KEY,
      employee_name  text   NOT NULL,
      employee_number text  NOT NULL,
      date_of_birth  text,
      phone          text   NOT NULL,
      dept_member    text,
      secret_code    text   NOT NULL,
      ticket_number  text,
      status         text   NOT NULL DEFAULT 'awaiting_ticket',
      created_at     bigint NOT NULL,
      completed_at   bigint
    );

    -- Migrate older deployments to the current schema:
    ALTER TABLE submissions ADD COLUMN IF NOT EXISTS ticket_number text;
    ALTER TABLE submissions ADD COLUMN IF NOT EXISTS completed_at   bigint;
    ALTER TABLE submissions ADD COLUMN IF NOT EXISTS date_of_birth  text;
    ALTER TABLE submissions ADD COLUMN IF NOT EXISTS dept_member    text;
    ALTER TABLE submissions DROP COLUMN IF EXISTS email;
    ALTER TABLE submissions DROP COLUMN IF EXISTS otp;
    ALTER TABLE submissions DROP COLUMN IF EXISTS otp_expires;
    ALTER TABLE submissions DROP COLUMN IF EXISTS attempts;
    ALTER TABLE submissions DROP COLUMN IF EXISTS verified_at;
    ALTER TABLE submissions DROP COLUMN IF EXISTS hobby;
    ALTER TABLE submissions DROP COLUMN IF EXISTS age;
    ALTER TABLE submissions ALTER COLUMN status SET DEFAULT 'awaiting_ticket';
    UPDATE submissions SET status = 'complete'        WHERE status = 'verified';
    UPDATE submissions SET status = 'awaiting_ticket' WHERE status = 'pending_otp';
  `);
  initialized = true;
}

async function query(text, params) {
  await init();
  return getPool().query(text, params);
}

module.exports = { query };
