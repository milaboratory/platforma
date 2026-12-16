export type OutputFormat = "text" | "json" | "csv";

/** Outputs a line of text to stdout. */
export function outputText(message: string): void {
  console.log(message);
}

/** Outputs data as formatted JSON to stdout. */
export function outputJson(data: unknown): void {
  console.log(JSON.stringify(data, null, 2));
}

/** Outputs data as JSON on one line to stdout, for a command that prints a sequence of objects. */
export function outputJsonLine(data: unknown): void {
  console.log(JSON.stringify(data));
}

/** Outputs a header row + data rows as RFC-4180-ish CSV to stdout. */
export function outputCsv(headers: string[], rows: string[][]): void {
  const esc = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [headers, ...rows].map((r) => r.map(esc).join(","));
  console.log(lines.join("\n"));
}

/** Formats a table as aligned text columns. */
export function formatTable(headers: string[], rows: string[][]): string {
  const colWidths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)),
  );

  const sep = colWidths.map((w) => "-".repeat(w)).join("  ");
  const headerLine = headers.map((h, i) => h.padEnd(colWidths[i])).join("  ");
  const dataLines = rows.map((row) =>
    row.map((cell, i) => (cell ?? "").padEnd(colWidths[i])).join("  "),
  );

  return [headerLine, sep, ...dataLines].join("\n");
}

/** Formats a Date as a short human-readable string. */
export function formatDate(d: Date): string {
  if (d.getTime() === 0) return "(unknown)";
  return d
    .toISOString()
    .replace("T", " ")
    .replace(/\.\d+Z$/, "Z");
}
