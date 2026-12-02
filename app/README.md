# Spend Lens (SL)

A standalone, analytics-first personal finance app. It has no budgets. It focuses on transactions you can explain:
every number opens the transactions behind it.

- **Data in:** Plaid bank sync (manual and a daily cron), CSV import, and manual entry. The app does not depend on another finance app.
- **Analysis:** Overview, the Explore query builder (measure × metric × up to 2 dimensions × filters × period comparison), drill-down, one-off exclusion, and saved analyses.
- **Organization:** search, inline and bulk edits, categories with groups and kinds, tags, notes, a reviewed flag, and CSV export.
- **Ask (optional):** a question in plain language becomes a structured query that you can check and change. The model gets names only (categories, accounts, tags, merchants), never transactions.

## Stack

One Next.js app. It deploys to Vercel with no settings change, because the Vercel project builds `app/`.

```
src/app/            Next.js shell: layout, page, and one catch-all API route
src/proxy.ts        password check on every request (see Security)
src/server/
  db.ts             schema + `reportable` view; Postgres (DATABASE_URL) or PGlite (local)
  analytics.ts      AnalyticsQuery -> parameterized SQL, comparison, drill-down
  csv.ts            header aliases, debit/credit columns, idempotent dedupe
  plaid.ts          Link, token exchange, cursor /transactions/sync
  crypto.ts         AES-256-GCM encryption for Plaid access tokens
  ask.ts            question -> AnalyticsQuery (structured output)
  api.ts            all API routes and the daily sync
src/web/            React client: Overview, Explore, Transactions, Accounts, Settings
tests/              analytics semantics, CSV import, Plaid sync, API, auth
scripts/seed-demo.ts
```

## Run on your machine

```bash
npm run setup    # install, make .env with new secrets, seed 2 years of fake data
npm run dev      # http://localhost:3000
```

`npm run setup` does not change an existing `.env`, and it seeds only an empty database.

With no `DATABASE_URL`, the app keeps its data in PGlite (Postgres in the Node process) in `.data/pglite`.
Run `npm run dev` or `npm run seed` one at a time, because PGlite opens the folder for one process only.

## Deploy to Vercel

1. In the Vercel project, open **Storage** and add a **Neon** Postgres database. This sets `DATABASE_URL`.
2. In **Settings → Environment Variables**, set `APP_PASSWORD` and `ROOT_SECRET`. To let Vercel Cron call the sync, also set `CRON_SECRET`, because Vercel sends only that variable. Add the Plaid and Anthropic keys if you use them.
3. Deploy. The tables are made on the first request.

`vercel.json` runs `/api/cron/sync` one time each day (the Hobby plan limit). Vercel sends `CRON_SECRET` with the request.

### Put demo data in the Vercel database

Vercel makes the empty tables only. It does not add data. To fill the Neon database with 2 years of fake transactions, run the seed script from your machine:

1. In Vercel, open **Storage**, then open the Neon database.
2. Copy the `DATABASE_URL` value. Use the direct connection, not the `-pooler` one.
3. In the `app` folder, set the variable for one command and run the seed.

   macOS, Linux, or Git Bash:

   ```bash
   DATABASE_URL='postgres://...' npm run seed
   ```

   Windows PowerShell:

   ```powershell
   $env:DATABASE_URL = 'postgres://...'; npm run seed; Remove-Item Env:DATABASE_URL
   ```

4. Check the output. It must be one of these:
   - `seeded 1285 transactions` (the number can differ). The seed worked.
   - `database already has transactions, seed skipped`. The database already had data, and nothing changed.
5. Open the deployed site, sign in, and check that the Overview shows 2 years of transactions.

`npm run seed` does **not** read `.env`. It uses only the variable in your shell, and with no `DATABASE_URL` it seeds the local PGlite folder instead of Neon. So if the output appears but the Vercel site is empty, the variable was not set in that shell. `npm run setup` does read `.env`, so it seeds whichever database `.env` names.

The variable applies to this one command. It does not change `.env`, so `npm run dev` stays on PGlite. Never paste the connection string into a commit, an issue, or a chat.

The seed is not atomic. If it fails part way (for example, with a deadlock while the deployed app uses the same database), it can leave empty `Demo Checking` and `Demo Visa` accounts. Run it again, then delete the empty duplicates on the Accounts page.

Changed environment variables apply only to new deployments. After you set `APP_PASSWORD` or `ROOT_SECRET` in Vercel, redeploy. Seeding is a separate, one-time step. A deployment never runs it.

Do not seed a database that you plan to connect to a real bank. The fake rows stay mixed with the real rows. Use a new database for real data.

## Configuration

| Variable | Use | Default |
|---|---|---|
| `DATABASE_URL` | Postgres connection. The schema setup always uses it. | empty = PGlite |
| `DATABASE_URL_POOLED` | Pooled Postgres connection (for example Neon `-pooler`) for queries | `DATABASE_URL` |
| `PGLITE_DIR` | PGlite data folder | `.data/pglite` |
| `APP_PASSWORD` | Shared password. Required, except in `npm run dev`. | — |
| `ROOT_SECRET` | Root secret. The app derives `APP_SECRET_KEY`, `CRON_SECRET`, and `SESSION_SECRET` from it when they are not set. Do not change it after you connect a bank. | — |
| `SESSION_SECRET` | Signs the session cookie. Change it to sign out all browsers. | derived from `ROOT_SECRET` |
| `CRON_SECRET` | Lets Vercel Cron call `/api/cron/sync` | derived from `ROOT_SECRET` |
| `APP_SECRET_KEY` | Encrypts bank tokens (16+ characters). If you set it before, keep it, so that stored bank tokens stay readable. | derived from `ROOT_SECRET` |
| `PLAID_CLIENT_ID`, `PLAID_SECRET` | Plaid keys | — |
| `PLAID_ENV` | `sandbox` or `production` | `sandbox` |
| `ANTHROPIC_API_KEY` | Turns on Ask | — |
| `MODEL` | Model for Ask | `claude-opus-5-5` |

## Security

- The `/login` page asks for `APP_PASSWORD`. A correct password sets a signed `HttpOnly` cookie for 7 days. **Sign out** clears it. To sign out all browsers, change `SESSION_SECRET` (or `ROOT_SECRET`).
- The app signs the cookie with `SESSION_SECRET`, which it derives from `ROOT_SECRET` when you do not set it. The password is never the signing key.
- Each IP address gets 5 login attempts for each minute. The variable `LOGINS_PER_MINUTE` changes this limit. Use it only in tests.
- If `APP_PASSWORD` is not set, every request gets a 503, on every host. Only `npm run dev` runs with no password, so that local development is simple.
- If neither `SESSION_SECRET` nor `ROOT_SECRET` is set, every request gets a 503.
- **Delete all data** needs the body `{"confirm": "delete"}`.
- The app sends a Content Security Policy and other security headers on every response. If you add a script or a frame from a new host, add that host in `next.config.ts`.
- The transaction export adds a `'` before a text cell that starts with `=`, `+`, `-`, or `@`. A spreadsheet then does not run the cell as a formula.
- `/api/cron/sync` accepts only `Authorization: Bearer $CRON_SECRET`. The app password does not open it.
- All users share one data set. Give the password only to people who can see all of it.

To move from another finance app (for example, Lunch Money), export your transactions as CSV. Then import the file on the Accounts page. The import creates accounts, categories, and groups by name. A second import of the same file adds nothing.

## How totals work

- A negative amount is money out. **Spending** is expenses with the sign flipped, so a refund reduces spending.
- **Transfers** and **adjustments** never count toward spending, income, or net. A category's kind sets the type, and a type that you set on a transaction wins.
- **Pending** transactions and categories marked "exclude" are left out unless you include them.
- When a transaction is split, only the child rows count, so the parent is not counted two times.
- **Previous period** for a full calendar month (or a run of full months) is the same number of calendar months before it. For any other range, it is a range of the same length that ends the day before.

## Checks

```bash
npm test             # vitest, in-memory PGlite
npm run check-types
npm run build        # the Vercel build
```
