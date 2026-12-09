# Declare a request contract for each route

## Brief
Each route hides its zod schema inside the handler. The API accepts a JSON body sent as `text/plain`. No test checks that every route needs a login. This change makes each route declare its contract, refuses non-JSON bodies with 415, and adds a login test for every route.

## Changes
- `routes/shared.ts`: `Route` becomes `{ method, path, summary, tag, body?, query?, handler }`. A `route()` helper gives the handler the parsed types.
- `api.ts`: `handle()` refuses a POST, PUT or PATCH body that is not `application/json` (415). It parses `body` and `query` with the route schemas and passes the parsed values. It keeps 404, 409, 422 and 500 as `{"detail": string}`.
- `routes/*.ts`: each entry is a `route({...})` object with a summary and a tag. Handlers no longer call `.parse()`. `DELETE plaid/items/:id` declares a `query` schema for `data`.
- `auth.ts`: the cron 401 and the 503 responses use `{"detail": string}`. The status codes do not change.
- Tests: the request helpers send `Content-Type: application/json`.
- `docs/TODO.md`: mark "Content type" and "Route access" as done.

## Tests
### unit
- `npm run check-types`
- `npm test`
- Proof tests (C1 to C4) from `awb prove`.

### manual
1. Sign in. Open Trips. Make a trip. Check that the trip shows in the list.
2. Open Transactions. Change a category. Check that the change stays after a reload.
3. Run `curl -X POST -H 'Content-Type: text/plain' -d '{"name":"x"}' -b <cookie> http://localhost:3000/api/trips`. Check that the status is 415.
