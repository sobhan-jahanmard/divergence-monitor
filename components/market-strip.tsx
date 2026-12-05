import { CircleDollarSign, Coins } from "lucide-react";
import { jalali } from "@/lib/date";
import { digitsFa, number } from "@/lib/format";
import type { MarketPrices } from "@/lib/types";

const sources = {
  nobitex: "نوبیتکس",
  "tgju-usdt": "TGJU",
  "tgju-usd": "TGJU",
  "tgju-gold": "TGJU",
} as const;

export function MarketStrip({ market }: { market: MarketPrices }) {
  const quotes = [
    {
      title:
        market.currency?.source === "tgju-usd"
          ? "دلار آزاد (USD)"
          : market.currency
            ? "تتر (USDT)"
            : "تتر / دلار آزاد",
      quote: market.currency,
      icon: CircleDollarSign,
    },
    { title: "هر گرم طلای ۱۸ عیار", quote: market.gold, icon: Coins },
  ];
  return (
    <section className="market-strip" aria-labelledby="market-title">
      <h2 id="market-title">قیمت امروز بازار</h2>
      <div className="market-quotes">
        {quotes.map(({ title, quote, icon: Icon }) => (
          <article className="market-quote" key={title}>
            <div className="market-quote-title">
              <span className="metric-icon">
                <Icon size={20} aria-hidden="true" />
              </span>
              <h3>{title}</h3>
            </div>
            <div>
              {quote ? (
                <>
                  <p className="market-quote-value">
                    <strong>{number(quote.value, 0)}</strong> تومان
                  </p>
                  <p className="market-quote-meta">
                    {quote.current ? "نرخ امروز" : "آخرین نرخ موجود"} ·{" "}
                    <time dateTime={quote.date}>
                      <bdi>{digitsFa(jalali(quote.date))}</bdi>
                    </time>{" "}
                    · {sources[quote.source]}
                  </p>
                </>
              ) : (
                <p className="market-quote-meta">نرخی در دسترس نیست</p>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
