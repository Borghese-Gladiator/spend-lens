# PRD 02: Spending change analysis

## User and goal

The user is the account owner. The user wants to know why spending changed against an earlier period or an earlier year. The user also wants to separate real change from one-time expenses.

## Steps

| # | Step | Result the user sees | Status | Notes |
|---|---|---|---|---|
| 1 | Open Analysis and pick a period | The current period and previous period cards | Works | |
| 2 | Pick a comparison: previous period, same period last year, custom, none | Change and percent change for each row | Partial | Analysis compares only with the previous period. The comparison picker was on Explore only. Ask can still ask for any comparison (EXP-04). |
| 3 | Pick year to date with "Same period last year" | — | Removed | Explore only |
| 4 | Pick year to date with "Previous period" | A clear result or a block | Partial | The range is not useful (YOY-02) |
| 5 | Open year to date for the first time | — | Removed | Needs the comparison picker (YOY-03) |
| 6 | See both years on one chart | Two lines aligned by calendar month | Missing | YOY-04 |
| 7 | Rank categories by share of the change | The largest cause is at the top | Works | |
| 8 | Click the top category | The drilldown panel shows the transactions of that category | Works | The merchant breakdown was on Explore only. The drilldown has a pivot view by merchant. |
| 9 | Click a merchant | — | Removed | Explore only. Step 8 shows the transactions. |
| 10 | Exclude an unusual purchase | — | Removed | Explore only (YOY-06) |
| 11 | Show a trip as a dimension | Trip spending against other spending | Missing | Needs the trip dimension (TRIP-12) |
| 12 | Save the analysis | — | Removed | Saved reports were removed. |

## Result

The user finds the category that caused most of a change, and its transactions, in two clicks or fewer.

## Acceptance criteria

- The app never compares a partial period with a full period without a label.
- A report for a past period uses the current categories.
- Each total traces to its transactions.

## Gaps to build

- Year-over-year overlay chart (YOY-04).
- Trip as a filter and a dimension (TRIP-12).
