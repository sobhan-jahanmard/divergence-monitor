import { jalali } from "./date";
import type { MarketPrices, PriceRecord } from "./types";

const assets = ["rial", "gold", "usdt", "house"] as const;
export type Asset = (typeof assets)[number];

export type ConversionConfig = {
  houseItemId: string;
  lookbackMonths: number;
  minimumMonths: number;
  minimumAdvantagePct: number;
  maximumHouseAgeDays: number;
  recentWindowDays: number;
  maximumRecentObservationAgeDays: number;
  minimumRialStrengthPct: number;
  costPct: Record<Asset, number>;
};

export const defaultHouseItemName = "هر متر مربع آپارتمان ۱۰۰ متری پیام";
export const defaultConversionConfig: ConversionConfig = {
  houseItemId: "",
  lookbackMonths: 12,
  minimumMonths: 3,
  minimumAdvantagePct: 5,
  maximumHouseAgeDays: 14,
  recentWindowDays: 60,
  maximumRecentObservationAgeDays: 21,
  minimumRialStrengthPct: 2,
  costPct: { rial: 0, gold: 1, usdt: 0.5, house: 3 },
};

type Prices = Record<Asset, number | null>;
type Observation = { day: string; month: number; prices: Prices };
type Rate = { day: string; month: number; logRatio: number };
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

function monthIndex(date: string) {
  const [year, month] = jalali(date, "yyyy/MM").split("/").map(Number);
  return year * 12 + month - 1;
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
    if (rates.at(-1)?.day === row.day) continue;
    const logRatio = logRate(row.prices, from, to);
    if (logRatio !== null)
      rates.push({ day: row.day, month: row.month, logRatio });
  }
  return rates;
}

function referenceRate(
  rates: Rate[],
  currentMonth: number,
  config: ConversionConfig,
) {
  const months = new Map<number, { sum: number; count: number }>();
  for (const { month, logRatio } of rates) {
    if (month >= currentMonth || month < currentMonth - config.lookbackMonths)
      continue;
    const totals = months.get(month) ?? { sum: 0, count: 0 };
    totals.sum += logRatio;
    totals.count++;
    months.set(month, totals);
  }
  if (months.size === 0 || months.size < config.minimumMonths) return null;
  const sum = [...months.values()].reduce(
    (mean, month) => mean + month.sum / month.count,
    0,
  );
  return sum / months.size;
}

function recentRates(
  rates: Rate[],
  currentRate: number,
  today: string,
  houseDate: string | null,
  config: ConversionConfig,
) {
  const anchorDate = houseDate ?? today;
  const [latest, previous] = rates.filter((rate) => rate.day < anchorDate);
  if (
    !latest ||
    !previous ||
    daysBetween(today, latest.day) > config.maximumRecentObservationAgeDays ||
    daysBetween(today, previous.day) > config.recentWindowDays
  )
    return null;

  // A housing route must also hold at the exchange ratio recorded with that house price.
  const aligned = houseDate
    ? rates.find((rate) => rate.day === houseDate)
    : null;
  if (houseDate && !aligned) return null;
  return {
    recentFloor: Math.min(latest.logRatio, previous.logRatio),
    alignedRate: aligned?.logRatio ?? currentRate,
  };
}

export function evaluateConversions(
  records: readonly PriceRecord[],
  market: MarketPrices,
  config: ConversionConfig,
): ConversionSignal[] {
  const ordered = records
    .filter((record) => record.record_date <= market.date)
    .sort((a, b) => compareRecords(b, a));
  const house = ordered.find((record) => record.item_id === config.houseItemId);
  const houseDate = house?.record_date ?? null;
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
  const currentMonth = monthIndex(market.date);
  const history = ordered.map((record) => ({
    day: record.record_date,
    month: monthIndex(record.record_date),
    prices: {
      rial: tomanPerRial,
      gold: record.gold_18k_price_toman,
      usdt: record.usdt_price_toman,
      house: record.item_id === config.houseItemId ? record.price_toman : null,
    },
  }));

  return assets.map((from) => {
    let best: Route | null = null;
    let hasComparableRoute = false;
    let hasUnconfirmedAdvantage = false;
    for (const to of assets) {
      if (from === to) continue;
      const currentRate = logRate(current, from, to);
      if (currentRate === null) continue;
      const rates = pairedRates(history, from, to);
      const reference = referenceRate(rates, currentMonth, config);
      if (reference === null) continue;
      const recent = recentRates(
        rates,
        currentRate,
        market.date,
        from === "house" || to === "house" ? houseDate : null,
        config,
      );
      if (!recent) continue;
      hasComparableRoute = true;

      const costs =
        Math.log1p(-config.costPct[from] / 100) +
        Math.log1p(-config.costPct[to] / 100);
      const advantagePct = Math.expm1(currentRate - reference + costs) * 100;
      if (!clearsThreshold(advantagePct, config.minimumAdvantagePct)) continue;

      // Cashing out needs an actual recent improvement in rial purchasing power.
      // Other destinations can qualify while their favorable valuation persists.
      const confirmed =
        to === "rial"
          ? clearsThreshold(
              Math.expm1(
                recent.recentFloor - Math.max(currentRate, recent.alignedRate),
              ) * 100,
              config.minimumRialStrengthPct,
            )
          : clearsThreshold(
              Math.expm1(
                Math.min(recent.recentFloor, recent.alignedRate) -
                  reference +
                  costs,
              ) * 100,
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
