import { describe, expect, it } from "vitest";
import {
  defaultConversionConfig,
  evaluateConversions,
} from "../lib/asset-conversion";
import type { MarketPrices, PriceRecord } from "../lib/types";

const date = "2024-05-25";
const config = {
  ...defaultConversionConfig,
  houseItemId: "home",
  minimumMonths: 2,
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

const history = [
  record("2024-03-21"),
  record("2024-04-21"),
  record("2024-05-24", { gold_18k_price_toman: 300 }),
];

describe("asset conversion signals", () => {
  it("compares all four holdings and excludes the current Jalali month from the benchmark", () => {
    const result = evaluateConversions(history, market, config);
    expect(result.houseIsCurrent).toBe(true);
    expect(
      result.signals.map(({ from, decision }) => [from, decision]),
    ).toEqual([
      ["rial", "hold"],
      ["gold", "convert"],
      ["usdt", "hold"],
      ["house", "hold"],
    ]);
    const gold = result.signals.find(({ from }) => from === "gold")!;
    expect(gold.evaluated).toBe(3);
    expect(gold.best?.months).toBe(2);
    expect(gold.best?.advantagePct).toBeCloseTo(100);
  });

  it("can signal buying the configured property when it has the best net historical advantage", () => {
    const rows = [
      ...history,
      record("2024-05-25", { price_toman: 800 }),
      record("2024-05-25", { item_id: "other", price_toman: 100 }),
    ];
    const result = evaluateConversions(rows, market, config);
    expect(result.signals.find(({ from }) => from === "gold")).toMatchObject({
      decision: "convert",
      best: { to: "house" },
    });
    expect(
      result.signals.find(({ from }) => from === "gold")?.best?.advantagePct,
    ).toBeCloseTo(150);
  });

  it("applies both sides' costs and holds when no route clears the configured margin", () => {
    const noHouseOrRial = {
      ...config,
      costPct: { rial: 50, house: 50, gold: 10, usdt: 10 },
      minimumAdvantagePct: 65,
    };
    const result = evaluateConversions(history, market, noHouseOrRial);
    const gold = result.signals.find(({ from }) => from === "gold");
    expect(gold).toMatchObject({ decision: "hold", best: { to: "usdt" } });
    expect(gold?.best?.advantagePct).toBeCloseTo(62);
  });

  it("excludes stale property and a USD fallback while still evaluating fresh gold against rial", () => {
    const result = evaluateConversions(
      history,
      {
        ...market,
        currency: { ...market.currency!, source: "tgju-usd" },
      },
      { ...config, maximumHouseAgeDays: 0 },
    );
    expect(result.houseIsCurrent).toBe(false);
    expect(result.signals).toMatchObject([
      { from: "rial", evaluated: 1 },
      { from: "gold", evaluated: 1 },
      { from: "usdt", decision: "insufficient" },
      { from: "house", decision: "insufficient" },
    ]);
  });

  it("uses the last valid same-day pair and requires the configured number of observed months", () => {
    const rows = [
      record("2024-03-21", {
        gold_18k_price_toman: 50,
        created_at: "2024-03-21T08:00:00Z",
      }),
      ...history,
      record("2024-03-21", {
        gold_18k_price_toman: null,
        created_at: "2024-03-21T19:00:00Z",
      }),
    ];
    const gold = evaluateConversions(rows, market, config).signals.find(
      ({ from }) => from === "gold",
    );
    expect(gold?.best?.advantagePct).toBeCloseTo(100);
    expect(
      evaluateConversions(rows, market, {
        ...config,
        minimumMonths: 3,
      }).signals.every((signal) => signal.decision === "insufficient"),
    ).toBe(true);
  });
});
