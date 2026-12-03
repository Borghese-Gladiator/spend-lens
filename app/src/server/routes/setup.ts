import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { HttpError, syncAll } from "../api";
import { AnalyticsQuerySchema } from "../analytics";
import { ask } from "../ask";
import { CsvImportSchema, importCsv } from "../csv";
import { one, scalar, type Db } from "../db";
import { tracked } from "../history";
import { tooMany } from "../limit";
import { hasLiveAsk, mockAsk } from "../mock";
import { listMerchants, MerchantRenameIn, renameMerchants, undoExecution } from "../rules";
import { id, route, type Route } from "./shared";

const ASK_PER_HOUR = 30;
const AskRequest = z.object({ question: z.string().min(3).max(500) });

const SavedQueryIn = z.object({ name: z.string().min(1).max(120), query: AnalyticsQuerySchema });
const ResolveIn = z.object({ keep: z.number().int(), remove: z.number().int(), not_duplicate: z.boolean().default(false) });
const DUPLICATES = `
  SELECT p.id AS plaid_id, c.id AS csv_id, a.name AS account, p.amount,
         p.date AS plaid_date, c.date AS csv_date,
         COALESCE(p.merchant, p.payee_raw) AS plaid_payee, COALESCE(c.merchant, c.payee_raw) AS csv_payee
  FROM transactions p
  JOIN transactions c ON c.account_id = p.account_id AND c.amount = p.amount AND abs(c.date - p.date) <= 3
  JOIN accounts a ON a.id = p.account_id
  WHERE p.source = 'plaid' AND c.source = 'csv'
    AND NOT EXISTS (SELECT 1 FROM not_duplicates n WHERE n.plaid_id = p.id AND n.csv_id = c.id)
  ORDER BY p.date DESC, p.id, c.id`;
const CategoryIn = z.object({
  name: z.string().min(1),
  group_name: z.string().nullish(),
  kind: z.enum(["expense", "income", "transfer"]).default("expense"),
  exclude_from_totals: z.boolean().default(false),
  archived: z.boolean().default(false),
});
const DeleteAllIn = z.object({ confirm: z.literal("delete") });

const CHECKLIST = [
  ["connect", "Connect a bank, or import a CSV file", "/accounts"],
  ["categories", "Check the categories", "/categories"],
  ["review", "Review the first 10 transactions", "/transactions"],
  ["rule", "Make one rule", "/rules"],
  ["trip", "Make one trip", "/trips"],
] as const;

const TagName = z.string().trim().min(1).max(100);
const TagRenameIn = z.object({ from: TagName, to: TagName });
const TagDeleteIn = z.object({ name: TagName });

async function retag(db: Db, tag: string, expr: string, params: unknown[]): Promise<number> {
  const ids = (await db.query<{ id: number }>("SELECT id FROM transactions WHERE ? = ANY(tags)", [tag])).map((r) => Number(r.id));
  await tracked(db, ids, "manual", null, () =>
    db.query(
      `UPDATE transactions SET tags = ARRAY(SELECT DISTINCT x FROM unnest(${expr}) AS x ORDER BY x), updated_at = now()
       WHERE id = ANY(?::bigint[])`,
      [...params, ids],
    ),
  );
  return ids.length;
}

export const setupRoutes: Route[] = [
  route({
    method: "GET",
    path: "health",
    summary: "Report the row count and the last sync time",
    tag: "setup",
    handler: async ({ db }) => ({
      status: "ok",
      transactions: await scalar(db, "SELECT COUNT(*) FROM transactions"),
      last_sync: (await scalar(db, "SELECT MAX(finished_at) FROM sync_runs WHERE status != 'error'")) ?? null,
    }),
  }),
  route({
    method: "GET",
    path: "meta",
    summary: "Get the categories, accounts, tags and settings that each page needs",
    tag: "setup",
    handler: async ({ db, settings }) => {
      const [categories, accounts, tags, groups, bounds] = await Promise.all([
        db.query("SELECT * FROM categories ORDER BY group_name NULLS LAST, name"),
        db.query(
          `SELECT a.*, (SELECT COUNT(*) FROM reportable t WHERE t.account_id = a.id) AS txn_count
           FROM accounts a ORDER BY a.name`,
        ),
        db.query<{ t: string }>("SELECT DISTINCT unnest(tags) AS t FROM transactions ORDER BY t"),
        db.query<{ g: string }>("SELECT DISTINCT category_group AS g FROM reportable ORDER BY g"),
        one(db, "SELECT MIN(date) AS start, MAX(date) AS end FROM transactions"),
      ]);
      return {
        plaid_configured: Boolean(settings.plaidClientId),
        plaid_live: settings.plaidClientId !== "mock",
        plaid_env: settings.plaidEnv,
        ask_configured: Boolean(settings.anthropicApiKey),
        ask_live: hasLiveAsk(settings),
        categories,
        accounts,
        tags: tags.map((r) => r.t),
        groups: groups.map((r) => r.g),
        date_bounds: bounds,
      };
    },
  }),
  route({
    method: "GET",
    path: "saved-queries",
    summary: "List the saved analytics queries",
    tag: "setup",
    handler: async ({ db }) => db.query("SELECT * FROM saved_queries ORDER BY updated_at DESC"),
  }),
  route({
    method: "POST",
    path: "saved-queries",
    summary: "Save an analytics query",
    tag: "setup",
    body: SavedQueryIn,
    handler: async ({ db }, { body: b }) => ({
      id: await scalar(db, "INSERT INTO saved_queries (name, query) VALUES (?, ?) RETURNING id", [
        b.name,
        JSON.stringify(b.query),
      ]),
    }),
  }),
  route({
    method: "PUT",
    path: "saved-queries/:id",
    summary: "Replace a saved analytics query",
    tag: "setup",
    body: SavedQueryIn,
    handler: async ({ db }, { params, body: b }) => {
      await db.query("UPDATE saved_queries SET name = ?, query = ?, updated_at = now() WHERE id = ?", [
        b.name,
        JSON.stringify(b.query),
        id(params[0]),
      ]);
      return { id: id(params[0]) };
    },
  }),
  route({
    method: "DELETE",
    path: "saved-queries/:id",
    summary: "Delete a saved analytics query",
    tag: "setup",
    handler: async ({ db }, { params }) => {
      await db.query("DELETE FROM saved_queries WHERE id = ?", [id(params[0])]);
      return { ok: true };
    },
  }),
  route({
    method: "GET",
    path: "duplicates",
    summary: "List the Plaid and CSV rows that look like duplicates",
    tag: "setup",
    handler: async ({ db }) => db.query(DUPLICATES),
  }),
  route({
    method: "POST",
    path: "duplicates/resolve",
    summary: "Keep one row of a duplicate pair, or mark the pair as not a duplicate",
    tag: "setup",
    body: ResolveIn,
    handler: async ({ db }, { body: b }) => {
      const pair = await one<{ plaid: number; csv: number }>(
        db,
        `SELECT p.id AS plaid, c.id AS csv FROM transactions p, transactions c
         WHERE p.source = 'plaid' AND c.source = 'csv' AND p.id = ANY(?::bigint[]) AND c.id = ANY(?::bigint[])`,
        [[b.keep, b.remove], [b.keep, b.remove]],
      );
      if (!pair || b.keep === b.remove) throw new HttpError(404, "pair not found");
      if (b.not_duplicate)
        await db.query("INSERT INTO not_duplicates (plaid_id, csv_id) VALUES (?, ?) ON CONFLICT DO NOTHING", [pair.plaid, pair.csv]);
      else await db.query("DELETE FROM transactions WHERE id = ? OR parent_id = ?", [b.remove, b.remove]);
      return { ok: true };
    },
  }),
  route({
    method: "POST",
    path: "categories",
    summary: "Make a category",
    tag: "setup",
    body: CategoryIn,
    handler: async ({ db }, { body: b }) => {
      const created = await scalar(
        db,
        `INSERT INTO categories (name, group_name, kind, exclude_from_totals, archived)
         VALUES (?, ?, ?, ?, ?) ON CONFLICT (name) DO NOTHING RETURNING id`,
        [b.name, b.group_name ?? null, b.kind, b.exclude_from_totals, b.archived],
      );
      if (created === undefined) throw new HttpError(409, "a category with that name exists");
      return { id: created };
    },
  }),
  route({
    method: "PUT",
    path: "categories/:id",
    summary: "Replace a category",
    tag: "setup",
    body: CategoryIn,
    handler: async ({ db }, { params, body: b }) => {
      await db.query(
        "UPDATE categories SET name = ?, group_name = ?, kind = ?, exclude_from_totals = ?, archived = ? WHERE id = ?",
        [b.name, b.group_name ?? null, b.kind, b.exclude_from_totals, b.archived, id(params[0])],
      );
      return { ok: true };
    },
  }),
  route({
    method: "GET",
    path: "merchants",
    summary: "List the merchants with their counts and dates",
    tag: "setup",
    handler: async ({ db }) => listMerchants(db),
  }),
  route({
    method: "POST",
    path: "merchants/rename",
    summary: "Rename or merge merchants, with one rule for each name",
    tag: "setup",
    body: MerchantRenameIn,
    handler: async ({ db }, { body: b }) => renameMerchants(db, b.from, b.to),
  }),
  route({
    method: "GET",
    path: "tags",
    summary: "List the tags with their counts",
    tag: "setup",
    handler: async ({ db }) =>
      (await db.query<{ name: string; n: string }>(
        "SELECT t AS name, COUNT(*) AS n FROM transactions, unnest(tags) AS t GROUP BY t ORDER BY n DESC, t",
      )).map((r) => ({ name: r.name, count: Number(r.n) })),
  }),
  route({
    method: "POST",
    path: "tags/rename",
    summary: "Rename a tag on every transaction",
    tag: "setup",
    body: TagRenameIn,
    handler: async ({ db }, { body: b }) => ({
      changed: await retag(db, b.from, "array_replace(tags, ?, ?)", [b.from, b.to]),
    }),
  }),
  route({
    method: "POST",
    path: "tags/delete",
    summary: "Remove a tag from every transaction",
    tag: "setup",
    body: TagDeleteIn,
    handler: async ({ db }, { body: b }) => ({ changed: await retag(db, b.name, "array_remove(tags, ?)", [b.name]) }),
  }),
  route({
    method: "GET",
    path: "checklist",
    summary: "Get the first-run checklist",
    tag: "setup",
    handler: async ({ db }) => {
      const r = (await one<Record<string, boolean>>(
        db,
        `SELECT EXISTS (SELECT 1 FROM transactions) AS connect,
                EXISTS (SELECT 1 FROM reportable) AND NOT EXISTS (SELECT 1 FROM reportable WHERE category_id IS NULL) AS categories,
                (SELECT COUNT(*) FROM transactions WHERE reviewed) >= 10 AS review,
                EXISTS (SELECT 1 FROM rules) AS rule,
                EXISTS (SELECT 1 FROM trips) AS trip,
                COALESCE((SELECT value = 'true'::jsonb FROM app_settings WHERE key = 'checklist_hidden'), FALSE) AS hidden`,
      ))!;
      return {
        hidden: r.hidden,
        steps: CHECKLIST.map(([key, label, href]) => ({ key, label, href, done: r[key] })),
      };
    },
  }),
  route({
    method: "POST",
    path: "checklist/hide",
    summary: "Hide the first-run checklist",
    tag: "setup",
    handler: async ({ db }) => {
      await db.query(
        `INSERT INTO app_settings (key, value) VALUES ('checklist_hidden', 'true')
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
      );
      return { hidden: true };
    },
  }),
  route({
    method: "GET",
    path: "sync-runs",
    summary: "List the 50 newest sync runs",
    tag: "setup",
    handler: async ({ db }) => db.query("SELECT * FROM sync_runs ORDER BY started_at DESC LIMIT 50"),
  }),
  route({
    method: "POST",
    path: "data/delete-all",
    summary: "Delete all data",
    tag: "setup",
    body: DeleteAllIn,
    handler: async ({ db }) => {
      await db.query(
        "TRUNCATE transaction_changes, trip_transactions, trips, not_duplicates,rule_executions, rules, transactions, accounts, categories, plaid_items, sync_runs, saved_queries, idempotency_keys, app_settings RESTART IDENTITY",
      );
      return { ok: true };
    },
  }),
  route({
    method: "GET",
    path: "cron/sync",
    summary: "Sync every connection, for Vercel Cron",
    tag: "setup",
    handler: async (ctx) => syncAll(ctx),
  }),
  route({
    method: "POST",
    path: "import/csv",
    summary: "Import transactions from a CSV file",
    tag: "setup",
    body: CsvImportSchema,
    handler: async ({ db }, { body }) => importCsv(db, body),
  }),
  route({
    method: "POST",
    path: "rule-executions/:id/undo",
    summary: "Undo one rule run",
    tag: "rules",
    handler: async ({ db }, { params }) => {
      const out = await undoExecution(db, id(params[0]));
      if (!out) throw new HttpError(404, "execution not found");
      return out;
    },
  }),
  route({
    method: "POST",
    path: "ask",
    summary: "Answer a question about the data",
    tag: "ask",
    body: AskRequest,
    handler: async ({ db, settings }, { body: { question } }) => {
      if (!settings.anthropicApiKey) throw new HttpError(503, "set ANTHROPIC_API_KEY to use Ask");
      if (hasLiveAsk(settings) && tooMany("ask", ASK_PER_HOUR, 3_600_000))
        throw new HttpError(429, `Ask is limited to ${ASK_PER_HOUR} questions an hour. Try again later.`);
      try {
        return hasLiveAsk(settings) ? await ask(db, settings, question) : await mockAsk(db, question);
      } catch (e) {
        if (e instanceof Anthropic.APIError || e instanceof Error)
          throw new HttpError(502, `Ask failed: ${e.constructor.name}`);
        throw e;
      }
    },
  }),
];
