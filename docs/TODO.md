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

The icons come from a read of the code and the PRDs. No icon is a browser result. The PRD items come from a code audit on 2026-12-22.

# Now

Do these sections in order.

## 1. Usability

The app must be easy to use on a phone and on a desktop.

- 🤔 [ ] **Mobile.** Fix the viewport. Make each page fit at 375 px (PRD 10).
- 🤔 [ ] **Horizontal scroll.** Fix the horizontal scroll. Decide where it occurs: the transaction table on a phone, or the whole page.
- ⬜ [ ] **Transaction table text.** Make the text in the transaction table easier to read.
- 🤔 [ ] **Calendar picker.** Fix the calendar picker. Write down what is wrong first.
- ⬜ [ ] **Trips.** Add an "Edit transactions" button on a trip.
- 🤔 [ ] **Venmo.** Handle Venmo rows explicitly. Decide the behavior first: a transfer, the Venmo note as the merchant, or a match to a person.
- ⬜ [ ] **Look.** Make the UI as clean as Lunch Money. Add animations where they help.
- ⬜ [ ] **Logo.** Add a logo for the header, the PWA icon, and the favicon.

## 2. Analysis

The analysis must answer real questions fast.

- 🤔 [ ] **Ready-made views.** Add the views that you use often. Make the list first, for example monthly by category, top merchants, dining trend, or this year against last year.
- 🤔 [ ] **"What if" calculators.** Calculate a cost from your own expenses, for example the cost of a dog, or the years to retirement. You enter the numbers. Decide if this changes the "no goals" line at the top of this file.
- 🟡 [ ] **Comparison picker** (PRD 02 step 2). The server supports previous period, same period last year, custom, and none. `Analysis.tsx` always uses the previous period. Add a picker.
- 🟡 [ ] **Year to date** (PRD 02 step 4). "Previous period" for year to date gives the days just before January 1. It must give January 1 to the same day last year.
- 🟡 [ ] **Two years on one chart** (PRD 02 step 6). The server and `Chart.tsx` support `month_of_year` with `year`. Add a control on the page.
- 🟡 [ ] **Trip as a dimension** (PRD 02 step 11). The server has the `trip` dimension. Add it to the dimension picker.
- ⬜ [ ] **Check the numbers.** Compare the monthly totals of three months with the bank statements. The difference must be zero.

## 3. E2E setup test

- ⬜ [ ] Write one Playwright spec that signs in and checks that each feature is set up: Overview data, Accounts with a Plaid connection, sync, Ask, Trips, Rules, and the offline page. The spec must run on your machine or on production. To do this, add a base URL setting to `playwright.config.ts`. When the base URL is set, do not start the local `webServer`. On production, the spec must only read. It must not change data.

## 4. Open PRD items

Only the open steps are here. The other steps have code.

- 🟡 [ ] **Rule name in History** (PRD 04 step 6, PRD 05 step 23, PRD 08 step 2). History shows "Rule {id}". Show the rule name.
- 🟡 [ ] **Undo a single-row edit** (PRD 04 step 15). Bulk edits have Undo. An edit in the row detail does not.
- ⬜ [ ] **Trip to Transactions** (PRD 03 step 14). Add a trip filter to Transactions and a link from the trip.
- 🟡 [ ] **Split mark** (PRD 06 step 9). Show a split mark and the parent in the transaction list.
- 🟡 [ ] **Trips in Ask** (PRD 09 step 6). The query schema has `trip_id`. `catalog()` in `server/ask.ts` sends no trip names, so the model cannot find a trip.
- **Rules** (PRD 05):
  - 🤔 [ ] **Rule order** (step 22). The code makes the last matching rule win. The old PRD says the first rule wins. Decide, then add order controls.
  - ⬜ [ ] **Sync-time rule runs** (step 21, PRD 08 step 8). Record the rule run on a CSV import or a Plaid sync as a batch, so that it can be undone.
  - 🟡 [ ] **Text match** (step 8). Add "starts with" and regex. Add a match-type control in the form. Today the form has "contains" only.
  - ⬜ [ ] **More conditions** (step 9). Match on category, date, and type.
  - 🟡 [ ] **OR groups** (step 10). Conditions use AND only. Add OR groups.
  - ⬜ [ ] **Set notes** (step 16). Add a rule action that sets the notes.
- **Change history** (PRD 08):
  - ⬜ [ ] **Undo one change** (step 3).
  - ⬜ [ ] **Later changes warning** (step 4). Warn when a rule or a sync changed a field after the user edit.
  - ⬜ [ ] **Open a batch** (step 5). List the rows in a batch.
  - ⬜ [ ] **Rule filter** (step 9). Filter Transactions to rows that a rule changed.
  - 🤔 [ ] **Retention.** Decide how long to keep change history.
- ⬜ [ ] **PRD statuses.** Correct the Status rows in `docs/prd/*.md`. The 2026-12-22 audit found 21 rows that say Missing or Partial but have code. PRD 10 step 8 says "Explore", but that page does not exist.

# Later

## Security audits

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

## Backlog

Do these items only when there is a need for them.

- ⬜ [ ] **Plaid webhooks** (PRD 07 steps 13 and 14). Warn before a link expires (`PENDING_EXPIRATION`). Get new rows in minutes after the bank posts them. Verify the signature.
- ⬜ [ ] **Push notices** (PRD 10 step 16). Send a PWA notice for a broken connection. The banner exists.
- ⬜ [ ] **Caching and TTLs.** Cache report results for a short time. Clear the cache after a sync or an edit. Do this only if reports become slow.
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

- ⬜ [ ] Do each step in the eleven PRDs in the browser. Set the status to Works, Partial, or Missing.
- ⬜ [ ] Do each **Verify** step first.
- ⬜ [ ] Do each step again after an undo, a reload, and a sign-out and sign-in.

### C. Numbers are correct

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
- ⬜ [ ] Check that the service worker does not cache `/api/` responses.
- ⬜ [ ] Test with the keyboard only, and with a screen reader on the main pages.

### H. Ask

- ⬜ [ ] Run the 10 questions in PRD 09 with a real API key. Check each answer against Analysis.
- ⬜ [ ] Ask about a trip, a split row, and a category that does not exist.
- ⬜ [ ] Ask 30 questions fast. Check that the rate limit works.

### I. Use for one week

- ⬜ [ ] Use the app each day for one week with real data. Add each fault to the list on the day that it occurs.
- ⬜ [ ] At the end, fix the list. Then do sections B to H again for each fixed area.
