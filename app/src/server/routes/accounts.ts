import { z } from "zod";

import { HttpError } from "../api";
import { one, scalar } from "../db";
import { id, route, type Route } from "./shared";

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
const MergeIn = z.object({ into_id: z.number().int() });

export const accountRoutes: Route[] = [
  route({
    method: "POST",
    path: "accounts",
    summary: "Make a manual account",
    tag: "accounts",
    body: AccountIn,
    handler: async ({ db }, { body: b }) => ({
      id: await scalar(
        db,
        `INSERT INTO accounts (name, type, institution, currency, balance, balance_at)
         VALUES (?, ?, ?, ?, ?, now()) RETURNING id`,
        [b.name, b.type, b.institution ?? null, b.currency.toUpperCase(), b.balance ?? null],
      ),
    }),
  }),
  route({
    method: "PATCH",
    path: "accounts/:id",
    summary: "Change an account",
    tag: "accounts",
    body: AccountPatch,
    handler: async ({ db }, { params, body }) => {
      const fields = Object.entries(body).filter(([k, v]) => v !== undefined && (v !== null || k === "history_cutover"));
      if (fields.length)
        await db.query(`UPDATE accounts SET ${fields.map(([k]) => `${k} = ?`).join(", ")} WHERE id = ?`, [
          ...fields.map(([, v]) => v),
          id(params[0]),
        ]);
      return { ok: true };
    },
  }),
  route({
    method: "POST",
    path: "accounts/:id/merge",
    summary: "Move the transactions of an account into another account",
    tag: "accounts",
    body: MergeIn,
    handler: async ({ db }, { params, body: { into_id } }) => {
      const from = id(params[0]);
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
  }),
  route({
    method: "DELETE",
    path: "accounts/:id",
    summary: "Delete an account",
    tag: "accounts",
    handler: async ({ db }, { params }) => {
      await db.query("DELETE FROM accounts WHERE id = ?", [id(params[0])]);
      return { ok: true };
    },
  }),
];
