# Employee Info Collection

A small web app that collects employee information, verifies each submission with
a one-time code (OTP), and lets an admin review everything in a dashboard.

Runs as a single Node server (the entrypoint Vercel runs) backed by a **Postgres**
database for storage — no local file writes, so it works on Vercel's read-only
filesystem.

## Flow

1. **Form** (`/`) — collects 7 fields:
   Employee Name · Employee Number · Hobby · Age · Phone Number · Email · Secret Employee Code
2. **OTP** (`/otp`) — a 6-digit code must be entered to confirm the submission.
3. **Done** (`/done`) — confirmation screen.
4. **Admin** (`/admin`) — password-protected table of all submissions, with
   search, column sort, secret-code reveal, and CSV export.

## Deploy to Vercel

1. Import this repository into Vercel. It runs `index.js` as the server.

2. **Add a database.** Vercel project → **Storage** → create a Postgres database
   (Neon is the one-click default) and connect it to this project. Vercel injects
   the connection string env var (`POSTGRES_URL` / `DATABASE_URL`). The
   `submissions` table is created automatically on first use.

3. **Set the admin password.** **Settings → Environment Variables**:

   | Name             | Value                          |
   | ---------------- | ------------------------------ |
   | `ADMIN_PASSWORD` | a strong password you pick     |
   | `ADMIN_USER`     | *(optional, defaults `admin`)* |

4. **Redeploy** so the env vars take effect.

Then visit:

- Form:  `https://<your-app>.vercel.app/`
- Admin: `https://<your-app>.vercel.app/admin`  (log in with `ADMIN_USER` / `ADMIN_PASSWORD`)

## Local development

```bash
npm install
export DATABASE_URL='postgresql://user:pass@localhost:5432/dbname'
export ADMIN_PASSWORD='secret123'
npm start          # node index.js  ->  http://localhost:3000
```

SSL is used automatically for hosted databases and disabled for `localhost`.

## Project layout

```
index.js           the Node server (routing, pages, API, admin) — Vercel's entrypoint
lib/
  db.js            Postgres pool + table auto-creation
  util.js          validation, OTP, helpers
public/            static pages & assets
  index.html       the form
  otp.html         OTP verification      ( /otp )
  done.html        confirmation          ( /done )
  styles.css       shared styles
  logo.png         logo placeholder — replace with your own
```

## About the OTP

There is **no SMS/email gateway wired up**, so this is a demo delivery: the code
is printed to the server logs and shown in a dashed "Demo delivery" box on the
OTP page so you can test the full flow. To make it real, send the generated code
over your own email/SMS provider in the `/api/submit` and `/api/resend-otp`
handlers in `index.js`, and stop returning `demoOtp` from `/api/otp-status`.

## Security notes

Internal demo-grade tool. Before relying on it:

- Store the secret code **hashed**, not in plain text.
- Put the admin area behind real authentication/SSO rather than one shared password.
- Add rate limiting on the submit and verify endpoints.
