import { describe, expect, it } from "vitest";
import type { StatementRow } from "../src/shared/statement";
import {
  decodeStatement,
  fitsAccount,
  numberTwins,
  parseSignedAmount,
  parseStatement,
  parseStatementAmount,
  parseStatementDate,
  rowKey,
  splitCells,
} from "../src/shared/statement";

describe("statement dates", () => {
  it("reads the ways Indian banks write a day", () => {
    for (const text of ["05/12/2026", "5-12-2026", "05.12.26", "05 Dec 2026", "05-Dec-2026", "05-DEC-26", "5 December 2026", "2026-12-05", "05/12/2026 14:32:10"]) {
      expect(parseStatementDate(text), text).toBe("2026-12-05");
    }
  });
  it("refuses what is not a real day", () => {
    for (const text of ["", "Total", "31/02/2026", "12/2026", "00/12/2026", "5 Xyz 2026"]) expect(parseStatementDate(text), text).toBeNull();
  });
});

describe("statement amounts", () => {
  it("reads rupees written the Indian way", () => {
    expect(parseStatementAmount("1,23,456.78")).toBe(12345678);
    expect(parseStatementAmount("₹ 500")).toBe(50000);
    expect(parseStatementAmount("1234.5 Cr")).toBe(123450);
    expect(parseStatementAmount("(250.00)")).toBe(25000);
    expect(parseStatementAmount("-75")).toBe(7500);
    expect(parseStatementAmount("0.1")).toBe(10);
  });
  it("reads a trailing or leading point", () => {
    expect(parseStatementAmount("500.")).toBe(50000);
    expect(parseStatementAmount(".50")).toBe(50);
  });
  it("reads which way the money went from a sign, brackets or Dr/Cr", () => {
    expect(parseSignedAmount("-1,500.00")).toBe(-150000);
    expect(parseSignedAmount("(250)")).toBe(-25000);
    expect(parseSignedAmount("500 Dr")).toBe(-50000);
    expect(parseSignedAmount("500 Cr")).toBe(50000);
    expect(parseSignedAmount("+75")).toBe(7500);
    expect(parseSignedAmount("abc")).toBeNull();
  });
  it("treats an empty cell as nothing and words as not a number", () => {
    expect(parseStatementAmount("")).toBe(0);
    expect(parseStatementAmount(" - ")).toBe(0);
    expect(parseStatementAmount("NA")).toBeNull();
  });
});

describe("splitting a line", () => {
  it("keeps commas inside quotes and doubled quotes", () => {
    expect(splitCells('a,"b, c","say ""hi"""\nd,e,f', ",")).toEqual([["a", "b, c", 'say "hi"'], ["d", "e", "f"]]);
  });
  it("copes with Windows line ends and a missing last newline", () => {
    expect(splitCells("a\tb\r\nc\td", "\t")).toEqual([["a", "b"], ["c", "d"]]);
  });
});

const SBI = `Account Name,SITARAM GAUSHALA TRUST
Account Number,_00000031045678214
Start Date,01 Nov 2026

Txn Date,Value Date,Description,Ref No./Cheque No.,Debit,Credit,Balance
01 Nov 2026,01 Nov 2026,"BY TRANSFER-UPI/CR/630512345678/RAMESH P",TRANSFER FROM 4897691162091,,"5,001.00","3,05,001.00"
03 Nov 2026,03 Nov 2026,TO TRANSFER-NEFT SHREE FODDER SUPPLY,NEFT0001,"42,000.00",,"2,63,001.00"
03 Nov 2026,03 Nov 2026,CASH DEPOSIT SELF,,,"12,000.00","2,75,001.00"
**This is a computer generated statement**
`;

describe("reading a statement", () => {
  it("finds the heading under the bank's own lines and reads each row", () => {
    const out = parseStatement(SBI);
    expect(out.problem).toBeNull();
    expect(out.skipped).toBe(1);
    expect(out.rows).toEqual([
      { date: "2026-11-01", description: "BY TRANSFER-UPI/CR/630512345678/RAMESH P", refNo: "TRANSFER FROM 4897691162091", debitPaise: 0, creditPaise: 500100, balancePaise: 30500100 },
      { date: "2026-11-03", description: "TO TRANSFER-NEFT SHREE FODDER SUPPLY", refNo: "NEFT0001", debitPaise: 4200000, creditPaise: 0, balancePaise: 26300100 },
      { date: "2026-11-03", description: "CASH DEPOSIT SELF", refNo: null, debitPaise: 0, creditPaise: 1200000, balancePaise: 27500100 },
    ]);
  });
  it("reads a tab-separated file with other column names, newest first", () => {
    const text = "Tran Date\tParticulars\tChq No\tWithdrawal Amt\tDeposit Amt\tBalance\n05/12/2026\tATM WDL\t\t2,000.00\t\t8,000.00\n04/12/2026\tUPI IN\t77\t\t500.00\t10,000.00\n";
    const out = parseStatement(text);
    expect(out.rows.map((r) => [r.date, r.debitPaise, r.creditPaise])).toEqual([
      ["2026-12-04", 0, 50000],
      ["2026-12-05", 200000, 0],
    ]);
  });
  it("reads one amount column with a Dr/Cr column", () => {
    const out = parseStatement("Date;Narration;Amount;Dr/Cr;Balance\n01-12-2026;Rent;1500.00;DR;100.00 Dr\n02-12-2026;Gift;2500.00;CR;2400.00\n");
    expect(out.rows.map((r) => [r.debitPaise, r.creditPaise, r.balancePaise])).toEqual([
      [150000, 0, -10000],
      [0, 250000, 240000],
    ]);
  });
  it("reads one amount column whose sign says which way", () => {
    const out = parseStatement("Date,Details,Amount,Balance\n01-Dec-26,Fodder,\"-12,000.00\",\"88,000.00\"\n02-Dec-26,Donation,\"5,001.00\",\"93,001.00\"\n");
    expect(out.problem).toBeNull();
    expect(out.rows.map((r) => [r.date, r.debitPaise, r.creditPaise, r.balancePaise])).toEqual([
      ["2026-12-01", 1200000, 0, 8800000],
      ["2026-12-02", 0, 500100, 9300100],
    ]);
  });
  it("reads a Debit/Credit column that says which way, with amounts in another", () => {
    const out = parseStatement("Value Date,Txn Date,Description,Amount,Debit/Credit\n01/12/2026,01/12/2026,NEFT OUT,700.00,Debit\n02/12/2026,02/12/2026,UPI IN,300.00,Credit\n");
    expect(out.rows.map((r) => [r.date, r.debitPaise, r.creditPaise])).toEqual([
      ["2026-12-01", 70000, 0],
      ["2026-12-02", 0, 30000],
    ]);
  });
  it("copes with a byte order mark, blank lines, quoted commas and a footer", () => {
    const text = "\uFEFFDate,Narration,Withdrawal Amt.,Deposit Amt.,Closing Balance\n\n05/12/26,\"GHASCHARA, VIRDI\",\"1,000.00\",,\"9,000.00\"\n\n06/12/26,CASH,,500.00,\"9,500.00\"\nTotal,,\"1,000.00\",500.00,\n";
    const out = parseStatement(text);
    expect(out.rows).toHaveLength(2);
    expect(out.rows[0]?.description).toBe("GHASCHARA, VIRDI");
    expect(out.skipped).toBe(1);
  });
  it("finds the account number above the table, even a masked one", () => {
    expect(parseStatement(SBI).accountHints).toEqual(["31045678214"]);
    const masked = parseStatement("A/c No: XXXXXXX8214\nOpened on: 2015\nDate,Narration,Debit,Credit\n01/12/2026,x,1,\n");
    expect(masked.accountHints).toEqual(["8214"]);
  });
  it("says whether the file fits the account, or that it cannot tell", () => {
    expect(fitsAccount(["31045678214"], "31045678214")).toBe(true);
    expect(fitsAccount(["31045678214"], "0031045678214")).toBe(true);
    expect(fitsAccount(["8214"], "31045678214")).toBe(true);
    expect(fitsAccount(["27890200001563"], "31045678214")).toBe(false);
    expect(fitsAccount([], "31045678214")).toBeNull();
    expect(fitsAccount(["31045678214"], null)).toBeNull();
  });
  it("says why a file cannot be read", () => {
    expect(parseStatement("PK\u0003\u0004 excel").problem).toBe("not_text");
    expect(parseStatement("%PDF-1.7").problem).toBe("not_text");
    expect(parseStatement("hello\nworld").problem).toBe("no_header");
    expect(parseStatement("Date,Description,Debit,Credit,Balance\nTotal,,,,\n").problem).toBe("no_rows");
  });
});

describe("reading the file's bytes", () => {
  it("reads UTF-8 with or without a byte order mark", () => {
    const text = "Date,Narration\nગાય";
    expect(decodeStatement(new TextEncoder().encode(text))).toBe(text);
    expect(decodeStatement(new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("Date")]))).toBe("Date");
  });
  it("reads Excel's UTF-16 'Unicode text'", () => {
    const text = "Date\tAmount";
    const bytes = new Uint8Array(2 + text.length * 2);
    bytes.set([0xff, 0xfe]);
    for (let i = 0; i < text.length; i++) bytes[2 + i * 2] = text.charCodeAt(i);
    expect(decodeStatement(bytes)).toBe(text);
  });
  it("falls back to Windows-1252 for old exports", () => {
    expect(decodeStatement(new Uint8Array([0x52, 0x73, 0xa0, 0x35]))).toBe("Rs\u00a05");
  });
});

describe("telling the same transaction from a twin", () => {
  const [first, second, third] = parseStatement(SBI).rows as [StatementRow, StatementRow, StatementRow];
  const rows = [first, second, third];
  it("gives the same key however the description is spaced or cased", () => {
    expect(rowKey({ ...third, description: "cash  deposit SELF " })).toBe(rowKey(third));
    expect(rowKey({ ...third, balancePaise: 1 })).not.toBe(rowKey(third));
  });
  it("numbers look-alike rows in order, and the same again on a second upload", () => {
    const twin = { ...third };
    expect(numberTwins([first, third, twin, second])).toEqual([1, 1, 2, 1]);
    expect(numberTwins([third, twin])).toEqual([1, 2]);
    expect(rows).toHaveLength(3);
  });
});
