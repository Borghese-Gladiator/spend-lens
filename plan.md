# New app shell: quiet theme, path routes, setup pages, grouped sidebar

## Brief
The app looks amateur and uses hash routes. Settings holds Categories, Merchants and Rules in one page. Tags have no page. This change makes a quiet shell that every other UI task builds on.

## Changes
- Theme (`globals.css`, `table.tsx`, `Chart.tsx`, `button.tsx`): sans font in table cells, 14px base text, 32px rows. Add the `subtle-foreground` token for dates and counts. Bars are gray and turn amber under the mouse. Links are not amber.
- Routes (`src/app/(app)/*`): one page file for each path, and a shared layout that loads the shell. `App.tsx` becomes the shell with `<Link>` and `usePathname()`.
- Sidebar: Overview, Transactions, Analysis, Trips; a Setup group that opens and closes; Settings at the bottom; a collapse toggle. Both states persist in `localStorage`.
- Top bar: breadcrumb, Ask, and an Account menu with Sign out. Pages lose their `h1`.
- Pages (`pages/Setup.tsx`): Categories, Tags, Rules, Merchants. Settings keeps only Your data.
- Server (`api.ts`, `rules.ts`): `GET /tags`, `POST /tags/rename` (merges), `POST /tags/delete`. Merchants returns the first and last date.
- Trips: the detail page is `/trips/<id>` with a breadcrumb.

## Tests
### unit
- `npm run check-types`
- `npm test` (new: `tests/tags.test.ts`, proxy redirects in `tests/api.test.ts`)

### manual
1. Sign in. Click each sidebar link. Check that the URL has no `#`.
2. Open Transactions. Check that the rows use the sans font and are about 32px tall.
3. Open Overview. Move the mouse over a bar. Check that only that bar turns amber.
4. Open Tags. Rename "vacation" to "holiday". Check that the count stays the same.
5. Click "Setup", then reload. Check that the group stays closed.
6. Click "Collapse sidebar", then reload. Check that only icons show.
7. Open the Account menu. Click "Sign out". Check that the app goes to /login.
