import { z } from "zod";

import type { Route } from "./routes/shared";

type Schema = Record<string, unknown>;

const ERROR = { $ref: "#/components/schemas/Error" };
const errorResponse = (description: string) => ({ description, content: { "application/json": { schema: ERROR } } });
const ERRORS = {
  "401": errorResponse("Sign in required"),
  "404": errorResponse("Not found"),
  "415": errorResponse("The body is not application/json"),
  "422": errorResponse("The body or the query is not valid"),
  "500": errorResponse("Internal error"),
};

const jsonSchema = (s: z.ZodType): Schema => {
  const { $schema: _, ...rest } = z.toJSONSchema(s, { io: "input", unrepresentable: "any" }) as Schema;
  return rest;
};

function openApiPath(path: string): [string, string[]] {
  const names: string[] = [];
  const out = path
    .split("/")
    .map((p) => {
      if (p !== ":id") return p;
      const name = names.length ? `id${names.length + 1}` : "id";
      names.push(name);
      return `{${name}}`;
    })
    .join("/");
  return [`/api/${out}`, names];
}

function operation(r: Route) {
  const [, names] = openApiPath(r.path);
  const parameters: Schema[] = names.map((name) => ({ name, in: "path", required: true, schema: { type: "integer" } }));
  if (r.query) {
    const q = jsonSchema(r.query) as { properties?: Record<string, Schema>; required?: string[] };
    for (const [name, schema] of Object.entries(q.properties ?? {}))
      parameters.push({ name, in: "query", required: q.required?.includes(name) ?? false, schema });
  }
  return {
    tags: [r.tag],
    summary: r.summary,
    operationId: `${r.method.toLowerCase()}_${r.path.replace(/[/:-]+/g, "_")}`,
    ...(parameters.length ? { parameters } : {}),
    ...(r.body
      ? { requestBody: { required: true, content: { "application/json": { schema: jsonSchema(r.body) } } } }
      : {}),
    responses: { "200": { description: "OK", content: { "application/json": { schema: {} } } }, ...ERRORS },
    ...(r.path.startsWith("cron/") ? { security: [{ cron: [] }] } : {}),
  };
}

export function openApiDocument(routes: Route[]) {
  const paths: Record<string, Record<string, unknown>> = {
    "/api/login": {
      post: {
        tags: ["auth"],
        summary: "Sign in with the shared password and get a session cookie for 7 days",
        operationId: "post_login",
        security: [],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { type: "object", required: ["password"], properties: { password: { type: "string" } } },
            },
          },
        },
        responses: {
          "200": { description: "Signed in. The response sets the sl_session cookie." },
          "401": errorResponse("Wrong password"),
          "429": errorResponse("Too many attempts. Wait one minute."),
        },
      },
    },
    "/api/logout": {
      post: {
        tags: ["auth"],
        summary: "Clear the session cookie",
        operationId: "post_logout",
        security: [],
        responses: { "200": { description: "Signed out" } },
      },
    },
  };
  for (const r of routes) {
    const [path] = openApiPath(r.path);
    (paths[path] ??= {})[r.method.toLowerCase()] ??= operation(r);
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "Spend Lens API",
      version: "1.0.0",
      description:
        "Every route is under /api. Sign in with POST /api/login to get the sl_session cookie. Send each body as application/json. Every error body is {\"detail\": string}.",
    },
    servers: [{ url: "/" }],
    security: [{ session: [] }],
    tags: [...new Set(["auth", ...routes.map((r) => r.tag)])].map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        session: { type: "apiKey", in: "cookie", name: "sl_session" },
        cron: { type: "http", scheme: "bearer", description: "CRON_SECRET" },
      },
      schemas: {
        Error: { type: "object", required: ["detail"], properties: { detail: { type: "string" } } },
      },
    },
  };
}
