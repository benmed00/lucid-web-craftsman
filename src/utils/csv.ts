/**
 * CSV cell encoding for admin exports.
 * - Always quotes the cell and doubles embedded quotes.
 * - Neutralises spreadsheet formulas: a cell starting with = + - @ (or a
 *   tab / carriage return) gets a leading apostrophe so Excel / Sheets show
 *   it as text instead of executing it. Plain numbers are left untouched.
 */
const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^[+-]?\d+([.,]\d+)?$/;

export function toCsvCell(value: unknown): string {
  let cell = String(value ?? '');
  if (FORMULA_START.test(cell) && !PLAIN_NUMBER.test(cell)) {
    cell = `'${cell}`;
  }
  return `"${cell.replace(/"/g, '""')}"`;
}

export function toCsv(rows: ReadonlyArray<ReadonlyArray<unknown>>): string {
  return rows.map((row) => row.map(toCsvCell).join(',')).join('\n');
}
