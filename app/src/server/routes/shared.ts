import { z } from "zod";

import { HttpError, type Ctx, type Handler } from "../api";
import type { Db } from "../db";
import { tracked } from "../history";
import * as plaid from "../plaid";

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface Route {
  method: Method;
  path: string;
  summary: string;
  tag: string;
  body?: z.ZodType;
  query?: z.ZodType;
  handler: Handler;
}

type Spec<B extends z.ZodType, Q extends z.ZodType> = Omit<Route, "body" | "query" | "handler"> & {
  body?: B;
  query?: Q;
  handler: (ctx: Ctx, args: { params: string[]; body: z.output<B>; query: z.output<Q>; req: Request }) => Promise<unknown>;
};

export const route = <B extends z.ZodType = z.ZodUndefined, Q extends z.ZodType = z.ZodUndefined>(r: Spec<B, Q>): Route =>
  r as unknown as Route;

export const id = (s: string) => {
  const n = Number(s);
  if (!Number.isInteger(n)) throw new HttpError(404, "not found");
  return n;
};

export const TxnType = z.enum(["income", "expense", "transfer", "adjustment"]);
export const TxnPatch = z.object({
  merchant: z.string().nullish(),
  category_id: z.number().int().nullish(),
  tags: z.array(z.string()).nullish(),
  notes: z.string().nullish(),
  type: TxnType.nullish(),
  reviewed: z.boolean().nullish(),
  clear_category: z.boolean().default(false),
  clear_type: z.boolean().default(false),
});

export async function patchTxns(db: Db, ids: number[], body: z.infer<typeof TxnPatch>) {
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

export function plaidFailure(e: unknown): never {
  if (e instanceof plaid.PlaidError) throw new HttpError(e.code === plaid.SYNC_RUNNING ? 409 : 502, e.message);
  if (e instanceof Error && e.message.startsWith("APP_SECRET_KEY")) throw new HttpError(502, e.message);
  throw e;
}

export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
