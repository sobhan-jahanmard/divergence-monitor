"use client";

import { useId, useState, type FormEvent } from "react";
import { gregorian, jalali } from "@/lib/date";
import { JalaliPicker } from "./jalali-picker";
import { Button } from "./ui";

export type ChartRange = { start: string; end: string };

export function ChartDateRange({
  bounds,
  range,
  onChange,
}: {
  bounds: ChartRange;
  range: ChartRange | null;
  onChange: (range: ChartRange | null) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState<ChartRange | null>(null);
  const [error, setError] = useState<"start" | "end" | "order" | null>(null);
  const start = draft?.start ?? jalali((range ?? bounds).start);
  const end = draft?.end ?? jalali((range ?? bounds).end);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const from = gregorian(start.trim());
    const to = gregorian(end.trim());
    if (!from || !to || from > to) {
      setError(!from ? "start" : !to ? "end" : "order");
      return;
    }
    setError(null);
    setDraft(null);
    onChange(
      from === bounds.start && to === bounds.end
        ? null
        : { start: from, end: to },
    );
  }

  return (
    <form
      className="chart-range"
      onSubmit={apply}
      aria-label="بازهٔ تاریخ نمودارها"
    >
      <div className="chart-range-controls">
        <div className="chart-range-field">
          <label htmlFor={`${id}-start`}>تاریخ شروع (شمسی)</label>
          <JalaliPicker
            id={`${id}-start`}
            value={start}
            invalid={error === "start" || error === "order"}
            describedBy={
              error === "start" || error === "order" ? `${id}-error` : undefined
            }
            onChange={(value) => {
              setDraft({ start: value, end });
              setError(null);
            }}
          />
        </div>
        <div className="chart-range-field">
          <label htmlFor={`${id}-end`}>تاریخ پایان (شمسی)</label>
          <JalaliPicker
            id={`${id}-end`}
            value={end}
            invalid={error === "end" || error === "order"}
            describedBy={
              error === "end" || error === "order" ? `${id}-error` : undefined
            }
            onChange={(value) => {
              setDraft({ start, end: value });
              setError(null);
            }}
          />
        </div>
        <div className="chart-range-actions">
          <Button type="submit" variant="outline" disabled={!draft}>
            اعمال بازه
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={!range && !draft}
            onClick={() => {
              setDraft(null);
              setError(null);
              onChange(null);
            }}
          >
            کل بازه
          </Button>
        </div>
      </div>
      {error && (
        <p id={`${id}-error`} className="field-error" role="alert">
          {error === "order"
            ? "تاریخ پایان باید برابر یا بعد از تاریخ شروع باشد."
            : `تاریخ ${error === "start" ? "شروع" : "پایان"} را به شکل ۱۴۰۵/۰۷/۲۸ وارد کنید.`}
        </p>
      )}
    </form>
  );
}
