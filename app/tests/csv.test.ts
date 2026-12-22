import { beforeEach, expect, it } from "vitest";

import { BadRequest } from "@/server/analytics";
import { CsvImportSchema, importCsv } from "@/server/csv";
import { scalar, type Db } from "@/server/db";

import { addAccount, memoryDb } from "./helpers";

const LUNCH_MONEY = `date,payee,amount,currency,category,category group,tags,notes,account,is_income
2026-10-01,Whole Foods,-54.20,usd,Groceries,Food,"home,weekly",,Chase Checking,false
2026-10-02,Coffee,-4.50,usd,Coffee,Food,,,Chase Checking,false
2026-10-02,Coffee,-4.50,usd,Coffee,Food,,,Chase Checking,false
2026-10-15,Employer,3000.00,usd,Paycheck,Income,,,Chase Checking,true
`;

const BANK = `Posted Date,Description,Debit,Credit
10/03/2026,NETFLIX,15.99,
10/04/2026,REFUND,,"$1,005.00"
bad,OOPS,1,
`;

let db: Db;
beforeEach(async () => {
  db = await memoryDb();
});

const run = (text: string, kw: object = {}) => importCsv(db, CsvImportSchema.parse({ csv_text: text, ...kw }));

it("imports the Lunch Money export and skips it the second time", async () => {
  const first = await run(LUNCH_MONEY);
  expect([first.added, first.skipped_duplicates, first.accounts_created]).toEqual([4, 0, ["Chase Checking"]]);
  const again = await run(LUNCH_MONEY);
  expect([again.added, again.skipped_duplicates]).toEqual([0, 4]);

  const txns = await db.query<{ category_group: string; tags: string[]; txn_type: string }>(
    "SELECT * FROM reportable ORDER BY date, id",
  );
  expect(txns.map((t) => t.category_group)).toEqual(["Food", "Food", "Food", "Income"]);
  expect(txns[0].tags).toEqual(["home", "weekly"]);
  expect(txns.at(-1)!.txn_type).toBe("income");
  expect(await scalar(db, "SELECT COUNT(*) FROM sync_runs WHERE source = 'csv'")).toBe(2);
});

it("runs two imports of the same file at the same time, one after the other", async () => {
  const [a, b] = await Promise.all([run(LUNCH_MONEY), run(LUNCH_MONEY)]);
  expect([a.added + b.added, a.skipped_duplicates + b.skipped_duplicates]).toEqual([4, 4]);
  expect(await scalar(db, "SELECT COUNT(*) FROM accounts")).toBe(1);
});

it("reads bank debit and credit columns", async () => {
  const account = await scalar<number>(db, "INSERT INTO accounts (name) VALUES ('Visa') RETURNING id");
  const result = await run(BANK, { account_id: account });
  expect(result.added).toBe(2);
  expect(result.errors).toEqual(["line 4: cannot read date 'bad'"]);
  const amounts = await db.query<{ amount: number }>("SELECT amount FROM transactions ORDER BY date");
  expect(amounts.map((r) => r.amount)).toEqual([-15.99, 1005]);
});

it.each([
  ["payee,amount\nx,1\n", "no date column"],
  ["date,payee\n2026-01-01,x\n", "no amount"],
  ["date,amount\n2026-01-01,1\n", "choose an account"],
  ["when,what\nx,1\n", "Columns: when, what"],
])("rejects an unusable file: %s", async (text, message) => {
  const err = await run(text).catch((e) => e);
  expect(err).toBeInstanceOf(BadRequest);
  expect(err.message).toContain(message);
});

it("flips the sign for positive_is_expense", async () => {
  const account = await scalar<number>(db, "INSERT INTO accounts (name) VALUES ('Amex') RETURNING id");
  await run("date,description,amount\n2026-10-01,Shop,25.00\n", { account_id: account, sign: "positive_is_expense" });
  expect(await scalar(db, "SELECT amount FROM transactions")).toBe(-25);
});

const VENMO = `Account Statement - (@Jane-Doe) ,,,,,,,,,,,,,,,,,,,,,
Account Activity,,,,,,,,,,,,,,,,,,,,,
,ID,Datetime,Type,Status,Note,From,To,Amount (total),Amount (tip),Amount (tax),Amount (fee),Tax Rate,Tax Exempt,Funding Source,Destination,Beginning Balance,Ending Balance,Statement Period Venmo Fees,Terminal Location,Year to Date Venmo Fees,Disclaimer
,,,,,,,,,,,,,,,,$120.00,,,,,
,3956123456789012345,2026-01-05T18:23:45,Payment,Complete,Dinner,Jane Doe,John Smith,- $25.00,,0,,0,,Venmo balance,,,,,Venmo,,
,3956123456789012346,2026-01-07T09:01:12,Payment,Complete,Rent share,Alex Lee,Jane Doe,+ $800.00,,0,,0,,,Venmo balance,,,,Venmo,,
,3956123456789012347,2026-01-09T10:00:00,Standard Transfer,Issued,,,,- $100.00,,0,,0,,Venmo balance,Chase Checking,,,,,,
,,,,,,,,,,,,,,,,,$895.00,$0.00,,$0.00,"In case of errors or questions about your electronic transfers..."
`;

it("keeps Venmo notes, marks bank transfers as transfers, and dedupes on the Venmo ID", async () => {
  await run(VENMO, { account_id: await addAccount(db) });
  const rows = await db.query<{ merchant: string; notes: string; txn_type: string }>(
    "SELECT merchant, notes, txn_type FROM reportable ORDER BY date",
  );
  expect(rows.map((r) => [r.merchant, r.notes, r.txn_type])).toEqual([
    ["John Smith", "Dinner", "expense"],
    ["Alex Lee", "Rent share", "expense"],
    ["(unknown)", null, "transfer"],
  ]);
  const again = await run(VENMO, { account_id: await addAccount(db) });
  expect([again.added, again.skipped_duplicates]).toEqual([0, 3]);
});

const BOFA = `Description,,Summary Amt.
Beginning balance as of 01/01/2026,,"1,000.00"
Total credits,,"2,000.00"
Total debits,,-15.99
Ending balance as of 01/31/2026,,"2,984.01"

Date,Description,Amount,Running Bal.
01/01/2026,Beginning balance as of 01/01/2026,,"1,000.00"
01/02/2026,NETFLIX,-15.99,984.01
01/03/2026,PAYROLL,"2,000.00","2,984.01"
`;

const DISCOVER = "Trans. Date,Post Date,Description,Amount,Category\n01/05/2026,01/06/2026,AMAZON,25.00,Merchandise\n";

const APPLE_CARD = `Transaction Date,Clearing Date,Description,Merchant,Category,Type,Amount (USD),Purchased By
01/05/2026,01/06/2026,APPLE.COM/BILL,Apple Services,Other,Purchase,9.99,Jane Doe
`;

const CASH_APP = `Transaction ID,Date,Transaction Type,Currency,Amount,Fee,Net Amount,Status,Notes,Name of sender/receiver
abc123,2026-01-05 12:34:56 PST,P2P Sent,USD,-$25.00,$0,-$25.00,PAYMENT SENT,Lunch,Sam Park
`;

const PAYPAL = `Date,Time,TimeZone,Name,Type,Status,Currency,Gross,Fee,Net,Transaction ID
01/05/2026,10:00:00,PST,Coffee Shop,General Payment,Completed,USD,-4.50,0.00,-4.50,9XY
`;

const MINT = `Date,Description,Original Description,Amount,Transaction Type,Category,Account Name,Labels,Notes
1/05/2026,Whole Foods,WHOLE FOODS #123,54.20,debit,Groceries,Chase Checking,,
1/15/2026,Employer,EMPLOYER PAYROLL,3000.00,credit,Paycheck,Chase Checking,,
`;

const MINT_ROWS = [["2026-01-05", -54.2, "Whole Foods"], ["2026-01-15", 3000, "Employer"]];

it.each([
  ["Venmo", VENMO, "negative_is_expense", [["2026-01-05", -25, "John Smith"], ["2026-01-07", 800, "Alex Lee"], ["2026-01-09", -100, null]]],
  ["Bank of America", BOFA, "negative_is_expense", [["2026-01-02", -15.99, "NETFLIX"], ["2026-01-03", 2000, "PAYROLL"]]],
  ["Discover", DISCOVER, "positive_is_expense", [["2026-01-05", -25, "AMAZON"]]],
  ["Apple Card", APPLE_CARD, "positive_is_expense", [["2026-01-05", -9.99, "APPLE.COM/BILL"]]],
  ["Cash App", CASH_APP, "negative_is_expense", [["2026-01-05", -25, "Sam Park"]]],
  ["PayPal", PAYPAL, "negative_is_expense", [["2026-01-05", -4.5, "Coffee Shop"]]],
  ["Mint", MINT, "negative_is_expense", MINT_ROWS],
  ["Mint with the sign flipped", MINT, "positive_is_expense", MINT_ROWS],
])("imports a %s export", async (_name, text, sign, expected) => {
  const result = await run(text, { account_id: await addAccount(db), sign });
  expect(result.errors).toEqual([]);
  const rows = await db.query<{ date: string; amount: number; payee_raw: string }>(
    "SELECT date, amount, payee_raw FROM transactions ORDER BY date, id",
  );
  expect(rows.map((r) => [r.date, r.amount, r.payee_raw])).toEqual(expected);
});
