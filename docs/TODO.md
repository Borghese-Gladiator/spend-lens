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

### 1. PRDs on usage

- ⬜ [ ] Review each PRD. Change the user steps that do not match the intended use.
- ⬜ [ ] Check each **Verify** step in the browser. Change its status to Works, Partial, or Missing.
- 🤔 [ ] Decide the rule order. The code makes the last matching rule win. The old PRD says the first rule wins (PRD 05).
- 🤔 [ ] Decide how long to keep change history (PRD 08).

### 2. Plaid integration (PRD 07)

- 🔍 [ ] Test Plaid with sandbox keys. Connect a sandbox bank, sync, and check that pending, posted, and removed rows are correct (BANK-01).
- 🔍 [ ] Test Reconnect (update mode) in the sandbox with a forced `ITEM_LOGIN_REQUIRED`.
- 🟡 [ ] Show a plain reason and a plain next step for each Plaid error. The page shows the last error text now.
- ⬜ [ ] Mark a connection as broken after three failed syncs in a row.
- ⬜ [ ] Add Plaid webhooks for `ITEM_LOGIN_REQUIRED` and `PENDING_EXPIRATION`. Verify the signature.
- 🔍 [ ] Test duplicate resolution with real Plaid history and migrated CSV rows.

### 3. UI revamp (PRD 10)

- ⬜ [ ] **Theming.** The colors are correct. The app looks amateur because of size, fonts, and accent use. Follow the Linear rules, and keep amber as the only accent color. All tokens are in `src/app/globals.css`.
  - ⬜ [ ] **One font.** `TableCell` in `src/components/ui/table.tsx:85` sets `font-mono` on each cell, so names, dates, and buttons show in monospace. Remove it. Use `font-mono` only on amounts through `NUM` in `src/web/shared.tsx`, or use `tabular-nums` with the sans font. Remove the monospace from the chart labels in `src/web/Chart.tsx`.
  - ⬜ [ ] **Size.** Set the base text to 14 px. Make nav rows and table rows about 32 px tall.
  - ⬜ [ ] **Accent use.** Use amber only for the main action and a thin marker on the active nav item. Make chart bars a muted color, and use amber only on the bar under the mouse. Do not use amber for link text such as trip names.
  - ⬜ [ ] **Text levels.** Add a third gray level for less important text, for example the dates and counts.
  - ⬜ [ ] **Inset panel.** Show the page content in a raised panel with round corners on the sidebar color, as Linear and Klaviyo do. Remove the 1 px borders between the sidebar, the header, and the content.
  - ⬜ [ ] **Logo.** Replace the "SL" text badge with the lens logo mark.
  - 🤔 [ ] **Light mode.** `next-themes` is installed, but the app has a dark theme only. Decide if a light theme is necessary.
- ⬜ [ ] **Shared patterns.** Apply these rules on each page.
  - ⬜ [ ] **Dates.** Add one date helper in `src/web/format.ts`. Show "Dec 19 – 23, 2026", not `2026-12-19 – 2026-12-23`. Replace each raw ISO date in the pages.
  - ⬜ [ ] **Empty states.** Give each list and table a message and one action when it has no rows. Do not show a table header with no rows. Example: the trip detail page shows an empty Category table and then the "Review suggestions" button.
  - ⬜ [ ] **Zero stats.** When a stat has no data, show "—" or hide the stat card. Three cards with $0.00, $0.00, and 0 look broken.
  - ⬜ [ ] **Stat cards.** Make stat cards a row of equal width. Now each card fits its content and looks like a small chip.
  - ⬜ [ ] **Row actions.** Show the Edit and Delete buttons only when the mouse is on the row, or put them in a `⋯` menu. Show red only in the confirm dialog.
  - ⬜ [ ] **Breadcrumbs.** Replace the "Back to trips" link with a breadcrumb in the top bar ("Trips › Quebec City"). Put the page title in the top bar, and remove the large page heading.
  - ⬜ [ ] **Width.** Do not stretch a table with three short columns across the full page. Set a max width, or show the rows as cards.
  - ⬜ [ ] **Margins.** Keep a right margin on the header controls. The "Last month (calendar)" select touches the right edge of the screen.
  - ⬜ [ ] **Account menu.** Move "Sign out" from the bottom of the sidebar into an account menu. The Next.js dev badge covers it now.
  - ⬜ [ ] **Loading states.** Show skeleton rows in place of a "Loading" text while a page loads.
- ⬜ [ ] **Overview page.** Add a row of key numbers at the top: total spend, the change from the previous period, and the top category. Put the chart below it. Show the total as a large number, not in the small uppercase card title. Fill or remove the empty space below the chart, for example with the newest unreviewed transactions.
- ⬜ [ ] **Transactions page.** Use the Lunch Money transactions page as the model for density.
  - ⬜ [ ] Make the table the main element of the page, with fixed column widths and rows about 32 px tall.
  - ⬜ [ ] Show the category, the account, and the tags as small labels. Cut long text with an ellipsis and show the full text in a tooltip.
  - ⬜ [ ] Show the reviewed state as a small icon in each row.
  - ⬜ [ ] Put the search box, the month picker, and the Filters button in one toolbar row. Show the active filters as chips that the user can remove.
  - ⬜ [ ] Show the bulk action bar as a floating bar at the bottom of the page when the user selects rows.
  - ⬜ [ ] Add a month summary panel on the right, with the spend for each category.
- ⬜ [ ] **Analysis page.** Do this with the bug in the Bugs section.
  - ⬜ [ ] Make the label column wide enough for the longest category name, or wrap the name. Now the chart cuts the names ("Bikes And Sco...").
  - ⬜ [ ] `title()` in `src/server/plaid.ts:203` makes Plaid category names in Title Case ("Bikes And Scooters", "Gyms And Fitness Centers"). Use sentence case ("Bikes and scooters"). Rename the categories that exist with a one-time script.
  - ⬜ [ ] Show the totals for the two periods as large numbers above the charts.
  - ⬜ [ ] Use the same chart style as the Overview page: muted bars, amber on the mouse, and the sans font.
  - ⬜ [ ] When the user clicks a category, open the Transactions page with that category and date range as filters.
- ⬜ [ ] **Trips pages.**
  - ⬜ [ ] On the list, show the total, the number of days, and the number of transactions for each trip.
  - ⬜ [ ] On the detail page, show a short category bar chart in place of the plain table.
- ⬜ [ ] **First-time walkthrough.** A new user now sees only "No data yet" with a link to Accounts (`src/web/App.tsx`). Show a setup checklist on the Overview page until each step is done:
  1. Connect a bank, or import a CSV file.
  2. Check the categories.
  3. Review the first 10 transactions.
  4. Make one rule.
  5. Make one trip.
  - Mark each step as done from the data, not from a click. Let the user hide the checklist. Store the hidden state in the database, not in `localStorage`.
- ⬜ [ ] **Grouped sidebar.** Keep the navigation in the left sidebar. Group related links under a parent item that opens and closes, with the child links indented below it. Use small section headers between groups. A proposed layout:
  - Overview, Transactions, Analysis, Trips (top level).
  - **Setup** group: Accounts, Categories, Tags, Rules, Merchants.
  - Settings (bottom, near Sign out).
  - Open the group that holds the current page. Keep the open or closed state of each group after a reload.
- ⬜ [ ] **Setup pages.** Give each setup area its own page in the Setup group. The Settings page now holds Categories, Merchants, and Rules in one long page (`src/web/pages/Settings.tsx`).
  - Accounts: move the existing page into the group.
  - Categories: move the Categories section to its own page.
  - Tags: add a new page. List each tag with its transaction count, and let the user rename, merge, and delete a tag. Tags are a `TEXT[]` column on `transactions` and have no table or API now, so this needs new API routes.
  - Rules: move the Rules section to its own page. Change the `#settings?rule=` link in `TxnDetail.tsx` to point to the Rules page.
  - Merchants: move the Merchants section to its own page. Show the transaction count and the date range for each name. Put the search box and the rename action in a side panel.
  - Settings: keep only "Your data" (export and delete all).
- ⬜ [ ] **Collapsible sidebar.** Add a toggle button at the top of the left sidebar. When the sidebar is collapsed, show only the icons, with the label as a tooltip. Keep the collapsed state after a reload.
- ⬜ [ ] **Path routes.** The app uses hash routes (`/#settings`) in `src/web/App.tsx`. Move to Next.js path routes (`/transactions`, `/settings`). Put the sidebar and header in an `(app)/layout.tsx`, and add one `page.tsx` for each page. Use `<Link>` and `usePathname()` in place of the hash. Change the hash query parsers in `Transactions.tsx` and `Settings.tsx` to `useSearchParams()`. Change the hardcoded `#accounts` and `#overview` links. Check that the login middleware protects each new path.
- ⬜ [ ] **Mobile support.** Make each page responsive! Make tables scroll or stack on small screens. Make drawers full screen on phones. Test on iOS Safari and Android Chrome.
- 🟡 [ ] **PWA.** The manifest and icons exist. Check install and the login cookie in the installed app. Show an offline message with no cached data. Do not cache `/api/` responses, because they contain bank data.

### 4. Security audits

Write each fault in the final bug bash list with a severity. Final bug bash section F has the browser checks.

- ⬜ [ ] Add `npm audit` to CI.
- 🟡 [ ] **Secrets.** A `git grep` of the 50 newest commits found only the local dev database login `spend:spend`. Install `gitleaks`, and scan the full history. Rotate each secret that appears.
- ⬜ [ ] **Sign-out.** Sign-out only clears the cookie in the browser. A stolen cookie works until it expires or `SESSION_SECRET` changes. Add a server-side revoke if this matters.
- ⬜ [ ] **Route access.** List each `/api/` route. Check that each route checks the login, except the login route and the webhook routes.
- ⬜ [ ] **Plaid tokens.** Check where the access tokens are stored. Check that no token goes to the browser, to a log, or to an error message.
- 🟡 [ ] **SQL.** `analytics.ts`, `api.ts`, `plaid.ts`, `csv.ts`, and `db.ts` use parameters for each user value. Column names come from enums, and ids come from `zod` integers. Open: read `rules.ts`, `suggest.ts`, `history.ts`, and `mock.ts`.
- ⬜ [ ] **Front end.** A search of `src/` found no `dangerouslySetInnerHTML`, `innerHTML`, `eval`, `localStorage`, or `sessionStorage`. Read `src/components/` and `src/web/` for other risks.
- ⬜ [ ] **Input checks.** Check that each route validates the body, the query, and the file size. Include the CSV import.
- ⬜ [ ] **Ask.** Check that the model has read access only and that the SQL tool cannot write. Test prompt injection through a merchant name.
- 🟡 [ ] **Headers.** `next.config.ts` sends `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Strict-Transport-Security`, and `Permissions-Policy`. They show on `/login` and `/api/login` of a running build. Open: test Plaid Link under the CSP in the browser.
- ⬜ [ ] **CSP strength.** The CSP keeps `'unsafe-inline'` for scripts. Use nonces to remove it.
- ⬜ [ ] **Content type.** The API accepts a JSON body that is sent as `text/plain`. `SameSite=Lax` blocks a cross-site request now. Require `Content-Type: application/json`, or check the `Origin` header.
- ⬜ [ ] **Webhooks.** Check that the signature check runs before any other work. Check the replay window.
- 🟡 [ ] **Rate limits.** The login limit is 5 each minute for each IP address. On a running build, the 6th wrong password returned 429. Open: the counter is in memory, so each server instance has its own count. The Ask limit is global, is in memory, and resets on a cold start.
- ⬜ [ ] **Key owners.** Check that a team owns the Anthropic and Plaid keys, not one person. Ask in #sdo-team if a key belongs to a personal account.
- ⬜ [ ] **Data at rest.** Check the Neon access rules, the backup access, and the PGlite file permissions.
- ⬜ [ ] **Repeat.** Do these audits again before each release and after each change to auth, Plaid, or Ask.

## Bugs

- ⬜ [ ] **Analysis header and charts overflow.** The date range picker has a fixed width (`w-44` in `src/web/pages/Analysis.tsx`). A long label such as "Last 3 complete months (calendar)" goes past the picker and covers the `start → end` date text. At a narrow width, the "Spending by category" chart is cut off on the left: the card title, the category labels, and the left part of the bars do not show. Let the picker grow to fit its label, or wrap the header. Make the charts fit their card at each width.

## Features

Do these in order. Each item names its PRD.

- 🟡 [ ] **Change history** (PRD 08). The table, the History list in the row detail, and entries for manual edits, bulk edits, and rule runs exist. Open: undo one change, undo a bulk edit, undo a rule run on a sync.
- 🟡 [ ] **Rules and merchants** (PRD 05):
  - ⬜ [ ] Make a rule from a transaction.
  - ⬜ [ ] Add a merchant list with rename and merge.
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
