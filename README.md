# UniMate

**Your University. Your People.** UniMate is a student community for the International Information Technology University (IITU) in Almaty.

UniMate includes email signup with a six-digit code, password sign-in and sign-out, an editable profile, and a shared campus feed with posts and likes. Account data, sessions, posts, and likes live in SQLite. The feed shows the latest 50 posts. Discover, Friends, Messages, Places, Saved posts, and Events are planned.

## Run locally

Requires Node.js 24.14 or later.

```sh
npm ci
cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Set `AUTH_SECRET` in `.env` to the generated value. Start the backend with `npm run server`. In a second terminal, run `npm run dev` and open the Vite URL printed in the terminal. The backend forwards registration emails to the terminal when `MAIL_MODE=console`. The SQLite file is created under `data/` by default.

Signup accepts `@iitu.edu.kz` by default. Set `ALLOWED_EMAIL_DOMAINS` to comma-separated domains or use `*` to accept any email address. Every account requires email verification. The code expires after 10 minutes and can be tried up to five times.

```sh
npm test
npm run build
```

## Publish the site

Deploy as a single Node.js web service with HTTPS and a persistent filesystem. The Node server serves the built frontend and API on the same origin. Set the build command to `npm ci --include=dev && npm run build`, the start command to `npm start`, and the health check to `/api/health`.

Set these environment variables on the host:

| Setting | Production value |
| --- | --- |
| `NODE_ENV` | `production` |
| `AUTH_SECRET` | A private random value generated as shown above |
| `DATABASE_PATH` | A path on your persistent disk, for example `/var/data/unimate.sqlite` |
| `ALLOWED_EMAIL_DOMAINS` | `iitu.edu.kz` or your intended email policy |
| `MAIL_MODE` | `smtp` |
| `SMTP_HOST`, `SMTP_PORT` | Your provider's SMTP server and TLS port, typically 587 or 465 |
| `SMTP_USER`, `SMTP_PASS` | Your provider's SMTP credentials |
| `SMTP_FROM` | A sender address verified with your SMTP provider |
| `PORT` | The port supplied by the host, or `3001` by default |
| `TRUST_PROXY_HOPS` | Set only if the service is reachable exclusively through that number of trusted reverse proxies |

Keep the database on the mounted disk across deploys. For example, Render can run this as a Web Service with a persistent disk mounted at `/var/data`. Use an instance that supports both persistent storage and outbound SMTP. GitHub Pages serves static files and cannot run this backend.
