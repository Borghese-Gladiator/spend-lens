# UI revamp

## Brief
Change the app to the Lunch Money look. Use a top bar instead of a sidebar. Use a gray dark theme with an amber accent. Use a monospace font for data. Keep the mobile layout.

## Changes
- `globals.css`: one dark theme. Gray surfaces, amber primary, mono font token.
- `App.tsx`: replace the sidebar with a top bar. Show the brand, the page links, and Sign out. On mobile, the "Toggle navigation" button opens a menu. Remove the breadcrumb.
- `Chart.tsx`: use one dark palette from the reference colors. Use the mono font.
- `shared.tsx`, `table.tsx`: uppercase small table headers. Mono data cells. Section header with a bottom line.
- `layout.tsx`, `manifest.ts`: update the theme color.
- `e2e/flows.spec.ts`: remove the breadcrumb assertion.

## Tests
### unit
- `npm run check-types`
- `npm test`

### manual
1. Run `npm run dev` and sign in.
2. Open each page at 1280 px width. Check the top bar, the amber active link, and the gray cards.
3. Resize to 390 px. Check that the "Toggle navigation" button opens the menu and a link closes it.
4. Check that tables scroll sideways and the charts fit the screen.
5. Run `npm run test:e2e`.
