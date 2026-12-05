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

const baseline = [record("2024-03-21"), record("2024-04-21")];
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
) {
  return evaluateConversions(rows, prices, settings).find(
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
    const results = evaluateConversions(rows, today, config);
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

  it("shows persistent routes from house and tether to gold when neither cash-out qualifies", () => {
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
      evaluateConversions(rows, today, {
        ...config,
        costPct: defaultConversionConfig.costPct,
      }),
    ).toMatchObject([
      { from: "rial", decision: "hold" },
      { from: "gold", decision: "hold" },
      { from: "usdt", decision: "convert", route: { to: "gold" } },
      { from: "house", decision: "convert", route: { to: "gold" } },
    ]);
  });

  it("uses two recent dates to confirm a destination and excludes the current month from valuation", () => {
    const rows = [...baseline, ...recent];
    const gold = signal(rows, "gold", market, onlyTether);
    expect(gold).toMatchObject({
      decision: "convert",
      route: { to: "usdt", advantagePct: expect.closeTo(100) },
    });
    const oneWithoutAnEdge = { ...recent[0], gold_18k_price_toman: 100 };
    expect(
      signal(
        [...baseline, oneWithoutAnEdge, recent[1]],
        "gold",
        market,
        onlyTether,
      ),
    ).toMatchObject({
      decision: "hold",
      reason: "unconfirmed",
    });
  });

  it("charges both sides before evaluating the advantage threshold", () => {
    const expensive = {
      ...onlyTether,
      costPct: { ...onlyTether.costPct, gold: 10, usdt: 10 },
    };
    expect(
      signal([...baseline, ...recent], "gold", market, {
        ...expensive,
        minimumAdvantagePct: 62,
      }),
    ).toMatchObject({
      decision: "convert",
      route: { to: "usdt", advantagePct: expect.closeTo(62) },
    });
    expect(
      signal([...baseline, ...recent], "gold", market, {
        ...expensive,
        minimumAdvantagePct: 65,
      }),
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
    expect(signal(rows, "gold", market, onlyHouse)).toMatchObject({
      decision: "convert",
      route: { to: "house" },
    });
    expect(
      signal(
        [...baseline, ...recent, { ...latest, gold_18k_price_toman: 100 }],
        "gold",
        market,
        onlyHouse,
      ),
    ).toMatchObject({
      decision: "hold",
      reason: "unconfirmed",
    });
  });

  it("can signal cash when its relative improvement is confirmed on both dates", () => {
    const settings = {
      ...config,
      costPct: { ...config.costPct, house: 75, usdt: 75 },
    };
    expect(
      signal([...baseline, ...recent], "gold", market, settings),
    ).toMatchObject({ decision: "convert", route: { to: "rial" } });
  });

  it("ignores stale quotes, a USD fallback, and an outdated housing valuation", () => {
    const prices = {
      ...market,
      gold: { ...market.gold!, current: false },
      currency: { ...market.currency!, source: "tgju-usd" as const },
    };
    const rows = [...baseline, ...recent];
    const results = evaluateConversions(rows, prices, {
      ...config,
      maximumHouseAgeDays: 2,
    });
    expect(
      results.every(
        (entry) => entry.decision === "hold" && entry.reason === "insufficient",
      ),
    ).toBe(true);
  });

  it("uses the latest valid same-day pair and requires distinct recent dates", () => {
    const [earlier, latest] = recent;
    const rows = [
      ...baseline,
      earlier,
      {
        ...latest,
        id: "old",
        gold_18k_price_toman: 100,
        created_at: "2024-06-05T08:00:00Z",
      },
      latest,
      {
        ...latest,
        id: "missing",
        gold_18k_price_toman: null,
        created_at: "2024-06-05T18:00:00Z",
      },
    ];
    expect(signal(rows, "gold", market, onlyTether)).toMatchObject({
      decision: "convert",
      route: { to: "usdt" },
    });
    expect(
      signal(
        rows.filter((row) => row !== earlier),
        "gold",
        market,
        { ...onlyTether, recentWindowDays: 25 },
      ),
    ).toMatchObject({
      decision: "hold",
      reason: "insufficient",
    });
    expect(
      signal(rows, "gold", market, { ...onlyTether, minimumMonths: 3 }),
    ).toMatchObject({
      decision: "hold",
      reason: "insufficient",
    });
  });
});
