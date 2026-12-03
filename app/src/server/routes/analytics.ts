import { AnalyticsQuerySchema, drilldown, DrilldownSchema, runQuery } from "../analytics";
import type { Route } from "./shared";

export const analyticsRoutes: Route[] = [
  ["POST", "analytics/query", async ({ db }, { body }) => runQuery(db, AnalyticsQuerySchema.parse(body ?? {}))],
  ["POST", "analytics/drilldown", async ({ db }, { body }) => drilldown(db, DrilldownSchema.parse(body))],
];
