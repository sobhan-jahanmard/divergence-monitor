import { useMemo } from "react";
import {
  conversionCosts,
  defaultConversionConfig,
  defaultHouseItemName,
  evaluateConversions,
  type Asset,
} from "@/lib/asset-conversion";
import { jalali, type DateRange } from "@/lib/date";
import { digitsFa, number } from "@/lib/format";
import type { MarketPrices, PriceItem, PriceRecord } from "@/lib/types";

const labels: Record<Asset, string> = {
  rial: "ریال",
  gold: "طلا",
  usdt: "تتر (USDT)",
  house: "خانه",
};

const holdReasons = {
  "below-threshold": "مزیت کافی بعد از هزینه‌ها دیده نشد.",
  unconfirmed: "نرخ‌های ثبت‌شده، تبدیل را تأیید نکردند.",
  insufficient: "نرخ معتبر یا دادهٔ قابل مقایسه در این بازه وجود ندارد.",
};

function ConversionDetails({ from, to }: { from: Asset; to: Asset | null }) {
  const { costPct, minimumAdvantagePct } = defaultConversionConfig;
  const costs = to === null ? null : conversionCosts(costPct, from, to);

  return (
    <dl className="conversion-costs">
      <div>
        <dt>هزینهٔ فروش</dt>
        <dd>{number(costs?.sellPct ?? costPct[from])}٪</dd>
      </div>
      {to !== null && costs && (
        <>
          <div>
            <dt>هزینهٔ خرید {labels[to]}</dt>
            <dd>{number(costs.buyPct)}٪</dd>
          </div>
          <div>
            <dt>هزینهٔ کل تبدیل</dt>
            <dd>{number(costs.totalPct)}٪</dd>
          </div>
        </>
      )}
      <div>
        <dt>حداقل مزیت پس از هزینه‌ها</dt>
        <dd>{number(minimumAdvantagePct)}٪</dd>
      </div>
    </dl>
  );
}

export function AssetConversionPanel({
  records,
  items,
  market,
  historyRange,
}: {
  records: PriceRecord[];
  items: PriceItem[];
  market: MarketPrices;
  historyRange: DateRange | null;
}) {
  const houseItemId =
    items.find((item) => item.name === defaultHouseItemName)?.id ?? "";
  const signals = useMemo(
    () =>
      evaluateConversions(
        records,
        market,
        {
          ...defaultConversionConfig,
          houseItemId,
        },
        historyRange,
      ),
    [records, market, houseItemId, historyRange],
  );

  return (
    <section className="conversion-panel" aria-labelledby="conversion-title">
      <h2 id="conversion-title">ارزیابی تبدیل دارایی‌ها</h2>
      <p className="conversion-method">
        مبنای مقایسهٔ قیمت امروز پس از هزینه‌ها، بازهٔ نمودارهاست
        {historyRange && (
          <>
            {" (از "}
            <time dateTime={historyRange.start}>
              {digitsFa(jalali(historyRange.start))}
            </time>{" "}
            تا{" "}
            <time dateTime={historyRange.end}>
              {digitsFa(jalali(historyRange.end))}
            </time>
            )
          </>
        )}
        .
      </p>
      <div className="conversion-results" aria-live="polite">
        {signals.map((signal) => (
          <article className="conversion-result" key={signal.from}>
            <h3>{labels[signal.from]}</h3>
            {signal.decision === "convert" ? (
              <>
                <strong className="conversion-action">
                  بررسی تبدیل به {labels[signal.route.to]}
                </strong>
                <p>
                  {number(signal.route.advantagePct, 1)}٪ مزیت خرید نسبت به مرجع
                  تاریخی
                </p>
              </>
            ) : (
              <>
                <strong>فعلاً نگه دارید</strong>
                <p>{holdReasons[signal.reason]}</p>
              </>
            )}
            <ConversionDetails
              from={signal.from}
              to={signal.decision === "convert" ? signal.route.to : null}
            />
          </article>
        ))}
      </div>
    </section>
  );
}
