import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import {
  AnalyticsQuerySchema,
  BadRequest,
  drilldown,
  DrilldownSchema,
  FiltersSchema,
  runQuery,
  whereClause,
} from "./analytics";
import { hasLiveAsk, hasLivePlaid, mockAsk, mockFetch, mockSettings, routedFetch, seedIfEmpty } from "./mock";
import { loadSettings, type Settings } from "./config";
import { ask } from "./ask";
import { login } from "../auth";
import { tooMany } from "./limit";
import { CsvImportSchema, importCsv } from "./csv";
import { one, openDb, scalar, type Db, type Row } from "./db";
import { tracked } from "./history";
import * as plaid from "./plaid";
import { suggestForTrip } from "./suggest";
import { applyAllRules, applyRule, createRule, listMerchants, MerchantRenameIn, previewRule, renameMerchants, RuleIn, seedDefaultRules, undoExecution, updateRule } from "./rules";

export interface Ctx {
  db: Db;
  settings: Settings;
  plaid: plaid.PlaidClient;
}

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

type Handler = (ctx: Ctx, args: { params: string[]; body: unknown; req: Request }) => Promise<unknown>;

const TxnSearch = z.object({
  filters: FiltersSchema.prefault({ include_pending: true, include_excluded_categories: true }),
  uncategorized: z.boolean().default(false),
  unreviewed: z.boolean().default(false),
  pending: z.boolean().default(false),
  sort: z.enum(["date", "amount", "merchant", "category", "account"]).default("date"),
  desc: z.boolean().default(true),
  cursor: z.string().nullish(),
  limit: z.number().int().min(1).max(1000).default(100),
});

const encodeCursor = (row: Record<string, unknown>, sort: string) =>
  Buffer.from(JSON.stringify([row[sort], row.id])).toString("base64url");

function decodeCursor(cursor: string): [unknown, number] {
  try {
    const v = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (Array.isArray(v) && v.length === 2 && Number.isInteger(v[1])) return [v[0], v[1]];
  } catch {}
  throw new BadRequest("invalid cursor");
}
const TxnType = z.enum(["income", "expense", "transfer", "adjustment"]);
const TxnIn = z.object({
  account_id: z.number().int(),
  date: z.iso.date(),
  amount: z.number(),
  payee: z.string().min(1),
  category_id: z.number().int().nullish(),
  tags: z.array(z.string()).default([]),
  notes: z.string().nullish(),
  type: TxnType.nullish(),
});
const TxnPatch = z.object({
  merchant: z.string().nullish(),
  category_id: z.number().int().nullish(),
  tags: z.array(z.string()).nullish(),
  notes: z.string().nullish(),
  type: TxnType.nullish(),
  reviewed: z.boolean().nullish(),
  clear_category: z.boolean().default(false),
  clear_type: z.boolean().default(false),
});
const SplitIn = z.object({
  parts: z
    .array(
      z.object({
        amount: z.number().refine((n) => n !== 0, "a part cannot be zero"),
        category_id: z.number().int().nullish(),
        merchant: z.string().trim().min(1).nullish(),
        notes: z.string().nullish(),
        tags: z.array(z.string()).default([]),
      }),
    )
    .min(2)
    .max(50),
});
const BulkIds = z.object({ ids: z.array(z.number().int()).min(1).max(5000) });
const BulkPatch = BulkIds.extend({ patch: TxnPatch });
const SavedQueryIn = z.object({ name: z.string().min(1).max(120), query: AnalyticsQuerySchema });
const AccountIn = z.object({
  name: z.string().min(1),
  type: z.string().default("checking"),
  institution: z.string().nullish(),
  currency: z.string().default("USD"),
  balance: z.number().nullish(),
});
const AccountPatch = z.object({
  name: z.string().nullish(),
  archived: z.boolean().nullish(),
  history_cutover: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
});
const ItemPatch = z.object({ institution: z.string().trim().min(1).max(120) });
const MergeIn = z.object({ into_id: z.number().int() });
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
const TripIn = z.object({
  name: z.string().min(1),
  start_date: z.iso.date().nullish(),
  end_date: z.iso.date().nullish(),
});
const TripPatch = TripIn.partial();
const TripLinkIn = z.object({ transaction_id: z.number().int(), amount: z.number().positive().nullish() });
const ASK_PER_HOUR = 30;
const AskRequest =z.object({ question: z.string().min(3).max(500) });
const PublicTokenIn = z.object({ public_token: z.string(), institution: z.string().nullish() });
const DeleteAllIn = z.object({ confirm: z.literal("delete") });

const ChecklistMarkIn = z.object({ key: z.enum(["hidden", "analysis", "offered"]) });

const TagName =z.string().trim().min(1).max(100);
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

const id = (s: string) => {
  const n = Number(s);
  if (!Number.isInteger(n)) throw new HttpError(404, "not found");
  return n;
};

function txnWhere(body: z.infer<typeof TxnSearch>): [string, unknown[]] {
  let [where, params] = whereClause(body.filters, null);
  if (body.uncategorized) where += " AND category_id IS NULL";
  if (body.unreviewed) where += " AND NOT reviewed";
  if (body.pending) where += " AND is_pending";
  return [where, params];
}

async function patchTxns(db: Db, ids: number[], body: z.infer<typeof TxnPatch>) {
  const fields = Object.entries(body).filter(
    ([k, v]) => v !== null && v !== undefined && k !== "clear_category" && k !== "clear_type",
  );
  const sets = fields.map(([k]) => `${k} = ?`);
  const params: unknown[] = fields.map(([, v]) => v);
  if (body.clear_category) sets.push("category_id = NULL");
  if (body.clear_type) sets.push("type = NULL");
  if (!sets.length) return;
  sets.push("user_edited = TRUE", "updated_at = now()");
  await tracked(db, ids, "manual", null, () =>
    db.query(`UPDATE transactions SET ${sets.join(", ")} WHERE id = ANY(?::bigint[])`, [...params, ids]),
  );
}

function plaidFailure(e: unknown): never {
  if (e instanceof plaid.PlaidError) throw new HttpError(e.code === plaid.SYNC_RUNNING ? 409 : 502, e.message);
  if (e instanceof Error && e.message.startsWith("APP_SECRET_KEY")) throw new HttpError(502, e.message);
  throw e;
}

function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function syncAll(ctx: Ctx) {
  const items = await ctx.db.query<{ id: number }>("SELECT id FROM plaid_items WHERE status != 'reconnect' ORDER BY id");
  const results: Row[] = [];
  for (const item of items) {
    try {
      results.push({ item: item.id, ...(await plaid.syncItem(ctx.db, ctx.plaid, item.id)) });
    } catch (e) {
      results.push({ item: item.id, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { items: results };
}

const ROUTES: [string, string, Handler][] = [
  [
    "GET",
    "health",
    async ({ db }) => ({
      status: "ok",
      transactions: await scalar(db, "SELECT COUNT(*) FROM transactions"),
      last_sync: (await scalar(db, "SELECT MAX(finished_at) FROM sync_runs WHERE status != 'error'")) ?? null,
    }),
  ],
  [
    "GET",
    "meta",
    async ({ db, settings }) => {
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
  ],
  ["POST", "login", async ({ db }, { body, req }) => login(db, req, body)],
  ["POST", "analytics/query", async ({ db }, { body }) => runQuery(db, AnalyticsQuerySchema.parse(body ?? {}))],
  ["POST", "analytics/drilldown", async ({ db }, { body }) => drilldown(db, DrilldownSchema.parse(body))],
  [
    "POST",
    "ask",
    async ({ db, settings }, { body }) => {
      const { question } = AskRequest.parse(body);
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
  ],
  ["GET", "saved-queries", async ({ db }) => db.query("SELECT * FROM saved_queries ORDER BY updated_at DESC")],
  [
    "POST",
    "saved-queries",
    async ({ db }, { body }) => {
      const b = SavedQueryIn.parse(body);
      return {
        id: await scalar(db, "INSERT INTO saved_queries (name, query) VALUES (?, ?) RETURNING id", [
          b.name,
          JSON.stringify(b.query),
        ]),
      };
    },
  ],
  [
    "PUT",
    "saved-queries/:id",
    async ({ db }, { params, body }) => {
      const b = SavedQueryIn.parse(body);
      await db.query("UPDATE saved_queries SET name = ?, query = ?, updated_at = now() WHERE id = ?", [
        b.name,
        JSON.stringify(b.query),
        id(params[0]),
      ]);
      return { id: id(params[0]) };
    },
  ],
  [
    "DELETE",
    "saved-queries/:id",
    async ({ db }, { params }) => {
      await db.query("DELETE FROM saved_queries WHERE id = ?", [id(params[0])]);
      return { ok: true };
    },
  ],
  [
    "POST",
    "transactions/search",
    async ({ db }, { body }) => {
      const b = TxnSearch.parse(body ?? {});
      const [where, params] = txnWhere(b);
      const dir = b.desc ? "DESC" : "ASC";
      let page = where;
      const pageParams = [...params];
      if (b.cursor) {
        page = `(${where}) AND (${b.sort}, id) ${b.desc ? "<" : ">"} (?, ?)`;
        pageParams.push(...decodeCursor(b.cursor));
      }
      const [baseWhere, baseParams] = whereClause(b.filters, null);
      const [rows, total, counts] = await Promise.all([
        db.query<Record<string, unknown>>(
          `SELECT * FROM reportable WHERE ${page} ORDER BY ${b.sort} ${dir}, id ${dir} LIMIT ${b.limit + 1}`,
          pageParams,
        ),
        one<{ n: number; s: number | null }>(db, `SELECT COUNT(*) AS n, SUM(amount) AS s FROM reportable WHERE ${where}`, params),
        one<{ uncategorized: number; unreviewed: number; pending: number }>(
          db,
          `SELECT COUNT(*) FILTER (WHERE category_id IS NULL) AS uncategorized,
                  COUNT(*) FILTER (WHERE NOT reviewed) AS unreviewed,
                  COUNT(*) FILTER (WHERE is_pending) AS pending
           FROM reportable WHERE ${baseWhere}`,
          baseParams,
        ),
      ]);
      const items = rows.slice(0, b.limit);
      const next_cursor = rows.length > b.limit ? encodeCursor(items[items.length - 1], b.sort) : null;
      return {
        items,
        next_cursor,
        total: total!.n,
        sum: total!.s ?? 0,
        counts: { uncategorized: Number(counts!.uncategorized), unreviewed: Number(counts!.unreviewed), pending: Number(counts!.pending) },
      };
    },
  ],
  [
    "POST",
    "transactions/export",
    async ({ db }, { body }) => {
      const [where, params] = txnWhere(TxnSearch.parse(body ?? {}));
      const data = await db.query(
        `SELECT id, date, account, merchant, payee_raw, category, category_group, txn_type AS type,
                amount, currency, array_to_string(tags, ',') AS tags, notes, is_pending, source
         FROM reportable WHERE ${where} ORDER BY date DESC`,
        params,
      );
      const lines = data.length
        ? [Object.keys(data[0]).join(","), ...data.map((r) => Object.values(r).map(csvCell).join(","))]
        : [];
      return new Response(lines.map((l) => `${l}\r\n`).join(""), {
        headers: {
          "Content-Type": "text/csv",
          "Content-Disposition": "attachment; filename=transactions.csv",
        },
      });
    },
  ],
  [
    "POST",
    "transactions/bulk",
    async ({ db }, { body }) => {
      const b = BulkPatch.parse(body);
      await patchTxns(db, b.ids, b.patch);
      return { updated: b.ids.length };
    },
  ],
  [
    "POST",
    "transactions/bulk-delete",
    async ({ db }, { body }) => {
      const { ids } = BulkIds.parse(body);
      const bad = await one<{ plaid: number; part: number }>(
        db,
        `SELECT COUNT(*) FILTER (WHERE source = 'plaid') AS plaid, COUNT(*) FILTER (WHERE parent_id IS NOT NULL) AS part
         FROM transactions WHERE id = ANY(?::bigint[])`,
        [ids],
      );
      if (Number(bad!.plaid)) throw new HttpError(409, "bank transactions come back on sync; set type to adjustment instead");
      if (Number(bad!.part)) throw new HttpError(409, "a selected row is one part of a split. Remove the split instead");
      const rows = await db.query("DELETE FROM transactions WHERE id = ANY(?::bigint[]) OR parent_id = ANY(?::bigint[]) RETURNING id", [ids, ids]);
      return { deleted: rows.length };
    },
  ],
  [
    "GET",
    "transactions/:id",
    async ({ db }, { params }) => {
      const tid = id(params[0]);
      const found = await one(
        db,
        `SELECT t.*, a.name AS account, c.name AS category FROM transactions t
         LEFT JOIN accounts a ON a.id = t.account_id LEFT JOIN categories c ON c.id = t.category_id
         WHERE t.id = ?`,
        [tid],
      );
      if (!found) throw new HttpError(404, "transaction not found");
      return { ...found, children: await db.query("SELECT * FROM transactions WHERE parent_id = ?", [tid]) };
    },
  ],
  [
    "GET",
    "transactions/:id/history",
    async ({ db }, { params }) =>
      db.query(
        `SELECT h.id, h.source, h.rule_id, h.field, h.old_value, h.new_value, h.created_at
         FROM transaction_changes h WHERE h.transaction_id = ? ORDER BY h.id DESC`,
        [id(params[0])],
      ),
  ],
  [
    "POST",
    "transactions",
    async ({ db }, { body }) => {
      const b = TxnIn.parse(body);
      return {
        id: await scalar(
          db,
          `INSERT INTO transactions (source, account_id, date, amount, currency, payee_raw, merchant,
             category_id, tags, notes, type, reviewed, user_edited, raw)
           VALUES ('manual', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE, TRUE, ?) RETURNING id`,
          [
            b.account_id,
            b.date,
            b.amount,
            "USD",
            b.payee,
            b.payee,
            b.category_id ?? null,
            b.tags,
            b.notes ?? null,
            b.type ?? null,
            JSON.stringify(b),
          ],
        ),
      };
    },
  ],
  [
    "PATCH",
    "transactions/:id",
    async ({ db }, { params, body }) => {
      await patchTxns(db, [id(params[0])], TxnPatch.parse(body));
      return { ok: true };
    },
  ],
  [
    "DELETE",
    "transactions/:id",
    async ({ db }, { params }) => {
      const tid = id(params[0]);
      if ((await scalar(db, "SELECT source FROM transactions WHERE id = ?", [tid])) === "plaid")
        throw new HttpError(409, "bank transactions come back on sync; set type to adjustment instead");
      if ((await scalar(db, "SELECT parent_id FROM transactions WHERE id = ?", [tid])) != null)
        throw new HttpError(409, "this is one part of a split. Remove the split instead");
      await db.query("DELETE FROM transactions WHERE id = ? OR parent_id = ?", [tid, tid]);
      return { ok: true };
    },
  ],
  [
    "PUT",
    "transactions/:id/split",
    async ({ db }, { params, body }) => {
      const tid = id(params[0]);
      const { parts } = SplitIn.parse(body);
      return db.tx(async (t) => {
        const p = await one<Row>(t, "SELECT * FROM transactions WHERE id = ? FOR UPDATE", [tid]);
        if (!p) throw new HttpError(404, "transaction not found");
        if (p.parent_id != null) throw new HttpError(409, "this transaction is already one part of a split");
        if (await one(t, "SELECT 1 FROM trip_transactions WHERE transaction_id = ?", [tid]))
          throw new HttpError(409, "this transaction is linked to a trip. Remove the link, split it, then link the parts");
        const cents = (n: number) => Math.round(n * 100);
        const sum = parts.reduce((s, x) => s + cents(x.amount), 0);
        if (sum !== cents(Number(p.amount)))
          throw new HttpError(422, `the parts add up to ${sum / 100}, but the transaction is ${Number(p.amount)}`);
        await t.query("DELETE FROM transactions WHERE parent_id = ?", [tid]);
        const ids: number[] = [];
        for (const x of parts)
          ids.push(
            Number(
              await scalar(
                t,
                `INSERT INTO transactions (source, account_id, date, amount, currency, payee_raw, merchant, category_id,
                   tags, notes, type, is_pending, reviewed, user_edited, parent_id)
                 VALUES ('split', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE, ?) RETURNING id`,
                [p.account_id, p.date, x.amount, p.currency, p.payee_raw, x.merchant ?? p.merchant, x.category_id ?? null,
                  x.tags, x.notes ?? null, p.type, p.is_pending, p.reviewed, tid],
              ),
            ),
          );
        return { ids };
      });
    },
  ],
  [
    "DELETE",
    "transactions/:id/split",
    async ({ db }, { params }) => {
      const rows = await db.query("DELETE FROM transactions WHERE parent_id = ? RETURNING id", [id(params[0])]);
      return { removed: rows.length };
    },
  ],
  [
    "POST",
    "trips",
    async ({ db }, { body }) => {
      const b = TripIn.parse(body);
      return {
        id: await scalar(db, "INSERT INTO trips (name, start_date, end_date) VALUES (?, ?, ?) RETURNING id", [
          b.name,
          b.start_date ?? null,
          b.end_date ?? null,
        ]),
      };
    },
  ],
  [
    "GET",
    "trips",
    async ({ db }) =>
      db.query(
        `SELECT t.*, (SELECT COUNT(*) FROM trip_transactions l WHERE l.trip_id = t.id) AS link_count,
           (SELECT COALESCE(SUM(-COALESCE(SIGN(r.amount) * l.amount, r.amount)), 0) FROM trip_transactions l
            JOIN reportable r ON r.id = l.transaction_id WHERE l.trip_id = t.id AND r.txn_type = 'expense') AS total
         FROM trips t ORDER BY t.start_date DESC NULLS LAST, t.id DESC`,
      ),
  ],
  [
    "PATCH",
    "trips/:id",
    async ({ db }, { params, body }) => {
      const fields = Object.entries(TripPatch.parse(body)).filter(([k, v]) => v !== undefined && (v !== null || k !== "name"));
      if (fields.length)
        await db.query(`UPDATE trips SET ${fields.map(([k]) => `${k} = ?`).join(", ")} WHERE id = ?`, [
          ...fields.map(([, v]) => v),
          id(params[0]),
        ]);
      return { ok: true };
    },
  ],
  [
    "DELETE",
    "trips/:id",
    async ({ db }, { params }) => {
      await db.query("DELETE FROM trips WHERE id = ?", [id(params[0])]);
      return { ok: true };
    },
  ],
  [
    "POST",
    "trips/:id/transactions",
    async ({ db }, { params, body }) => {
      const tripId = id(params[0]);
      const b = TripLinkIn.parse(body);
      if (!(await one(db, "SELECT 1 FROM trips WHERE id = ?", [tripId]))) throw new HttpError(404, "trip not found");
      const txnAmount = await scalar<number | undefined>(db, "SELECT amount FROM transactions WHERE id = ?", [b.transaction_id]);
      if (txnAmount === undefined) throw new HttpError(404, "transaction not found");
      if (b.amount != null && b.amount > Math.abs(txnAmount))
        throw new HttpError(422, "link amount is larger than the transaction amount");
      await db.query(
        `INSERT INTO trip_transactions (trip_id, transaction_id, amount) VALUES (?, ?, ?)
         ON CONFLICT (trip_id, transaction_id) DO UPDATE SET amount = EXCLUDED.amount`,
        [tripId, b.transaction_id, b.amount ?? null],
      );
      return { ok: true };
    },
  ],
  [
    "GET",
    "trips/:id/transactions",
    async ({ db }, { params }) =>
      db.query(
        `SELECT r.* FROM reportable r JOIN trip_transactions l ON l.transaction_id = r.id
         WHERE l.trip_id = ? ORDER BY r.date DESC, r.id DESC`,
        [id(params[0])],
      ),
  ],
  [
    "GET",
    "trips/:id/suggestions",
    async ({ db }, { params }) => {
      const out = await suggestForTrip(db, id(params[0]));
      if (!out) throw new HttpError(404, "trip not found");
      return out;
    },
  ],
  [
    "DELETE",
    "trips/:id/transactions/:id",
    async ({ db }, { params }) => {
      await db.query("DELETE FROM trip_transactions WHERE trip_id = ? AND transaction_id = ?", [id(params[0]), id(params[1])]);
      return { ok: true };
    },
  ],
  ["GET", "duplicates", async ({ db }) => db.query(DUPLICATES)],
  [
    "POST",
    "duplicates/resolve",
    async ({ db }, { body }) => {
      const b = ResolveIn.parse(body);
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
  ],
  [
    "POST",
    "accounts",
    async ({ db }, { body }) => {
      const b = AccountIn.parse(body);
      return {
        id: await scalar(
          db,
          `INSERT INTO accounts (name, type, institution, currency, balance, balance_at)
           VALUES (?, ?, ?, ?, ?, now()) RETURNING id`,
          [b.name, b.type, b.institution ?? null, b.currency.toUpperCase(), b.balance ?? null],
        ),
      };
    },
  ],
  [
    "PATCH",
    "accounts/:id",
    async ({ db }, { params, body }) => {
      const b = AccountPatch.parse(body);
      const fields = Object.entries(b).filter(([k, v]) => v !== undefined && (v !== null || k === "history_cutover"));
      if (fields.length)
        await db.query(`UPDATE accounts SET ${fields.map(([k]) => `${k} = ?`).join(", ")} WHERE id = ?`, [
          ...fields.map(([, v]) => v),
          id(params[0]),
        ]);
      return { ok: true };
    },
  ],
  [
    "POST",
    "accounts/:id/merge",
    async ({ db }, { params, body }) => {
      const from = id(params[0]);
      const { into_id } = MergeIn.parse(body);
      if (from === into_id) throw new HttpError(400, "cannot merge an account into itself");
      await db.tx(async (t) => {
        const src = await one(t, "SELECT source, source_id, plaid_item_id FROM accounts WHERE id = ?", [from]);
        if (!src || (await scalar(t, "SELECT COUNT(*) FROM accounts WHERE id = ?", [into_id])) === 0)
          throw new HttpError(404, "account not found");
        await t.query("UPDATE transactions SET account_id = ? WHERE account_id = ?", [into_id, from]);
        await t.query("DELETE FROM accounts WHERE id = ?", [from]);
        if (src.source_id !== null)
          await t.query("UPDATE accounts SET source = ?, source_id = ?, plaid_item_id = ? WHERE id = ?", [
            src.source,
            src.source_id,
            src.plaid_item_id,
            into_id,
          ]);
      });
      return { ok: true };
    },
  ],
  [
    "DELETE",
    "accounts/:id",
    async ({ db }, { params }) => {
      await db.query("DELETE FROM accounts WHERE id = ?", [id(params[0])]);
      return { ok: true };
    },
  ],
  [
    "POST",
    "categories",
    async ({ db }, { body }) => {
      const b = CategoryIn.parse(body);
      const created = await scalar(
        db,
        `INSERT INTO categories (name, group_name, kind, exclude_from_totals, archived)
         VALUES (?, ?, ?, ?, ?) ON CONFLICT (name) DO NOTHING RETURNING id`,
        [b.name, b.group_name ?? null, b.kind, b.exclude_from_totals, b.archived],
      );
      if (created === undefined) throw new HttpError(409, "a category with that name exists");
      return { id: created };
    },
  ],
  [
    "PUT",
    "categories/:id",
    async ({ db }, { params, body }) => {
      const b = CategoryIn.parse(body);
      await db.query(
        "UPDATE categories SET name = ?, group_name = ?, kind = ?, exclude_from_totals = ?, archived = ? WHERE id = ?",
        [b.name, b.group_name ?? null, b.kind, b.exclude_from_totals, b.archived, id(params[0])],
      );
      return { ok: true };
    },
  ],
  [
    "POST",
    "import/csv",
    async ({ db }, { body }) => importCsv(db, CsvImportSchema.parse(body)),
  ],
  [
    "GET",
    "rules",
    async ({ db }) =>
      db.query(
        `SELECT r.*, a.name AS account, c.name AS category FROM rules r
         LEFT JOIN accounts a ON a.id = r.account_id LEFT JOIN categories c ON c.id = r.set_category_id
         ORDER BY r.id`,
      ),
  ],
  ["GET", "merchants", async ({ db }) => listMerchants(db)],
  [
    "POST",
    "merchants/rename",
    async ({ db }, { body }) => {
      const b = MerchantRenameIn.parse(body);
      return renameMerchants(db, b.from, b.to);
    },
  ],
  [
    "GET",
    "tags",
    async ({ db }) =>
      (await db.query<{ name: string; n: string }>(
        "SELECT t AS name, COUNT(*) AS n FROM transactions, unnest(tags) AS t GROUP BY t ORDER BY n DESC, t",
      )).map((r) => ({ name: r.name, count: Number(r.n) })),
  ],
  [
    "POST",
    "tags/rename",
    async ({ db }, { body }) => {
      const b = TagRenameIn.parse(body);
      return { changed: await retag(db, b.from, "array_replace(tags, ?, ?)", [b.from, b.to]) };
    },
  ],
  [
    "POST",
    "tags/delete",
    async ({ db }, { body }) => {
      const b = TagDeleteIn.parse(body);
      return { changed: await retag(db, b.name, "array_remove(tags, ?)", [b.name]) };
    },
  ],
  ["POST", "rules", async ({ db }, { body }) => ({ id: await createRule(db, RuleIn.parse(body)) })],
  [
    "PUT",
    "rules/:id",
    async ({ db }, { params, body }) => {
      if (!(await updateRule(db, id(params[0]), RuleIn.parse(body)))) throw new HttpError(404, "rule not found");
      return { ok: true };
    },
  ],
  ["POST", "rules/apply-all", async ({ db }) => applyAllRules(db)],
  ["POST", "rules/:id/preview", async ({ db }, { params }) => {
    const rows = await previewRule(db, id(params[0]));
    return { count: rows.length, items: rows };
  }],
  ["POST", "rules/:id/apply", async ({ db }, { params }) => {
    const rid = id(params[0]);
    if (!(await one(db, "SELECT 1 FROM rules WHERE id = ?", [rid]))) throw new HttpError(404, "rule not found");
    return applyRule(db, rid);
  }],
  ["POST", "rule-executions/:id/undo", async ({ db }, { params }) => {
    const out = await undoExecution(db, id(params[0]));
    if (!out) throw new HttpError(404, "execution not found");
    return out;
  }],
  [
    "DELETE",
    "rules/:id",
    async ({ db }, { params }) => {
      await db.query("DELETE FROM rules WHERE id = ?", [id(params[0])]);
      return { ok: true };
    },
  ],
  [
    "GET",
    "checklist",
    async ({ db }) => {
      const r = (await one<Record<string, boolean>>(
        db,
        `SELECT EXISTS (SELECT 1 FROM transactions) AS connect,
                EXISTS (SELECT 1 FROM reportable) AND NOT EXISTS (SELECT 1 FROM reportable WHERE category_id IS NULL) AS categories,
                (SELECT COUNT(*) FROM transactions WHERE reviewed) >= 10 AS review,
                EXISTS (SELECT 1 FROM app_settings WHERE key = 'checklist_analysis') AS analysis,
                EXISTS (SELECT 1 FROM rules) AS rule,
                EXISTS (SELECT 1 FROM trips) AS trip,
                EXISTS (SELECT 1 FROM app_settings WHERE key = 'checklist_hidden') AS hidden,
                EXISTS (SELECT 1 FROM app_settings WHERE key = 'checklist_offered') AS offered`,
      ))!;
      const { hidden, offered, ...done } = r;
      return { hidden, offered, done };
    },
  ],
  [
    "POST",
    "checklist/mark",
    async ({ db }, { body }) => {
      const { key } = ChecklistMarkIn.parse(body);
      await db.query(
        `INSERT INTO app_settings (key, value) VALUES (?, 'true')
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        [`checklist_${key}`],
      );
      return { ok: true };
    },
  ],
  ["GET", "sync-runs", async ({ db }) => db.query("SELECT * FROM sync_runs ORDER BY started_at DESC LIMIT 50")],
  [
    "POST",
    "data/delete-all",
    async ({ db }, { body }) => {
      DeleteAllIn.parse(body);
      await db.query(
        "TRUNCATE transaction_changes, trip_transactions, trips, not_duplicates,rule_executions, rules, transactions, accounts, categories, plaid_items, sync_runs, saved_queries, idempotency_keys, app_settings RESTART IDENTITY",
      );
      return { ok: true };
    },
  ],
  [
    "GET",
    "plaid/items",
    async ({ db }) => db.query("SELECT id, item_id, institution, status, error, created_at, last_synced_at FROM plaid_items ORDER BY id"),
  ],
  [
    "POST",
    "plaid/link-token",
    async (ctx) => {
      try {
        return { link_token: await plaid.createLinkToken(ctx.plaid) };
      } catch (e) {
        plaidFailure(e);
      }
    },
  ],
  [
    "POST",
    "plaid/exchange",
    async (ctx, { body }) => {
      const b = PublicTokenIn.parse(body);
      try {
        const item = await plaid.exchangePublicToken(ctx.db, ctx.plaid, b.public_token, b.institution ?? null);
        return { item, ...(await plaid.syncItem(ctx.db, ctx.plaid, item)) };
      } catch (e) {
        plaidFailure(e);
      }
    },
  ],
  [
    "POST",
    "plaid/items/:id/sync",
    async (ctx, { params }) => {
      try {
        return await plaid.syncItem(ctx.db, ctx.plaid, id(params[0]));
      } catch (e) {
        plaidFailure(e);
      }
    },
  ],
  [
    "POST",
    "plaid/items/:id/link-token",
    async (ctx, { params }) => {
      let token: string | null;
      try {
        token = await plaid.createUpdateLinkToken(ctx.db, ctx.plaid, id(params[0]));
      } catch (e) {
        plaidFailure(e);
      }
      if (token === null) throw new HttpError(404, "connection not found");
      return { link_token: token };
    },
  ],
  [
    "POST",
    "plaid/items/:id/reconnected",
    async ({ db }, { params }) => {
      if (!(await plaid.markReconnected(db, id(params[0])))) throw new HttpError(404, "connection not found");
      return { ok: true };
    },
  ],
  [
    "DELETE",
    "plaid/items/:id",
    async (ctx, { params, req }) => {
      const deleteData = new URL(req.url).searchParams.get("data") === "delete";
      const out = await plaid.disconnectItem(ctx.db, ctx.plaid, id(params[0]), deleteData);
      if (!out) throw new HttpError(404, "connection not found");
      return out;
    },
  ],
  ["POST", "plaid/sync-all", async (ctx) => syncAll(ctx)],
  [
    "PATCH",
    "plaid/items/:id",
    async ({ db }, { params, body }) => {
      const b = ItemPatch.parse(body);
      const itemId = id(params[0]);
      await db.tx(async (t) => {
        const rows = await t.query("UPDATE plaid_items SET institution = ? WHERE id = ? RETURNING id", [b.institution, itemId]);
        if (rows.length === 0) throw new HttpError(404, "connection not found");
        await t.query("UPDATE accounts SET institution = ? WHERE plaid_item_id = ?", [b.institution, itemId]);
      });
      return { ok: true };
    },
  ],
  ["GET", "cron/sync", async (ctx) => syncAll(ctx)],
];

const IDEMPOTENT = new Set(["import/csv", "plaid/exchange"]);

function match(method: string, path: string[]): [Handler, string[], string] | undefined {
  for (const [m, pattern, handler] of ROUTES) {
    if (m !== method) continue;
    const parts = pattern.split("/");
    if (parts.length !== path.length) continue;
    const params: string[] = [];
    if (parts.every((p, i) => (p === ":id" ? params.push(path[i]) > 0 : p === path[i])))
      return [handler, params, pattern];
  }
}

async function once(db: Db, route: string, key: string, run: () => Promise<unknown>): Promise<unknown> {
  const claimed = await scalar(
    db,
    "INSERT INTO idempotency_keys (route, key) VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING key",
    [route, key],
  );
  if (claimed === undefined) {
    const saved = await one<{ response: unknown }>(
      db,
      "SELECT response FROM idempotency_keys WHERE route = ? AND key = ?",
      [route, key],
    );
    if (saved?.response == null) throw new HttpError(409, "a request with this Idempotency-Key is in progress");
    return saved.response;
  }
  try {
    const out = await run();
    await db.query("UPDATE idempotency_keys SET response = ? WHERE route = ? AND key = ?", [
      JSON.stringify(out),
      route,
      key,
    ]);
    return out;
  } catch (e) {
    await db.query("DELETE FROM idempotency_keys WHERE route = ? AND key = ?", [route, key]);
    throw e;
  }
}

const json = (detail: string, status: number) => Response.json({ detail }, { status });

export async function handle(ctx: Ctx, req: Request, path: string[]): Promise<Response> {
  const hit = match(req.method, path);
  if (!hit) return json("not found", 404);
  const [handler, params, pattern] = hit;
  try {
    const text = req.method === "GET" || req.method === "DELETE" ? "" : await req.text();
    const body = text ? JSON.parse(text) : undefined;
    const key = req.headers.get("Idempotency-Key");
    const run = () => handler(ctx, { params, body, req });
    const out = key && IDEMPOTENT.has(pattern) ? await once(ctx.db, pattern, key, run) : await run();
    return out instanceof Response ? out : Response.json(out);
  } catch (e) {
    if (e instanceof HttpError) return json(e.message, e.status);
    if (e instanceof z.ZodError) return json(z.prettifyError(e), 422);
    if (e instanceof BadRequest || e instanceof SyntaxError) return json(e.message, 422);
    console.error(e);
    return json("internal error", 500);
  }
}

let shared: Promise<Ctx> | undefined;

export function sharedCtx(): Promise<Ctx> {
  shared ??= (async () => {
    const real = loadSettings();
    const settings = mockSettings(real);
    const db = await openDb(settings);
    if (!hasLivePlaid(real)) await seedIfEmpty(db);
    await seedDefaultRules(db);
    return { settings, db, plaid: new plaid.PlaidClient(settings, hasLivePlaid(real) ? routedFetch() : mockFetch) };
  })().catch((e) => {
    shared = undefined;
    throw e;
  });
  return shared;
}
