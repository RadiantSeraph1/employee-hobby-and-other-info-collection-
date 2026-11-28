# Employee Info Collection

A small web app that collects employee information, captures a ticket number for
each submission, and lets an admin review everything in a dashboard.

Runs as a single Node server (`index.js`) backed by a **Postgres** database — no
local file writes.

## Flow

The form is split across two pages (6 fields, 3 per page):

1. **Step 1** (`/`) — Name · Date of Birth · Phone Number
2. **Step 2** (`/step2`) — Account Number (16 digits) · Department / Member (`00/00`) · Secret Employee Code (3 digits)
   (submitted together once both pages are filled)
3. **Ticket number** (`/ticket`) — the employee enters the ticket number they
   already have; it's stored against their record.
4. **Done** (`/done`) — confirmation screen.
5. **Admin** (`/admin`) — password-protected table of all submissions, with
   search, column sort, secret-code reveal, and CSV export.

## Deployment (Render)

The app is deployed on Render via the `render.yaml` Blueprint, which defines:

- a **web service** running `node index.js`, auto-deploying from `main`
- a **Postgres database**, with its connection string injected as `DATABASE_URL`

`ADMIN_PASSWORD` is set on the service as a secret (not stored in git). The
`submissions` table is created — and migrated — automatically on first use.

## Environment variables

| Name             | Purpose                                            |
| ---------------- | -------------------------------------------------- |
| `DATABASE_URL`   | Postgres connection string (injected by Render)    |
| `ADMIN_PASSWORD` | Admin dashboard password                           |
| `ADMIN_USER`     | Admin username (optional, defaults `admin`)        |
| `PORT`           | Port to listen on (injected by the host)           |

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
index.js           the Node server (routing, pages, API, admin)
render.yaml        Render Blueprint (web service + database)
lib/
  db.js            Postgres pool + table create/migrate
  util.js          validation, helpers
public/            static pages & assets
  index.html       the form
  ticket.html      ticket number entry   ( /ticket )
  done.html        confirmation          ( /done )
  styles.css       shared styles
  logo.png         logo placeholder — replace with your own
```

## Security notes

Internal demo-grade tool. Before relying on it:

- Store the secret code **hashed**, not in plain text.
- Put the admin area behind real authentication/SSO rather than one shared password.
- Add rate limiting on the submit endpoints.
