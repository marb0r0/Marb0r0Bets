const EUR_FORMATTER = new Intl.NumberFormat("pt-PT", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const PCT_FORMATTER = new Intl.NumberFormat("pt-PT", {
  style: "percent",
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

const ODDS_FORMATTER = new Intl.NumberFormat("pt-PT", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const DATE_TIME_PT = new Intl.DateTimeFormat("pt-PT", {
  day: "2-digit",
  month: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatEuro(value: number): string {
  if (!Number.isFinite(value)) return "0,00 €";
  return EUR_FORMATTER.format(value);
}

export function formatSignedEuro(value: number): string {
  if (!Number.isFinite(value)) return "0,00 €";
  const prefix = value > 0 ? "+" : "";
  return `${prefix}${EUR_FORMATTER.format(value)}`;
}

export function formatPercent(fraction: number): string {
  if (!Number.isFinite(fraction)) return "0,0%";
  return PCT_FORMATTER.format(fraction);
}

export function formatOdds(odds: number): string {
  if (!Number.isFinite(odds) || odds <= 0) return "—";
  return ODDS_FORMATTER.format(odds);
}

export function formatDateTimePt(input: string | number | Date): string {
  const date = input instanceof Date ? input : new Date(input);
  if (!Number.isFinite(date.getTime())) return "—";
  return DATE_TIME_PT.format(date);
}
