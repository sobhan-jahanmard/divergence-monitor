import { useMemo } from "react";
import {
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
          </article>
        ))}
      </div>
    </section>
  );
}
