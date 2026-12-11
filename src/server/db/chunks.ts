/**
 * D1 accepts at most 100 values in one statement, so a many-row insert has
 * to be cut into pieces. `columns` is how many values one row carries.
 */
export function chunks<T>(rows: T[], columns: number): T[][] {
  const size = Math.max(1, Math.floor(90 / columns));
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out;
}
