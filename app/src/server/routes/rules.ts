import { HttpError } from "../api";
import { one } from "../db";
import { applyRule, createRule, previewRule, RuleIn, undoExecution, updateRule } from "../rules";
import { id, type Route } from "./shared";

export const ruleRoutes: Route[] = [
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
  ["POST", "rules", async ({ db }, { body }) => ({ id: await createRule(db, RuleIn.parse(body)) })],
  [
    "PUT",
    "rules/:id",
    async ({ db }, { params, body }) => {
      if (!(await updateRule(db, id(params[0]), RuleIn.parse(body)))) throw new HttpError(404, "rule not found");
      return { ok: true };
    },
  ],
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
];
