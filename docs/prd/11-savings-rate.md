# PRD 11: Savings rate

## User and goal

The user is the account owner. The user has W-2 pay and lives in Massachusetts. The user wants to know where the net income goes: spending, retirement savings, or other savings.

## How it works

The user types the yearly income in Settings. Each year has a filing status, the gross pay, the traditional and Roth 401(k), the employer match and the HSA.

Analysis calls `POST /api/analytics/savings` with the date range of the page. The server prorates each year by its days in the range. It calculates the federal income tax, Social Security, Medicare and the Massachusetts income tax. Spending comes from the transactions.

- Net income = gross pay − taxes + employer match.
- Take-home pay = gross pay − taxes − traditional 401(k) − Roth 401(k) − HSA.
- Retirement savings = traditional 401(k) + Roth 401(k) + employer match + HSA.
- Other savings = take-home pay − spending.
- Net savings rate = (retirement savings + other savings) / net income.

The tax math is basic. It uses the standard deduction and the tax brackets of each year from 2016. A year after 2026 uses the 2026 values.

## Steps

| # | Step | Result the user sees | Status | Notes |
|---|---|---|---|---|
| 1 | Open Settings and find "Income" | One card for each saved year | Works | |
| 2 | Click "Add year" and type the values | A new card | Works | |
| 3 | Click "Save income" | A toast. The values stay after a reload. | Works | |
| 4 | Click "Remove year" and save | The card goes away | Works | |
| 5 | Open Analysis and pick a date range | The "Savings rate" section with a donut of Spending, Retirement and Other savings | Works | |
| 6 | Read the rates | The net savings rate, the retirement rate and the other savings rate | Works | |
| 7 | Read the breakdown | A table from gross pay to retirement savings | Works | |
| 8 | Pick a range with a year that has no income | "Add your income in Settings", a link to Settings, and the missing years | Works | |
| 9 | Spend more than the take-home pay | The donut shows 0 for other savings. The table shows the negative amount. | Works | |

## Result

The user sees the share of the net income that goes to each part, for any date range.

## Acceptance criteria

- Spending + retirement savings + other savings = net income.
- A range with a missing year shows no rates.
- The demo data has income for the last calendar year only.

## Gaps to build

- State tax for states other than Massachusetts.
- Income that is not W-2 pay.
