import { hasAccess } from "@/lib/auth";
import { LoginForm } from "@/components/login-form";
import { RetryButton } from "@/components/retry-button";
import { Header } from "@/components/header";
import { Dashboard } from "@/components/dashboard";
import { MarketStrip } from "@/components/market-strip";
import { AssetConversionPanel } from "@/components/asset-conversion-panel";
import { allItems, allRecords } from "@/lib/prices";
import { fetchTodayMarketPrices } from "@/lib/market-prices";
import type { PriceItem, PriceRecord } from "@/lib/types";
export const dynamic = "force-dynamic";

async function MarketOverview({
  records,
  items,
}: {
  records: PriceRecord[];
  items: PriceItem[];
}) {
  const market = await fetchTodayMarketPrices();
  return (
    <>
      <MarketStrip market={market} />
      <AssetConversionPanel records={records} items={items} market={market} />
    </>
  );
}

export default async function Home() {
  if (!(await hasAccess())) return <LoginForm />;
  let records;
  let items;
  try {
    [records, items] = await Promise.all([allRecords(), allItems()]);
  } catch (error) {
    return (
      <main className="shell">
        <Header />
        <div role="alert" className="error-panel">
          <h2>اطلاعات در دسترس نیست</h2>
          <p>
            {error instanceof Error ? error.message : "خطا در دریافت اطلاعات."}
          </p>
          <RetryButton />
        </div>
      </main>
    );
  }
  return (
    <main className="shell">
      <Header items={items} />
      <Suspense
        fallback={
          <p className="market-strip market-quote-meta" role="status">
            در حال دریافت قیمت بازار…
          </p>
        }
      >
        <MarketOverview records={records} items={items} />
      </Suspense>
      <Dashboard records={records} items={items} />
    </main>
  );
}
import { Suspense } from "react";
