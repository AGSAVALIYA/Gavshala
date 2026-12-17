/**
 * Reads a bank statement saved as CSV (or the tab-separated ".xls" some
 * banks give) into plain rows, and gives each row a fingerprint so the same
 * transaction is never stored twice, however many times a statement is uploaded.
 */

export interface StatementRow {
  date: string;
  description: string;
  refNo: string | null;
  /** Money that left the account. Zero when the row is money coming in. */
  debitPaise: number;
  creditPaise: number;
  /** Balance after this row, when the statement shows it. */
  balancePaise: number | null;
}

export interface ParsedStatement {
  /** Oldest first. */
  rows: StatementRow[];
  /** Lines under the heading that were not a transaction (totals, notes). */
  skipped: number;
  problem: null | "not_text" | "no_header" | "no_rows";
  /** Account numbers (or their visible last digits) written above the table, to warn about a file of another account. */
  accountHints: string[];
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "05/12/2026", "5-12-26", "05 Dec 2026", "05-Dec-2026", "2026-12-05" → "2026-12-05". Day comes first, as in India. */
export function parseStatementDate(text: string): string | null {
  const s = (text.trim().split(/\s+\d{1,2}:\d{2}/)[0] ?? "").trim();
  let y: number, m: number, d: number;
  let hit = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (hit) [y, m, d] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else if ((hit = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2}|\d{4})$/.exec(s))) [d, m, y] = [Number(hit[1]), Number(hit[2]), Number(hit[3])];
  else if ((hit = /^(\d{1,2})[-/. ]([A-Za-z]{3})[A-Za-z]*[-/., ]+(\d{2}|\d{4})$/.exec(s))) {
    [d, m, y] = [Number(hit[1]), MONTHS.indexOf((hit[2] ?? "").toLowerCase()) + 1, Number(hit[3])];
  } else return null;
  if (y < 100) y += 2000;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (m < 1 || date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date.toISOString().slice(0, 10);
}

/** "1,23,456.78", "₹ 500", "1234.5 Cr", "(250.00)" → paise, always positive. Empty or "-" → 0. Not a number → null. */
export function parseStatementAmount(text: string): number | null {
  const s = text.replace(/[₹,\s]|rs\.?|inr|cr\.?$|dr\.?$/gi, "").replace(/^\((.*)\)$/, "$1").replace(/^[-+]/, "");
  if (s === "" || s === "-") return 0;
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  return Math.round(Number(s) * 100);
}

/**
 * For a statement with one amount column and nothing else saying which way the
 * money went: "-500", "(500)" and "500 Dr" went out (negative), "500" and "500 Cr" came in.
 */
export function parseSignedAmount(text: string): number | null {
  const s = text.trim();
  const amount = parseStatementAmount(s);
  if (amount === null) return null;
  const out = /^-|^\(.*\)$|dr\.?$/i.test(s);
  return out ? -amount : amount;
}

/** Splits delimited text into cells, honouring "quoted, cells" and doubled quotes. */
export function splitCells(text: string, delimiter: string): string[][] {
  const lines: string[][] = [];
  let line: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') (cell += '"'), i++;
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell.trim() === "") quoted = true;
    else if (ch === delimiter) (line.push(cell.trim()), (cell = ""));
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      line.push(cell.trim());
      lines.push(line);
      line = [];
      cell = "";
    } else cell += ch;
  }
  if (cell.trim() !== "" || line.length) (line.push(cell.trim()), lines.push(line));
  return lines;
}

interface Columns {
  date: number;
  description: number;
  ref: number;
  debit: number;
  credit: number;
  balance: number;
  amount: number;
  type: number;
}

/**
 * "Account Number,_00000031045678214", "A/c No : XXXXXXX8214" → the digits of
 * the account number, from the lines that say they are about the account.
 */
function findAccountNumbers(lines: string[][]): string[] {
  const out = new Set<string>();
  for (const line of lines) {
    const text = line.join(" ");
    if (!/a\/c|account|acct/i.test(text)) continue;
    for (const hit of text.matchAll(/[Xx*]*\d{4,}/g)) {
      const digits = hit[0].replace(/^[Xx*]+/, "").replace(/^0+/, "");
      if (digits.length >= 4) out.add(digits);
    }
  }
  return [...out];
}

/**
 * Whether the account numbers found in a statement fit this account: true or
 * false when the file says, null when it does not say (or the account has no number written).
 */
export function fitsAccount(hints: string[], accountNo: string | null): boolean | null {
  const mine = (accountNo ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (mine.length < 4 || hints.length === 0) return null;
  // A masked number shows only its last digits; a full one must match in full.
  return hints.some((h) => (h.length >= mine.length ? h.endsWith(mine) : mine.endsWith(h)));
}

/** Finds which column is which from a heading line, or null when the line is not a heading. */
function readHeading(cells: string[]): Columns | null {
  const names = cells.map((c) => c.toLowerCase().replace(/[^a-z/ ]/g, " ").replace(/\s+/g, " ").trim());
  const find = (...tests: RegExp[]) => {
    for (const test of tests) {
      const at = names.findIndex((n) => test.test(n));
      if (at >= 0) return at;
    }
    return -1;
  };
  const cols: Columns = {
    date: find(/^(txn|tran|transaction|trans|post|posting)? ?date$/, /^(?!value).*date/, /date/),
    description: find(/description|narration|particular|remark|detail/),
    ref: find(/ref|chq|cheque|instrument/),
    debit: find(/debit|withdraw/, /^dr$/),
    credit: find(/credit|deposit/, /^cr$/),
    balance: find(/balance/),
    amount: find(/^amount/, /amount/),
    type: find(/dr ?\/ ?cr|cr ?\/ ?dr|debit ?\/ ?credit|credit ?\/ ?debit|^type$|txn type|transaction type/),
  };
  // A heading "Debit/Credit" is the column that says which way, not a column of amounts.
  if (cols.debit === cols.type) cols.debit = -1;
  if (cols.credit === cols.type) cols.credit = -1;
  const twoColumns = cols.debit >= 0 && cols.credit >= 0 && cols.debit !== cols.credit;
  // One amount column: a Dr/Cr column, or the amount's own sign, says which way the money went.
  const oneColumn = cols.amount >= 0 && cols.amount !== cols.balance;
  return cols.date >= 0 && (twoColumns || oneColumn) ? cols : null;
}

function readWith(text: string, delimiter: string): ParsedStatement | null {
  const lines = splitCells(text, delimiter);
  const headAt = lines.slice(0, 60).findIndex((l) => l.length >= 3 && readHeading(l));
  const cols = readHeading(lines[headAt] ?? []);
  if (!cols) return null;
  const rows: StatementRow[] = [];
  let skipped = 0;
  for (const cells of lines.slice(headAt + 1)) {
    if (cells.every((c) => c === "")) continue;
    const at = (i: number) => (i >= 0 ? (cells[i] ?? "") : "");
    const date = parseStatementDate(at(cols.date));
    let debit: number | null;
    let credit: number | null;
    if (cols.debit >= 0 && cols.credit >= 0) {
      debit = parseStatementAmount(at(cols.debit));
      credit = parseStatementAmount(at(cols.credit));
    } else if (at(cols.type).trim()) {
      const amount = parseStatementAmount(at(cols.amount));
      const out = /^d|withdraw/i.test(at(cols.type).trim());
      debit = amount === null ? null : out ? amount : 0;
      credit = amount === null ? null : out ? 0 : amount;
    } else {
      const signed = parseSignedAmount(at(cols.amount));
      debit = signed === null ? null : Math.max(0, -signed);
      credit = signed === null ? null : Math.max(0, signed);
    }
    if (!date || debit === null || credit === null || (debit === 0) === (credit === 0)) {
      skipped++;
      continue;
    }
    const balance = cols.balance >= 0 && at(cols.balance) !== "" ? parseStatementAmount(at(cols.balance)) : null;
    const overdrawn = /dr\.?$/i.test(at(cols.balance).trim()) || /^-/.test(at(cols.balance).trim());
    rows.push({
      date,
      description: at(cols.description).replace(/\s+/g, " ").slice(0, 200),
      refNo: at(cols.ref).replace(/\s+/g, " ").slice(0, 60) || null,
      debitPaise: debit,
      creditPaise: credit,
      balancePaise: balance === null ? null : overdrawn ? -balance : balance,
    });
  }
  // Some banks print the newest row first.
  if ((rows[0]?.date ?? "") > (rows[rows.length - 1]?.date ?? "")) rows.reverse();
  return { rows, skipped, problem: rows.length ? null : "no_rows", accountHints: findAccountNumbers(lines.slice(0, headAt)) };
}

/**
 * Turns the file's bytes into text. Most banks give UTF-8; Excel's "Unicode
 * text" is UTF-16; older exports are Windows-1252. Reading those as UTF-8 would
 * scramble every line.
 */
export function decodeStatement(bytes: Uint8Array): string {
  const [a, b] = [bytes[0], bytes[1]];
  if (a === 0xff && b === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  if (a === 0xfe && b === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function parseStatement(text: string): ParsedStatement {
  const none = { rows: [], skipped: 0, accountHints: [] };
  // Real Excel files, PDFs and pictures are not text; they cannot be read line by line.
  if (text.startsWith("PK") || text.startsWith("%PDF") || text.slice(0, 2000).includes("\u0000")) return { ...none, problem: "not_text" };
  const clean = text.replace(/^﻿/, "");
  // Tab first: a tab-separated file may have commas inside its amounts.
  for (const delimiter of ["\t", ",", ";", "|"]) {
    const found = readWith(clean, delimiter);
    if (found) return found;
  }
  return { ...none, problem: "no_header" };
}

/** What makes a transaction itself, whichever statement it arrives in. */
export function rowKey(r: StatementRow): string {
  const text = r.description.toLowerCase().replace(/\s+/g, " ").trim();
  return [r.date, r.debitPaise, r.creditPaise, r.balancePaise ?? "", r.refNo?.toLowerCase() ?? "", text].join("|");
}

/**
 * Numbers rows that look exactly alike (1, 2, 3…) in the order they appear, so
 * two real payments of the same amount on one day are both kept, while
 * the same row from a second upload gets the same number and is skipped.
 */
export function numberTwins(rows: StatementRow[]): number[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const n = (seen.get(rowKey(r)) ?? 0) + 1;
    seen.set(rowKey(r), n);
    return n;
  });
}
