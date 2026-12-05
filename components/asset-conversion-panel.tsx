import {
  defaultConversionConfig,
  defaultHouseItemName,
  evaluateConversions,
  type Asset,
} from "@/lib/asset-conversion";
import { number } from "@/lib/format";
import type { MarketPrices, PriceItem, PriceRecord } from "@/lib/types";

const labels: Record<Asset, string> = {
  rial: "ریال",
  gold: "طلا",
  usdt: "تتر (USDT)",
  house: "خانه",
};

const holdReasons = {
  "below-threshold": "مزیت کافی بعد از هزینه‌ها دیده نشد.",
  unconfirmed: "دو ثبت اخیر، تبدیل را تأیید نکردند.",
  insufficient: "نرخ معتبر یا سابقهٔ کافی در دسترس نیست.",
};

export function AssetConversionPanel({
  records,
  items,
  market,
}: {
  records: PriceRecord[];
  items: PriceItem[];
  market: MarketPrices;
}) {
  const house = items.find((item) => item.name === defaultHouseItemName);
  const signals = evaluateConversions(records, market, {
    ...defaultConversionConfig,
    houseItemId: house?.id ?? "",
  });

  return (
    <section className="conversion-panel" aria-labelledby="conversion-title">
      <h2 id="conversion-title">ارزیابی تبدیل دارایی‌ها</h2>
      <p className="conversion-method">
        مزیت خرید پس از هزینه‌ها با مرجع تاریخی و دو ثبت اخیر سنجیده می‌شود.
        برای تبدیل به ریال، قدرت خرید ریال باید در ثبت‌های اخیر تقویت شده باشد.
      </p>
      <div className="conversion-results">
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
