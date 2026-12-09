import { AnalyticsQuerySchema, drilldown, DrilldownSchema, runQuery } from "../analytics";
import { savings, SavingsRangeSchema } from "../savings";
import { route, type Route } from "./shared";

export const analyticsRoutes: Route[] = [
  route({
    method: "POST", path: "analytics/query", tag: "analytics", summary: "Run an analytics query",
    body: AnalyticsQuerySchema,
    handler: async ({ db }, { body }) => runQuery(db, body),
  }),
  route({
    method: "POST", path: "analytics/drilldown", tag: "analytics", summary: "List the transactions behind one analytics cell",
    body: DrilldownSchema,
    handler: async ({ db }, { body }) => drilldown(db, body),
  }),
  route({
    method: "POST", path: "analytics/savings", tag: "analytics",
    summary: "Get the income, taxes, spending and savings rates for a date range",
    body: SavingsRangeSchema,
    handler: async ({ db }, { body }) => savings(db, body.start, body.end),
  }),
];
