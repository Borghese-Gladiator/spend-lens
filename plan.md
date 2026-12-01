# Remove the Lunch Money leftovers

## Brief
Spend Lens is an independent analytics app. Remove the text from the icons and keep the logo. Remove the leftovers that do not fit an analytics app.

## Changes
- Icons (`public/icons/*`, `apple-icon.png`, `favicon.ico`): crop the logo from the old 512 px icon. Remove the "LM-EXPENSE CHATBOT PWA" text.
- UI and docs: remove the Lunch Money mentions in `App.tsx`, `Accounts.tsx`, `csv.ts`, and `app/README.md`. Keep one example in the README for people who move their data.
- `CURRENCY` setting: remove it. All amounts are USD. Keep the `currency` column, because Plaid and CSV data fill it.
- `components/ui/*`: import `cn` from `@/lib/utils`. Remove the `cn` npm package.
- Git remote: point `origin` at `spend-lens`. Rename the local folder to `spend-lens`.

## Tests
### unit
- `npm run check-types`
- `npm test`

### manual
1. Run `npm run dev` and open http://localhost:3000.
2. Check that the browser tab shows the logo with no text.
3. Open Accounts. Check that the CSV import help does not name Lunch Money.
4. Check that amounts show as USD.
