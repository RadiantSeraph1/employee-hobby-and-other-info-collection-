# Employee Info Collection

A small web app that collects employee information, verifies each submission with
a one-time code (OTP), and lets an admin review everything in a dashboard.

Built for **Vercel** (static pages + serverless functions) with a **Postgres**
database for storage.

## Flow

1. **Form** (`/`) — collects 7 fields:
   Employee Name · Employee Number · Hobby · Age · Phone Number · Email · Secret Employee Code
2. **OTP** (`/otp`) — a 6-digit code must be entered to confirm the submission.
3. **Done** (`/done`) — confirmation screen.
4. **Admin** (`/admin`) — password-protected table of all submissions, with
   search, column sort, secret-code reveal, and CSV export.

## Deploy to Vercel

1. Import this repository into Vercel (no build step needed — it's static pages
   plus `api/` serverless functions).

2. **Add a database.** In your Vercel project → **Storage** → create a Postgres
   database (Neon is the one-click default). Vercel automatically adds the
   connection string env var (`POSTGRES_URL` / `DATABASE_URL`) to the project.
   The `submissions` table is created automatically on first use.

3. **Set the admin password.** In **Settings → Environment Variables** add:

   | Name             | Value                       |
   | ---------------- | --------------------------- |
   | `ADMIN_PASSWORD` | a strong password you pick  |
   | `ADMIN_USER`     | *(optional, defaults `admin`)* |

4. **Redeploy** so the env vars take effect.

Then visit:

- Form:  `https://<your-app>.vercel.app/`
- Admin: `https://<your-app>.vercel.app/admin`  (login with `ADMIN_USER` / `ADMIN_PASSWORD`)

## Local development

```bash
npm install
npm run dev        # runs `vercel dev`
```

`vercel dev` needs a Postgres connection string. Either link the project
(`vercel link` then `vercel env pull`) or export one yourself:

```bash
export DATABASE_URL='postgresql://user:pass@host:5432/dbname'
export ADMIN_PASSWORD='secret123'
npm run dev
```

## Project layout

```
public/            static pages served at the root
  index.html       the form
  otp.html         OTP verification  ( /otp )
  done.html        confirmation      ( /done )
  styles.css       shared styles
  logo.png         logo placeholder — replace with your own
api/               serverless functions
  submit.js        POST /api/submit       create submission + OTP
  otp-status.js    GET  /api/otp-status    poll status / demo code
  verify-otp.js    POST /api/verify-otp    check the code
  resend-otp.js    POST /api/resend-otp    issue a new code
  admin.js         GET  /admin             dashboard (Basic Auth)
lib/
  db.js            Postgres pool + table setup
  util.js          validation, OTP, auth helpers
vercel.json        clean URLs + /admin rewrite
```

## About the OTP

There is **no SMS/email gateway wired up**, so this is a demo delivery: the code
is printed to the function logs and shown in a dashed "Demo delivery" box on the
OTP page so you can test the full flow. To make it real, send the generated code
over your own email/SMS provider inside `api/submit.js` and `api/resend-otp.js`,
and stop returning `demoOtp` from `api/otp-status.js`.

## Security notes

This is an internal demo-grade tool. Before relying on it:

- Store the secret code **hashed**, not in plain text.
- Put the admin area behind real authentication/SSO rather than one shared password.
- Add rate limiting on the submit and verify endpoints.
