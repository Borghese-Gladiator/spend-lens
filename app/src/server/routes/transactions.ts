import { z } from "zod";

import { HttpError } from "../api";
import { BadRequest, FiltersSchema, whereClause } from "../analytics";
import { one, scalar, type Db, type Row } from "../db";
import { RULE_NAME } from "../rules";
import { csvCell, id, patchTxns, route, TxnPatch, TxnType, type Route } from "./shared";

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

const undoablePatch = (db: Db, ids: number[], patch: z.infer<typeof TxnPatch>) =>
  db.tx(async (t) => {
    const old = await t.query(
      `SELECT id, category_id, merchant, tags, notes, type, reviewed, user_edited
       FROM transactions WHERE id = ANY(?::bigint[]) ORDER BY id FOR UPDATE`,
      [ids],
    );
    const exec = await one<{ id: number }>(t, "INSERT INTO rule_executions (rule_id, old_values) VALUES (NULL, ?) RETURNING id", [JSON.stringify(old)]);
    await patchTxns(t, ids, patch);
    return { updated: old.length, execution_id: Number(exec!.id) };
  });

function txnWhere(body: z.infer<typeof TxnSearch>): [string, unknown[]] {
  let [where, params] = whereClause(body.filters, null);
  if (body.uncategorized) where += " AND category_id IS NULL";
  if (body.unreviewed) where += " AND NOT reviewed";
  if (body.pending) where += " AND is_pending";
  return [where, params];
}

export const transactionRoutes: Route[] = [
  route({
    method: "POST", path: "transactions/search", tag: "transactions", summary: "Search transactions, one page at a time",
    body: TxnSearch,
    handler: async ({ db }, { body: b }) => {
      const [where, params] = txnWhere(b);
      const dir = b.desc ? "DESC" : "ASC";
      const order = `${b.sort} ${dir}, id ${dir}`;
      const after = b.cursor ? `(${b.sort}, id) ${b.desc ? "<" : ">"} (?, ?)` : "TRUE";
      const cursorParams = b.cursor ? decodeCursor(b.cursor) : [];
      const [baseWhere, baseParams] = whereClause(b.filters, null);
      const r = (await one<{ page: Record<string, unknown>[]; n: number; s: number | null; uncategorized: number; unreviewed: number; pending: number }>(
        db,
        `WITH hit AS (SELECT * FROM reportable WHERE ${where})
         SELECT (SELECT COALESCE(json_agg(p ORDER BY ${order}), '[]')
                   FROM (SELECT hit.*, (SELECT COALESCE(pt.merchant, pt.payee_raw) FROM transactions pt WHERE pt.id = hit.parent_id) AS parent_merchant
                         FROM hit WHERE ${after} ORDER BY ${order} LIMIT ${b.limit + 1}) p) AS page,
                (SELECT COUNT(*) FROM hit) AS n,
                (SELECT SUM(amount) FROM hit) AS s,
                COUNT(*) FILTER (WHERE category_id IS NULL) AS uncategorized,
                COUNT(*) FILTER (WHERE NOT reviewed) AS unreviewed,
                COUNT(*) FILTER (WHERE is_pending) AS pending
         FROM reportable WHERE ${baseWhere}`,
        [...params, ...cursorParams, ...baseParams],
      ))!;
      const items = r.page.slice(0, b.limit);
      const next_cursor = r.page.length > b.limit ? encodeCursor(items[items.length - 1], b.sort) : null;
      return {
        items,
        next_cursor,
        total: Number(r.n),
        sum: r.s == null ? 0 : Number(r.s),
        counts: { uncategorized: Number(r.uncategorized), unreviewed: Number(r.unreviewed), pending: Number(r.pending) },
      };
    },
  }),
  route({
    method: "POST", path: "transactions/export", tag: "transactions", summary: "Export the matching transactions as CSV",
    body: TxnSearch,
    handler: async ({ db }, { body }) => {
      const [where, params] = txnWhere(body);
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
  }),
  route({
    method: "POST", path: "transactions/bulk", tag: "transactions", summary: "Change many transactions at one time. Undo it with rule-executions/:id/undo",
    body: BulkPatch,
    handler: async ({ db }, { body: b }) => undoablePatch(db, b.ids, b.patch),
  }),
  route({
    method: "POST", path: "transactions/bulk-delete", tag: "transactions", summary: "Delete many manual or CSV transactions and their split parts",
    body: BulkIds,
    handler: async ({ db }, { body: { ids } }) => {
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
  }),
  route({
    method: "GET", path: "transactions/:id", tag: "transactions", summary: "Get one transaction and its split parts",
    handler: async ({ db }, { params }) => {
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
  }),
  route({
    method: "GET", path: "transactions/:id/history", tag: "transactions", summary: "List the changes to one transaction",
    handler: async ({ db }, { params }) =>
      db.query(
        `SELECT h.id, h.source, h.rule_id, CASE WHEN h.rule_id IS NULL THEN NULL ELSE ${RULE_NAME} END AS rule_name,
                h.field, h.old_value, h.new_value, h.created_at
         FROM transaction_changes h LEFT JOIN rules r ON r.id = h.rule_id
         WHERE h.transaction_id = ? ORDER BY h.id DESC`,
        [id(params[0])],
      ),
  }),
  route({
    method: "POST", path: "transactions", tag: "transactions", summary: "Add a manual transaction",
    body: TxnIn,
    handler: async ({ db }, { body: b }) => {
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
  }),
  route({
    method: "PATCH", path: "transactions/:id", tag: "transactions", summary: "Change one transaction",
    body: TxnPatch,
    handler: async ({ db }, { params, body }) => ({ ok: true, ...(await undoablePatch(db, [id(params[0])], body)) }),
  }),
  route({
    method: "DELETE", path: "transactions/:id", tag: "transactions", summary: "Delete a manual or CSV transaction",
    handler: async ({ db }, { params }) => {
      const tid = id(params[0]);
      if ((await scalar(db, "SELECT source FROM transactions WHERE id = ?", [tid])) === "plaid")
        throw new HttpError(409, "bank transactions come back on sync; set type to adjustment instead");
      if ((await scalar(db, "SELECT parent_id FROM transactions WHERE id = ?", [tid])) != null)
        throw new HttpError(409, "this is one part of a split. Remove the split instead");
      await db.query("DELETE FROM transactions WHERE id = ? OR parent_id = ?", [tid, tid]);
      return { ok: true };
    },
  }),
  route({
    method: "PUT", path: "transactions/:id/split", tag: "transactions", summary: "Split a transaction into parts",
    body: SplitIn,
    handler: async ({ db }, { params, body: { parts } }) => {
      const tid = id(params[0]);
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
  }),
  route({
    method: "DELETE", path: "transactions/:id/split", tag: "transactions", summary: "Remove the split of a transaction",
    handler: async ({ db }, { params }) => {
      const rows = await db.query("DELETE FROM transactions WHERE parent_id = ? RETURNING id", [id(params[0])]);
      return { removed: rows.length };
    },
  }),
];
