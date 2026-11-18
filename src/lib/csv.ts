/** Build a spreadsheet-safe CSV using semicolon separators and UTF-8 BOM. */
export type CsvCell = string | number | boolean | null | undefined;

export function safeCsvCell(value: CsvCell): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = typeof value === "string" && /^\s*[=+\-@]/.test(raw) ? "'" + raw : raw;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function toSafeCsv(rows: readonly (readonly CsvCell[])[]): string {
  return "\uFEFF" + rows.map(row => row.map(safeCsvCell).join(";")).join("\r\n");
}
