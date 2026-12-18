import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock, History, Landmark, ListOrdered, Pencil, PiggyBank, Plus, Upload } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router";
import { dayDiff, todayIST } from "../../shared/dates";
import { formatRupees, rupeesToPaise } from "../../shared/money";
import type { BankAccount, FixedDeposit } from "../../shared/types";
import { PhotoPicker, PhotoThumb } from "../components/Photos";
import { type Column, TableList, useTable } from "../components/DataView";
import { Shell } from "../components/Shell";
import {
  Button,
  Check,
  Choices,
  DayChoice,
  Empty,
  Field,
  Fold,
  inputClass,
  Loading,
  Notice,
  plainLink,
  SectionTitle,
  TextInput,
  useToast,
} from "../components/ui";
import { api } from "../lib/api";
import { useCan, useDayText, useErrorText, useFinance } from "../lib/data";

const BACK = "/money";
/** A typed-in balance older than this is shown as old. */
const STALE_DAYS = 30;
/** An FD this close to its last day is pointed out. */
const SOON_DAYS = 30;


const sum = (list: number[]) => list.reduce((s, n) => s + n, 0);
const rupees = (paise: number | null | undefined) => (paise ? String(paise / 100) : "");
const onlyMoney = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) =>
  set(e.target.value.replace(/[^\d.]/g, ""));
/** "…4521": enough to tell accounts apart without showing the whole number on a screen. */
const tail = (accountNo: string | null) => (accountNo ? `…${accountNo.slice(-4)}` : null);
/** "XXXX XXXX 8214": the full length hidden but for the last four digits. */
const masked = (accountNo: string) => `${"X".repeat(Math.max(0, accountNo.length - 4)).replace(/(.{4})/g, "$1 ")}${accountNo.slice(-4)}`;
const percent = (bp: number) => `${(bp / 100).toFixed(2).replace(/\.?0+$/, "")}%`;

/** Saves, refreshes the money data, says "done" and goes back. */
function useFinish(back: string) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** `work` may give back the page to go to instead of `to`. */
  const finish = async (work: () => Promise<unknown>, done: string, to: string = back) => {
    setBusy(true);
    setError(null);
    try {
      const next = await work();
      await qc.invalidateQueries({ queryKey: ["finance"] });
      toast(done);
      navigate(typeof next === "string" ? next : to, { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  return { finish, busy, setBusy, error, setError };
}

// ---- Everything the trust has in banks

function AccountCard({ a }: { a: BankAccount }) {
  const { t } = useTranslation();
  const dayText = useDayText();
  const old = !a.balanceOn || dayDiff(a.balanceOn, todayIST()) > STALE_DAYS;
  return (
    <Link
      to={`/money/accounts/${a.id}`}
      className={`block rounded-2xl border border-line bg-card px-4 py-3 ${a.isActive ? "" : "opacity-60"}`}
    >
      <span className="flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-xl font-bold leading-tight">{a.name}</span>
          <span className="block text-sm text-ink-soft">
            {[a.bankName, a.branch, tail(a.accountNo)].filter(Boolean).join(", ")}
          </span>
        </span>
        <span className="shrink-0 text-2xl font-bold tabular-nums">{formatRupees(a.balancePaise)}</span>
      </span>
      {a.isActive ? (
        <span className={`mt-1 block text-sm ${old ? "font-semibold text-m-slips" : "text-ink-soft"}`}>
          {a.balanceOn ? t("money.asOn", { day: dayText(a.balanceOn, true) }) : t("money.noBalance")}
          {old && a.balanceOn && `. ${t("money.old")}`}
        </span>
      ) : (
        <span className="mt-1 block text-sm text-ink-soft">{t("money.accountClosed")}</span>
      )}
    </Link>
  );
}

function DepositCard({ d }: { d: FixedDeposit }) {
  const { t } = useTranslation();
  const dayText = useDayText();
  const left = dayDiff(todayIST(), d.maturityDate);
  const closed = d.status === "closed";
  return (
    <Link
      to={`/money/fd/${d.id}`}
      className={`block rounded-2xl border bg-card px-4 py-3 ${
        closed ? "border-line opacity-60" : left <= SOON_DAYS ? "border-2 border-m-slips" : "border-line"
      }`}
    >
      <span className="flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-xl font-bold leading-tight">{d.bankName}</span>
          <span className="block text-sm text-ink-soft">
            {[d.fdNo && t("money.fdNoShort", { no: d.fdNo }), d.rateBp !== null && percent(d.rateBp)].filter(Boolean).join(", ")}
          </span>
        </span>
        <span className="shrink-0 text-2xl font-bold tabular-nums">{formatRupees(d.principalPaise)}</span>
      </span>
      <span className="mt-1 flex items-center gap-2 text-sm">
        {closed ? (
          <span className="text-ink-soft">
            {t("money.closedOn", { day: dayText(d.closedOn ?? d.maturityDate, true) })}, {formatRupees(d.closedPaise ?? 0)}
          </span>
        ) : (
          <>
            <span className="text-ink-soft">{t("money.maturesOn", { day: dayText(d.maturityDate, true) })}</span>
            <span
              className={`rounded-full px-2.5 py-0.5 font-semibold ${
                left < 0 ? "bg-bad/10 text-bad" : left <= SOON_DAYS ? "bg-saffron/30 text-ink" : "bg-line/60 text-ink-soft"
              }`}
            >
              {left < 0 ? t("money.notClosed") : left === 0 ? t("common.today") : t("money.daysLeft", { count: left })}
            </span>
          </>
        )}
      </span>
    </Link>
  );
}

export function MoneyHome() {
  const { t } = useTranslation();
  const finance = useFinance();
  const canManage = useCan("finance.manage");
  if (finance.isLoading) return <Shell title={t("money.title")} back="/"><Loading /></Shell>;
  const accounts = finance.data?.accounts ?? [];
  const deposits = finance.data?.deposits ?? [];
  const open = accounts.filter((a) => a.isActive);
  const shut = accounts.filter((a) => !a.isActive);
  const active = deposits.filter((d) => d.status === "active");
  const closed = deposits.filter((d) => d.status === "closed");
  const inBank = sum(open.map((a) => a.balancePaise));
  const inFd = sum(active.map((d) => d.principalPaise));
  const today = todayIST();
  const matured = active.filter((d) => d.maturityDate < today).length;
  const soon = active.filter((d) => d.maturityDate >= today && dayDiff(today, d.maturityDate) <= SOON_DAYS).length;
  const oldBalances = open.filter((a) => !a.balanceOn || dayDiff(a.balanceOn, today) > STALE_DAYS).length;

  const side = (
    <>
      <div className="rounded-3xl bg-m-bank px-5 py-4 text-white">
        <p className="text-base opacity-90">{t("money.total")}</p>
        <p className="text-4xl font-bold tabular-nums">{formatRupees(inBank + inFd)}</p>
        <div className="mt-3 grid grid-cols-2 gap-3 border-t border-white/25 pt-3">
          <p>
            <span className="block text-sm opacity-90">{t("money.inBank")}</span>
            <span className="text-xl font-bold tabular-nums">{formatRupees(inBank)}</span>
          </p>
          <p>
            <span className="block text-sm opacity-90">{t("money.inFd")}</span>
            <span className="text-xl font-bold tabular-nums">{formatRupees(inFd)}</span>
          </p>
        </div>
      </div>
      <p className="mt-2 text-sm text-ink-soft">{t("money.totalHelp")}</p>
      {matured > 0 && (
        <div className="mt-3">
          <Notice>{t("money.matured", { count: matured })}</Notice>
        </div>
      )}
      {soon > 0 && (
        <div className="mt-3">
          <Notice tone="info">
            <CalendarClock className="mr-1.5 inline size-5 align-text-bottom" aria-hidden />
            {t("money.soon", { count: soon })}
          </Notice>
        </div>
      )}
      {canManage && oldBalances > 0 && (
        <div className="mt-3">
          <Notice tone="info">{t("money.oldBalances", { count: oldBalances })}</Notice>
        </div>
      )}
    </>
  );

  return (
    <Shell title={t("money.title")} back="/" side={side}>
      <SectionTitle>{t("money.accounts")}</SectionTitle>
      {open.length === 0 ? (
        <Empty hint={canManage ? t("common.emptyAddHint", { button: t("money.addAccount") }) : undefined}>{t("money.noAccounts")}</Empty>
      ) : (
        <ul className="space-y-2">
          {open.map((a) => (
            <li key={a.id}>
              <AccountCard a={a} />
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <Link to="/money/accounts/new" className={`${plainLink} mt-2`}>
          <Plus className="size-5" aria-hidden />
          {t("money.addAccount")}
        </Link>
      )}

      <SectionTitle>{t("money.deposits")}</SectionTitle>
      {active.length === 0 ? <Empty>{t("money.noDeposits")}</Empty> : <DepositTable list={active} name="fd" />}
      {canManage && (
        <Link to="/money/fd/new" className={`${plainLink} mt-2`}>
          <Plus className="size-5" aria-hidden />
          {t("money.addDeposit")}
        </Link>
      )}

      {/* What is closed only matters now and then, so it folds away below what is in use. */}
      {(shut.length > 0 || closed.length > 0) && <div className="mt-6" />}
      {shut.length > 0 && (
        <Fold
          title={t("money.closedAccounts")}
          count={shut.length}
          icon={<Landmark className="size-7 shrink-0 text-ink-soft" aria-hidden />}
        >
          <ul className="space-y-2">
            {shut.map((a) => (
              <li key={a.id}>
                <AccountCard a={a} />
              </li>
            ))}
          </ul>
        </Fold>
      )}
      {closed.length > 0 && <ClosedDeposits list={closed} />}
    </Shell>
  );
}

/**
 * FDs as cards on a phone and a table on a computer. Those in use come soonest-to-mature first;
 * closed ones newest-closed first.
 */
function DepositTable({ list, name }: { list: FixedDeposit[]; name: string }) {
  const { t } = useTranslation();
  const dayText = useDayText();
  const closed = list[0]?.status === "closed";
  const ended = (d: FixedDeposit) => d.closedOn ?? d.maturityDate;
  const columns: Column<FixedDeposit>[] = [
    {
      key: "bank",
      label: t("table.col.bank"),
      sort: "text",
      value: (d) => d.bankName,
      cell: (d) => (
        <>
          <span className="block">{d.bankName}</span>
          <span className="block text-sm font-normal text-ink-soft">
            {[d.rateBp === null ? null : percent(d.rateBp), d.fdNo && t("money.fdNoShort", { no: d.fdNo })].filter(Boolean).join(" · ")}
          </span>
        </>
      ),
    },
    // Shown under the bank's name, so six columns fit beside the side column; it can still be the order.
    { key: "rate", label: t("table.col.rate"), sort: "amount", value: (d) => d.rateBp },
    { key: "start", label: t("table.col.start"), sort: "date", value: (d) => d.startDate, cell: (d) => dayText(d.startDate, true) },
    closed
      ? { key: "end", label: t("table.col.closedOn"), sort: "date", value: ended, cell: (d) => dayText(ended(d), true) }
      : {
          key: "end",
          label: t("table.col.matures"),
          sort: "date",
          value: (d) => d.maturityDate,
          cell: (d) => {
            const left = dayDiff(todayIST(), d.maturityDate);
            return (
              <>
                <span className="block">{dayText(d.maturityDate, true)}</span>
                <span className={`block text-sm ${left < 0 ? "font-semibold text-bad" : left <= SOON_DAYS ? "font-semibold text-m-slips" : "text-ink-soft"}`}>
                  {left < 0 ? t("money.notClosed") : left === 0 ? t("common.today") : t("money.daysLeft", { count: left })}
                </span>
              </>
            );
          },
        },
    { key: "amount", label: t("table.col.principal"), sort: "amount", end: true, value: (d) => d.principalPaise, cell: (d) => <span className="font-bold">{formatRupees(d.principalPaise)}</span> },
    closed
      ? { key: "back", label: t("table.col.cameBack"), sort: "amount", end: true, value: (d) => d.closedPaise, cell: (d) => formatRupees(d.closedPaise ?? 0) }
      : { key: "back", label: t("table.col.atMaturity"), sort: "amount", end: true, value: (d) => d.maturityPaise, cell: (d) => (d.maturityPaise === null ? "—" : formatRupees(d.maturityPaise)) },
  ];
  const view = useTable(list, { columns, sort: closed ? { key: "end", dir: "desc" } : { key: "end", dir: "asc" }, name });
  return (
    <TableList
      view={view}
      label={t(closed ? "money.closedDeposits" : "money.deposits")}
      rowKey={(d) => d.id}
      href={(d) => `/money/fd/${d.id}`}
      dim={(d) => d.status === "closed"}
      card={(d) => (
        <li key={d.id}>
          <DepositCard d={d} />
        </li>
      )}
    />
  );
}

/** FDs already closed, folded away and shown a part at a time: they add up over the years. */
function ClosedDeposits({ list }: { list: FixedDeposit[] }) {
  const { t } = useTranslation();
  return (
    <Fold
      title={t("money.closedDeposits")}
      count={list.length}
      summary={t("money.closedDepositsHelp", { amount: formatRupees(sum(list.map((d) => d.closedPaise ?? 0))) })}
      icon={<PiggyBank className="size-7 shrink-0 text-ink-soft" aria-hidden />}
    >
      <DepositTable list={list} name="cfd" />
    </Fold>
  );
}

// ---- One bank account

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line py-2.5 last:border-0">
      <dt className="min-w-0 flex-1 text-ink-soft">{label}</dt>
      <dd className="max-w-[65%] text-right text-lg font-semibold [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

export function AccountView() {
  const { id = "" } = useParams();
  const { t } = useTranslation();
  const finance = useFinance();
  const canManage = useCan("finance.manage");
  const canHistory = useCan("audit.view");
  const dayText = useDayText();
  const account = finance.data?.accounts.find((a) => a.id === id);
  const { finish, busy, error, setError } = useFinish(BACK);
  const [asking, setAsking] = useState(false);
  const [amount, setAmount] = useState("");
  const [on, setOn] = useState(todayIST());
  const [showNo, setShowNo] = useState(false);
  if (finance.isLoading) return <Shell title={t("money.account")} back={BACK}><Loading /></Shell>;
  if (!account) return <Shell title={t("money.account")} back={BACK}><Empty>{t("errors.not_found")}</Empty></Shell>;
  const old = account.isActive && (!account.balanceOn || dayDiff(account.balanceOn, todayIST()) > STALE_DAYS);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const balancePaise = rupeesToPaise(amount);
    if (balancePaise === null) return setError(t("errors.amount_required"));
    if (account.balanceOn && on < account.balanceOn) {
      return setError(t("errors.balance_older", { day: dayText(account.balanceOn, true) }));
    }
    void finish(() => api.post(`/finance/accounts/${account.id}/balance`, { balancePaise, balanceOn: on }), t("common.saved"));
  };

  return (
    <Shell title={account.name} back={BACK}>
      <div className="rounded-3xl border-2 border-m-bank bg-card px-5 py-4 text-center">
        <Landmark className="mx-auto size-9 text-m-bank" aria-hidden />
        <p className="mt-1 text-4xl font-bold tabular-nums">{formatRupees(account.balancePaise)}</p>
        <p className={old ? "font-semibold text-m-slips" : "text-ink-soft"}>
          {account.balanceOn ? t("money.asOn", { day: dayText(account.balanceOn, true) }) : t("money.noBalance")}
          {old && account.balanceOn && `. ${t("money.old")}`}
        </p>
      </div>

      {canManage && account.isActive && !asking && (
        <div className="mt-3">
          <Button variant="ok" onClick={() => setAsking(true)}>
            {t("money.newBalance")}
          </Button>
        </div>
      )}
      {asking && (
        <form className="mt-3 space-y-4 rounded-2xl border-2 border-ok bg-card p-4" onSubmit={save}>
          <Field label={`${t("money.balanceNow")} (₹)`} help={t("money.balanceHelp")}>
            <TextInput
              autoFocus
              inputMode="decimal"
              value={amount}
              onChange={onlyMoney(setAmount)}
              className="text-2xl font-bold tabular-nums"
            />
          </Field>
          <div>
            <p className="mb-1.5 font-semibold">{t("money.balanceDay")}</p>
            <DayChoice value={on} onChange={setOn} />
          </div>
          {error && <Notice>{error}</Notice>}
          <Button type="submit" variant="ok" disabled={busy}>
            {t("common.save")}
          </Button>
          <Button variant="plain" onClick={() => setAsking(false)}>
            {t("common.keep")}
          </Button>
        </form>
      )}

      <dl className="mt-4 rounded-2xl border border-line bg-card px-4">
        <Fact label={t("money.bankName")}>{account.bankName}</Fact>
        {account.branch && <Fact label={t("money.branch")}>{account.branch}</Fact>}
        {account.accountNo && (
          <Fact label={t("money.accountNo")}>
            <span className="tabular-nums">{showNo ? account.accountNo : masked(account.accountNo)}</span>
            <button type="button" className="ml-3 min-h-11 font-semibold text-brand underline" onClick={() => setShowNo(!showNo)}>
              {t(showNo ? "money.hideNo" : "money.showNo")}
            </button>
          </Fact>
        )}
        <Fact label={t("money.kind")}>{t(`money.kinds.${account.kind}`)}</Fact>
        {!account.isActive && <Fact label={t("history.fields.status")}>{t("money.accountClosed")}</Fact>}
        {account.note && <Fact label={t("history.fields.note")}>{account.note}</Fact>}
      </dl>

      <div className="mt-4 space-y-2">
        <Link to={`/money/accounts/${account.id}/txns`} className={plainLink}>
          <ListOrdered className="size-5" aria-hidden />
          {t("money.seeStatement")}
        </Link>
        {canManage && account.isActive && (
          <Link to={`/money/accounts/${account.id}/import`} className={plainLink}>
            <Upload className="size-5" aria-hidden />
            {t("money.upload")}
          </Link>
        )}
        {canManage && (
          <Link to={`/money/accounts/${account.id}/edit`} className={plainLink}>
            <Pencil className="size-5" aria-hidden />
            {t("common.edit")}
          </Link>
        )}
        {canHistory && (
          <Link to={`/history?entity=bank_account&entityId=${account.id}`} className={plainLink}>
            <History className="size-5" aria-hidden />
            {t("common.history")}
          </Link>
        )}
      </div>
    </Shell>
  );
}

export function AccountForm() {
  const { id } = useParams();
  const { t } = useTranslation();
  const finance = useFinance();
  const existing = id ? finance.data?.accounts.find((a) => a.id === id) : undefined;
  if (id && finance.isLoading) return <Shell title={t("money.editAccount")} back={BACK}><Loading /></Shell>;
  if (id && !existing) return <Shell title={t("money.editAccount")} back={BACK}><Empty>{t("errors.not_found")}</Empty></Shell>;
  return <AccountFormInner key={id ?? "new"} existing={existing} />;
}

function AccountFormInner({ existing }: { existing?: BankAccount }) {
  const { t } = useTranslation();
  const back = existing ? `/money/accounts/${existing.id}` : BACK;
  const { finish, busy, error, setError } = useFinish(back);
  const [name, setName] = useState(existing?.name ?? "");
  const [bankName, setBankName] = useState(existing?.bankName ?? "");
  const [branch, setBranch] = useState(existing?.branch ?? "");
  const [accountNo, setAccountNo] = useState(existing?.accountNo ?? "");
  const [kind, setKind] = useState<BankAccount["kind"]>(existing?.kind ?? "savings");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState(existing?.note ?? "");
  const [isActive, setIsActive] = useState(existing?.isActive ?? true);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const balancePaise = amount ? rupeesToPaise(amount) : null;
    if (amount && balancePaise === null) return setError(t("errors.amount_required"));
    if (existing?.isActive && !isActive && existing.balancePaise !== 0) return setError(t("errors.account_has_balance"));
    const data = {
      name,
      bankName,
      branch: branch.trim() || null,
      accountNo: accountNo.trim() || null,
      kind,
      note: note.trim() || null,
      isActive,
    };
    void finish(async () => {
      if (existing) return api.patch(`/finance/accounts/${existing.id}`, data);
      const made = await api.post<{ id: string }>("/finance/accounts", data);
      if (balancePaise !== null) {
        await api.post(`/finance/accounts/${made.id}/balance`, { balancePaise, balanceOn: todayIST() });
      }
    }, t("common.saved"));
  };

  return (
    <Shell title={t(existing ? "money.editAccount" : "money.addAccount")} back={back}>
      <form className="space-y-5" onSubmit={save}>
        <Field label={t("money.accountName")} help={t("money.accountNameHelp")}>
          <TextInput value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
        </Field>
        <Field label={t("money.bankName")}>
          <TextInput value={bankName} onChange={(e) => setBankName(e.target.value)} required maxLength={80} />
        </Field>
        <Field label={t("money.branch")} optional>
          <TextInput value={branch} onChange={(e) => setBranch(e.target.value)} maxLength={60} />
        </Field>
        <Field label={t("money.accountNo")} optional>
          <TextInput inputMode="numeric" value={accountNo} onChange={(e) => setAccountNo(e.target.value)} maxLength={30} />
        </Field>
        <div>
          <p className="mb-1.5 font-semibold">{t("money.kind")}</p>
          <Choices
            value={kind}
            onChange={setKind}
            options={(["savings", "current", "other"] as const).map((k) => ({ value: k, label: t(`money.kinds.${k}`) }))}
          />
        </div>
        {!existing && (
          <Field label={`${t("money.balanceNow")} (₹)`} help={t("money.balanceHelp")}>
            <TextInput inputMode="decimal" value={amount} onChange={onlyMoney(setAmount)} className="text-2xl font-bold tabular-nums" />
          </Field>
        )}
        <Field label={t("money.note")}>
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </Field>
        {existing && (
          <Check
            checked={isActive}
            onChange={setIsActive}
            label={t("money.accountOpen")}
            help={existing.balancePaise !== 0 && existing.isActive ? t("money.closeNeedsZero") : t("money.accountOpenHelp")}
          />
        )}
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy}>
          {t("common.save")}
        </Button>
      </form>
    </Shell>
  );
}

// ---- One fixed deposit

export function DepositView() {
  const { id = "" } = useParams();
  const { t } = useTranslation();
  const finance = useFinance();
  const canManage = useCan("finance.manage");
  const canHistory = useCan("audit.view");
  const dayText = useDayText();
  const d = finance.data?.deposits.find((x) => x.id === id);
  const [asking, setAsking] = useState(false);
  if (finance.isLoading) return <Shell title={t("money.deposit")} back={BACK}><Loading /></Shell>;
  if (!d) return <Shell title={t("money.deposit")} back={BACK}><Empty>{t("errors.not_found")}</Empty></Shell>;

  const left = dayDiff(todayIST(), d.maturityDate);
  const closed = d.status === "closed";
  const gain = d.closedPaise === null ? null : d.closedPaise - d.principalPaise;
  const fd = (x: string | null) => finance.data?.deposits.find((y) => y.id === x);
  const from = fd(d.renewedFrom);
  const into = fd(d.renewedInto);

  return (
    <Shell title={t("money.deposit")} back={BACK}>
      <div className="rounded-3xl border-2 border-m-bank bg-card px-5 py-4 text-center">
        <PiggyBank className="mx-auto size-9 text-m-bank" aria-hidden />
        <p className="mt-1 text-4xl font-bold tabular-nums">{formatRupees(d.principalPaise)}</p>
        <p className="text-ink-soft">{d.bankName}</p>
        {!closed && (
          <p className={`mt-1 font-semibold ${left < 0 ? "text-bad" : left <= SOON_DAYS ? "text-m-slips" : "text-ink-soft"}`}>
            {left < 0 ? t("money.overdue") : left === 0 ? t("money.maturesToday") : t("money.daysLeft", { count: left })}
          </p>
        )}
        {closed && <p className="mt-1 font-semibold text-ink-soft">{t(into ? "money.renewedTag" : "money.closedTag")}</p>}
      </div>

      <dl className="mt-4 rounded-2xl border border-line bg-card px-4">
        {d.fdNo && <Fact label={t("money.fdNo")}>{d.fdNo}</Fact>}
        {d.rateBp !== null && <Fact label={t("money.rate")}>{percent(d.rateBp)}</Fact>}
        <Fact label={t("money.startDate")}>{dayText(d.startDate, true)}</Fact>
        <Fact label={t("money.maturityDate")}>{dayText(d.maturityDate, true)}</Fact>
        {d.maturityPaise !== null && <Fact label={t("money.maturityAmount")}>{formatRupees(d.maturityPaise)}</Fact>}
        {closed && <Fact label={t("money.closedDay")}>{dayText(d.closedOn ?? d.maturityDate, true)}</Fact>}
        {closed && <Fact label={t("money.cameBack")}>{formatRupees(d.closedPaise ?? 0)}</Fact>}
        {gain !== null && (
          <Fact label={t(gain < 0 ? "money.lost" : "money.interest")}>
            <span className={gain < 0 ? "text-bad" : ""}>{formatRupees(Math.abs(gain))}</span>
          </Fact>
        )}
        {d.note && <Fact label={t("history.fields.note")}>{d.note}</Fact>}
      </dl>

      {(from || into) && (
        <>
          <SectionTitle>{t("money.fdHistory")}</SectionTitle>
          <div className="space-y-2">
            {from && (
              <Link to={`/money/fd/${from.id}`} className={plainLink}>
                {t("money.renewedFrom", { amount: formatRupees(from.principalPaise), day: dayText(from.startDate, true) })}
              </Link>
            )}
            {into && (
              <Link to={`/money/fd/${into.id}`} className={plainLink}>
                {t("money.renewedInto", { amount: formatRupees(into.principalPaise), day: dayText(into.maturityDate, true) })}
              </Link>
            )}
          </div>
        </>
      )}

      {d.attachmentIds.length > 0 && (
        <>
          <SectionTitle>{t("money.receipt")}</SectionTitle>
          <div className="flex flex-wrap gap-2">
            {d.attachmentIds.map((f) => (
              <PhotoThumb key={f} id={f} group={d.attachmentIds} name={t("money.receipt")} />
            ))}
          </div>
        </>
      )}

      <div className="mt-4 space-y-2">
        {canManage && !closed && !asking && (
          <>
            <Button variant="ok" onClick={() => setAsking(true)}>
              {t("money.closeDeposit")}
            </Button>
            <Link to={`/money/fd/${d.id}/edit`} className={plainLink}>
              <Pencil className="size-5" aria-hidden />
              {t("common.edit")}
            </Link>
          </>
        )}
        {asking && <CloseDeposit d={d} onBack={() => setAsking(false)} />}
        {canManage && closed && (
          <Link to={`/money/fd/${d.id}/edit`} className={plainLink}>
            <Pencil className="size-5" aria-hidden />
            {t("money.editNote")}
          </Link>
        )}
        {canHistory && (
          <Link to={`/history?entity=deposit&entityId=${d.id}`} className={plainLink}>
            <History className="size-5" aria-hidden />
            {t("common.history")}
          </Link>
        )}
      </div>
    </Shell>
  );
}

/** Records an FD that matured or was broken: the money came back, or the bank renewed it into a new FD. */
function CloseDeposit({ d, onBack }: { d: FixedDeposit; onBack: () => void }) {
  const { t } = useTranslation();
  const { finish, busy, error, setError } = useFinish(BACK);
  const [renewed, setRenewed] = useState(false);
  const [amount, setAmount] = useState(rupees(d.maturityPaise));
  const [on, setOn] = useState(d.maturityDate < todayIST() ? d.maturityDate : todayIST());
  const [newPrincipal, setNewPrincipal] = useState("");
  const [newMaturityDate, setNewMaturityDate] = useState("");
  const [newRate, setNewRate] = useState(d.rateBp !== null ? String(d.rateBp / 100) : "");
  const [newMaturity, setNewMaturity] = useState("");
  // A renewed FD usually gets a new receipt number, so it is not copied over.
  const [newFdNo, setNewFdNo] = useState("");
  // Less back than was put in is unusual (an FD broken early with a penalty), so it is asked twice.
  const [sure, setSure] = useState(false);
  const closedPaise = rupeesToPaise(amount);
  const less = closedPaise !== null && closedPaise < d.principalPaise;

  const close = (e: React.FormEvent) => {
    e.preventDefault();
    if (!closedPaise) return setError(t("errors.amount_required"));
    if (on < d.startDate) return setError(t("errors.bad_dates"));
    if (less && !sure) {
      setSure(true);
      return setError(t("money.lessThanPut", { amount: formatRupees(d.principalPaise - closedPaise) }));
    }
    let renew = null;
    if (renewed) {
      const principalPaise = newPrincipal ? rupeesToPaise(newPrincipal) : closedPaise;
      if (!principalPaise) return setError(t("errors.amount_required"));
      if (!newMaturityDate) return setError(t("errors.maturity_required"));
      if (newMaturityDate <= on) return setError(t("errors.bad_dates"));
      const rateNumber = newRate ? Number(newRate) : null;
      if (rateNumber !== null && (!Number.isFinite(rateNumber) || rateNumber > 50)) return setError(t("errors.invalid_input"));
      renew = {
        fdNo: newFdNo.trim() || null,
        principalPaise,
        rateBp: rateNumber === null ? null : Math.round(rateNumber * 100),
        maturityDate: newMaturityDate,
        maturityPaise: newMaturity ? rupeesToPaise(newMaturity) : null,
      };
    }
    void finish(async () => {
      const out = await api.post<{ renewedInto: string | null }>(`/finance/deposits/${d.id}/close`, { closedOn: on, closedPaise, renew });
      // After a renewal the new FD is shown, so its details can be checked.
      return out.renewedInto ? `/money/fd/${out.renewedInto}` : undefined;
    }, t(renewed ? "money.renewedDone" : "money.closedDone"));
  };

  return (
    <form className="space-y-4 rounded-2xl border-2 border-ok bg-card p-4" onSubmit={close}>
      <div>
        <p className="mb-1.5 font-semibold">{t("money.whatHappened")}</p>
        <Choices
          value={renewed ? "renew" : "back"}
          onChange={(v) => setRenewed(v === "renew")}
          options={[
            { value: "back", label: t("money.moneyBack") },
            { value: "renew", label: t("money.renewedChoice") },
          ]}
        />
      </div>
      <Field label={`${t("money.cameBack")} (₹)`} help={t(renewed ? "money.cameBackRenewHelp" : "money.cameBackHelp")}>
        <TextInput
          inputMode="decimal"
          value={amount}
          onChange={(e) => {
            setSure(false);
            onlyMoney(setAmount)(e);
          }}
          className="text-2xl font-bold tabular-nums"
        />
      </Field>
      {d.maturityPaise !== null && closedPaise !== null && closedPaise !== d.maturityPaise && (
        <p className="text-sm font-semibold text-m-slips">
          {t(closedPaise < d.maturityPaise ? "money.lessThanExpected" : "money.moreThanExpected", {
            amount: formatRupees(Math.abs(closedPaise - d.maturityPaise)),
          })}
        </p>
      )}
      <div>
        <p className="mb-1.5 font-semibold">{t("money.closedDay")}</p>
        <DayChoice value={on} onChange={setOn} />
      </div>
      {renewed && (
        <div className="space-y-4 rounded-2xl border border-line p-3">
          <p className="font-bold">{t("money.newFd")}</p>
          <Field label={`${t("money.principal")} (₹)`} help={t("money.newPrincipalHelp")}>
            <TextInput inputMode="decimal" value={newPrincipal} placeholder={amount} onChange={onlyMoney(setNewPrincipal)} />
          </Field>
          <Field label={t("money.maturityDate")}>
            <input
              type="date"
              value={newMaturityDate}
              min={on}
              onChange={(e) => setNewMaturityDate(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label={`${t("money.rate")} (%)`} optional>
            <TextInput inputMode="decimal" value={newRate} onChange={onlyMoney(setNewRate)} maxLength={5} />
          </Field>
          <Field label={`${t("money.maturityAmount")} (₹)`} optional help={t("money.maturityAmountHelp")}>
            <TextInput inputMode="decimal" value={newMaturity} onChange={onlyMoney(setNewMaturity)} />
          </Field>
          <Field label={t("money.fdNo")} optional>
            <TextInput value={newFdNo} onChange={(e) => setNewFdNo(e.target.value)} maxLength={40} />
          </Field>
        </div>
      )}
      {error && <Notice>{error}</Notice>}
      <Button type="submit" variant="ok" disabled={busy}>
        {t(renewed ? "money.saveRenewed" : "money.closeDeposit")}
      </Button>
      <Button variant="plain" onClick={onBack}>
        {t("common.keep")}
      </Button>
    </form>
  );
}

export function DepositForm() {
  const { id } = useParams();
  const { t } = useTranslation();
  const finance = useFinance();
  const existing = id ? finance.data?.deposits.find((d) => d.id === id) : undefined;
  if (id && finance.isLoading) return <Shell title={t("money.editDeposit")} back={BACK}><Loading /></Shell>;
  if (id && !existing) return <Shell title={t("money.editDeposit")} back={BACK}><Empty>{t("errors.not_found")}</Empty></Shell>;
  return <DepositFormInner key={id ?? "new"} existing={existing} banks={[...new Set((finance.data?.accounts ?? []).map((a) => a.bankName))]} />;
}

function DepositFormInner({ existing, banks }: { existing?: FixedDeposit; banks: string[] }) {
  const { t } = useTranslation();
  const back = existing ? `/money/fd/${existing.id}` : BACK;
  const { finish, busy, setBusy, error, setError } = useFinish(back);
  const [bankName, setBankName] = useState(existing?.bankName ?? (banks.length === 1 ? banks[0] : ""));
  const [fdNo, setFdNo] = useState(existing?.fdNo ?? "");
  const [principal, setPrincipal] = useState(rupees(existing?.principalPaise));
  const [rate, setRate] = useState(existing?.rateBp != null ? String(existing.rateBp / 100) : "");
  const [startDate, setStartDate] = useState(existing?.startDate ?? todayIST());
  const [maturityDate, setMaturityDate] = useState(existing?.maturityDate ?? "");
  const [maturity, setMaturity] = useState(rupees(existing?.maturityPaise));
  const [note, setNote] = useState(existing?.note ?? "");
  const [photos, setPhotos] = useState<string[]>(existing?.attachmentIds ?? []);

  // A closed FD is settled: only its number, note and photos can still be fixed.
  const settled = existing?.status === "closed";

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (settled && existing) {
      const data = { fdNo: fdNo.trim() || null, note: note.trim() || null, attachmentIds: photos };
      return void finish(() => api.patch(`/finance/deposits/${existing.id}`, data), t("common.saved"));
    }
    const principalPaise = rupeesToPaise(principal);
    if (!principalPaise) return setError(t("errors.amount_required"));
    if (!maturityDate) return setError(t("errors.maturity_required"));
    if (maturityDate <= startDate) return setError(t("errors.bad_dates"));
    const rateNumber = rate ? Number(rate) : null;
    if (rateNumber !== null && (!Number.isFinite(rateNumber) || rateNumber > 50)) return setError(t("errors.invalid_input"));
    const maturityPaise = maturity ? rupeesToPaise(maturity) : null;
    if (maturityPaise !== null && maturityPaise < principalPaise) return setError(t("errors.maturity_below_principal"));
    const data = {
      bankName,
      fdNo: fdNo.trim() || null,
      principalPaise,
      rateBp: rateNumber === null ? null : Math.round(rateNumber * 100),
      startDate,
      maturityDate,
      maturityPaise,
      note: note.trim() || null,
      attachmentIds: photos,
    };
    void finish(
      () => (existing ? api.patch(`/finance/deposits/${existing.id}`, data) : api.post("/finance/deposits", data)),
      t("common.saved"),
    );
  };

  return (
    <Shell title={t(existing ? "money.editDeposit" : "money.addDeposit")} back={back}>
      <form className="space-y-5" onSubmit={save}>
        <div hidden={settled} className="space-y-5">
          <Field label={t("money.bankName")}>
            <TextInput value={bankName} onChange={(e) => setBankName(e.target.value)} required={!settled} maxLength={80} list="banks" />
            <datalist id="banks">
              {banks.map((b) => (
                <option key={b} value={b} />
              ))}
            </datalist>
          </Field>
          <Field label={`${t("money.principal")} (₹)`}>
            <TextInput inputMode="decimal" value={principal} onChange={onlyMoney(setPrincipal)} className="text-2xl font-bold tabular-nums" />
          </Field>
          <Field label={t("money.startDate")}>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required={!settled} className={inputClass} />
          </Field>
          <Field label={t("money.maturityDate")} help={t("money.maturityHelp")}>
            <input
              type="date"
              value={maturityDate}
              min={startDate}
              onChange={(e) => setMaturityDate(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label={`${t("money.rate")} (%)`} optional>
            <TextInput inputMode="decimal" value={rate} onChange={onlyMoney(setRate)} maxLength={5} />
          </Field>
          <Field label={`${t("money.maturityAmount")} (₹)`} optional help={t("money.maturityAmountHelp")}>
            <TextInput inputMode="decimal" value={maturity} onChange={onlyMoney(setMaturity)} />
          </Field>
        </div>
        <Field label={t("money.fdNo")} optional>
          <TextInput value={fdNo} onChange={(e) => setFdNo(e.target.value)} maxLength={40} />
        </Field>
        <div>
          <p className="mb-1.5 font-semibold">{t("money.receipt")}</p>
          <PhotoPicker ids={photos} onChange={setPhotos} onBusy={setBusy} />
        </div>
        <Field label={t("money.note")}>
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </Field>
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy}>
          {t("common.save")}
        </Button>
      </form>
    </Shell>
  );
}
