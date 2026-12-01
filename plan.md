# Simplify the UI

## Brief
Make each page simple. Move the navigation to a left sidebar. Put the Ask chatbot in a right drawer. Make the Transactions table clean, sortable, and reorderable.

## Changes
- `App.tsx`: left sidebar with the page links and Sign out. On mobile, the sidebar opens from the "Toggle navigation" button. Add an "Ask" button that opens the right drawer.
- `AskDrawer.tsx` (new): right drawer with a question box. It shows the answer as a chart and a short note.
- `Overview.tsx`: date range and one chart, Spending by category. Nothing else.
- `Analysis.tsx` (new, replaces `Explore.tsx`): one date range and fixed reports. Reports: spending by month, spending by category, top merchants, what changed vs the previous period.
- `Explore.tsx`: delete.
- `Transactions.tsx`: top row has the search box, a Filters button, and a "More" menu (Add, Export, Duplicates). Quick filter chips move into the Filters popover.
- `shared.tsx` `TransactionTable`: click a header to sort. Drag a header to reorder. Default order is Date, Merchant, Amount, Category, Account, Tags. The order is saved in the browser. A header checkbox selects all rows. A bar appears when rows are selected, for bulk edit.
- `tests/e2e`: update the tests for the new pages and controls.

## Tests
### unit
- `npm run check-types`
- `npm test`
- `npm run test:e2e`

### manual
1. Run the app and sign in.
2. Check that the sidebar shows on desktop and opens from the menu button at 390 px.
3. Open Overview. Check that it shows only the date range and the category chart.
4. Open Analysis. Change the date range. Check that all four reports update.
5. Open Transactions. Click the Amount header twice. Check the sort order flips.
6. Drag the Amount header before the Merchant header. Reload. Check that the order stays.
7. Select two rows. Check that the bulk bar shows. Set a category.
8. Click Ask. Ask "top merchants". Check that the drawer shows a chart.
