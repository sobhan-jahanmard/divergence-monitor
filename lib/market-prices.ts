import "server-only";
import { gregorian, jalali, tehranToday } from "./date";
import type { MarketPrices, MarketQuote } from "./types";

const MARKET_DATA =
  "https://raw.githubusercontent.com/iran-market/iran-market.github.io/main/data";
type MarketSymbol = "GOLD_18K_IRR" | "USDT_IRR" | "USD_IRR_FREE";
export type TetherSource = "nobitex" | "tgju-usdt" | "tgju-usd";

function toman(value: unknown) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const rounded = Math.round(amount);
  return rounded > 0 && Number.isSafeInteger(rounded) ? rounded : null;
}

function tehranDate(timestamp: number) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tehran",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(timestamp * 1000));
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function nobitexClose(payload: unknown, date: string) {
  if (!payload || typeof payload !== "object") return null;
  const data = payload as { s?: unknown; t?: unknown; c?: unknown };
  if (data.s !== "ok" || !Array.isArray(data.t) || !Array.isArray(data.c))
    return null;
  const index = data.t.findIndex(
    (time) => typeof time === "number" && tehranDate(time) === date,
  );
  // Nobitex's USDTIRT market prices are quoted in Rial; storage uses Toman.
  return index < 0 ? null : toman(Number(data.c[index]) / 10);
}

export async function fetchUsdt(jalaliDate: string) {
  const date = gregorian(jalaliDate);
  if (!date) throw new Error("تاریخ شمسی معتبر نیست.");
  const day = Date.parse(`${date}T00:00:00Z`) / 1000;
  const url = new URL("https://apiv2.nobitex.ir/market/udf/history");
  url.searchParams.set("symbol", "USDTIRT");
  url.searchParams.set("resolution", "D");
  // Include adjacent candles; Iran's historical UTC offset changed with DST.
  url.searchParams.set("from", String(day - 86400));
  url.searchParams.set("to", String(day + 2 * 86400));
  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`نوبیتکس پاسخ ${response.status} داد.`);
  return nobitexClose(await response.json(), date);
}

export function historyClose(
  payload: unknown,
  jalaliDate: string,
  symbol: MarketSymbol,
) {
  if (!payload || typeof payload !== "object") return null;
  const history = payload as {
    meta?: { currency?: unknown; symbol?: unknown };
    data?: unknown;
  };
  if (
    history.meta?.symbol !== symbol ||
    history.meta.currency !== "IRT" ||
    !Array.isArray(history.data)
  )
    return null;
  const row = history.data.find(
    (item) =>
      item &&
      typeof item === "object" &&
      (item as { date_jalali?: unknown }).date_jalali === jalaliDate,
  ) as { close?: unknown } | undefined;
  return row ? toman(row.close) : null;
}

export function goldClose(payload: unknown, jalaliDate: string) {
  return historyClose(payload, jalaliDate, "GOLD_18K_IRR");
}

async function fetchHistory(
  symbol: MarketSymbol,
  jalaliDate: string,
  fresh = false,
) {
  const response = await fetch(`${MARKET_DATA}/history/${symbol}.json`, {
    ...(fresh ? { cache: "no-store" } : { next: { revalidate: 3600 } }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok)
    throw new Error(`آرشیو ${symbol} پاسخ ${response.status} داد.`);
  return historyClose(await response.json(), jalaliDate, symbol);
}

async function fetchSnapshot(fresh = false): Promise<{ data?: unknown }> {
  const latestResponse = await fetch(`${MARKET_DATA}/popular.json`, {
    ...(fresh ? { cache: "no-store" } : { next: { revalidate: 300 } }),
    signal: AbortSignal.timeout(10000),
  });
  if (!latestResponse.ok)
    throw new Error(`قیمت فعلی بازار پاسخ ${latestResponse.status} داد.`);
  return latestResponse.json();
}

function snapshotQuote(
  latest: { data?: unknown },
  symbol: MarketSymbol,
  jalaliDate: string,
  source: MarketQuote["source"],
): MarketQuote | null {
  if (!Array.isArray(latest.data)) return null;
  const row = latest.data.find(
    (item) =>
      item &&
      typeof item === "object" &&
      (item as { symbol?: unknown }).symbol === symbol,
  ) as
    | {
        price?: unknown;
        currency?: unknown;
        timestamp_jalali?: unknown;
        stale?: unknown;
      }
    | undefined;
  if (row?.currency !== "IRT" || typeof row.timestamp_jalali !== "string")
    return null;
  const quoteDay = row.timestamp_jalali.split(" ")[0];
  const date = gregorian(quoteDay);
  const value = toman(row.price);
  if (!date || quoteDay > jalaliDate || value === null) return null;
  return {
    value,
    date,
    source,
    current: row.stale === false && quoteDay === jalaliDate,
  };
}

const tgjuSources = {
  GOLD_18K_IRR: "tgju-gold",
  USDT_IRR: "tgju-usdt",
  USD_IRR_FREE: "tgju-usd",
} as const;

async function fetchTgju(symbol: MarketSymbol, jalaliDate: string) {
  if (tehranDate(Date.now() / 1000) === gregorian(jalaliDate)) {
    try {
      const latest = snapshotQuote(
        await fetchSnapshot(),
        symbol,
        jalaliDate,
        tgjuSources[symbol],
      );
      if (latest?.current) return latest.value;
    } catch (error) {
      console.error(`TGJU latest ${symbol} lookup failed:`, error);
    }
  }
  return fetchHistory(symbol, jalaliDate);
}

export async function fetchGold(jalaliDate: string) {
  return fetchTgju("GOLD_18K_IRR", jalaliDate);
}

async function optional<T>(request: Promise<T>, source: string) {
  try {
    return await request;
  } catch (error) {
    console.error(`Dashboard ${source} lookup failed:`, error);
    return null;
  }
}

export async function fetchTodayMarketPrices(
  now = new Date(),
): Promise<MarketPrices> {
  const date = tehranToday(now);
  const day = jalali(date);
  const snapshot = (await optional(fetchSnapshot(true), "TGJU snapshot")) ?? {};
  const gold = snapshotQuote(snapshot, "GOLD_18K_IRR", day, "tgju-gold");
  const tether = snapshotQuote(snapshot, "USDT_IRR", day, "tgju-usdt");
  const dollar = snapshotQuote(snapshot, "USD_IRR_FREE", day, "tgju-usd");

  function todayQuote(
    value: number | null,
    source: MarketQuote["source"],
  ): MarketQuote | null {
    return value === null ? null : { value, source, date, current: true };
  }

  async function archiveQuote(symbol: MarketSymbol) {
    return todayQuote(
      await optional(fetchHistory(symbol, day, true), symbol),
      tgjuSources[symbol],
    );
  }

  async function currencyQuote() {
    if (tether?.current) return tether;
    const [nobitex, archivedTether, latestDollar] = await Promise.all([
      optional(fetchUsdt(day), "Nobitex"),
      archiveQuote("USDT_IRR"),
      dollar?.current ? dollar : archiveQuote("USD_IRR_FREE"),
    ]);
    const lastReported =
      dollar && (!tether || dollar.date > tether.date) ? dollar : tether;
    return (
      todayQuote(nobitex, "nobitex") ??
      archivedTether ??
      latestDollar ??
      lastReported
    );
  }

  const [goldQuote, currency] = await Promise.all([
    gold?.current ? gold : archiveQuote("GOLD_18K_IRR"),
    currencyQuote(),
  ]);
  return { date, gold: goldQuote ?? gold, currency };
}

export async function fetchTetherRate(jalaliDate: string): Promise<{
  value: number | null;
  source: TetherSource | null;
}> {
  const errors: unknown[] = [];
  try {
    const value = await fetchUsdt(jalaliDate);
    if (value !== null) return { value, source: "nobitex" };
  } catch (error) {
    errors.push(error);
    console.error("Nobitex price lookup failed:", error);
  }
  for (const [symbol, source] of [
    ["USDT_IRR", "tgju-usdt"],
    ["USD_IRR_FREE", "tgju-usd"],
  ] as const) {
    try {
      const value = await fetchTgju(symbol, jalaliDate);
      if (value !== null) return { value, source };
    } catch (error) {
      errors.push(error);
      console.error(`TGJU ${symbol} lookup failed:`, error);
    }
  }
  if (errors.length === 3)
    throw new AggregateError(errors, "All tether price sources failed.");
  return { value: null, source: null };
}
