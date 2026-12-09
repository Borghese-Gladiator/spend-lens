import { expect, it } from "vitest";

import { TAX_YEARS, taxFor, taxYear, type TaxInput } from "@/server/tax";

it.each<[number, TaxInput, Partial<ReturnType<typeof taxFor>>]>([
  [2026, { status: "single", gross: 150000, trad_401k: 24500 }, { federal: 18854, social_security: 9300, medicare: 2175, ma: 6275, total: 36604 }],
  [2030, { status: "single", gross: 150000, trad_401k: 24500 }, { federal: 18854, social_security: 9300, medicare: 2175, ma: 6275 }],
  [2026, { status: "married_joint", gross: 150000 }, { federal: 15340 }],
  [2026, { status: "single", gross: 200000 }, { social_security: 11439, medicare: 2900 }],
  [2016, { status: "single", gross: 80000 }, { federal: 14196.25, social_security: 4960, ma: 4080 }],
  [2019, { status: "single", gross: 10000 }, { federal: 0, ma: 505 }],
  [2026, { status: "single", gross: 50000, hsa: 4000 }, { social_security: 2852, medicare: 667, ma: 2300 }],
])("taxFor(%i, %o)", (year, input, expected) => {
  expect(taxFor(year, input)).toMatchObject(expected);
});

it("has every year from 2016 to 2026 and no year before", () => {
  expect(Object.keys(TAX_YEARS).map(Number)).toEqual([...Array(11)].map((_, i) => 2016 + i));
  expect(taxYear(2031)).toBe(TAX_YEARS[2026]);
  expect(() => taxYear(2015)).toThrow();
});
