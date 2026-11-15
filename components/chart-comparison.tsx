import { useEffect, useRef } from "react";
import { number } from "@/lib/format";
import { percentChange } from "@/lib/metrics";

export function ChartComparison({
  startLabel,
  endLabel,
  rows,
}: {
  startLabel: string;
  endLabel: string;
  rows: {
    title: string;
    unit: string;
    color: string;
    start: number | null;
    end: number | null;
  }[];
}) {
  const summary = useRef<HTMLElement>(null);
  useEffect(() => summary.current?.focus(), []);
  const changes = rows.map((row) => percentChange(row.start, row.end));
  const scale = Math.max(1, ...changes.map((change) => Math.abs(change ?? 0)));

  return (
    <section
      ref={summary}
      className="chart-comparison"
      aria-label="خلاصهٔ مقایسه"
      tabIndex={-1}
    >
      <h2>درصد تغییر بین دو نقطه</h2>
      <p className="chart-comparison-period">
        از <bdi>{startLabel}</bdi> تا <bdi>{endLabel}</bdi>
      </p>
      <ul>
        {rows.map(({ title, unit, color, start, end }, index) => {
          const change = changes[index];
          return (
            <li key={title}>
              <div className="chart-comparison-metric">
                <h3>{title}</h3>
                <small>
                  {start === null ? "—" : number(start, 2)} ←{" "}
                  {end === null ? "—" : number(end, 2)} {unit}
                </small>
              </div>
              <div
                className="chart-comparison-track"
                dir="ltr"
                aria-hidden="true"
              >
                {change !== null && (
                  <span
                    style={{
                      background: color,
                      width:
                        change === 0
                          ? 3
                          : `${(Math.abs(change) / scale) * 50}%`,
                      ...(change < 0 ? { right: "50%" } : { left: "50%" }),
                    }}
                  />
                )}
              </div>
              <strong className="chart-comparison-change">
                {change === null ? (
                  "دادهٔ کافی نیست"
                ) : (
                  <bdi dir="ltr">
                    {change > 0 ? "+" : change < 0 ? "−" : ""}
                    {number(Math.abs(change))}٪
                  </bdi>
                )}
              </strong>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
