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
      hobby          text   NOT NULL,
      age            int    NOT NULL,
      phone          text   NOT NULL,
      email          text   NOT NULL,
      secret_code    text   NOT NULL,
      otp            text   NOT NULL,
      otp_expires    bigint NOT NULL,
      attempts       int    NOT NULL DEFAULT 0,
      status         text   NOT NULL DEFAULT 'pending_otp',
      created_at     bigint NOT NULL,
      verified_at    bigint
    );
  `);
  initialized = true;
}

async function query(text, params) {
  await init();
  return getPool().query(text, params);
}

module.exports = { query };
