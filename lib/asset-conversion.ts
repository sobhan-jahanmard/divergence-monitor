import { isInDateRange, jalali, type DateRange } from "./date";
import type { MarketPrices, PriceRecord } from "./types";

const assets = ["rial", "gold", "usdt", "house"] as const;
export type Asset = (typeof assets)[number];

export type ConversionConfig = {
  houseItemId: string;
  minimumAdvantagePct: number;
  maximumHouseAgeDays: number;
  minimumRialStrengthPct: number;
  costPct: Record<Asset, number>;
};

export const defaultHouseItemName = "هر متر مربع آپارتمان ۱۰۰ متری پیام";
export const defaultConversionConfig: ConversionConfig = {
  houseItemId: "",
  minimumAdvantagePct: 5,
  maximumHouseAgeDays: 14,
  minimumRialStrengthPct: 2,
  costPct: { rial: 0, gold: 1, usdt: 0.5, house: 3 },
};

export function conversionCosts(
  costPct: ConversionConfig["costPct"],
  from: Asset,
  to: Asset,
) {
  const sellPct = costPct[from];
  const buyPct = costPct[to];
  const totalPct = sellPct + buyPct - (sellPct * buyPct) / 100;
  return { sellPct, buyPct, totalPct };
}

type Prices = Record<Asset, number | null>;
type Observation = { day: string; month: string; prices: Prices };
type Rate = { day: string; month: string; logRatio: number };
type Route = { to: Asset; advantagePct: number };
export type ConversionSignal = { from: Asset } & (
  | { decision: "convert"; route: Route }
  | {
      decision: "hold";
      reason: "below-threshold" | "unconfirmed" | "insufficient";
    }
);

const tomanPerRial = 0.1;

function compareRecords(a: PriceRecord, b: PriceRecord) {
  return (
    a.record_date.localeCompare(b.record_date) ||
    a.created_at.localeCompare(b.created_at) ||
    a.id.localeCompare(b.id)
  );
}

function daysBetween(later: string, earlier: string) {
  return (Date.parse(later) - Date.parse(earlier)) / 86_400_000;
}

function logRate(prices: Prices, from: Asset, to: Asset) {
  const source = prices[from];
  const target = prices[to];
  return source !== null && source > 0 && target !== null && target > 0
    ? Math.log(source / target)
    : null;
}

function pairedRates(history: Observation[], from: Asset, to: Asset) {
  const rates: Rate[] = [];
  for (const row of history) {
    const logRatio = logRate(row.prices, from, to);
    if (logRatio !== null)
      rates.push({ day: row.day, month: row.month, logRatio });
  }
  return rates;
}

function referenceRate(rates: Rate[]) {
  if (rates.length === 0) return null;
  const months = new Map<string, { sum: number; count: number }>();
  for (const { month, logRatio } of rates) {
    const totals = months.get(month) ?? { sum: 0, count: 0 };
    totals.sum += logRatio;
    totals.count++;
    months.set(month, totals);
  }
  const sum = [...months.values()].reduce(
    (mean, month) => mean + month.sum / month.count,
    0,
  );
  return sum / months.size;
}

function recordedPrices(record: PriceRecord, houseItemId: string): Prices {
  return {
    rial: tomanPerRial,
    gold: record.gold_18k_price_toman,
    usdt: record.usdt_price_toman,
    house: record.item_id === houseItemId ? record.price_toman : null,
  };
}

export function evaluateConversions(
  records: readonly PriceRecord[],
  market: MarketPrices,
  config: ConversionConfig,
  historyRange: DateRange | null,
): ConversionSignal[] {
  const ordered = records
    .filter((record) => record.record_date <= market.date)
    .sort((a, b) => compareRecords(b, a));
  const house = ordered.find((record) => record.item_id === config.houseItemId);
  const housePrices = house ? recordedPrices(house, config.houseItemId) : null;
  const current: Prices = {
    rial: tomanPerRial,
    gold:
      market.gold?.current && market.gold.date === market.date
        ? market.gold.value
        : null,
    usdt:
      market.currency?.current &&
      market.currency.date === market.date &&
      market.currency.source !== "tgju-usd"
        ? market.currency.value
        : null,
    house:
      house &&
      daysBetween(market.date, house.record_date) <= config.maximumHouseAgeDays
        ? house.price_toman
        : null,
  };
  const history = historyRange
    ? ordered
        .filter((record) => isInDateRange(record.record_date, historyRange))
        .map((record) => ({
          day: record.record_date,
          month: jalali(record.record_date, "yyyy/MM"),
          prices: recordedPrices(record, config.houseItemId),
        }))
    : [];

  return assets.map((from) => {
    let best: Route | null = null;
    let hasComparableRoute = false;
    let hasUnconfirmedAdvantage = false;
    for (const to of assets) {
      if (from === to) continue;
      const currentRate = logRate(current, from, to);
      if (currentRate === null) continue;
      const rates = pairedRates(history, from, to);
      const reference = referenceRate(rates);
      if (reference === null) continue;
      const includesHouse = from === "house" || to === "house";
      const alignedRate =
        includesHouse && housePrices
          ? logRate(housePrices, from, to)
          : currentRate;
      if (alignedRate === null) continue;
      hasComparableRoute = true;

      const costs = Math.log1p(
        -conversionCosts(config.costPct, from, to).totalPct / 100,
      );
      const advantagePct = Math.expm1(currentRate - reference + costs) * 100;
      if (!clearsThreshold(advantagePct, config.minimumAdvantagePct)) continue;

      // Cashing out still needs a relative improvement over the latest prior quote in the selected range.
      const valuationDate =
        includesHouse && house ? house.record_date : market.date;
      const lastPrior =
        to === "rial"
          ? rates.find((rate) => rate.day < valuationDate)
          : undefined;
      const confirmed =
        to === "rial"
          ? lastPrior &&
            clearsThreshold(
              Math.expm1(
                lastPrior.logRatio - Math.max(currentRate, alignedRate),
              ) * 100,
              config.minimumRialStrengthPct,
            )
          : clearsThreshold(
              Math.expm1(alignedRate - reference + costs) * 100,
              config.minimumAdvantagePct,
            );
      if (!confirmed) {
        hasUnconfirmedAdvantage = true;
        continue;
      }
      if (!best || advantagePct > best.advantagePct)
        best = { to, advantagePct };
    }
    if (best) return { from, decision: "convert", route: best };
    const reason = hasUnconfirmedAdvantage
      ? "unconfirmed"
      : hasComparableRoute
        ? "below-threshold"
        : "insufficient";
    return { from, decision: "hold", reason };
  });
}

function clearsThreshold(change: number, minimum: number) {
  return change > 1e-9 && change + 1e-9 >= minimum;
}
