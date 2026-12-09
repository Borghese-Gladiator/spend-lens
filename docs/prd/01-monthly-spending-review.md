# PRD 01: Monthly spending review

## User and goal

The user is the account owner. Once a month, the user wants to know where the money went in the last month and the last three months.

## Steps

| # | Step | Result the user sees | Status | Notes |
|---|---|---|---|---|
| 1 | Sign in | The Overview page opens | Works | One shared password |
| 2 | Read the Overview cards | Total spend, change from the previous period, and top category | Works | |
| 3 | Pick a period | This month, last month, last 30 or 90 days, last 3 complete months, last 12 months, year to date, last year, all time | Works | "This month" ends today. Only Analysis has a custom range. |
| 4 | See if the period is rolling or calendar | A label in the period list, for example "Last 30 days (rolling)" | Works | |
| 5 | Read the monthly chart | On Analysis, one bar for each of the last 12 months | Works | |
| 6 | Open Explore from a card | — | Removed | The Explore page was removed on 2026-12-01. |
| 7 | Group by category | On Analysis, "What changed vs the previous period" shows previous, current, change, and share of change | Works | |
| 8 | Click a category | The drilldown panel shows the transactions of that category | Works | The merchant breakdown was on Explore only. The drilldown has a pivot view by merchant. |
| 9 | Click a merchant or a bar | The transactions behind it | Works | |
| 10 | Exclude one transaction from this view | — | Removed | Explore only |
| 11 | Exclude one category from this view | — | Removed | Explore only (EXP-09) |
| 12 | Save the report | — | Removed | Saved reports were removed. |
| 13 | Reopen the saved report | — | Removed | Saved reports were removed. |

## Result

The user answers "How much did I spend in the last three complete months, and in which categories?" on the Analysis page with one pick: "Last 3 complete months".

## Acceptance criteria

- A transfer does not count as spending.
- A refund reduces its category total.
- A split parent does not count with its parts.
- Cards, charts, and tables apply the same filters.
- Each reported number opens its transactions.

## Gaps to build

- None.
