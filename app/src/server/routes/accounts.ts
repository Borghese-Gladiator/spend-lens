import { z } from "zod";

import { HttpError } from "../api";
import { CsvImportSchema, importCsv } from "../csv";
import { one, scalar } from "../db";
import { id, type Route } from "./shared";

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
    "import/csv",
    async ({ db }, { body }) => importCsv(db, CsvImportSchema.parse(body)),
  ],
];
