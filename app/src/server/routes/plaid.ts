import { z } from "zod";

import { HttpError, syncAll } from "../api";
import * as plaid from "../plaid";
import { id, plaidFailure, type Route } from "./shared";

const ItemPatch = z.object({ institution: z.string().trim().min(1).max(120) });
const PublicTokenIn = z.object({ public_token: z.string(), institution: z.string().nullish() });

export const plaidRoutes: Route[] = [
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
];
