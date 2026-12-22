import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { login } from "../../auth";
import { HttpError, syncAll } from "../api";
import { ask } from "../ask";
import { CsvImportSchema, importCsv } from "../csv";
import { one, scalar, type Db } from "../db";
import { tracked } from "../history";
import { tooMany } from "../limit";
import { hasLiveAsk, mockAsk } from "../mock";
import { executionRows, listMerchants, MerchantRenameIn, RULE_NAME, renameMerchants, undoExecution } from "../rules";
import { IncomeSchema, loadIncome, saveIncome } from "../savings";
import { id, route, type Route } from "./shared";

const ASK_PER_HOUR = 30;
const AskRequest = z.object({ question: z.string().min(3).max(500) });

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
const HistoryRetentionIn = z.object({ days: z.number().int().min(1).nullable() });
const DeleteAllIn =z.object({ confirm: z.literal("delete") });

const ChecklistMarkIn = z.object({ key: z.enum(["hidden", "analysis", "offered"]) });
const CHECKLIST = `
  SELECT EXISTS (SELECT 1 FROM transactions) AS connect,
         EXISTS (SELECT 1 FROM reportable) AND NOT EXISTS (SELECT 1 FROM reportable WHERE category_id IS NULL) AS categories,
         (SELECT COUNT(*) FROM transactions WHERE reviewed) >= 10 AS review,
         EXISTS (SELECT 1 FROM app_settings WHERE key = 'checklist_analysis') AS analysis,
         EXISTS (SELECT 1 FROM rules) AS rule,
         EXISTS (SELECT 1 FROM trips) AS trip,
         EXISTS (SELECT 1 FROM app_settings WHERE key = 'checklist_hidden') AS hidden,
         EXISTS (SELECT 1 FROM app_settings WHERE key = 'checklist_offered') AS offered`;
const checklistOf = ({ hidden, offered, ...done }: Record<string, boolean>) => ({ hidden, offered, done });
const META = `
  SELECT
    (SELECT COALESCE(json_agg(c ORDER BY c.group_name NULLS LAST, c.name), '[]') FROM categories c) AS categories,
    (SELECT COALESCE(json_agg(x ORDER BY x.name), '[]') FROM (
       SELECT a.*, (SELECT COUNT(*) FROM reportable t WHERE t.account_id = a.id) AS txn_count FROM accounts a) x) AS accounts,
    (SELECT COALESCE(json_agg(x.t ORDER BY x.t), '[]') FROM (SELECT DISTINCT unnest(tags) AS t FROM transactions) x) AS tags,
    (SELECT COALESCE(json_agg(x.g ORDER BY x.g), '[]') FROM (SELECT DISTINCT category_group AS g FROM reportable) x) AS groups,
    (SELECT json_build_object('start', MIN(date), 'end', MAX(date)) FROM transactions) AS date_bounds,
    (SELECT COALESCE(json_agg(x ORDER BY x.id), '[]') FROM (SELECT id, institution, status FROM plaid_items) x) AS plaid_items,
    (SELECT row_to_json(x) FROM (${CHECKLIST}) x) AS checklist`;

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
    method: "POST", path: "login", tag: "auth", summary: "Sign in with the shared password and get a session cookie for 7 days",
    handler: async ({ db }, { body, req }) => login(db, req, body),
  }),
  route({
    method: "GET", path: "health", tag: "setup", summary: "Report the row count and the last sync time",
    handler: async ({ db }) => ({
      status: "ok",
      transactions: await scalar(db, "SELECT COUNT(*) FROM transactions"),
      last_sync: (await scalar(db, "SELECT MAX(finished_at) FROM sync_runs WHERE status != 'error'")) ?? null,
    }),
  }),
  route({
    method: "GET", path: "meta", tag: "setup", summary: "Get the categories, accounts, tags and settings that each page needs",
    handler: async ({ db, settings }) => {
      const { checklist, ...data } = (await one<{ checklist: Record<string, boolean> }>(db, META))!;
      return {
        plaid_configured: Boolean(settings.plaidClientId),
        plaid_live: settings.plaidClientId !== "mock",
        plaid_env: settings.plaidEnv,
        ask_configured: Boolean(settings.anthropicApiKey),
        ask_live: hasLiveAsk(settings),
        ...data,
        checklist: checklistOf(checklist),
      };
    },
  }),
  route({
    method: "GET", path: "duplicates", tag: "setup", summary: "List the Plaid and CSV rows that look like duplicates",
    handler: async ({ db }) => db.query(DUPLICATES),
  }),
  route({
    method: "POST", path: "duplicates/resolve", tag: "setup",
    summary: "Keep one row of a duplicate pair, or mark the pair as not a duplicate",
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
    method: "POST", path: "categories", tag: "setup", summary: "Make a category",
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
    method: "PUT", path: "categories/:id", tag: "setup", summary: "Replace a category",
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
    method: "GET", path: "merchants", tag: "setup", summary: "List the merchants with their counts and dates",
    handler: async ({ db }) => listMerchants(db),
  }),
  route({
    method: "POST", path: "merchants/rename", tag: "setup", summary: "Rename or merge merchants, with one rule for each name",
    body: MerchantRenameIn,
    handler: async ({ db }, { body: b }) => renameMerchants(db, b.from, b.to),
  }),
  route({
    method: "GET", path: "tags", tag: "setup", summary: "List the tags with their counts",
    handler: async ({ db }) =>
      (await db.query<{ name: string; n: string }>(
        "SELECT t AS name, COUNT(*) AS n FROM transactions, unnest(tags) AS t GROUP BY t ORDER BY n DESC, t",
      )).map((r) => ({ name: r.name, count: Number(r.n) })),
  }),
  route({
    method: "POST", path: "tags/rename", tag: "setup", summary: "Rename a tag on every transaction",
    body: TagRenameIn,
    handler: async ({ db }, { body: b }) => ({
      changed: await retag(db, b.from, "array_replace(tags, ?, ?)", [b.from, b.to]),
    }),
  }),
  route({
    method: "POST", path: "tags/delete", tag: "setup", summary: "Remove a tag from every transaction",
    body: TagDeleteIn,
    handler: async ({ db }, { body: b }) => ({ changed: await retag(db, b.name, "array_remove(tags, ?)", [b.name]) }),
  }),
  route({
    method: "GET", path: "checklist", tag: "setup", summary: "Get the first-run checklist",
    handler: async ({ db }) => checklistOf((await one<Record<string, boolean>>(db, CHECKLIST))!),
  }),
  route({
    method: "POST", path: "checklist/mark", tag: "setup", summary: "Mark a first-run checklist flag as done",
    body: ChecklistMarkIn,
    handler: async ({ db }, { body: { key } }) => {
      await db.query(
        `INSERT INTO app_settings (key, value) VALUES (?, 'true')
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [`checklist_${key}`],
      );
      return { ok: true };
    },
  }),
  route({
    method: "GET", path: "income", tag: "setup", summary: "Get the yearly income settings",
    handler: async ({ db }) => loadIncome(db),
  }),
  route({
    method: "PUT", path: "income", tag: "setup", summary: "Replace the yearly income settings. An invalid body returns 400.",
    handler: async ({ db }, { body }) => {
      const parsed = IncomeSchema.safeParse(body);
      if (!parsed.success) throw new HttpError(400, z.prettifyError(parsed.error));
      await saveIncome(db, parsed.data);
      return parsed.data;
    },
  }),
  route({
    method: "GET", path: "sync-runs", tag: "setup", summary: "List the 50 newest sync runs",
    handler: async ({ db }) => db.query("SELECT * FROM sync_runs ORDER BY started_at DESC LIMIT 50"),
  }),
  route({
    method: "POST", path: "data/delete-all", tag: "setup", summary: "Delete all data",
    body: DeleteAllIn,
    handler: async ({ db }) => {
      await db.query(
        "TRUNCATE transaction_changes, trip_transactions, trips, not_duplicates,rule_executions, rules, transactions, accounts, categories, plaid_items, sync_runs, idempotency_keys, app_settings RESTART IDENTITY",
      );
      return { ok: true };
    },
  }),
  route({
    method: "GET", path: "cron/sync", tag: "setup", summary: "Sync every connection, for Vercel Cron",
    handler: async (ctx) => syncAll(ctx),
  }),
  route({
    method: "POST", path: "import/csv", tag: "setup", summary: "Import transactions from a CSV file",
    body: CsvImportSchema,
    handler: async ({ db }, { body }) => importCsv(db, body),
  }),
  route({
    method: "POST", path: "rule-executions/:id/undo", tag: "rules", summary: "Undo one rule run or bulk edit",
    handler: async ({ db }, { params }) => {
      const out = await undoExecution(db, id(params[0]));
      if (!out) throw new HttpError(404, "execution not found");
      return out;
    },
  }),
  route({
    method: "GET", path: "rule-executions/:id", tag: "rules", summary: "List each row of one rule run or bulk edit, with the old and the new values",
    handler: async ({ db }, { params }) => {
      const eid = id(params[0]);
      const exec = await one(
        db,
        `SELECT e.id, e.rule_id, CASE WHEN e.rule_id IS NULL THEN 'Bulk edit' ELSE ${RULE_NAME} END AS rule, e.created_at, e.undone_at
         FROM rule_executions e LEFT JOIN rules r ON r.id = e.rule_id WHERE e.id = ?`,
        [eid],
      );
      if (!exec) throw new HttpError(404, "execution not found");
      return { ...exec, rows: await executionRows(db, eid) };
    },
  }),
  route({
    method: "PUT", path: "settings/history-retention", tag: "setup", summary: "Keep the change history this many days. null keeps it forever",
    body: HistoryRetentionIn,
    handler: async ({ db }, { body: { days } }) => {
      if (days == null) await db.query("DELETE FROM app_settings WHERE key = 'history_retention_days'");
      else
        await db.query(
          `INSERT INTO app_settings (key, value) VALUES ('history_retention_days', to_jsonb(?::int))
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
          [days],
        );
      return { days };
    },
  }),
  route({
    method: "POST", path: "ask", tag: "ask", summary: "Answer a question about the data",
    body: AskRequest,
    handler: async ({ db, settings }, { body: { question } }) => {
      if (!settings.anthropicApiKey) throw new HttpError(503, "set ANTHROPIC_API_KEY to use Ask");
      if (hasLiveAsk(settings) && (await tooMany(db, "ask", ASK_PER_HOUR, 3_600_000)))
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
