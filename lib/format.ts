export const number = (value: number, decimals = 2) =>
  new Intl.NumberFormat("fa-IR", { maximumFractionDigits: decimals }).format(
    value,
  );

export function digitsFa(value: string) {
  return value.replace(/\d/g, (digit) => "۰۱۲۳۴۵۶۷۸۹"[Number(digit)]);
}
