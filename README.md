# Employee Info Collection

A small self-contained web app that collects employee information, verifies the
submission with a one-time code (OTP), and lets an admin review everything in a
dashboard. No external dependencies — just Node.js.

## Flow

1. **Form** (`/`) — collects 7 fields:
   Employee Name · Employee Number · Hobby · Age · Phone Number · Email · Secret Employee Code
2. **OTP** (`/otp`) — a 6-digit code must be entered to confirm the submission.
3. **Done** (`/done`) — confirmation screen.
4. **Admin** (`/admin`) — password-protected table of all submissions, with
   search, column sort, secret-code reveal, and CSV export.

The UI mirrors the orange card style from the design mock-up.

## Run

```bash
node server.js
# or
npm start
```

Then open:

- Form:  http://localhost:3000/
- Admin: http://localhost:3000/admin

### Configuration (environment variables)

| Variable         | Default    | Purpose                            |
| ---------------- | ---------- | ---------------------------------- |
| `PORT`           | `3000`     | Port to listen on                  |
| `ADMIN_USER`     | `admin`    | Admin dashboard username           |
| `ADMIN_PASSWORD` | `changeme` | Admin dashboard password           |

```bash
ADMIN_PASSWORD='a-strong-password' PORT=8080 node server.js
```

## Storage

Submissions are saved to `data/submissions.json`. This file is **git-ignored**
because it contains secret employee codes — it stays only on the machine running
the server.

## About the OTP

There is **no SMS/email gateway wired up**, so this is a demo delivery: the code
is printed to the server console and shown in a dashed "Demo delivery" box on the
OTP page so you can test the full flow. To make it real, send `row.otp` over your
own email/SMS provider inside `/api/submit` (and `/api/resend-otp`) in
`server.js`, and remove the `demoOtp` value returned by `/api/otp-status`.

## Notes for production use

This is an internal demo-grade tool. Before relying on it:

- Store the secret code **hashed**, not in plain text.
- Serve over HTTPS and put the admin area behind real authentication/SSO.
- Move storage to a real database.
