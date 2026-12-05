import { describe, it, expect, vi } from "vitest";
import {
  aggregate,
  averagePrice,
  convert,
  latestChange,
  pageNumber,
  percentChange,
} from "../lib/metrics";
import { gregorian, jalali, tehranToday, today } from "../lib/date";
import { priceSchema, idSchema, itemNameSchema } from "../lib/validations";
import type { PriceRecord } from "../lib/types";
const record = (
  date: string,
  apartment: number,
  usdt: number | null,
  gold: number | null,
): PriceRecord => ({
  id: "e3f4935a-245a-4ff1-99f9-609242a7a828",
  item_id: "5c38ab35-1d3c-4bbd-a9e6-a333482487e9",
  record_date: date,
  price_toman: apartment,
  usdt_price_toman: usdt,
  gold_18k_price_toman: gold,
  recorded_by: "sobhan",
  notes: null,
  created_at: "2026-01-01T00:00:00Z",
});
describe("financial calculations", () => {
  it("averages valid monthly prices, excluding months without that rate", () => {
    const rows = [
      record("2024-03-20", 100, 10, null),
      record("2024-03-21", 300, 20, 30),
      record("2024-04-20", 600, null, 20),
      record("2024-05-21", 100, null, null),
    ];
    expect(averagePrice(rows, "usdt")).toBe(12.5);
    expect(averagePrice(rows, "gold")).toBe(20);
    expect(averagePrice([], "usdt")).toBeNull();
    expect(averagePrice([rows[0]], "gold")).toBeNull();
  });
  it("gives a month with 1000 observations the same weight as a month with one", () => {
    const firstMonth = record("2024-03-20", 100, 10, 20);
    const lastMonth = record("2024-04-20", 900, 10, 20);
    const rows = [
      firstMonth,
      ...Array.from({ length: 1000 }, () => ({ ...lastMonth })),
    ];
    for (const metric of ["usdt", "gold"] as const) {
      expect(averagePrice(rows, metric)).toBeCloseTo(
        averagePrice([firstMonth, lastMonth], metric)!,
      );
    }
    expect(averagePrice(rows, "usdt")).toBeCloseTo(50);
    expect(averagePrice(rows, "gold")).toBeCloseTo(25);
  });
  it("weights Jalali months equally across Gregorian month boundaries", () => {
    const rows = [
      record("2024-03-20", 100, 10, 20),
      record("2024-04-19", 300, 10, 20),
      record("2024-04-20", 1000, 10, 20),
    ];
    expect(averagePrice(rows, "usdt")).toBe(60);
    expect(averagePrice(rows, "gold")).toBe(30);
  });
  it("converts each record and preserves missing rates", () => {
    expect(convert(record("2024-03-20", 10000000, 50000, null))).toMatchObject({
      toman: 10000000,
      usdt: 200,
      gold: null,
    });
  });
  it("averages conversions rather than dividing averages", () => {
    const p = aggregate(
      [record("2024-03-20", 100, 10, null), record("2024-03-21", 300, 20, 30)],
      "monthly",
    );
    expect(p).toHaveLength(1);
    expect(p[0]).toMatchObject({ toman: 200, usdt: 12.5, gold: 10 });
  });
  it("keeps entirely missing metrics null", () => {
    expect(
      aggregate([record("2024-03-20", 100, null, null)], "yearly")[0].usdt,
    ).toBeNull();
  });
  it("derives gold in USDT from each same-record pair before averaging", () => {
    const rows = [
      record("2024-03-20", 300, 10, 30),
      record("2024-03-20", 400, 20, 100),
      record("2024-03-21", 200, null, 50),
      record("2024-03-22", 600, 40, null),
    ];
    expect(aggregate(rows, "daily").map((point) => point.goldUsdt)).toEqual([3, 5, null, null]);
    expect(aggregate(rows, "monthly")[0].goldUsdt).toBe(4);
    expect(averagePrice(rows, "goldUsdt")).toBe(4);
  });
  it("uses previous valid value across missing records", () => {
    const p = aggregate(
      [
        record("2024-03-20", 100, 10, null),
        record("2024-03-21", 200, null, null),
        record("2024-03-22", 300, 20, null),
      ],
      "daily",
    );
    expect(latestChange(p, "usdt")).toEqual({ latest: 15, change: 50 });
  });
  it("reports signed endpoint changes and requires both comparison values", () => {
    expect(percentChange(100, 150)).toBe(50);
    expect(percentChange(100, 75)).toBe(-25);
    expect(percentChange(100, 100)).toBe(0);
    expect(percentChange(100, null)).toBeNull();
    expect(percentChange(null, 100)).toBeNull();
    expect(percentChange(0, 100)).toBeNull();
  });
  it("retains daily gaps and sorts chronologically", () => {
    const p = aggregate(
      [
        record("2024-03-22", 200, null, null),
        record("2024-03-20", 100, 10, null),
      ],
      "daily",
    );
    expect(p.map((v) => v.label)).toEqual(["1403/01/01", "1403/01/03"]);
    expect(p[1].usdt).toBeNull();
  });
  it("keeps multiple observations on one date", () => {
    const rows = [
      record("2024-03-20", 100, 10, null),
      record("2024-03-20", 200, 20, null),
    ];
    expect(aggregate(rows, "daily").map((p) => p.toman)).toEqual([100, 200]);
    expect(aggregate(rows, "monthly")[0].toman).toBe(150);
  });
  it("links each daily point to its own inputs even on duplicate dates", () => {
    const first = {
      ...record("2024-03-20", 100, 10, null),
      id: "first",
      notes: "توضیح نقطهٔ اول",
    };
    const second = { ...record("2024-03-20", 200, 20, 30), id: "second" };
    const points = aggregate([first, second], "daily");
    expect(points[0].records).toEqual([first]);
    expect(points[1].records).toEqual([second]);
  });
  it("includes only the contributing records in each Jalali period", () => {
    const first = record("2024-03-20", 100, 10, null);
    const second = record("2024-03-21", 200, null, 30);
    const nextMonth = record("2024-04-20", 300, 20, 40);
    const nextYear = record("2025-03-21", 400, 30, 50);
    const rows = [nextYear, second, nextMonth, first];
    expect(aggregate(rows, "monthly").map((point) => point.records)).toEqual([
      [first, second],
      [nextMonth],
      [nextYear],
    ]);
    expect(aggregate(rows, "yearly").map((point) => point.records)).toEqual([
      [first, second, nextMonth],
      [nextYear],
    ]);
  });
});
describe("Jalali boundaries", () => {
  it("round trips Gregorian storage dates", () => {
    expect(jalali("2024-03-20")).toBe("1403/01/01");
    expect(gregorian("1403/01/01")).toBe("2024-03-20");
  });
  it("groups across Nowruz into separate years", () => {
    const rows = [
      record("2024-03-19", 100, null, null),
      record("2024-03-20", 200, null, null),
    ];
    expect(aggregate(rows, "yearly").map((p) => p.label)).toEqual([
      "1402",
      "1403",
    ]);
    expect(aggregate(rows, "monthly").map((p) => p.label)).toEqual([
      "1402/12",
      "1403/01",
    ]);
  });
  it("rejects impossible and unpadded dates", () => {
    expect(gregorian("1403/13/01")).toBeNull();
    expect(gregorian("1402/12/30")).toBeNull();
    expect(gregorian("1403/1/1")).toBeNull();
  });
});
describe("validation", () => {
  const valid = {
    itemId: "5c38ab35-1d3c-4bbd-a9e6-a333482487e9",
    date: "1403/01/01",
    price: "10,000,000",
    usdt: "",
    gold: "",
  };
  it("stores blank rates as null and accepts Persian digits", () => {
    expect(priceSchema.parse({ ...valid, price: "۱۰٬۰۰۰٬۰۰۰" })).toEqual({
      itemId: valid.itemId,
      date: "1403/01/01",
      price: 10000000,
      usdt: null,
      gold: null,
      notes: null,
    });
  });
  it.each(["0", "-1", "1.5", "1e9", "9007199254740992", "abc", ""])(
    "rejects invalid required money %s",
    (price) => {
      expect(priceSchema.safeParse({ ...valid, price }).success).toBe(false);
    },
  );
  it("rejects invalid optional rates and IDs", () => {
    expect(priceSchema.safeParse({ ...valid, usdt: "0" }).success).toBe(false);
    expect(idSchema.safeParse("not-an-id").success).toBe(false);
  });
  it("trims notes, keeps line breaks and rejects oversized descriptions", () => {
    expect(
      priceSchema.parse({ ...valid, notes: "  یادداشت\nخط دوم  " }).notes,
    ).toBe("یادداشت\nخط دوم");
    expect(priceSchema.parse({ ...valid, notes: " \n\t " }).notes).toBeNull();
    expect(
      priceSchema.safeParse({ ...valid, notes: "ا".repeat(2001) }).success,
    ).toBe(false);
  });
  it("requires a selected item and validates new names", () => {
    expect(priceSchema.safeParse({ ...valid, itemId: "" }).success).toBe(false);
    expect(
      priceSchema.safeParse({ ...valid, itemId: "ملک مسکونی پیام" }).success,
    ).toBe(false);
    expect(itemNameSchema.safeParse("   ").success).toBe(false);
    expect(itemNameSchema.parse("  ملک مسکونی پیام  ")).toBe("ملک مسکونی پیام");
  });
  it("rejects future dates using Tehran's day boundary", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-10-20T20:29:59Z"));
      expect(tehranToday()).toBe("2026-10-20");
      expect(today()).toBe("1405/07/28");
      expect(
        priceSchema.safeParse({ ...valid, date: "1405/07/29" }).success,
      ).toBe(false);
      expect(
        priceSchema.safeParse({ ...valid, date: "1405/07/28" }).success,
      ).toBe(true);
      vi.setSystemTime(new Date("2026-10-20T20:30:00Z"));
      expect(tehranToday()).toBe("2026-10-21");
      expect(
        priceSchema.safeParse({ ...valid, date: "1405/07/29" }).success,
      ).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
  it.each([undefined, "0", "-2", "1.5", "oops", ["2"], "9007199254740992"])(
    "normalizes invalid pagination %s",
    (value) => {
      expect(pageNumber(value)).toBe(1);
    },
  );
  it("accepts valid page", () => expect(pageNumber("2")).toBe(2));
});
