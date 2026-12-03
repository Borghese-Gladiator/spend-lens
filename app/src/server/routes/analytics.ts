import { AnalyticsQuerySchema, drilldown, DrilldownSchema, runQuery } from "../analytics";
import { route, type Route } from "./shared";

export const analyticsRoutes: Route[] = [
  route({
    method: "POST",
    path: "analytics/query",
    summary: "Run an analytics query",
    tag: "analytics",
    body: AnalyticsQuerySchema,
    handler: async ({ db }, { body }) => runQuery(db, body),
  }),
  route({
    method: "POST",
    path: "analytics/drilldown",
    summary: "List the transactions behind one analytics cell",
    tag: "analytics",
    body: DrilldownSchema,
    handler: async ({ db }, { body }) => drilldown(db, body),
  }),
];
