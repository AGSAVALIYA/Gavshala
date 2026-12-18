import { useQueryClient } from "@tanstack/react-query";
import { FileUp, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { todayIST } from "../../shared/dates";
import { formatRupees } from "../../shared/money";
import { decodeStatement, fitsAccount, numberTwins, parseStatement, type ParsedStatement } from "../../shared/statement";
import type { BankImport, BankTxn, ImportResult } from "../../shared/types";
import { type Column, TableList, useServerTable, withParam } from "../components/DataView";
import { Shell } from "../components/Shell";
import {
  bigLink,
  Button,
  Check,
  Empty,
  Loading,
  MonthNav,
  Notice,
  plainLink,
  SearchBox,
  SectionTitle,
  useToast,
} from "../components/ui";
import { api } from "../lib/api";
import { useCan, useDayText, useErrorText, useFinance } from "../lib/data";
import { useDebounced } from "../lib/paging";

const PART = 500;
const bigLinkClass = bigLink("bg-m-bank border-m-bank-deep");

const sum = (list: number[]) => list.reduce((s, n) => s + n, 0);
/** "…4521": the last digits are enough to tell accounts apart. */
const tail = (accountNo: string | null) => (accountNo ? `…${accountNo.slice(-4)}` : null);

function TxnRow({ x }: { x: Omit<BankTxn, "id"> }) {
  const dayText = useDayText();
  const cameIn = x.creditPaise > 0;
  return (
    <li className="rounded-2xl border border-line bg-card px-4 py-2.5">
      <div className="flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-ink-soft">{dayText(x.date, true)}</span>
          <span className="block break-words font-semibold leading-snug">{x.description || x.refNo || "—"}</span>
        </span>
        <span className="shrink-0 text-right">
          <span className={`block text-xl font-bold tabular-nums ${cameIn ? "text-ok" : "text-bad"}`}>
            {cameIn ? "+" : "−"}
            {formatRupees(cameIn ? x.creditPaise : x.debitPaise).slice(1)}
          </span>
          {x.balancePaise !== null && <span className="block text-sm tabular-nums text-ink-soft">{formatRupees(x.balancePaise)}</span>}
        </span>
      </div>
    </li>
  );
}

function InOut({ inPaise, outPaise }: { inPaise: number; outPaise: number }) {
  const { t } = useTranslation();
  return (
    <div className="grid grid-cols-2 gap-3">
      <p className="rounded-2xl border border-line bg-card px-4 py-3">
        <span className="block text-sm text-ink-soft">{t("money.cameIn")}</span>
        <span className="text-xl font-bold tabular-nums text-ok">{formatRupees(inPaise)}</span>
      </p>
      <p className="rounded-2xl border border-line bg-card px-4 py-3">
        <span className="block text-sm text-ink-soft">{t("money.wentOut")}</span>
        <span className="text-xl font-bold tabular-nums text-bad">{formatRupees(outPaise)}</span>
      </p>
    </div>
  );
}

/** One page of statement lines, with what the screen shows around them. */
type TxnPage = {
  txns: BankTxn[];
  next: string | null;
  uploads: BankImport[];
  first: string | null;
  last: string | null;
  /** Lines of every month. */
  count: number;
  /** Lines of the month asked for, and what came in and went out in it. */
  monthCount: number;
  inPaise: number;
  outPaise: number;
};

// ---- What the bank statement says, month by month

export function TxnList() {
  const { id = "" } = useParams();
  const { t } = useTranslation();
  const finance = useFinance();
  const canManage = useCan("finance.manage");
  const dayText = useDayText();
  const [params, setParams] = useSearchParams();
  const month = params.get("month") ?? todayIST().slice(0, 7);
  const q = params.get("q") ?? "";
  const search = useDebounced(q.trim());
  const columns: Column<BankTxn>[] = [
    { key: "date", label: t("table.col.date"), sort: "date", cell: (x) => dayText(x.date, true), className: "w-32" },
    { key: "what", label: t("table.col.description"), cell: (x) => x.description || x.refNo || "—" },
    {
      key: "amount",
      label: t("table.col.amount"),
      sort: "amount",
      end: true,
      cell: (x) =>
        x.creditPaise > 0 ? (
          <span className="font-bold text-ok">+{formatRupees(x.creditPaise).slice(1)}</span>
        ) : (
          <span className="font-bold text-bad">−{formatRupees(x.debitPaise).slice(1)}</span>
        ),
    },
    { key: "balance", label: t("table.col.balance"), end: true, cell: (x) => (x.balancePaise === null ? "—" : formatRupees(x.balancePaise)) },
  ];
  // A busy account has hundreds of lines a month, so they come a page at a time.
  const txns = useServerTable<BankTxn, TxnPage>(
    ["finance", "txns", id, month, search],
    `/finance/accounts/${id}/txns?month=${month}${search ? `&q=${encodeURIComponent(search)}` : ""}`,
    { columns, sort: { key: "date", dir: "desc" }, itemsOf: (page) => page.txns },
  );
  const account = finance.data?.accounts.find((a) => a.id === id);
  const back = `/money/accounts/${id}`;
  const title = account?.name ?? t("money.statement");
  if (finance.isLoading || txns.isLoading) return <Shell title={title} back={back}><Loading /></Shell>;
  const data = txns.first;
  if (!account || !data) return <Shell title={title} back={back}><Empty>{t("errors.not_found")}</Empty></Shell>;
  const setQ = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set("q", value);
    else next.delete("q");
    setParams(next, { replace: true });
  };

  const side = (
    <>
      {data.count > 0 && (
        <>
          <MonthNav month={month} onChange={(m) => setParams(withParam("month", m), { replace: true })} />
          <div className="mt-3">
            <InOut inPaise={data.inPaise} outPaise={data.outPaise} />
          </div>
          <div className="mt-3">
            <SearchBox value={q} onChange={setQ} label={t("money.searchTxns")} />
          </div>
        </>
      )}
      {canManage && account.isActive && (
        <Link to={`/money/accounts/${id}/import`} className={`${plainLink} mt-4`}>
          <Upload className="size-5" aria-hidden />
          {t("money.upload")}
        </Link>
      )}
    </>
  );

  // The month's lines are counted by the server; a search over every month is not.
  const view = search ? txns : { ...txns, desk: { ...txns.desk, pager: { ...txns.desk.pager, total: data.monthCount } } };
  const list = (
    <div className="mt-2">
      <TableList
        view={view}
        label={t("money.statement")}
        testId="txn-list"
        stale={txns.isStale}
        rowKey={(x) => x.id}
        card={(x) => <TxnRow key={x.id} x={x} />}
      />
    </div>
  );

  return (
    <Shell title={title} back={back} side={side}>
      {data.count === 0 ? (
        <Empty>{t("money.noStatement")}</Empty>
      ) : search ? (
        <>
          <p className="text-ink-soft" role="status">{t("money.searchAllMonths")}</p>
          {txns.items.length === 0 ? (
            <div className="mt-2">
              <Empty>{t("common.noMatch")}</Empty>
            </div>
          ) : (
            list
          )}
        </>
      ) : data.monthCount === 0 ? (
        <div className="space-y-2">
          <Empty>{t("money.noTxnsThisMonth")}</Empty>
          {data.last && data.last.slice(0, 7) !== month && (
            <Button variant="plain" onClick={() => setParams(withParam("month", (data.last ?? month).slice(0, 7)), { replace: true })}>
              {t("money.goToLast", { day: dayText(data.last, true) })}
            </Button>
          )}
        </div>
      ) : (
        <>
          <p className="text-sm text-ink-soft">{t("money.txnCount", { count: data.monthCount })}</p>
          {list}
        </>
      )}
      {data.uploads.length > 0 && (
        <>
          <SectionTitle>{t("money.uploads")}</SectionTitle>
          <ul className="space-y-2">
            {data.uploads.map((u) => (
              <li key={u.id} className="rounded-2xl border border-line bg-card px-4 py-2.5">
                <span className="block font-semibold">
                  {dayText(u.fromDate, true)} – {dayText(u.toDate, true)}
                </span>
                <span className="block text-sm text-ink-soft">
                  {t("money.uploadResult", { added: u.addedCount, known: u.rowCount - u.addedCount })}
                  {u.fileName && `, ${u.fileName}`}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Shell>
  );
}

// ---- Uploading a statement file

export function StatementImport() {
  const { id = "" } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const dayText = useDayText();
  const finance = useFinance();
  const picker = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedStatement | null>(null);
  const [check, setCheck] = useState<{ added: number; duplicates: number } | null>(null);
  // A file that names another account number must be confirmed before it is added.
  const [sureAccount, setSureAccount] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const account = finance.data?.accounts.find((a) => a.id === id);
  const back = `/money/accounts/${id}`;
  if (finance.isLoading) return <Shell title={t("money.upload")} back={back}><Loading /></Shell>;
  if (!account) return <Shell title={t("money.upload")} back={back}><Empty>{t("errors.not_found")}</Empty></Shell>;

  /** Sends the rows in parts; a dry run only counts what is new. */
  const send = async (statement: ParsedStatement, name: string | null, dryRun: boolean) => {
    const twins = numberTwins(statement.rows);
    const rows = statement.rows.map((r, i) => ({ ...r, twin: twins[i] ?? 1 }));
    let importId: string | null = null;
    let added = 0;
    let duplicates = 0;
    for (let i = 0; i < rows.length; i += PART) {
      const out: ImportResult = await api.post<ImportResult>(`/finance/accounts/${id}/import`, {
        fileName: name,
        rows: rows.slice(i, i + PART),
        importId,
        dryRun,
      });
      importId = out.importId;
      added += out.added;
      duplicates += out.duplicates;
    }
    return { added, duplicates };
  };

  const choose = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setCheck(null);
    setSureAccount(false);
    setFileName(file.name);
    const statement = parseStatement(decodeStatement(new Uint8Array(await file.arrayBuffer())));
    setParsed(statement);
    if (statement.problem) return;
    setBusy(true);
    try {
      setCheck(await send(statement, file.name, true));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!parsed || parsed.problem) return;
    setBusy(true);
    setError(null);
    try {
      const out = await send(parsed, fileName, false);
      await qc.invalidateQueries({ queryKey: ["finance"] });
      toast(t("money.uploaded", { count: out.added }));
      const last = parsed.rows[parsed.rows.length - 1];
      navigate(`/money/accounts/${id}/txns?month=${(last?.date ?? todayIST()).slice(0, 7)}`, { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const rows = parsed?.rows ?? [];
  const first = rows[0];
  const last = rows[rows.length - 1];
  const otherAccount = parsed ? fitsAccount(parsed.accountHints, account.accountNo) === false : false;
  return (
    <Shell title={t("money.upload")} back={back}>
      <p className="text-xl font-bold">{account.name}</p>
      <p className="text-ink-soft">{[account.bankName, tail(account.accountNo)].filter(Boolean).join(", ")}</p>

      <input
        ref={picker}
        type="file"
        accept=".csv,.txt,.tsv,.xls,text/csv,text/plain"
        className="hidden"
        onChange={(e) => {
          void choose(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <button type="button" className={`${bigLinkClass} mt-4 w-full`} onClick={() => picker.current?.click()} disabled={busy}>
        <FileUp className="size-7" aria-hidden />
        {t(parsed ? "money.chooseOther" : "money.chooseFile")}
      </button>
      {!parsed && (
        <ol className="mt-4 list-decimal space-y-1.5 pl-6 text-ink-soft">
          <li>{t("money.step1")}</li>
          <li>{t("money.step2")}</li>
          <li>{t("money.step3")}</li>
        </ol>
      )}

      {parsed?.problem && (
        <div className="mt-4">
          <Notice>{t(`money.problem.${parsed.problem}`)}</Notice>
        </div>
      )}

      {parsed && !parsed.problem && first && last && (
        <>
          <div className="mt-4 rounded-2xl border-2 border-m-bank bg-card px-4 py-3">
            <p className="text-sm text-ink-soft">{fileName}</p>
            <p className="text-xl font-bold">{t("money.found", { count: rows.length })}</p>
            <p className="text-ink-soft">
              {dayText(first.date, true)} – {dayText(last.date, true)}
            </p>
            {last.balancePaise !== null && (
              <p className="mt-1">
                {t("money.closing")}: <span className="font-bold tabular-nums">{formatRupees(last.balancePaise)}</span>
              </p>
            )}
          </div>
          <div className="mt-3">
            <InOut inPaise={sum(rows.map((r) => r.creditPaise))} outPaise={sum(rows.map((r) => r.debitPaise))} />
          </div>
          {check && (
            <div className="mt-3">
              <Notice tone="info">
                {check.added === 0
                  ? t("money.allKnown")
                  : check.duplicates === 0
                    ? t("money.allNew", { count: check.added })
                    : t("money.someKnown", { added: check.added, known: check.duplicates })}
              </Notice>
            </div>
          )}
          {error && (
            <div className="mt-3">
              <Notice>{error}</Notice>
            </div>
          )}
          {otherAccount && (
            <div className="mt-3 space-y-2">
              <Notice>{t("money.otherAccount", { no: tail(account.accountNo) })}</Notice>
              <Check checked={sureAccount} onChange={setSureAccount} label={t("money.sureAccount")} />
            </div>
          )}
          {check && check.added > 0 && (
            <div className="mt-3">
              <Button variant="ok" disabled={busy || (otherAccount && !sureAccount)} onClick={() => void save()}>
                {t("money.addNew", { count: check.added })}
              </Button>
            </div>
          )}
          <SectionTitle>{t("money.lastRows")}</SectionTitle>
          <ul className="space-y-2">
            {rows
              .slice(-5)
              .reverse()
              .map((r, i) => (
                <TxnRow key={i} x={r} />
              ))}
          </ul>
          {parsed.skipped > 0 && <p className="mt-3 text-sm text-ink-soft">{t("money.skipped", { count: parsed.skipped })}</p>}
        </>
      )}
      {error && (!parsed || parsed.problem) && (
        <div className="mt-3">
          <Notice>{error}</Notice>
        </div>
      )}
    </Shell>
  );
}
