import { HttpError } from "../api";
import { one } from "../db";
import { applyRule, createRule, previewRule, RuleIn, updateRule } from "../rules";
import { id, route, type Route } from "./shared";

export const ruleRoutes: Route[] = [
  route({
    method: "GET",
    path: "rules",
    summary: "List the rules",
    tag: "rules",
    handler: async ({ db }) =>
      db.query(
        `SELECT r.*, a.name AS account, c.name AS category FROM rules r
         LEFT JOIN accounts a ON a.id = r.account_id LEFT JOIN categories c ON c.id = r.set_category_id
         ORDER BY r.id`,
      ),
  }),
  route({
    method: "POST",
    path: "rules",
    summary: "Make a rule",
    tag: "rules",
    body: RuleIn,
    handler: async ({ db }, { body }) => ({ id: await createRule(db, body) }),
  }),
  route({
    method: "PUT",
    path: "rules/:id",
    summary: "Replace a rule",
    tag: "rules",
    body: RuleIn,
    handler: async ({ db }, { params, body }) => {
      if (!(await updateRule(db, id(params[0]), body))) throw new HttpError(404, "rule not found");
      return { ok: true };
    },
  }),
  route({
    method: "POST",
    path: "rules/:id/preview",
    summary: "List the transactions that a rule matches",
    tag: "rules",
    handler: async ({ db }, { params }) => {
      const rows = await previewRule(db, id(params[0]));
      return { count: rows.length, items: rows };
    },
  }),
  route({
    method: "POST",
    path: "rules/:id/apply",
    summary: "Apply a rule to the matching transactions",
    tag: "rules",
    handler: async ({ db }, { params }) => {
      const rid = id(params[0]);
      if (!(await one(db, "SELECT 1 FROM rules WHERE id = ?", [rid]))) throw new HttpError(404, "rule not found");
      return applyRule(db, rid);
    },
  }),
  route({
    method: "DELETE",
    path: "rules/:id",
    summary: "Delete a rule",
    tag: "rules",
    handler: async ({ db }, { params }) => {
      await db.query("DELETE FROM rules WHERE id = ?", [id(params[0])]);
      return { ok: true };
    },
  }),
];
