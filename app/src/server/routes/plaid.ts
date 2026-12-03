import { z } from "zod";

import { HttpError, syncAll } from "../api";
import * as plaid from "../plaid";
import { id, plaidFailure, route, type Route } from "./shared";

const ItemPatch = z.object({ institution: z.string().trim().min(1).max(120) });
const PublicTokenIn = z.object({ public_token: z.string(), institution: z.string().nullish() });
const DisconnectQuery = z.object({ data: z.enum(["keep", "delete"]).optional() });

export const plaidRoutes: Route[] = [
  route({
    method: "GET",
    path: "plaid/items",
    summary: "List the bank connections",
    tag: "plaid",
    handler: async ({ db }) =>
      db.query("SELECT id, item_id, institution, status, error, created_at, last_synced_at FROM plaid_items ORDER BY id"),
  }),
  route({
    method: "POST",
    path: "plaid/link-token",
    summary: "Make a Plaid Link token for a new connection",
    tag: "plaid",
    handler: async (ctx) => {
      try {
        return { link_token: await plaid.createLinkToken(ctx.plaid) };
      } catch (e) {
        plaidFailure(e);
      }
    },
  }),
  route({
    method: "POST",
    path: "plaid/exchange",
    summary: "Save a new connection from a Plaid public token, then sync it",
    tag: "plaid",
    body: PublicTokenIn,
    handler: async (ctx, { body: b }) => {
      try {
        const item = await plaid.exchangePublicToken(ctx.db, ctx.plaid, b.public_token, b.institution ?? null);
        return { item, ...(await plaid.syncItem(ctx.db, ctx.plaid, item)) };
      } catch (e) {
        plaidFailure(e);
      }
    },
  }),
  route({
    method: "POST",
    path: "plaid/items/:id/sync",
    summary: "Sync one connection",
    tag: "plaid",
    handler: async (ctx, { params }) => {
      try {
        return await plaid.syncItem(ctx.db, ctx.plaid, id(params[0]));
      } catch (e) {
        plaidFailure(e);
      }
    },
  }),
  route({
    method: "POST",
    path: "plaid/items/:id/link-token",
    summary: "Make a Plaid Link token to reconnect a connection",
    tag: "plaid",
    handler: async (ctx, { params }) => {
      let token: string | null;
      try {
        token = await plaid.createUpdateLinkToken(ctx.db, ctx.plaid, id(params[0]));
      } catch (e) {
        plaidFailure(e);
      }
      if (token === null) throw new HttpError(404, "connection not found");
      return { link_token: token };
    },
  }),
  route({
    method: "POST",
    path: "plaid/items/:id/reconnected",
    summary: "Mark a connection as reconnected",
    tag: "plaid",
    handler: async ({ db }, { params }) => {
      if (!(await plaid.markReconnected(db, id(params[0])))) throw new HttpError(404, "connection not found");
      return { ok: true };
    },
  }),
  route({
    method: "DELETE",
    path: "plaid/items/:id",
    summary: "Disconnect a connection, and delete its data when data=delete",
    tag: "plaid",
    query: DisconnectQuery,
    handler: async (ctx, { params, query }) => {
      const out = await plaid.disconnectItem(ctx.db, ctx.plaid, id(params[0]), query.data === "delete");
      if (!out) throw new HttpError(404, "connection not found");
      return out;
    },
  }),
  route({
    method: "POST",
    path: "plaid/sync-all",
    summary: "Sync every connection",
    tag: "plaid",
    handler: async (ctx) => syncAll(ctx),
  }),
  route({
    method: "PATCH",
    path: "plaid/items/:id",
    summary: "Rename the institution of a connection",
    tag: "plaid",
    body: ItemPatch,
    handler: async ({ db }, { params, body: b }) => {
      const itemId = id(params[0]);
      await db.tx(async (t) => {
        const rows = await t.query("UPDATE plaid_items SET institution = ? WHERE id = ? RETURNING id", [b.institution, itemId]);
        if (rows.length === 0) throw new HttpError(404, "connection not found");
        await t.query("UPDATE accounts SET institution = ? WHERE plaid_item_id = ?", [b.institution, itemId]);
      });
      return { ok: true };
    },
  }),
];
