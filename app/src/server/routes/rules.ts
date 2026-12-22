import { z } from "zod";

import { HttpError } from "../api";
import { one, type Db } from "../db";
import { applyAllRules, applyRule, createRule, moveRule, previewRule, RuleIn, updateRule } from "../rules";
import { id, route, type Route } from "./shared";

async function checkRegex(db: Db, rule: z.output<typeof RuleIn>) {
  if (rule.text_match !== "regex" || !rule.text_contains) return;
  try {
    await db.query("SELECT '' ~* ?", [rule.text_contains]);
  } catch (e) {
    throw new HttpError(400, `the regex "${rule.text_contains}" is not valid: ${(e as Error).message}`);
  }
}

export const ruleRoutes: Route[] = [
  route({
    method: "GET", path: "rules", tag: "rules", summary: "List the rules",
    handler: async ({ db }) =>
      db.query(
        `SELECT r.*, r.date_from::text AS date_from, r.date_to::text AS date_to,
           a.name AS account, c.name AS category, mc.name AS match_category FROM rules r
         LEFT JOIN accounts a ON a.id = r.account_id LEFT JOIN categories c ON c.id = r.set_category_id
         LEFT JOIN categories mc ON mc.id = r.match_category_id
         ORDER BY r.position, r.id`,
      ),
  }),
  route({
    method: "POST", path: "rules", tag: "rules", summary: "Make a rule",
    body: RuleIn,
    handler: async ({ db }, { body }) => {
      await checkRegex(db, body);
      return { id: await createRule(db, body) };
    },
  }),
  route({
    method: "PUT", path: "rules/:id", tag: "rules", summary: "Replace a rule",
    body: RuleIn,
    handler: async ({ db }, { params, body }) => {
      await checkRegex(db, body);
      if (!(await updateRule(db, id(params[0]), body))) throw new HttpError(404, "rule not found");
      return { ok: true };
    },
  }),
  route({
    method: "POST", path: "rules/apply-all", tag: "rules", summary: "Apply every rule to the matching transactions",
    handler: async ({ db }) => applyAllRules(db),
  }),
  route({
    method: "POST", path: "rules/:id/move", tag: "rules", summary: "Move a rule up or down in the order",
    body: z.object({ direction: z.enum(["up", "down"]) }),
    handler: async ({ db }, { params, body }) => {
      if (!(await moveRule(db, id(params[0]), body.direction))) throw new HttpError(404, "rule not found");
      return { ok: true };
    },
  }),
  route({
    method: "POST", path: "rules/:id/preview", tag: "rules", summary: "List the transactions that a rule matches",
    handler: async ({ db }, { params }) => {
      const rows = await previewRule(db, id(params[0]));
      return { count: rows.length, items: rows };
    },
  }),
  route({
    method: "POST", path: "rules/:id/apply", tag: "rules", summary: "Apply a rule to the matching transactions",
    handler: async ({ db }, { params }) => {
      const rid = id(params[0]);
      if (!(await one(db, "SELECT 1 FROM rules WHERE id = ?", [rid]))) throw new HttpError(404, "rule not found");
      return applyRule(db, rid);
    },
  }),
  route({
    method: "DELETE", path: "rules/:id", tag: "rules", summary: "Delete a rule",
    handler: async ({ db }, { params }) => {
      await db.query("DELETE FROM rules WHERE id = ?", [id(params[0])]);
      return { ok: true };
    },
  }),
];
