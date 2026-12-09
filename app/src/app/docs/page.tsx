"use client";

import dynamic from "next/dynamic";

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Diagram } from "@/docs/Diagram";

const ApiReference = dynamic(() => import("@/docs/ApiReference"), {
  ssr: false,
  loading: () => <p className="text-sm text-muted-foreground">Loading the API reference…</p>,
});

const H = ({ children }: { children: React.ReactNode }) => <h2 className="mt-8 mb-2 text-base font-bold">{children}</h2>;
const P = ({ children }: { children: React.ReactNode }) => <p className="mb-2 text-sm leading-6 text-muted-foreground">{children}</p>;
const C = ({ children }: { children: React.ReactNode }) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs">{children}</code>;

const TABLES: [string, string][] = [
  ["accounts", "Bank, card and manual accounts. A Plaid account links to plaid_items."],
  ["transactions", "Every row from Plaid, CSV, manual entry, or a split. A split part has parent_id."],
  ["categories", "Name, group and kind (expense, income, transfer). exclude_from_totals hides a category from totals."],
  ["rules", "Match on text, account and amount. Set category, merchant, tags, type or reviewed."],
  ["rule_executions", "The old values of each rule run, so that an undo is exact."],
  ["transaction_changes", "One row for each changed field: the source, the old value and the new value."],
  ["trips, trip_transactions", "A trip and its linked rows. A link can hold a part of the amount."],
  ["plaid_items, sync_runs", "Plaid connections (token encrypted with AES-256-GCM), the sync cursor and each sync result."],
  ["saved_queries, idempotency_keys, app_settings, not_duplicates", "Saved analyses, saved responses for retries, small settings, and CSV and Plaid pairs that are not duplicates."],
];

export default function DocsPage() {
  return (
    <main className="mx-auto max-w-6xl p-6">
      <div className="mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-extrabold tracking-tight">Developer docs</h1>
        <a className="text-sm underline-offset-4 hover:underline" href="/">Back to Spend Lens</a>
      </div>
      <Tabs defaultValue="architecture">
        <TabsList>
          <TabsTrigger value="architecture">Architecture</TabsTrigger>
          <TabsTrigger value="api">API reference</TabsTrigger>
        </TabsList>

        <TabsContent value="architecture" className="max-w-3xl">
          <Diagram />

          <H>Request lifecycle</H>
          <P>
            1. <C>src/proxy.ts</C> runs on every request and calls <C>authorize()</C> in <C>src/auth.ts</C>. A request with no valid session
            cookie gets 401 on <C>/api/*</C> and a redirect to <C>/login</C> on a page.
          </P>
          <P>2. <C>src/app/api/[...path]/route.ts</C> sends every method to <C>handle()</C> in <C>src/server/api.ts</C>.</P>
          <P>
            3. <C>handle()</C> finds the route in <C>ROUTES</C>. It refuses a body that is not <C>application/json</C> with 415, then parses
            the route <C>body</C> and <C>query</C> zod schemas.
          </P>
          <P>4. The handler in <C>src/server/routes/*.ts</C> runs its SQL through <C>db.ts</C>. All SQL uses <C>?</C> parameters.</P>
          <P>
            5. A thrown <C>HttpError</C> becomes its status. A zod error becomes 422. Any other error becomes 500 with
            {" "}<C>{'{"detail": "internal error"}'}</C>. Every error body is <C>{'{"detail": string}'}</C>.
          </P>
          <P>
            <C>POST /api/import/csv</C> and <C>POST /api/plaid/exchange</C> accept an <C>Idempotency-Key</C> header. A retry with the same
            key returns the saved response.
          </P>

          <H>Auth</H>
          <P>
            One shared password, <C>APP_PASSWORD</C>. <C>POST /api/login</C> sets the <C>sl_session</C> cookie (HttpOnly, 7 days),
            signed with <C>SESSION_SECRET</C>. Each IP address gets 5 login attempts per minute. <C>/api/cron/*</C> accepts only
            {" "}<C>Authorization: Bearer CRON_SECRET</C>.
          </P>

          <H>Data model</H>
          <P>
            <C>db.ts</C> makes the tables on the first request. Reports read the <C>reportable</C> view, not <C>transactions</C>. The view
            joins the account and the category, sets <C>txn_type</C> (the row type, else the category kind), and leaves out a split parent so
            that only its parts count.
          </P>
          <table className="mt-2 w-full text-sm">
            <tbody>
              {TABLES.map(([name, what]) => (
                <tr key={name} className="border-b border-border">
                  <td className="py-2 pr-4 align-top font-mono text-xs">{name}</td>
                  <td className="py-2 text-muted-foreground">{what}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <H>Data in</H>
          <P>
            Plaid: <C>plaid.ts</C> pages <C>/transactions/sync</C> from the saved cursor, writes the rows, then runs the rules on the new
            rows. CSV: <C>csv.ts</C> maps the header aliases, skips rows that it imported before, then runs the rules. Ask: <C>ask.ts</C>
            {" "}sends only names (categories, accounts, tags, merchants) to Anthropic and gets back an analytics query.
          </P>

          <H>Add a route</H>
          <P>1. Pick the file in <C>src/server/routes/</C> for the area, or use <C>setup.ts</C>.</P>
          <P>
            2. Add a <C>route({"{ method, path, tag, summary, body, handler }"})</C> entry. Use <C>:id</C> for a path number, and read it with
            {" "}<C>id(params[0])</C>.
          </P>
          <P>3. Give the body a zod schema. The handler gets the parsed body, and the OpenAPI document shows it with no extra step.</P>
          <P>4. Throw <C>HttpError(status, message)</C> for an expected error.</P>
          <P>5. Run <C>npm run check-types</C> and <C>npm test</C>. Open the API reference tab to see the new route.</P>
        </TabsContent>

        <TabsContent value="api">
          <ApiReference />
        </TabsContent>
      </Tabs>
    </main>
  );
}
