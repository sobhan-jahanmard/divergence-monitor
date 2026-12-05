import { describe, expect, it } from "vitest";
import {
  defaultConversionConfig,
  evaluateConversions,
  type Asset,
} from "../lib/asset-conversion";
import type { MarketPrices, PriceRecord } from "../lib/types";

const date = "2024-06-10";
const config = {
  ...defaultConversionConfig,
  houseItemId: "home",
  costPct: { rial: 0, gold: 0, usdt: 0, house: 0 },
};
const market: MarketPrices = {
  date,
  gold: { value: 200, source: "tgju-gold", date, current: true },
  currency: { value: 10, source: "nobitex", date, current: true },
};

function record(
  day: string,
  overrides: Partial<PriceRecord> = {},
): PriceRecord {
  return {
    id: day,
    item_id: "home",
    record_date: day,
    price_toman: 1000,
    usdt_price_toman: 10,
    gold_18k_price_toman: 100,
    recorded_by: "sobhan",
    notes: null,
    created_at: `${day}T12:00:00Z`,
    ...overrides,
  };
}

const baseline = [record("2024-03-21"), record("2024-04-21")];
const fullRange = { start: "2024-03-21", end: date };
const baselineRange = { start: "2024-03-21", end: "2024-04-21" };
const recent = [
  record("2024-05-25", { gold_18k_price_toman: 245 }),
  record("2024-06-05", { gold_18k_price_toman: 230 }),
];
const onlyTether = {
  ...config,
  costPct: { ...config.costPct, rial: 75, house: 75 },
};

function signal(
  rows: PriceRecord[],
  from: Asset,
  prices = market,
  settings = config,
  range = fullRange,
) {
  return evaluateConversions(rows, prices, settings, range).find(
    (entry) => entry.from === from,
  );
}

describe("asset conversion signals", () => {
  it("does not interpret long-run housing and tether appreciation as a reason to cash out", () => {
    const rows = [
      ...baseline,
      record("2024-05-25", { price_toman: 2500, usdt_price_toman: 25 }),
      record("2024-06-02", { price_toman: 3100, usdt_price_toman: 31 }),
      record("2024-06-08", { price_toman: 3050, usdt_price_toman: 30.5 }),
    ];
    const today = {
      ...market,
      gold: null,
      currency: { ...market.currency!, value: 30 },
    };
    const results = evaluateConversions(rows, today, config, fullRange);
    expect(results).toHaveLength(4);
    expect(results.every(({ decision }) => decision === "hold")).toBe(true);
    expect(results).toContainEqual({
      from: "usdt",
      decision: "hold",
      reason: "unconfirmed",
    });
    expect(results).toContainEqual({
      from: "house",
      decision: "hold",
      reason: "unconfirmed",
    });
  });

  it("shows advantageous routes from house and tether to gold when neither cash-out qualifies", () => {
    const rows = [
      ...baseline,
      record("2024-05-25", {
        price_toman: 2200,
        usdt_price_toman: 22,
        gold_18k_price_toman: 155,
      }),
      record("2024-06-02", {
        price_toman: 2400,
        usdt_price_toman: 24,
        gold_18k_price_toman: 172,
      }),
      record("2024-06-08", {
        price_toman: 2500,
        usdt_price_toman: 25,
        gold_18k_price_toman: 178,
      }),
    ];
    const today = {
      ...market,
      gold: { ...market.gold!, value: 180 },
      currency: { ...market.currency!, value: 25 },
    };
    expect(
      evaluateConversions(
        rows,
        today,
        {
          ...config,
          costPct: defaultConversionConfig.costPct,
        },
        fullRange,
      ),
    ).toMatchObject([
      { from: "rial", decision: "hold" },
      { from: "gold", decision: "hold" },
      { from: "usdt", decision: "convert", route: { to: "gold" } },
      { from: "house", decision: "convert", route: { to: "gold" } },
    ]);
  });

  it("uses an inclusive selected range and evaluates even when only one older record matches", () => {
    const older = record("2020-03-21");
    const rows = [older, ...recent];
    expect(
      signal(rows, "gold", market, onlyTether, {
        start: older.record_date,
        end: older.record_date,
      }),
    ).toMatchObject({
      decision: "convert",
      route: { to: "usdt", advantagePct: expect.closeTo(100) },
    });
    expect(
      signal(rows, "gold", market, onlyTether, {
        start: recent[0].record_date,
        end: recent[1].record_date,
      }),
    ).toMatchObject({
      decision: "hold",
      reason: "below-threshold",
    });
  });

  it("charges both sides before evaluating the advantage threshold", () => {
    const expensive = {
      ...onlyTether,
      costPct: { ...onlyTether.costPct, gold: 10, usdt: 10 },
    };
    expect(
      signal(
        [...baseline, ...recent],
        "gold",
        market,
        {
          ...expensive,
          minimumAdvantagePct: 62,
        },
        baselineRange,
      ),
    ).toMatchObject({
      decision: "convert",
      route: { to: "usdt", advantagePct: expect.closeTo(62) },
    });
    expect(
      signal(
        [...baseline, ...recent],
        "gold",
        market,
        {
          ...expensive,
          minimumAdvantagePct: 65,
        },
        baselineRange,
      ),
    ).toMatchObject({
      decision: "hold",
      reason: "below-threshold",
    });
  });

  it("can prefer housing when both live and same-day recorded prices support it", () => {
    const latest = record("2024-06-08", { gold_18k_price_toman: 190 });
    const unrelated = record("2024-06-09", {
      item_id: "other",
      price_toman: 10,
      gold_18k_price_toman: null,
    });
    const onlyHouse = {
      ...config,
      costPct: { ...config.costPct, rial: 75, usdt: 75 },
    };
    const rows = [...baseline, ...recent, latest, unrelated];
    expect(
      signal(rows, "gold", market, onlyHouse, baselineRange),
    ).toMatchObject({
      decision: "convert",
      route: { to: "house" },
    });
    expect(
      signal(
        [...baseline, ...recent, { ...latest, gold_18k_price_toman: 100 }],
        "gold",
        market,
        onlyHouse,
        baselineRange,
      ),
    ).toMatchObject({
      decision: "hold",
      reason: "unconfirmed",
    });
  });

  it("uses the latest eligible observation inside the range to confirm improving cash purchasing power", () => {
    const settings = {
      ...config,
      costPct: { ...config.costPct, house: 75, usdt: 75 },
    };
    const rows = [
      ...baseline,
      ...recent,
      record("2024-06-09", { gold_18k_price_toman: 195 }),
    ];
    expect(
      signal(rows, "gold", market, settings, {
        ...fullRange,
        end: "2024-06-05",
      }),
    ).toMatchObject({
      decision: "convert",
      route: { to: "rial" },
    });
    expect(signal(rows, "gold", market, settings)).toMatchObject({
      decision: "hold",
      reason: "unconfirmed",
    });
  });

  it("ignores stale quotes, a USD fallback, and an outdated housing valuation", () => {
    const prices = {
      ...market,
      gold: { ...market.gold!, current: false },
      currency: { ...market.currency!, source: "tgju-usd" as const },
    };
    const rows = [...baseline, ...recent];
    const results = evaluateConversions(
      rows,
      prices,
      {
        ...config,
        maximumHouseAgeDays: 2,
      },
      fullRange,
    );
    expect(
      results.every(
        (entry) => entry.decision === "hold" && entry.reason === "insufficient",
      ),
    ).toBe(true);
  });

  it("includes every valid same-day observation in the current month", () => {
    const day = "2024-06-05";
    const rows = [
      ...baseline,
      record(day, { id: "first", gold_18k_price_toman: 100 }),
      record(day, { id: "second", gold_18k_price_toman: 225 }),
      record(day, { id: "missing", gold_18k_price_toman: null }),
    ];
    expect(
      signal(rows, "gold", market, onlyTether, { start: day, end: day }),
    ).toMatchObject({
      decision: "convert",
      route: { to: "usdt", advantagePct: expect.closeTo(100 / 3) },
    });
  });

  it("does not fall back to other history for an empty chart or date range", () => {
    for (const range of [null, { start: "2023-03-21", end: "2023-04-21" }]) {
      expect(
        evaluateConversions([...baseline, ...recent], market, config, range),
      ).toMatchObject(
        ["rial", "gold", "usdt", "house"].map((from) => ({
          from,
          decision: "hold",
          reason: "insufficient",
        })),
      );
    }
  });
});
