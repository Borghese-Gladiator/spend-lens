import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

import { HttpError } from "../api";
import { AnalyticsQuerySchema, drilldown, DrilldownSchema, runQuery } from "../analytics";
import { ask } from "../ask";
import { tooMany } from "../limit";
import { hasLiveAsk, mockAsk } from "../mock";
import type { Route } from "./shared";

const ASK_PER_HOUR = 30;
const AskRequest = z.object({ question: z.string().min(3).max(500) });

export const analyticsRoutes: Route[] = [
  ["POST", "analytics/query", async ({ db }, { body }) => runQuery(db, AnalyticsQuerySchema.parse(body ?? {}))],
  ["POST", "analytics/drilldown", async ({ db }, { body }) => drilldown(db, DrilldownSchema.parse(body))],
  [
    "POST",
    "ask",
    async ({ db, settings }, { body }) => {
      const { question } = AskRequest.parse(body);
      if (!settings.anthropicApiKey) throw new HttpError(503, "set ANTHROPIC_API_KEY to use Ask");
      if (hasLiveAsk(settings) && tooMany("ask", ASK_PER_HOUR, 3_600_000))
        throw new HttpError(429, `Ask is limited to ${ASK_PER_HOUR} questions an hour. Try again later.`);
      try {
        return hasLiveAsk(settings) ? await ask(db, settings, question) : await mockAsk(db, question);
      } catch (e) {
        if (e instanceof Anthropic.APIError || e instanceof Error)
          throw new HttpError(502, `Ask failed: ${e.constructor.name}`);
        throw e;
      }
    },
  ],
];
