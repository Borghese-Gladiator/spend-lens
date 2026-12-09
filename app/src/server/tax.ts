export const STATUSES = ["single", "married_joint", "head_of_household"] as const;
export type Status = (typeof STATUSES)[number];

export interface TaxYear {
  wage_base: number;
  ma_rate: number;
  source: string;
  status: Record<Status, { deduction: number; brackets: [upTo: number, rate: number][] }>;
}

const PRE_TCJA = [0.1, 0.15, 0.25, 0.28, 0.33, 0.35, 0.396];
const TCJA = [0.1, 0.12, 0.22, 0.24, 0.32, 0.35, 0.37];

type Row = [deduction: number, ...cutoffs: number[]];

function year(rates: number[], wage_base: number, ma_rate: number, source: string, rows: Record<Status, Row>): TaxYear {
  const status = Object.fromEntries(
    Object.entries(rows).map(([s, [deduction, ...cutoffs]]) => [
      s,
      { deduction, brackets: rates.map((rate, i) => [cutoffs[i] ?? Infinity, rate]) },
    ]),
  ) as TaxYear["status"];
  return { wage_base, ma_rate, source, status };
}

const irs = (n: string) => `https://www.irs.gov/pub/irs-drop/rp-${n}.pdf`;

export const TAX_YEARS: Record<number, TaxYear> = {
  2016: year(PRE_TCJA, 118500, 0.051, irs("15-53"), {
    single: [6300, 9275, 37650, 91150, 190150, 413350, 415050],
    married_joint: [12600, 18550, 75300, 151900, 231450, 413350, 466950],
    head_of_household: [9300, 13250, 50400, 130150, 210800, 413350, 441000],
  }),
  2017: year(PRE_TCJA, 127200, 0.051, irs("16-55"), {
    single: [6350, 9325, 37950, 91900, 191650, 416700, 418400],
    married_joint: [12700, 18650, 75900, 153100, 233350, 416700, 470700],
    head_of_household: [9350, 13350, 50800, 131200, 212500, 416700, 444550],
  }),
  2018: year(TCJA, 128400, 0.051, irs("18-18"), {
    single: [12000, 9525, 38700, 82500, 157500, 200000, 500000],
    married_joint: [24000, 19050, 77400, 165000, 315000, 400000, 600000],
    head_of_household: [18000, 13600, 51800, 82500, 157500, 200000, 500000],
  }),
  2019: year(TCJA, 132900, 0.0505, irs("18-57"), {
    single: [12200, 9700, 39475, 84200, 160725, 204100, 510300],
    married_joint: [24400, 19400, 78950, 168400, 321450, 408200, 612350],
    head_of_household: [18350, 13850, 52850, 84200, 160700, 204100, 510300],
  }),
  2020: year(TCJA, 137700, 0.05, irs("19-44"), {
    single: [12400, 9875, 40125, 85525, 163300, 207350, 518400],
    married_joint: [24800, 19750, 80250, 171050, 326600, 414700, 622050],
    head_of_household: [18650, 14100, 53700, 85500, 163300, 207350, 518400],
  }),
  2021: year(TCJA, 142800, 0.05, irs("20-45"), {
    single: [12550, 9950, 40525, 86375, 164925, 209425, 523600],
    married_joint: [25100, 19900, 81050, 172750, 329850, 418850, 628300],
    head_of_household: [18800, 14200, 54200, 86350, 164900, 209400, 523600],
  }),
  2022: year(TCJA, 147000, 0.05, irs("21-45"), {
    single: [12950, 10275, 41775, 89075, 170050, 215950, 539900],
    married_joint: [25900, 20550, 83550, 178150, 340100, 431900, 647850],
    head_of_household: [19400, 14650, 55900, 89050, 170050, 215950, 539900],
  }),
  2023: year(TCJA, 160200, 0.05, irs("22-38"), {
    single: [13850, 11000, 44725, 95375, 182100, 231250, 578125],
    married_joint: [27700, 22000, 89450, 190750, 364200, 462500, 693750],
    head_of_household: [20800, 15700, 59850, 95350, 182100, 231250, 578100],
  }),
  2024: year(TCJA, 168600, 0.05, irs("23-34"), {
    single: [14600, 11600, 47150, 100525, 191950, 243725, 609350],
    married_joint: [29200, 23200, 94300, 201050, 383900, 487450, 731200],
    head_of_household: [21900, 16550, 63100, 100500, 191950, 243700, 609350],
  }),
  2025: year(TCJA, 176100, 0.05, irs("24-40"), {
    single: [15750, 11925, 48475, 103350, 197300, 250525, 626350],
    married_joint: [31500, 23850, 96950, 206700, 394600, 501050, 751600],
    head_of_household: [23625, 17000, 64850, 103350, 197300, 250500, 626350],
  }),
  2026: year(TCJA, 184500, 0.05, irs("25-32"), {
    single: [16100, 12400, 50400, 105700, 201775, 256225, 640600],
    married_joint: [32200, 24800, 100800, 211400, 403550, 512450, 768700],
    head_of_household: [24150, 17700, 67450, 105700, 201775, 256200, 640600],
  }),
};

const FIRST = 2016;
const LAST = 2026;

export function taxYear(y: number): TaxYear {
  if (y < FIRST) throw new Error(`no tax data before ${FIRST}`);
  return TAX_YEARS[Math.min(y, LAST)];
}

export const cents = (x: number) => Math.round(x * 100) / 100;

export interface TaxInput {
  status: Status;
  gross: number;
  trad_401k?: number;
  hsa?: number;
}

export function taxFor(y: number, { status, gross, trad_401k = 0, hsa = 0 }: TaxInput) {
  const t = taxYear(y);
  const { deduction, brackets } = t.status[status];
  const taxable = Math.max(0, gross - trad_401k - hsa - deduction);
  let federal = 0;
  let lower = 0;
  for (const [upTo, rate] of brackets) {
    if (taxable > lower) federal += (Math.min(taxable, upTo) - lower) * rate;
    lower = upTo;
  }
  const fica = Math.max(0, gross - hsa);
  const out = {
    federal: cents(federal),
    social_security: cents(0.062 * Math.min(fica, t.wage_base)),
    medicare: cents(0.0145 * fica),
    ma: cents(t.ma_rate * Math.max(0, gross - trad_401k - hsa)),
  };
  return { ...out, total: cents(out.federal + out.social_security + out.medicare + out.ma) };
}
