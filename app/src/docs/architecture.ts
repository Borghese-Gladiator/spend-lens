export const ARCHITECTURE = `flowchart LR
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
`;
