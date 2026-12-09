# TODO

The work items are in order inside each section. Usage PRDs are in [docs/prd](prd/README.md).

Spend Lens tracks expenses. It has no budgets, no goals, no bill payment, no net worth, no recurring items, no transfer matching, and no multi-currency. All amounts are USD.

## Status key

| Icon | Meaning |
|---|---|
| 🟡 | Partial. Some code exists. |
| 🔍 | Built and unit tested. Not yet checked in the browser or with sandbox keys. |
| ⬜ | Not started. No code exists. |
| 🤔 | A decision is needed first. |

The icons come from a read of the code and the PRDs. No icon is a browser result.

## Main tasks

### 1. Production demo

The site is https://sl-spend-lens.vercel.app. Use demo data and the Plaid sandbox. On 2026-12-09 the production Neon database had no real bank data, so the seed can go there. If real bank data comes in later, do not seed that database, because the demo rows mix with the real rows.

On 2026-12-09, `/login` returned 200 and `/api/transactions` returned 401 with no cookie. So `APP_PASSWORD` and the session secret are set. Without them, each request returns 503.

In the Vercel dashboard:

- ⬜ [ ] Open **Settings → Environment Variables**. Make sure that `DATABASE_URL` is there.
- ⬜ [ ] Add `CRON_SECRET`. Vercel Cron sends only that variable, so the daily sync needs it. To make a value, run `openssl rand -hex 32`.
- ⬜ [ ] Add `PLAID_CLIENT_ID`, `PLAID_SECRET` (the sandbox secret), and `PLAID_ENV=sandbox` for Production.
- ⬜ [ ] To turn on Ask, add `ANTHROPIC_API_KEY`.
- ⬜ [ ] Open **Deployments**. Select **Redeploy** on the newest Production deploy, because a changed variable applies only to a new deploy.

In your own terminal:

- ⬜ [ ] Run the seed with the direct Neon connection string, not the `-pooler` one. The output must be `seeded N transactions`. Do not paste the string into a commit, an issue, or a chat.

  ```bash
  cd app
  DATABASE_URL='postgres://...' npm run seed
  ```

In the browser:

- ⬜ [ ] Open the site and sign in. Check that the Overview shows 2 years of data.
- 🔍 [ ] On **Accounts**, connect a bank. In Plaid Link, select **First Platypus Bank** and sign in with `user_good` / `pass_good`.
- 🔍 [ ] If no rows show, wait one minute and press **Sync now**. Sandbox history can be slow to become ready.
- 🔍 [ ] Check that pending, posted, and removed rows are correct (BANK-01).

### 2. PRD statuses and decisions

- ⬜ [ ] Correct the PRD statuses that are out of date. The split editor (PRD 06), the History list (PRD 08), the Ask rate limit (PRD 09), and the offline page (PRD 10) exist, but their rows say Missing.
- 🤔 [ ] Decide the rule order. The code makes the last matching rule win. The old PRD says the first rule wins (PRD 05).
- 🤔 [ ] Decide how long to keep change history (PRD 08).
- [x] **Light mode.** PR #66 adds a light theme. The theme follows the system setting.

### 3. Plaid integration (PRD 07)

- 🔍 [ ] Test Reconnect (update mode) in the sandbox with a forced `ITEM_LOGIN_REQUIRED`.
- 🟡 [ ] Show a plain reason and a plain next step for each Plaid error. The page shows the last error text now.
- ⬜ [ ] Mark a connection as broken after three failed syncs in a row.
- ⬜ [ ] Add Plaid webhooks for `ITEM_LOGIN_REQUIRED` and `PENDING_EXPIRATION`. Verify the signature.
- 🔍 [ ] Test duplicate resolution with real Plaid history and migrated CSV rows.

### 4. Security audits

Write each fault in the final bug bash list with a severity. Final bug bash section F has the browser checks.

- ⬜ [ ] Add `npm audit` to CI.
- 🟡 [ ] **Secrets.** A `git grep` of the 50 newest commits found only the local dev database login `spend:spend`. Install `gitleaks`, and scan the full history. Rotate each secret that appears.
- ⬜ [ ] **Sign-out.** Sign-out only clears the cookie in the browser. A stolen cookie works until it expires or `SESSION_SECRET` changes. Add a server-side revoke if this matters.
- [x] **Route access.** A test calls `authorize()` for each route in `ROUTES` with no cookie and expects 401. Only `POST /api/login` and `POST /api/logout` are not in the table.
- ⬜ [ ] **Plaid tokens.** Check where the access tokens are stored. Check that no token goes to the browser, to a log, or to an error message.
- 🟡 [ ] **SQL.** `analytics.ts`, `api.ts`, `plaid.ts`, `csv.ts`, and `db.ts` use parameters for each user value. Column names come from enums, and ids come from `zod` integers. Open: read `rules.ts`, `suggest.ts`, `history.ts`, and `mock.ts`.
- ⬜ [ ] **Front end.** A search of `src/` found no `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `localStorage`, or `sessionStorage`. Read `src/components/` and `src/web/` for other risks.
- ⬜ [ ] **Input checks.** Check that each route validates the body, the query, and the file size. Include the CSV import.
- ⬜ [ ] **Ask.** Check that the model has read access only and that the SQL tool cannot write. Test prompt injection through a merchant name.
- 🟡 [ ] **Headers.** `next.config.ts` sends `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Strict-Transport-Security`, and `Permissions-Policy`. They show on `/login` and `/api/login` of a running build. Open: test Plaid Link under the CSP in the browser.
- ⬜ [ ] **CSP strength.** The CSP keeps `'unsafe-inline'` for scripts. Use nonces to remove it.
- [x] **Content type.** A POST, PUT or PATCH body that is not `Content-Type: application/json` gets 415.
- ⬜ [ ] **Webhooks.** Check that the signature check runs before any other work. Check the replay window.
- [x] **Rate limits.** The login limit is 5 each minute for each IP address. On a running build, the 6th wrong password returned 429. The login and Ask counts are in Postgres, so all server instances share them.
- ⬜ [ ] **Key owners.** Check that a team owns the Anthropic and Plaid keys, not one person. Ask in #sdo-team if a key belongs to a personal account.
- ⬜ [ ] **Data at rest.** Check the Neon access rules, the backup access, and the PGlite file permissions.
- ⬜ [ ] **Repeat.** Do these audits again before each release and after each change to auth, Plaid, or Ask.

## Features

Do these in order. Each item names its PRD.

- 🟡 [ ] **Change history** (PRD 08). The table, the History list in the row detail, and entries for manual edits, bulk edits, and rule runs exist. Open: undo one change, undo a bulk edit, undo a rule run on a sync.
- 🟡 [ ] **Rules and merchants** (PRD 05):
  - ⬜ [ ] Make a rule from a transaction.
  - ⬜ [ ] Add rule order controls.
  - ⬜ [ ] Record and undo the rule run on a sync.
  - ⬜ [ ] Add more text conditions (starts with, equals, regex), and category, date, and type conditions.
  - ⬜ [ ] Add AND/OR groups.

## Backlog

Do these items only when there is a need for them.

- ⬜ [ ] **Caching and TTLs.** Cache report results for a short time. Clear the cache after a sync or an edit. Do this only if reports become slow.
- ⬜ [ ] **Push notices.** Send a PWA notice for a broken connection. Do this after the banner.
- ⬜ [ ] **Observability.** Vercel logs and analytics are enough for now. If they are not enough, add structured JSON logs with a request ID, metrics (request time, error rate, sync failures, Ask token use), and OpenTelemetry traces through `instrumentation.ts`. Never log tokens, passwords, or bank data.
- ⬜ [ ] **Helm chart.** Only if the app moves off Vercel to Kubernetes.

## Final bug bash

Do this after all other work. Do each step in order. Write each fault in one list with a severity (P0 data loss or leak, P1 wrong number, P2 broken flow, P3 cosmetic). Fix each P0, P1, and P2 fault. Then do the whole bash again.

### A. Prepare

- ⬜ [ ] Make a copy of the database with real data. Keep the original safe.
- 🔍 [ ] After the copy, run `npx tsx scripts/sentence-case-categories.ts` in `app/` one time on the real database. It changes Title Case category names to sentence case.
- ⬜ [ ] Connect a Plaid sandbox bank. Keep the real connections in a different copy.
- ⬜ [ ] Run the unit tests, lint, typecheck, and a production build. All must pass before the bash starts.

### B. Every PRD step

- ⬜ [ ] Do each step in the ten PRDs in the browser. Set the status to Works, Partial, or Missing.
- ⬜ [ ] Do each **Verify** step first.
- ⬜ [ ] Do each step again after an undo, a reload, and a sign-out and sign-in.

### C. Numbers are correct

- ⬜ [ ] Compare the monthly totals of three months with the bank statements. The difference must be zero.
- ⬜ [ ] Check that transfers leave the spending totals.
- ⬜ [ ] Check that a split row counts once, and that the parts sum to the parent.
- ⬜ [ ] Check that pending to posted keeps one row and keeps the edits.
- ⬜ [ ] Check that a total on Analysis, on the trip report, and in Ask match for the same filter.
- ⬜ [ ] Check that an undo returns the exact old values, for one edit, a batch, a bulk edit, and a sync-time rule run.
- ⬜ [ ] Check that the year-over-year and previous-period labels name the real date ranges.

### D. Edge data

- ⬜ [ ] Test an empty database, one row, and 50,000 rows. Report time must be less than two seconds.
- ⬜ [ ] Test a refund, a zero amount, a negative amount, and a very large amount.
- ⬜ [ ] Test a merchant name with emoji, accents, quotes, and 300 characters.
- ⬜ [ ] Test a row at 23:59 on the last day of a month, a leap day, and a year boundary. Test with the browser in two time zones.
- ⬜ [ ] Import the same CSV twice. No duplicate must remain.
- ⬜ [ ] Import a CSV with a bad header, a bad date, a bad amount, and a blank line.

### E. Failure injection

- ⬜ [ ] Force each Plaid error (`ITEM_LOGIN_REQUIRED`, `PENDING_EXPIRATION`, rate limit, server error). Check the banner, the reason, and the next step.
- ⬜ [ ] Force three failed syncs in a row. Check that the connection shows as broken.
- ⬜ [ ] Press Sync now twice at once. Check that no duplicate rows appear.
- ⬜ [ ] Edit a row while a sync runs. Check that the edit stays.
- ⬜ [ ] Make the Ask API fail, time out, and return invalid JSON. Check that the page shows a clear message.
- ⬜ [ ] Stop the database during a request. Check that the page shows an error and does not show partial data.
- ⬜ [ ] Rename a connection, then sync and reconnect. Check that the name stays.

### F. Security

- ⬜ [ ] Call each `/api/` route with no login cookie. Each route must return 401, except the login route and the webhook routes.
- ⬜ [ ] Send a webhook with a bad signature. The app must refuse it.
- ⬜ [ ] Ask a question that tries to change the instructions or to write data. Check that Ask only reads.
- ⬜ [ ] Search the logs, the browser bundle, and the network responses for tokens, passwords, and bank data. None must appear.
- ⬜ [ ] Check that no secret is in the source and that each secret is in the Vercel environment.

### G. Devices and PWA

- ⬜ [ ] Test each page at 375 px, on a tablet width, and on a wide screen.
- ⬜ [ ] Test on iOS Safari and Android Chrome.
- ⬜ [ ] Install the app. Check the login cookie, the icon, and the start page.
- ⬜ [ ] Turn off the network. Check that the offline message shows and that no bank data shows.
- ⬜ [ ] Check that the service worker, if one exists, does not cache `/api/` responses.
- ⬜ [ ] Test with the keyboard only, and with a screen reader on the main pages.

### H. Ask

- ⬜ [ ] Run the 10 questions in PRD 09 with a real API key. Check each answer against Analysis.
- ⬜ [ ] Ask about a trip, a split row, and a category that does not exist.
- ⬜ [ ] Ask 30 questions fast. Check that the rate limit works.

### I. Use for one week

- ⬜ [ ] Use the app each day for one week with real data. Add each fault to the list on the day that it occurs.
- ⬜ [ ] At the end, fix the list. Then do sections B to H again for each fixed area.
