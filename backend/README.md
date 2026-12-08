# UniMate Backend

This folder contains the backend implementation supplied for UniMate.

## Source files
The backend consists of:
- `app.mjs` — Express API, student registration, email verification, sessions, profiles, campus feed and likes.
- `database.mjs` — SQLite schema and transaction helper.
- `index.mjs` — server startup, SMTP configuration and production setup.
- `app.test.mjs` — automated API tests.

## Runtime requirements
- Node.js 24.14 or newer
- Dependencies: `express`, `nodemailer`
- SQLite is provided by Node's `node:sqlite`.

## Configuration
Copy the root `.env.example` to `.env`, set `AUTH_SECRET` to a private random value of at least 32 bytes, and configure SMTP for production. The default allowed student email domain is `iitu.edu.kz`.

## Start
From the repository root, run `npm run server`.

The full backend source files from the supplied archive still need to be committed alongside this documentation before the backend can run.