import { z } from "zod";
import { jalali } from "./date";
import type { MarketPrices, PriceRecord } from "./types";

export const assets = ["rial", "gold", "usdt", "house"] as const;
export type Asset = (typeof assets)[number];

const cost = z.number().min(0).max(99);
export const conversionConfigSchema = z
  .object({
    houseItemId: z.string(),
    lookbackMonths: z.number().int().min(1).max(120),
    minimumMonths: z.number().int().min(1).max(120),
    minimumAdvantagePct: z.number().min(0).max(100),
    maximumHouseAgeDays: z.number().int().min(0).max(365),
    costPct: z.object({ rial: cost, gold: cost, usdt: cost, house: cost }),
  })
  .refine((config) => config.minimumMonths <= config.lookbackMonths);

export type ConversionConfig = z.infer<typeof conversionConfigSchema>;

export const defaultConversionConfig: ConversionConfig = {
  houseItemId: "",
  lookbackMonths: 12,
  minimumMonths: 3,
  minimumAdvantagePct: 5,
  maximumHouseAgeDays: 30,
  costPct: { rial: 0, gold: 1, usdt: 0.5, house: 3 },
};

type Prices = Record<Asset, number | null>;
type Route = { to: Asset; months: number; advantagePct: number };
type Reasons = { evaluated: number; best: Route | null };
export type ConversionSignal = {
  from: Asset;
  decision: "convert" | "hold" | "insufficient";
} & Reasons;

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

function logRate(prices: Prices, from: Asset, to: Asset) {
  const source = prices[from];
  const target = prices[to];
  return source !== null && source > 0 && target !== null && target > 0
    ? Math.log(source / target)
    : null;
}

function referenceRate(
  history: { day: string; month: number; prices: Prices }[],
  from: Asset,
  to: Asset,
) {
  const months = new Map<number, { sum: number; count: number }>();
  let lastDay = "";
  for (const row of history) {
    if (row.day === lastDay) continue;
    const ratio = logRate(row.prices, from, to);
    if (ratio === null) continue;
    lastDay = row.day;
    const month = months.get(row.month) ?? { sum: 0, count: 0 };
    month.sum += ratio;
    month.count++;
    months.set(row.month, month);
  }
  const mean =
    [...months.values()].reduce(
      (sum, month) => sum + month.sum / month.count,
      0,
    ) / months.size;
  return { mean, months: months.size };
}

export function evaluateConversions(
  records: readonly PriceRecord[],
  market: MarketPrices,
  config: ConversionConfig,
): {
  houseDate: string | null;
  houseIsCurrent: boolean;
  signals: ConversionSignal[];
} {
  const ordered = records
    .filter((record) => record.record_date <= market.date)
    .sort((a, b) => compareRecords(b, a));
  const house = ordered.find((record) => record.item_id === config.houseItemId);
  const houseDate = house?.record_date ?? null;
  const houseIsCurrent =
    houseDate !== null &&
    (Date.parse(market.date) - Date.parse(houseDate)) / 86_400_000 <=
      config.maximumHouseAgeDays;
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
    house: houseIsCurrent ? (house?.price_toman ?? null) : null,
  };
  const currentMonth = monthIndex(market.date);
  const history = ordered
    .map((record) => ({
      day: record.record_date,
      month: monthIndex(record.record_date),
      prices: {
        rial: tomanPerRial,
        gold: record.gold_18k_price_toman,
        usdt: record.usdt_price_toman,
        house:
          record.item_id === config.houseItemId ? record.price_toman : null,
      },
    }))
    .filter(
      ({ month }) =>
        month < currentMonth && month >= currentMonth - config.lookbackMonths,
    );

  return {
    houseDate,
    houseIsCurrent,
    signals: assets.map((from) => {
      let best: Route | null = null;
      let evaluated = 0;
      for (const to of assets) {
        if (from === to) continue;
        const currentRate = logRate(current, from, to);
        if (currentRate === null) continue;
        const reference = referenceRate(history, from, to);
        if (reference.months < config.minimumMonths) continue;
        const costs =
          Math.log1p(-config.costPct[from] / 100) +
          Math.log1p(-config.costPct[to] / 100);
        const advantagePct =
          Math.expm1(currentRate - reference.mean + costs) * 100;
        evaluated++;
        if (!best || advantagePct > best.advantagePct) {
          best = { to, months: reference.months, advantagePct };
        }
      }
      if (!best) return { from, evaluated, best, decision: "insufficient" };
      const crossesThreshold =
        best.advantagePct > 1e-9 &&
        best.advantagePct + 1e-9 >= config.minimumAdvantagePct;
      return {
        from,
        evaluated,
        best,
        decision: crossesThreshold ? "convert" : "hold",
      };
    }),
  };
}
