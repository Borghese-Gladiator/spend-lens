# Backend

Open `/docs` in the running app for this page and an API reference with a try-it panel. The OpenAPI document is at `GET /api/openapi.json`. Both need a sign-in.

The diagram source is `app/src/docs/architecture.ts`. To change the diagram, edit that file, then copy the string into the block below.

```mermaid
flowchart LR
  browser["Browser<br/>React client (src/web)"]
  cron["Vercel Cron<br/>daily"]
  subgraph next["Next.js app (Vercel)"]
    proxy["proxy.ts + auth.ts<br/>session cookie / CRON_SECRET"]
    catchall["app/api/[...path]/route.ts<br/>catch-all route"]
    router["server/api.ts<br/>match, 415 check, zod parse, errors"]
    routes["server/routes/*.ts<br/>accounts, analytics, plaid, rules,<br/>setup, transactions, trips"]
    openapi["server/openapi.ts<br/>GET /api/openapi.json"]
    modules["analytics.ts, csv.ts, rules.ts,<br/>history.ts, suggest.ts"]
    plaidts["plaid.ts + crypto.ts"]
    askts["ask.ts"]
    dbts["db.ts<br/>schema + reportable view"]
  end
  pg[("Postgres (Neon)<br/>or PGlite (local)")]
  plaid["Plaid API"]
  anthropic["Anthropic API"]

  browser -->|"/api/* JSON"| proxy
  cron -->|"GET /api/cron/sync"| proxy
  proxy --> catchall --> router --> routes
  router --> openapi
  routes --> modules --> dbts
  routes --> plaidts --> plaid
  routes --> askts --> anthropic
  plaidts --> dbts
  askts --> dbts
  dbts --> pg
```

## Request lifecycle

1. `src/proxy.ts` runs on every request and calls `authorize()` in `src/auth.ts`. A request with no valid `sl_session` cookie gets 401 on `/api/*` and a redirect to `/login` on a page. `/api/cron/*` accepts only `Authorization: Bearer $CRON_SECRET`.
2. `src/app/api/[...path]/route.ts` sends every method to `handle()` in `src/server/api.ts`.
3. `handle()` finds the route in `ROUTES`. It refuses a body that is not `application/json` with 415, then parses the `body` and `query` zod schemas of the route.
4. The handler in `src/server/routes/*.ts` runs its SQL through `db.ts`. All SQL uses `?` parameters.
5. A thrown `HttpError` becomes its status. A zod error becomes 422. Any other error becomes 500. Every error body is `{"detail": string}`.

`POST /api/import/csv` and `POST /api/plaid/exchange` accept an `Idempotency-Key` header. A retry with the same key returns the saved response.

## Data model

`db.ts` makes the tables on the first request. Reports read the `reportable` view, not `transactions`. The view joins the account and the category, sets `txn_type` (the row type, else the category kind), and leaves out a split parent, so that only its parts count.

| Table | Use |
|---|---|
| `accounts` | Bank, card and manual accounts. A Plaid account links to `plaid_items`. |
| `transactions` | Every row from Plaid, CSV, manual entry, or a split. A split part has `parent_id`. |
| `categories` | Name, group and kind (expense, income, transfer). `exclude_from_totals` hides a category from totals. |
| `rules`, `rule_executions` | Match and set fields. Each run keeps the old values, so that an undo is exact. |
| `transaction_changes` | One row for each changed field: the source, the old value and the new value. |
| `trips`, `trip_transactions` | A trip and its linked rows. A link can hold a part of the amount. |
| `plaid_items`, `sync_runs` | Plaid connections (token encrypted with AES-256-GCM), the sync cursor and each sync result. |
| `saved_queries`, `idempotency_keys`, `app_settings`, `not_duplicates` | Saved analyses, saved responses for retries, small settings, and pairs that are not duplicates. |

## Add a route

1. Pick the file in `src/server/routes/` for the area, or use `setup.ts`.
2. Add a `route({ method, path, tag, summary, body, handler })` entry. Use `:id` for a path number, and read it with `id(params[0])`.
3. Give the body a zod schema. The handler gets the parsed body, and the OpenAPI document shows it with no extra step.
4. Throw `HttpError(status, message)` for an expected error.
5. Run `npm run check-types` and `npm test`. Open `/docs` to see the new route.
