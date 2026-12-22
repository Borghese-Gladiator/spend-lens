import { afterEach, beforeEach, expect, it } from "vitest";

import { handle, type Ctx } from "@/server/api";
import { loadSettings } from "@/server/config";
import { PlaidClient } from "@/server/plaid";

import { memoryDb } from "./helpers";

let ctx: Ctx;
beforeEach(async () => {
  const settings = loadSettings({} as NodeJS.ProcessEnv);
  ctx = { settings, db: await memoryDb(), plaid: new PlaidClient(settings) };
});
afterEach(() => ctx.db.close());

const call = (method: string, path: string, body?: unknown) =>
  handle(
    ctx,
    new Request(`http://test/api/${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
    path.split("/"),
  );
const get = async () => (await call("GET", "checklist")).json();

it("marks the walkthrough as offered, the Analysis step as done and the checklist as hidden", async () => {
  expect(await get()).toEqual({
    hidden: false,
    offered: false,
    done: { connect: false, categories: false, review: false, analysis: false, rule: false, trip: false },
  });
  for (const key of ["offered", "analysis", "hidden"]) await call("POST", "checklist/mark", { key });
  const r = await get();
  expect([r.offered, r.hidden, r.done.analysis]).toEqual([true, true, true]);
  expect((await (await call("GET", "meta")).json()).checklist).toEqual(r);
  expect((await call("POST", "checklist/mark", { key: "connect" })).status).toBe(422);
});
