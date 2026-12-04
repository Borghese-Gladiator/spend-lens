# Interactive setup walkthrough

## Brief
The Overview checklist shows only 5 links. A new user gets no help after sign-in. This change adds a guided tour. The tour opens each page, outlines the control for the step, and moves to the next step when the user finishes the step.

## Changes
- `web/tour.tsx` (new): the 6 steps, the tour state (`localStorage`), the step card, the first sign-in dialog, and the outline on the target.
- `App.tsx`: run the tour in the shell. Add `startTour` to the app context.
- `Overview.tsx`: new checklist design (progress bar, numbered steps, help text, Show me, Restart walkthrough).
- `server/api.ts`: `GET /checklist` returns `done`, `offered` and `reviewed`. New `POST /checklist/offered` and `POST /checklist/seen`. New Analysis step.
- Pages: `data-tour` targets. Rules and Trips call `bump()` after a save, so the tour sees the change.
- e2e sign-in helpers mark the dialog as shown, so the dialog does not block old tests.

## Tests
### unit
- `npm run check-types`
- `npm test` (new: `tests/checklist.test.ts`)

### manual
1. Delete all data, or use a new database. Sign in. Check that the "Take a tour of Spend Lens?" dialog opens.
2. Click "Start tour". Check that the app opens Accounts and outlines "Add mock bank".
3. Click "Add mock bank". Check that the tour goes to Categories.
4. Click Next. Check that the tour opens Transactions.
5. Select 10 rows. Click "Mark reviewed". Check that the tour goes to Analysis.
6. Click Next. Add a rule. Check that the tour goes to Trips.
7. Make a trip. Check that the tour ends and the checklist shows "Setup done".
8. Reload. Check that the dialog does not open again.
9. On Overview, click "Restart walkthrough". Check that the tour opens Accounts.
