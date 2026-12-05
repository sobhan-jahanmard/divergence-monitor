"use client";

import { useMemo, useState, useSyncExternalStore, type FormEvent } from "react";
import { ChevronDown } from "lucide-react";
import {
  assets,
  conversionConfigSchema,
  defaultConversionConfig,
  evaluateConversions,
  type Asset,
  type ConversionConfig,
} from "@/lib/asset-conversion";
import { digits, jalali } from "@/lib/date";
import { digitsFa, number } from "@/lib/format";
import type { MarketPrices, PriceItem, PriceRecord } from "@/lib/types";
import { Button } from "./ui";

const labels: Record<Asset, string> = {
  rial: "ریال",
  gold: "طلا",
  usdt: "تتر (USDT)",
  house: "خانه",
};
const defaultHouse = "هر متر مربع آپارتمان ۱۰۰ متری پیام";
const storageKey = "divergence-monitor/conversion-config/v1";
const settingsChanged = "conversion-settings-changed";
const fields = {
  lookbackMonths: "بازهٔ بررسی (ماه)",
  minimumMonths: "حداقل ماه دارای داده",
  minimumAdvantagePct: "حداقل مزیت خالص (٪)",
  maximumHouseAgeDays: "حداکثر عمر نرخ ملک (روز)",
} as const;

function subscribe(update: () => void) {
  window.addEventListener("storage", update);
  window.addEventListener(settingsChanged, update);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener(settingsChanged, update);
  };
}

function readSettings() {
  try {
    return window.localStorage.getItem(storageKey);
  } catch {
    return null;
  }
}

function resolveConfig(
  stored: string | null,
  items: PriceItem[],
): ConversionConfig {
  const fallback = {
    ...defaultConversionConfig,
    houseItemId: items.find((item) => item.name === defaultHouse)?.id ?? "",
  };
  if (!stored) return fallback;
  try {
    const validated = conversionConfigSchema.safeParse(JSON.parse(stored));
    if (!validated.success) return fallback;
    const config = validated.data;
    return config.houseItemId &&
      !items.some((item) => item.id === config.houseItemId)
      ? { ...config, houseItemId: fallback.houseItemId }
      : config;
  } catch {
    return fallback;
  }
}

function formNumber(data: FormData, name: string) {
  const value = digits(String(data.get(name) ?? ""))
    .trim()
    .replace("٫", ".");
  return /^\d+(?:\.\d+)?$/.test(value) ? Number(value) : NaN;
}

export function AssetConversionPanel({
  records,
  items,
  market,
}: {
  records: PriceRecord[];
  items: PriceItem[];
  market: MarketPrices;
}) {
  const stored = useSyncExternalStore(subscribe, readSettings, () => null);
  const [temporaryConfig, setTemporaryConfig] =
    useState<ConversionConfig | null>(null);
  const [status, setStatus] = useState("");
  const config = useMemo(
    () => temporaryConfig ?? resolveConfig(stored, items),
    [temporaryConfig, stored, items],
  );
  const result = useMemo(
    () => evaluateConversions(records, market, config),
    [records, market, config],
  );
  const house = items.find((item) => item.id === config.houseItemId);

  function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const validated = conversionConfigSchema.safeParse({
      houseItemId: String(data.get("houseItemId") ?? ""),
      lookbackMonths: formNumber(data, "lookbackMonths"),
      minimumMonths: formNumber(data, "minimumMonths"),
      minimumAdvantagePct: formNumber(data, "minimumAdvantagePct"),
      maximumHouseAgeDays: formNumber(data, "maximumHouseAgeDays"),
      costPct: {
        rial: formNumber(data, "rial"),
        gold: formNumber(data, "gold"),
        usdt: formNumber(data, "usdt"),
        house: formNumber(data, "house"),
      },
    });
    if (!validated.success) {
      setStatus(
        "بازه و حداقل ماه باید بین ۱ تا ۱۲۰ باشند و حداقل ماه از بازه بیشتر نباشد. عمر نرخ ملک را بین ۰ تا ۳۶۵ روز، حداقل مزیت را بین ۰ تا ۱۰۰٪ و هر هزینه را بین ۰ تا ۹۹٪ وارد کنید.",
      );
      return;
    }
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(validated.data));
      setTemporaryConfig(null);
      window.dispatchEvent(new Event(settingsChanged));
      setStatus("تنظیمات در این مرورگر ذخیره شد.");
    } catch {
      setTemporaryConfig(validated.data);
      setStatus(
        "تنظیمات برای این بازدید اعمال شد. ذخیره‌سازی مرورگر در دسترس نیست.",
      );
    }
  }

  return (
    <section className="conversion-panel" aria-labelledby="conversion-title">
      <div className="conversion-heading">
        <h2 id="conversion-title">ارزیابی تبدیل دارایی‌ها</h2>
        <p>
          برای هر دارایی، بهترین مسیر بر اساس قدرت خرید امروز و سابقهٔ ثبت‌ها
          بررسی می‌شود.
        </p>
      </div>
      <div className="conversion-results" aria-live="polite">
        {result.signals.map(({ from, best, decision, evaluated }) => (
          <article className="conversion-result" key={from}>
            <h3>{labels[from]}</h3>
            <strong data-convert={decision === "convert"}>
              {decision === "convert" && best
                ? `بررسی تبدیل به ${labels[best.to]}`
                : "فعلاً نگه دارید"}
            </strong>
            <p>
              {best
                ? decision === "convert"
                  ? `${number(best.advantagePct)}٪ مزیت پس از هزینه‌ها نسبت به ${number(best.months, 0)} ماه سابقه`
                  : `مزیت خالص مسیر ${labels[best.to]}، ${number(best.advantagePct)}٪ در برابر آستانهٔ ${number(config.minimumAdvantagePct)}٪ است.`
                : "قیمت معتبر یا ماه‌های ثبت‌شده برای مقایسه کافی نیست."}
            </p>
            {evaluated > 0 && (
              <small>{number(evaluated, 0)} از ۳ مسیر قابل ارزیابی</small>
            )}
          </article>
        ))}
      </div>
      {house && (
        <p className="conversion-house">
          ملک معیار: {house.name}
          {result.houseDate && (
            <>
              {" "}
              · آخرین ثبت{" "}
              <time dateTime={result.houseDate}>
                <bdi>{digitsFa(jalali(result.houseDate))}</bdi>
              </time>
            </>
          )}
          {result.houseDate &&
            !result.houseIsCurrent &&
            " · خارج از بازهٔ اعتبار"}
          {!result.houseDate && " · بدون ثبت"}
        </p>
      )}
      <details className="conversion-details">
        <summary>
          تنظیمات و روش محاسبه <ChevronDown size={16} aria-hidden="true" />
        </summary>
        <div className="conversion-details-body">
          <ol>
            <li>
              برای هر مبدأ، مقدار قابل خرید از هر مقصد را از نسبت قیمت‌ها به دست
              می‌آوریم. نرخ ملک از آخرین ثبت معتبر ملک معیار می‌آید. مسیرهای تتر
              به نرخ امروز USDT نیاز دارند.
            </li>
            <li>
              مرجع هر مسیر، میانگین هندسی نسبت‌ها در ماه‌های کامل شمسی است. از
              هر روز آخرین ثبت دارای هر دو قیمت را می‌گیریم و به همهٔ ماه‌های
              دارای داده وزن یکسان می‌دهیم.
            </li>
            <li>
              هزینهٔ فروش مبدأ و خرید مقصد از قدرت خرید کم می‌شود. اگر بهترین
              مسیر به حداقل مزیت برسد، برای بررسی نمایش داده می‌شود. این عدد
              فاصله از سابقه را نشان می‌دهد و بازده آینده یا توان خرید یک خانهٔ
              کامل را برآورد نمی‌کند.
            </li>
          </ol>
          <form
            className="conversion-form"
            key={JSON.stringify(config)}
            onSubmit={saveSettings}
          >
            <label className="conversion-house-field">
              ملک معیار
              <select name="houseItemId" defaultValue={config.houseItemId}>
                <option value="">بدون ملک معیار</option>
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="conversion-fields">
              {(Object.keys(fields) as (keyof typeof fields)[]).map((key) => (
                <label key={key}>
                  {fields[key]}
                  <input
                    name={key}
                    defaultValue={number(config[key], 20)}
                    inputMode="decimal"
                    required
                  />
                </label>
              ))}
            </div>
            <fieldset>
              <legend>هزینهٔ خرید یا فروش هر دارایی (٪)</legend>
              <div className="conversion-fields">
                {assets.map((asset) => (
                  <label key={asset}>
                    {labels[asset]}
                    <input
                      name={asset}
                      defaultValue={number(config.costPct[asset], 20)}
                      inputMode="decimal"
                      required
                    />
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="conversion-form-actions">
              <Button type="submit" variant="outline">
                اعمال تنظیمات
              </Button>
              <p role="status">{status}</p>
            </div>
          </form>
        </div>
      </details>
    </section>
  );
}
