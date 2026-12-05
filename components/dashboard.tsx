"use client";
import {
  Suspense,
  use,
  useCallback,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ZIndexLayer,
  usePlotArea,
  useXAxisScale,
  useYAxisScale,
  type YAxisProps,
} from "recharts";
import {
  ArrowUpLeft,
  ArrowDownLeft,
  ChartNoAxesCombined,
  Coins,
  CircleDollarSign,
  Building2,
} from "lucide-react";
import {
  aggregate,
  averagePrice,
  latestChange,
  type Point,
} from "@/lib/metrics";
import { digitsFa, number } from "@/lib/format";
import { isInDateRange, jalali, type DateRange } from "@/lib/date";
import type {
  PriceItem,
  PriceRecord,
  Aggregation,
  MarketPrices,
} from "@/lib/types";
import { PointDetailsDialog } from "./point-details-dialog";
import { ChartAverageLine } from "./chart-average-line";
import { ChartDateRange } from "./chart-date-range";
import { ChartComparison } from "./chart-comparison";
import { AssetConversionPanel } from "./asset-conversion-panel";
import { MarketStrip } from "./market-strip";
import { Button } from "./ui";
const metrics = [
  {
    key: "toman",
    title: "قیمت به تومان",
    unit: "تومان",
    formula: "قیمت ثبت‌شده مورد انتخاب‌شده",
    color: "#216d5b",
    icon: Building2,
  },
  {
    key: "usdt",
    title: "قیمت به تتر",
    unit: "تتر",
    formula: "قیمت مورد ÷ قیمت هر تتر",
    color: "#5375bb",
    icon: CircleDollarSign,
  },
  {
    key: "gold",
    title: "قیمت به گرم طلا",
    unit: "گرم طلای ۱۸ عیار",
    formula: "قیمت مورد ÷ قیمت هر گرم طلای ۱۸ عیار",
    color: "#b18b41",
    icon: Coins,
  },
  {
    key: "goldUsdt",
    title: "قیمت طلا به USDT",
    unit: "تتر برای هر گرم",
    formula: "قیمت هر گرم طلای ۱۸ عیار ÷ قیمت هر تتر در همان ثبت",
    color: "#76528b",
    icon: Coins,
  },
] as const;
const priceDomain: YAxisProps["domain"] = ["auto", "auto"];
const emptyDomain: YAxisProps["domain"] = [0, 1];
const formatYAxisTick = (value: number) => number(value, 2);

type ChartPoint = Point & {
  key: string;
  displayLabel: string;
  hasNotes: boolean;
};
type Metric = (typeof metrics)[number];

function PointGuides({
  metric,
  activePoint,
  comparisonPoints,
}: {
  metric: Metric;
  activePoint: ChartPoint | undefined;
  comparisonPoints: ChartPoint[];
}) {
  const area = usePlotArea();
  const xScale = useXAxisScale();
  const yScale = useYAxisScale();
  const guides = comparisonPoints.map((point, index) => ({
    point,
    color: index === 0 ? "#196954" : "#755094",
    dash: index === 0 ? "6 4" : "2 4",
  }));
  return (
    <ZIndexLayer zIndex={700}>
      <g aria-hidden="true" pointerEvents="none">
        {area &&
          [
            ...guides,
            ...(activePoint
              ? [{ point: activePoint, color: "#53675d", dash: undefined }]
              : []),
          ].map(({ point, color, dash }) => {
            const x = xScale?.(point.key, { position: "middle" });
            const value = point[metric.key];
            const y = value === null ? undefined : yScale?.(value);
            if (x === undefined) return null;
            return (
              <g key={`${dash ?? "hover"}-${point.key}`}>
                <line
                  className={
                    dash ? "chart-comparison-guide" : "chart-hover-guide"
                  }
                  x1={x}
                  x2={x}
                  y1={area.y}
                  y2={area.y + area.height}
                  stroke={color}
                  strokeDasharray={dash}
                />
                {y !== undefined && (
                  <circle
                    className={dash ? undefined : "chart-hover-dot"}
                    cx={x}
                    cy={y}
                    r={dash ? 11 : 7}
                    fill={
                      dash ? "none" : point.hasNotes ? "#b54444" : metric.color
                    }
                    stroke={dash ? color : "white"}
                    strokeWidth={2}
                  />
                )}
              </g>
            );
          })}
      </g>
    </ZIndexLayer>
  );
}

function chartPoints(records: PriceRecord[], mode: Aggregation): ChartPoint[] {
  const points = aggregate(records, mode);
  let occurrence = 1;
  return points.map((point, index) => {
    const repeated = points[index - 1]?.label === point.label;
    occurrence = repeated ? occurrence + 1 : 1;
    const label = digitsFa(point.label);
    return {
      ...point,
      key: mode === "daily" ? point.records[0].id : point.label,
      hasNotes: point.records.some((record) => record.notes?.trim()),
      displayLabel:
        repeated || points[index + 1]?.label === point.label
          ? `${label} (ثبت ${number(occurrence, 0)})`
          : label,
    };
  });
}

function Chart({
  points,
  pointsByKey,
  metric,
  average,
  activePoint,
  comparisonPoints,
  comparing,
  onHover,
  onSelectPoint,
}: {
  points: ChartPoint[];
  pointsByKey: Map<string, ChartPoint>;
  metric: Metric;
  average: number | null;
  activePoint: ChartPoint | undefined;
  comparisonPoints: ChartPoint[];
  comparing: boolean;
  onHover: (key: string | null) => void;
  onSelectPoint: (point: ChartPoint, trigger: SVGGElement) => void;
}) {
  const { latest, change } = latestChange(points, metric.key);
  const Icon = metric.icon;
  const chartId = useId();
  const formatXAxisTick = useCallback(
    (key: string) => digitsFa(pointsByKey.get(key)?.label ?? ""),
    [pointsByKey],
  );
  const [averageY, setAverageY] = useState<number | null>(null);
  const averageActive = averageY !== null;
  const averageLine = useMemo(
    () =>
      average === null ? null : (
        <ReferenceLine
          y={average}
          ifOverflow="extendDomain"
          shape={
            <ChartAverageLine
              label={`${number(average, 2)} ${metric.unit}`}
              color={metric.color}
              onActiveChange={setAverageY}
            />
          }
        />
      ),
    [average, metric],
  );
  return (
    <section className="chart-card">
      <div className="chart-heading">
        <div className="chart-title">
          <span
            className="metric-icon"
            style={{ color: metric.color, background: metric.color + "12" }}
          >
            <Icon size={20} />
          </span>
          <h2>{metric.title}</h2>
        </div>
        <span className="unit-label">{metric.unit}</span>
      </div>
      <div className="chart-stats">
        <strong>{latest === null ? "—" : number(latest, 2)}</strong>
        <span className="stat-unit">{metric.unit}</span>
        {change !== null && (
          <span className={`change ${change >= 0 ? "up" : "down"}`}>
            {change >= 0 ? (
              <ArrowUpLeft size={15} />
            ) : (
              <ArrowDownLeft size={15} />
            )}
            <bdi>{number(Math.abs(change))}٪</bdi>
          </span>
        )}
        {change !== null && (
          <span className="comparison">نسبت به مقدار معتبر قبلی</span>
        )}
      </div>
      {points.length === 0 ? (
        <div className="chart-empty">
          <ChartNoAxesCombined size={30} />
          <p>در این بازه رکوردی وجود ندارد</p>
        </div>
      ) : (
        <div className="chart-container" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={points}
              margin={{ top: 16, right: 16, left: 24, bottom: 8 }}
              onMouseMove={({ activeLabel }) =>
                onHover(typeof activeLabel === "string" ? activeLabel : null)
              }
              onMouseLeave={() => onHover(null)}
            >
              <CartesianGrid
                vertical={false}
                stroke="#edf0ef"
                strokeDasharray="4 4"
              />
              <XAxis
                dataKey="key"
                tickLine={false}
                axisLine={false}
                minTickGap={36}
                tick={{ fill: "#88938f", fontSize: 11 }}
                tickFormatter={formatXAxisTick}
                dy={12}
              />
              <YAxis
                tickLine={false}
                axisLine={false}
                width={74}
                tick={latest !== null && { fill: "#88938f", fontSize: 11 }}
                tickFormatter={formatYAxisTick}
                domain={latest === null ? emptyDomain : priceDomain}
              />
              <Tooltip
                cursor={false}
                filterNull={false}
                content={({ active, label }) => {
                  if (averageActive) return null;
                  const point =
                    typeof label === "string"
                      ? pointsByKey.get(label)
                      : undefined;
                  if (!active || !point) return null;
                  const annotated = point.records.filter((record) =>
                    record.notes?.trim(),
                  );
                  return (
                    <div className="chart-tooltip" dir="rtl">
                      <small>{point.displayLabel}</small>
                      {metrics.map(({ key, unit }) => (
                        <span key={key}>
                          <strong>
                            {point[key] === null ? "—" : number(point[key], 2)}
                          </strong>{" "}
                          {unit}
                        </span>
                      ))}
                      {annotated.length > 0 && (
                        <div className="chart-note-preview">
                          <b>توضیحات</b>
                          {annotated.slice(0, 3).map((record) => (
                            <p key={record.id}>
                              {point.records.length > 1 && (
                                <small>
                                  {digitsFa(jalali(record.record_date))} ·{" "}
                                </small>
                              )}
                              {record.notes!.length > 240
                                ? `${record.notes!.slice(0, 240)}…`
                                : record.notes}
                            </p>
                          ))}
                          {annotated.length > 3 && (
                            <small>
                              {number(annotated.length - 3, 0)} توضیح دیگر در
                              جزئیات
                            </small>
                          )}
                        </div>
                      )}
                    </div>
                  );
                }}
              />
              {averageLine}
              <Line
                key="price-series"
                type="linear"
                dataKey={metric.key}
                stroke={metric.color}
                strokeWidth={2.5}
                dot={({ cx, cy, payload, index }) => {
                  const point: ChartPoint = payload;
                  const { hasNotes } = point;
                  const pointColor = hasNotes ? "#b54444" : metric.color;
                  if (
                    cx === undefined ||
                    cy === undefined ||
                    point[metric.key] === null
                  )
                    return <g key={index} />;
                  return (
                    <g
                      key={index}
                      id={`${chartId}-point-${index}`}
                      className="chart-point"
                      role="button"
                      tabIndex={0}
                      aria-haspopup={comparing ? undefined : "dialog"}
                      aria-pressed={
                        comparing ? comparisonPoints.includes(point) : undefined
                      }
                      aria-label={`${comparing ? "انتخاب" : "جزئیات"} ${point.displayLabel}، ${number(point[metric.key]!, 2)} ${metric.unit}${hasNotes ? "، دارای توضیحات" : ""}`}
                      onFocus={(event) => {
                        if (event.currentTarget.matches(":focus-visible"))
                          onHover(point.key);
                      }}
                      onBlur={() => onHover(null)}
                      onClick={(event) =>
                        onSelectPoint(point, event.currentTarget)
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          event.stopPropagation();
                          onSelectPoint(point, event.currentTarget);
                        }
                      }}
                    >
                      <circle cx={cx} cy={cy} r={22} fill="transparent" />
                      <circle
                        className="chart-point-focus"
                        cx={cx}
                        cy={cy}
                        r={9}
                        fill="none"
                        stroke={pointColor}
                        strokeWidth={2}
                      />
                      <circle
                        className="chart-point-marker"
                        cx={cx}
                        cy={cy}
                        r={hasNotes ? 5 : 4}
                        fill={pointColor}
                        stroke="#fff"
                        strokeWidth={2}
                      />
                    </g>
                  );
                }}
                activeDot={false}
                connectNulls={false}
                isAnimationActive={false}
              />
              <PointGuides
                metric={metric}
                activePoint={activePoint}
                comparisonPoints={comparisonPoints}
              />
            </LineChart>
          </ResponsiveContainer>
          {latest === null && (
            <p className="chart-no-values">
              در این بازه داده‌ای برای این نمودار ثبت نشده است.
            </p>
          )}
          {averageY !== null && average !== null && (
            <div
              className="chart-tooltip chart-average-tooltip"
              dir="rtl"
              role="tooltip"
              style={{ top: averageY > 80 ? averageY - 72 : averageY + 10 }}
            >
              <small>میانگین ماه‌ها با وزن برابر</small>
              <strong>
                {number(average, 2)} {metric.unit}
              </strong>
            </div>
          )}
        </div>
      )}
      <div className="chart-footer">
        <span className="legend-dot" style={{ background: metric.color }} />
        {metric.formula}
        {metric.key !== "toman" && average !== null && (
          <span className="chart-average-legend">
            <span style={{ borderColor: metric.color }} />
            میانگین ماه‌ها
          </span>
        )}
      </div>
      {points.some((point) => point.hasNotes) && (
        <p className="chart-notes-legend">
          <span />
          نقطهٔ قرمز: دارای توضیحات
        </p>
      )}
    </section>
  );
}
function HistoryCharts({
  records,
  items,
  mode,
}: {
  records: PriceRecord[];
  items: PriceItem[];
  mode: Aggregation;
}) {
  const points = useMemo(() => chartPoints(records, mode), [records, mode]);
  const pointsByKey = useMemo(
    () => new Map(points.map((point) => [point.key, point])),
    [points],
  );
  const averages = useMemo(
    () => ({
      toman: null,
      usdt: averagePrice(records, "usdt"),
      gold: averagePrice(records, "gold"),
      goldUsdt: averagePrice(records, "goldUsdt"),
    }),
    [records],
  );
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const activePoint =
    activeKey === null ? undefined : pointsByKey.get(activeKey);
  const [comparing, setComparing] = useState(false);
  const [comparisonKeys, setComparisonKeys] = useState<string[]>([]);
  const comparisonPoints = useMemo(
    () => points.filter((point) => comparisonKeys.includes(point.key)),
    [points, comparisonKeys],
  );
  const [start, end] = comparisonPoints;
  const [detailPoint, setDetailPoint] = useState<ChartPoint | null>(null);
  const pointTrigger = useRef<string | null>(null);

  function selectPoint(point: ChartPoint, trigger: SVGGElement) {
    if (comparing) {
      setComparisonKeys((keys) => {
        const selected = keys.filter((key) => pointsByKey.has(key));
        if (selected.includes(point.key)) return selected;
        return selected.length === 1 ? [...selected, point.key] : [point.key];
      });
      return;
    }
    pointTrigger.current = trigger.id;
    setDetailPoint(point);
  }

  return (
    <>
      {points.length > 0 && (
        <div className="chart-selection">
          <p className="chart-instructions" aria-live="polite">
            {!comparing
              ? "برای مشاهدهٔ ورودی‌ها روی یک نقطه کلیک کنید."
              : end
                ? "برای مقایسهٔ تازه، دو نقطهٔ دیگر انتخاب کنید یا انتخاب‌ها را پاک کنید."
                : start
                  ? `نقطهٔ ${start.displayLabel} انتخاب شد. نقطهٔ دوم را از هر نمودار انتخاب کنید.`
                  : "دو نقطه را از هرکدام از نمودارها انتخاب کنید."}
          </p>
          <div className="chart-selection-actions">
            <Button
              type="button"
              variant="outline"
              aria-pressed={comparing}
              disabled={points.length < 2}
              onClick={() => {
                setComparing(!comparing);
                setComparisonKeys([]);
              }}
            >
              <ChartNoAxesCombined size={16} aria-hidden="true" />
              مقایسهٔ دو نقطه
            </Button>
            {comparing && start && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => setComparisonKeys([])}
              >
                پاک‌کردن انتخاب‌ها
              </Button>
            )}
          </div>
        </div>
      )}
      {start && end && (
        <ChartComparison
          startLabel={start.displayLabel}
          endLabel={end.displayLabel}
          rows={metrics.map(({ key, title, unit, color }) => ({
            title,
            unit,
            color,
            start: start[key],
            end: end[key],
          }))}
        />
      )}
      <div className="charts">
        {metrics.map((metric) => (
          <Chart
            key={metric.key}
            points={points}
            pointsByKey={pointsByKey}
            metric={metric}
            average={averages[metric.key]}
            activePoint={activePoint}
            comparisonPoints={comparisonPoints}
            comparing={comparing}
            onHover={setActiveKey}
            onSelectPoint={selectPoint}
          />
        ))}
      </div>
      <PointDetailsDialog
        point={detailPoint}
        items={items}
        onClose={() => setDetailPoint(null)}
        onRestoreFocus={() => {
          if (pointTrigger.current)
            document.getElementById(pointTrigger.current)?.focus();
        }}
      />
    </>
  );
}

function MarketOverview({
  records,
  items,
  marketRequest,
  historyRange,
}: {
  records: PriceRecord[];
  items: PriceItem[];
  marketRequest: Promise<MarketPrices>;
  historyRange: DateRange | null;
}) {
  const market = use(marketRequest);
  return (
    <>
      <MarketStrip market={market} />
      <AssetConversionPanel
        records={records}
        items={items}
        market={market}
        historyRange={historyRange}
      />
    </>
  );
}

export function Dashboard({
  records,
  items,
  marketRequest,
}: {
  records: PriceRecord[];
  items: PriceItem[];
  marketRequest: Promise<MarketPrices>;
}) {
  const [mode, setMode] = useState<Aggregation>("daily");
  const [selectedItemId, setSelectedItemId] = useState(items[0]?.id ?? "");
  const [range, setRange] = useState<DateRange | null>(null);
  const selectedRecords = useMemo(
    () =>
      records
        .filter((record) => record.item_id === selectedItemId)
        .sort((a, b) => a.record_date.localeCompare(b.record_date)),
    [records, selectedItemId],
  );
  const firstDate = selectedRecords[0]?.record_date;
  const lastDate = selectedRecords.at(-1)?.record_date;
  const bounds = useMemo(
    () => (firstDate && lastDate ? { start: firstDate, end: lastDate } : null),
    [firstDate, lastDate],
  );
  const visibleRecords = useMemo(
    () =>
      range
        ? selectedRecords.filter((record) =>
            isInDateRange(record.record_date, range),
          )
        : selectedRecords,
    [range, selectedRecords],
  );
  return (
    <>
      <Suspense
        fallback={
          <p className="market-strip market-quote-meta" role="status">
            در حال دریافت قیمت بازار…
          </p>
        }
      >
        <MarketOverview
          records={records}
          items={items}
          marketRequest={marketRequest}
          historyRange={range ?? bounds}
        />
      </Suspense>
      <div className="item-selector">
        <label htmlFor="dashboard-item">
          نمودار کدام مورد را می‌خواهید ببینید؟
        </label>
        <select
          id="dashboard-item"
          value={selectedItemId}
          onChange={(event) => {
            setSelectedItemId(event.target.value);
            setRange(null);
          }}
        >
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </div>
      <div className="dashboard-toolbar">
        <div>
          <h2>روند تاریخی قیمت‌ها</h2>
          <p>
            {number(visibleRecords.length, 0)} رکورد در بازه <span>·</span>{" "}
            {mode === "daily"
              ? "مقادیر روزانه"
              : "میانگین " + (mode === "monthly" ? "ماهانه" : "سالانه")}
          </p>
        </div>
        <div className="segmented" aria-label="بازه تجمیع">
          {(
            [
              { key: "daily", label: "روزانه" },
              { key: "monthly", label: "ماهانه" },
              { key: "yearly", label: "سالانه" },
            ] as const
          ).map((item) => (
            <button
              aria-pressed={mode === item.key}
              onClick={() => setMode(item.key)}
              key={item.key}
              className={mode === item.key ? "selected" : ""}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      {bounds && (
        <ChartDateRange
          key={selectedItemId}
          bounds={bounds}
          range={range}
          onChange={setRange}
        />
      )}
      <HistoryCharts
        key={`${selectedItemId}-${mode}-${range?.start ?? ""}-${range?.end ?? ""}`}
        records={visibleRecords}
        items={items}
        mode={mode}
      />
      <p className="footnote">
        همه مبالغ این سامانه به تومان ثبت می‌شوند. میانگین‌ها بر اساس تقویم شمسی
        و فقط از مقادیر موجود محاسبه می‌شوند.
      </p>
    </>
  );
}
