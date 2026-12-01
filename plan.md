# Plan: UI rewrite to shadcn/ui and Tailwind CSS

## Brief

Replace Mantine with shadcn/ui and Tailwind CSS v4. Keep all behavior, routes, and the API unchanged.
Keep the layout from the current shell: sidebar, breadcrumb header, and mobile menu.
Keep the accessible names that the browser tests use, so the tests need few changes.
Work in the worktree `shadcn-tailwind-ui`. Make one commit for each step.

### Rules for this change

- Use the shadcn components for each Mantine component. Copy them into `app/src/components/ui`.
- Use the native date input in place of the Mantine date picker.
- Use the system color scheme through `prefers-color-scheme`. Keep the current theme behavior.
- Keep ECharts. The chart code does not use Mantine, except for color tokens.
- Do not change the server code.

## Changes

Step 1. Foundation.
- Remove `@mantine/*`. Add `tailwindcss`, `@tailwindcss/postcss`, `tw-animate-css`, `radix-ui`, `lucide-react`, `sonner`, `class-variance-authority`, `clsx`, and `tailwind-merge`.
- Add `postcss.config.mjs`, `globals.css` with the shadcn theme tokens, and `lib/utils.ts`.
- Add the components: button, input, label, card, badge, table, select, checkbox, dialog, sheet, dropdown-menu, alert, tabs, switch, textarea, skeleton.
- Rewrite `layout.tsx` and the login page.

Step 2. Shell. `App.tsx` and `shared.tsx` (table, drawer, load state).

Step 3. Pages. Overview, Transactions, Trips, Explore, Accounts, Settings, and `TxnDetail.tsx`.

Step 4. Cleanup. Update the browser tests for the new markup. Remove unused code.

## Mantine to shadcn map

| Mantine | shadcn / Tailwind |
| --- | --- |
| AppShell, NavLink, Burger | `div` layout, `a` links, `Sheet` for the phone menu |
| Drawer | `Sheet` |
| Modal | `Dialog` |
| Menu | `DropdownMenu` |
| Select | `Select` |
| Chip | `Checkbox` with a label styled as a chip |
| Notifications | `sonner` |
| Stack, Group, Box | Tailwind `flex` and `gap` classes |

## Tests

### Unit

- No server code changes. Run `npm test` and check that all tests still pass.
- Run `npm run check-types`.
- Run `npm run build`.

### Manual

Frontend:
1. Run `npm run dev` in `app`. Open the sign-in page. Check that a wrong password shows "Wrong password."
2. Sign in. Check that the Overview page shows and the sidebar shows a count badge on Transactions.
3. Open each page from the sidebar. Check that the heading and the breadcrumb change.
4. On Transactions, search "Whole Foods". Press Next and Previous. Press Uncategorized and Clear all.
5. Open a transaction. Check that the detail panel opens. Split it, save, and remove the split.
6. On Accounts, press Rename, Sync all, and Disconnect. Check the menu and the toast.
7. On Explore, set Period, Group by, and View. Check the chart and the table.
8. On Settings, add a category, add a rule, and merge two merchants.
9. Resize the window to phone width. Open the menu with the menu button. Check that the page has no horizontal scroll.
10. Switch the system color scheme to dark. Check that all pages stay readable.

Automated: run `npm run test:e2e` in `app`.
