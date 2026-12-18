import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, CircleCheck, History, Pencil, Plus, Wallet } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { addMonths, todayIST } from "../../shared/dates";
import { formatRupees, rupeesToPaise } from "../../shared/money";
import { monthPay, rateFor } from "../../shared/salary";
import { SALARY_KINDS, SALARY_MODES } from "../../shared/schemas";
import type { SalaryPayment, StaffPay } from "../../shared/types";
import { type Column, MoreRows, SortChoice, TableList, useTable, withParam } from "../components/DataView";
import { Shell } from "../components/Shell";
import {
  Avatar,
  bigLink,
  Button,
  Check,
  Choices,
  DayChoice,
  Empty,
  Field,
  inputClass,
  Loading,
  matches,
  MonthNav,
  Notice,
  plainLink,
  SearchBox,
  SectionTitle,
  TextInput,
  usePaged,
  useToast,
} from "../components/ui";
import { api } from "../lib/api";
import { fullName, useCan, useDayText, useErrorText, usePeople, useSalary } from "../lib/data";

const BACK = "/pay";
const bigLinkClass = bigLink("bg-m-pay border-m-pay-deep");

/** "ડિસેમ્બર 2026" for "2026-12". */
function useMonthText() {
  const { i18n } = useTranslation();
  const format = new Intl.DateTimeFormat(i18n.language === "en" ? "en-IN" : "gu-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  return (month: string) => format.format(new Date(`${month}-01T00:00:00Z`));
}

function useNames() {
  const people = usePeople();
  return (id: string) => {
    const p = people.data?.find((x) => x.id === id);
    return { person: p, name: p ? fullName(p.name, p.honorific) : "?" };
  };
}

type MonthState = ReturnType<typeof monthPay>;

/** "Paid in full", "₹4,000 left", "₹3,000 given ahead" or nothing owed, as a small coloured tag. */
function PayTag({ m }: { m: MonthState }) {
  const { t } = useTranslation();
  if (m.aheadPaise > 0) {
    return (
      <span className="rounded-full bg-line/60 px-2.5 py-1 text-sm font-semibold text-ink">
        {t("pay.ahead", { amount: formatRupees(m.aheadPaise) })}
      </span>
    );
  }
  if (m.leftPaise > 0) {
    return (
      <span className="rounded-full bg-saffron/30 px-2.5 py-1 text-sm font-semibold text-ink">
        {t("pay.left", { amount: formatRupees(m.leftPaise) })}
      </span>
    );
  }
  if (!m.duePaise && !m.paidPaise) return <span className="text-sm text-ink-soft">{t("pay.notOwed")}</span>;
  return (
    <span className="flex items-center gap-1 rounded-full bg-ok/10 px-2.5 py-1 text-sm font-semibold text-ok">
      <CircleCheck className="size-4" aria-hidden />
      {t("pay.paidFull")}
    </span>
  );
}

/** What came from earlier months: salary still owed, or an advance still to cut. */
function Carried({ m }: { m: MonthState }) {
  const { t } = useTranslation();
  if (m.carriedPaise > 0) return <>{t("pay.carriedOwed", { amount: formatRupees(m.carriedPaise) })}</>;
  if (m.carriedPaise < 0) return <>{t("pay.carriedAhead", { amount: formatRupees(-m.carriedPaise) })}</>;
  return null;
}

// ---- Everyone's pay for one month

export function PayHome() {
  const { t } = useTranslation();
  const salary = useSalary();
  const names = useNames();
  const dayText = useDayText();
  const canManage = useCan("salary.manage");
  const [params, setParams] = useSearchParams();
  const month = params.get("month") ?? todayIST().slice(0, 7);
  const q = params.get("q") ?? "";
  const setQ = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set("q", value);
    else next.delete("q");
    setParams(next, { replace: true });
  };
  const payments = salary.data?.payments ?? [];
  const rows = (salary.data?.staff ?? [])
    .map((pay) => ({ pay, m: monthPay(pay, payments, month), ...names(pay.personId) }))
    // A month before someone started, or after they left and were settled, has nothing to show for them.
    .filter(({ m }) => m.duePaise > 0 || m.paidPaise + m.bonusPaise > 0 || m.leftPaise > 0);
  const found = rows.filter((r) => matches(q, r.name, r.person?.designation, r.person?.phone));
  type Row = (typeof rows)[number];
  const columns: Column<Row>[] = [
    {
      key: "name",
      label: t("table.col.name"),
      sort: "text",
      value: (r) => r.name,
      cell: (r) => (
        <>
          <span className="block">{r.name}</span>
          {r.person?.designation && <span className="block text-sm font-normal text-ink-soft">{r.person.designation}</span>}
          {r.pay.leftOn && r.pay.leftOn.slice(0, 7) <= month && (
            <span className="block text-sm font-normal text-ink-soft">{t("pay.leftOnShort", { day: dayText(r.pay.leftOn, true) })}</span>
          )}
        </>
      ),
    },
    { key: "rate", label: t("table.col.perMonth"), sort: "amount", end: true, value: (r) => rateFor(r.pay, month), cell: (r) => formatRupees(rateFor(r.pay, month)) },
    { key: "due", label: t("table.col.due"), sort: "amount", end: true, value: (r) => r.m.duePaise, cell: (r) => formatRupees(r.m.duePaise) },
    { key: "paid", label: t("pay.given"), sort: "amount", end: true, value: (r) => r.m.paidPaise, cell: (r) => formatRupees(r.m.paidPaise) },
    {
      key: "left",
      label: t("pay.toGive"),
      sort: "amount",
      value: (r) => r.m.leftPaise - r.m.aheadPaise,
      cell: (r) => (
        <>
          <PayTag m={r.m} />
          {r.m.carriedPaise !== 0 && (
            <span className="mt-1 block text-sm font-semibold text-m-slips">
              <Carried m={r.m} />
            </span>
          )}
        </>
      ),
    },
  ];
  const view = useTable(found, { columns, sort: { key: "name", dir: "asc" }, resetKey: `${month}|${q}`, rank: (r) => (r.pay.isActive ? 0 : 1) });
  if (salary.isLoading) return <Shell title={t("pay.title")} back="/"><Loading /></Shell>;

  const total = (key: "duePaise" | "paidPaise" | "leftPaise" | "bonusPaise") => rows.reduce((s, r) => s + r.m[key], 0);

  const side = (
    <>
      <MonthNav month={month} onChange={(m) => setParams(withParam("month", m), { replace: true })} />
      <div className="mt-3 rounded-3xl bg-m-pay px-5 py-4 text-white">
        <p className="text-base opacity-90">{t("pay.monthTotal")}</p>
        <p className="text-4xl font-bold tabular-nums">{formatRupees(total("duePaise"))}</p>
        <div className="mt-3 grid grid-cols-2 gap-3 border-t border-white/25 pt-3">
          <p>
            <span className="block text-sm opacity-90">{t("pay.given")}</span>
            <span className="text-xl font-bold tabular-nums">{formatRupees(total("paidPaise"))}</span>
          </p>
          <p>
            <span className="block text-sm opacity-90">{t("pay.toGive")}</span>
            <span className="text-xl font-bold tabular-nums">{formatRupees(total("leftPaise"))}</span>
          </p>
        </div>
        {total("bonusPaise") > 0 && (
          <p className="mt-2 text-sm opacity-90">{t("pay.bonusAlso", { amount: formatRupees(total("bonusPaise")) })}</p>
        )}
      </div>
      {canManage && (
        <Link to="/pay/set" className={`${plainLink} mt-3`}>
          <Plus className="size-5" aria-hidden />
          {t("pay.setNew")}
        </Link>
      )}
      <p className="mt-3 text-sm text-ink-soft">{t("pay.privacy")}</p>
      {/* A handful of workers are seen at a glance; a long list gets a search. */}
      {(rows.length > 10 || q) && (
        <div className="mt-4">
          <SearchBox value={q} onChange={setQ} label={t("pay.search")} />
        </div>
      )}
    </>
  );

  return (
    <Shell title={t("pay.title")} back="/" side={side}>
      <SectionTitle>{t("pay.staff")}</SectionTitle>
      {rows.length === 0 ? (
        <Empty hint={canManage ? t("common.emptyAddHint", { button: t("pay.setNew") }) : undefined}>{t("pay.empty")}</Empty>
      ) : found.length === 0 ? (
        <Empty>{t("common.noMatch")}</Empty>
      ) : (
        <>
          <TableList
            view={view}
            label={t("pay.staff")}
            testId="pay-list"
            rowKey={(r) => r.pay.personId}
            href={(r) => `/pay/${r.pay.personId}?month=${month}`}
            dim={(r) => !r.pay.isActive}
            card={(r) => (
              <li key={r.pay.personId}>
                <Link
                  to={`/pay/${r.pay.personId}?month=${month}`}
                  className={`flex min-h-16 items-center gap-3 rounded-2xl border border-line bg-card px-3 py-2.5 hover:border-ink-soft/40 ${r.pay.isActive ? "" : "opacity-60"}`}
                >
                  {r.person && <Avatar name={r.person.name} id={r.person.id} />}
                  <span className="min-w-0 flex-1">
                    <span className="block text-lg font-semibold leading-tight">{r.name}</span>
                    <span className="block text-sm text-ink-soft">
                      {[r.person?.designation, t("pay.perMonth", { amount: formatRupees(rateFor(r.pay, month)) })].filter(Boolean).join(", ")}
                    </span>
                    {r.pay.leftOn && r.pay.leftOn.slice(0, 7) <= month && (
                      <span className="block text-sm text-ink-soft">{t("pay.leftOnShort", { day: dayText(r.pay.leftOn, true) })}</span>
                    )}
                    {r.m.carriedPaise !== 0 && (
                      <span className="block text-sm font-semibold text-m-slips">
                        <Carried m={r.m} />
                      </span>
                    )}
                    <span className="mt-1 flex">
                      <PayTag m={r.m} />
                    </span>
                  </span>
                  <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
                </Link>
              </li>
            )}
          />
        </>
      )}
    </Shell>
  );
}

// ---- One person's pay, month by month

/** Undoing a payment written by mistake: a small button, then the reason. */
function CancelPayment({ p }: { p: SalaryPayment }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cancel = async () => {
    if (!reason.trim()) return setError(t("errors.reason_required"));
    setBusy(true);
    setError(null);
    try {
      await api.post(`/salary/payments/${p.id}/cancel`, { reason });
      await qc.invalidateQueries({ queryKey: ["salary"] });
      toast(t("pay.cancelled"));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  if (p.status === "cancelled") return null;
  if (!asking) {
    return (
      <button type="button" className="mt-1 min-h-11 text-base font-semibold text-bad underline" onClick={() => setAsking(true)}>
        {t("pay.cancelPayment")}
      </button>
    );
  }
  return (
    <div className="mt-2 space-y-3 rounded-2xl border-2 border-bad p-3">
      <Field label={t("pay.cancelWhy")}>
        <TextInput autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
      </Field>
      {error && <Notice>{error}</Notice>}
      <Button variant="bad" disabled={busy} onClick={() => void cancel()}>
        {t("pay.cancelConfirm")}
      </Button>
      <Button variant="plain" onClick={() => setAsking(false)}>
        {t("common.keep")}
      </Button>
    </div>
  );
}

function PaymentRow({ p, canManage }: { p: SalaryPayment; canManage: boolean }) {
  const { t } = useTranslation();
  const dayText = useDayText();
  const cancelled = p.status === "cancelled";
  return (
    <li className={`rounded-2xl border border-line bg-card px-4 py-3 ${cancelled ? "opacity-60" : ""}`}>
      <div className="flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-lg font-semibold leading-tight">
            {t(`pay.kinds.${p.kind}`)}
            {cancelled && <span className="ml-2 text-sm font-semibold text-bad">{t("pay.cancelledTag")}</span>}
          </span>
          <span className="block text-sm text-ink-soft">
            {dayText(p.paidOn, true)}, {t(`pay.modes.${p.mode}`)}
          </span>
          {p.note && <span className="block text-sm text-ink-soft">{p.note}</span>}
          {cancelled && p.cancelReason && (
            <span className="block text-sm text-bad">
              {t("common.reason")}: {p.cancelReason}
            </span>
          )}
        </span>
        <span className={`shrink-0 text-xl font-bold tabular-nums ${cancelled ? "line-through" : ""}`}>{formatRupees(p.amountPaise)}</span>
      </div>
      {canManage && <CancelPayment p={p} />}
    </li>
  );
}

export function PersonPay({ myPersonId }: { myPersonId: string }) {
  const { personId = "" } = useParams();
  const { t } = useTranslation();
  const salary = useSalary();
  const names = useNames();
  const monthText = useMonthText();
  const dayText = useDayText();
  const canSee = [useCan("salary.view"), useCan("salary.manage")].some(Boolean);
  const canManage = useCan("salary.manage");
  const canHistory = useCan("audit.view");
  const [params, setParams] = useSearchParams();
  const today = todayIST();
  const month = params.get("month") ?? today.slice(0, 7);
  const payments = (salary.data?.payments ?? []).filter((p) => p.personId === personId);
  const months = [...new Set(payments.map((p) => p.month))].sort().reverse();
  // Years of pay add up: a year of months at a time, newest first.
  const history = usePaged(months, personId, 12);
  const payColumns: Column<SalaryPayment>[] = [
    { key: "month", label: t("table.col.forMonth"), sort: "date", value: (p) => `${p.month}|${p.paidOn}`, cell: (p) => monthText(p.month) },
    { key: "paidOn", label: t("table.col.paidOn"), sort: "date", value: (p) => p.paidOn, cell: (p) => dayText(p.paidOn, true) },
    {
      key: "kind",
      label: t("table.col.what"),
      sort: "group",
      value: (p) => SALARY_KINDS.indexOf(p.kind),
      cell: (p) => (
        <>
          <span className="block">
            {t(`pay.kinds.${p.kind}`)}, {t(`pay.modes.${p.mode}`)}
            {p.status === "cancelled" && <span className="ml-2 text-sm font-semibold text-bad">{t("pay.cancelledTag")}</span>}
          </span>
          {p.note && <span className="block text-sm text-ink-soft">{p.note}</span>}
          {p.status === "cancelled" && p.cancelReason && (
            <span className="block text-sm text-bad">
              {t("common.reason")}: {p.cancelReason}
            </span>
          )}
          {canManage && <CancelPayment p={p} />}
        </>
      ),
    },
    {
      key: "amount",
      label: t("table.col.amount"),
      sort: "amount",
      end: true,
      value: (p) => p.amountPaise,
      cell: (p) => <span className={`font-bold ${p.status === "cancelled" ? "line-through" : ""}`}>{formatRupees(p.amountPaise)}</span>,
    },
  ];
  // Newest month first, as the months below; any other order is one list (and on a computer, a table).
  const paid = useTable(payments, { columns: payColumns, sort: { key: "month", dir: "desc" }, resetKey: personId, side: false });
  const byMonth = paid.sort.key === "month" && paid.sort.dir === "desc";
  // Someone looking at their own pay came from "my details", not from the salary list.
  const back = canSee ? `${BACK}?month=${month}` : "/me";
  const title = personId === myPersonId && !canSee ? t("pay.mine") : t("pay.onePerson");
  if (salary.isLoading) return <Shell title={title} back={back}><Loading /></Shell>;
  const pay = salary.data?.staff.find((s) => s.personId === personId);
  if (!pay) return <Shell title={title} back={back}><Empty>{t("errors.not_found")}</Empty></Shell>;

  const { person, name } = names(personId);
  const now = monthPay(pay, payments, month);

  return (
    <Shell title={title} back={back}>
      <div className="flex items-center gap-4">
        {person && <Avatar name={person.name} id={person.id} size="lg" />}
        <div className="min-w-0">
          <p className="text-2xl font-bold leading-tight">{name}</p>
          {person?.designation && <p className="text-ink-soft">{person.designation}</p>}
          <p className="mt-1 text-xl font-bold tabular-nums text-m-pay">{t("pay.perMonth", { amount: formatRupees(rateFor(pay, month)) })}</p>
          <p className="text-sm text-ink-soft">{t("pay.since", { day: dayText(pay.startDate, true) })}</p>
          {pay.leftOn && <p className="text-sm font-semibold text-ink-soft">{t("pay.leftOnShort", { day: dayText(pay.leftOn, true) })}</p>}
        </div>
      </div>
      {pay.note && <p className="mt-2 text-ink-soft">{pay.note}</p>}

      <div className="mt-4">
        <MonthNav month={month} onChange={(m) => setParams(withParam("month", m), { replace: true })} />
      </div>
      <div className="mt-3 rounded-2xl border-2 border-m-pay bg-card px-4 py-3">
        <p className="flex items-center justify-between gap-3">
          <span className="text-lg font-bold">{monthText(month)}</span>
          <PayTag m={now} />
        </p>
        <p className="mt-1 text-ink-soft">
          {t("pay.givenOf", { paid: formatRupees(now.paidPaise), due: formatRupees(now.duePaise) })}
          {now.bonusPaise > 0 && `, ${t("pay.bonusAlso", { amount: formatRupees(now.bonusPaise) })}`}
        </p>
        {now.carriedPaise !== 0 && (
          <p className="mt-1 font-semibold text-m-slips">
            <Carried m={now} />
          </p>
        )}
        {now.duePaise > 0 && now.duePaise !== rateFor(pay, month) && <p className="mt-1 text-sm text-ink-soft">{t("pay.partMonth")}</p>}
      </div>
      {canManage && (
        <Link to={`/pay/${personId}/give?month=${month}`} className={`${bigLinkClass} mt-3`}>
          <Wallet className="size-7" aria-hidden />
          {t("pay.give")}
        </Link>
      )}

      {months.length === 0 ? (
        <div className="mt-4">
          <Empty>{t("pay.noPayments")}</Empty>
        </div>
      ) : paid.wide || !byMonth ? (
        <>
          <SectionTitle>{t("table.payments")}</SectionTitle>
          <TableList
            view={paid}
            label={t("table.payments")}
            rowKey={(p) => p.id}
            dim={(p) => p.status === "cancelled"}
            card={(p) => <PaymentRow key={p.id} p={p} canManage={canManage} />}
          />
        </>
      ) : (
        <>
        <div className="mt-4">
          <SortChoice columns={payColumns} sort={paid.sort} onChange={paid.setSort} />
        </div>
        {history.shown.map((m) => (
          <section key={m} data-testid="pay-month">
            <SectionTitle>{monthText(m)}</SectionTitle>
            <ul className="space-y-2">
              {payments
                .filter((p) => p.month === m)
                .map((p) => (
                  <PaymentRow key={p.id} p={p} canManage={canManage} />
                ))}
            </ul>
          </section>
        ))}
        <MoreRows left={history.left} onMore={history.more} token={history.shown.length} />
        </>
      )}

      {pay.rates.length > 1 && (
        <>
          <SectionTitle>{t("pay.changes")}</SectionTitle>
          <ul className="rounded-2xl border border-line bg-card px-4">
            {[...pay.rates].reverse().map((r) => (
              <li key={r.from} className="flex justify-between gap-3 border-b border-line py-2.5 last:border-0">
                <span className="text-ink-soft">{t("pay.fromMonth", { month: monthText(r.from) })}</span>
                <span className="font-semibold tabular-nums">{formatRupees(r.monthlyPaise)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="mt-5 space-y-2">
        {canManage && (
          <Link to={`/pay/${personId}/edit`} className={plainLink}>
            <Pencil className="size-5" aria-hidden />
            {t("pay.change")}
          </Link>
        )}
        {canManage && canHistory && (
          <Link to={`/history?entity=staff_pay&entityId=${personId}`} className={plainLink}>
            <History className="size-5" aria-hidden />
            {t("common.history")}
          </Link>
        )}
      </div>
    </Shell>
  );
}

// ---- Setting what someone is paid

export function PaySetForm() {
  const { personId } = useParams();
  const { t } = useTranslation();
  const salary = useSalary();
  if (salary.isLoading) return <Shell title={t("pay.setNew")} back={BACK}><Loading /></Shell>;
  const existing = personId ? salary.data?.staff.find((s) => s.personId === personId) : undefined;
  if (personId && !existing) return <Shell title={t("pay.change")} back={BACK}><Empty>{t("errors.not_found")}</Empty></Shell>;
  return <PaySetInner key={personId ?? "new"} existing={existing} taken={(salary.data?.staff ?? []).map((s) => s.personId)} />;
}

function PaySetInner({ existing, taken }: { existing?: StaffPay; taken: string[] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const monthText = useMonthText();
  const people = usePeople();
  const thisMonth = todayIST().slice(0, 7);
  const [personId, setPersonId] = useState(existing?.personId ?? "");
  const [amount, setAmount] = useState(existing ? String(existing.monthlyPaise / 100) : "");
  const [fromMonth, setFromMonth] = useState(thisMonth);
  const [startDate, setStartDate] = useState(existing?.startDate ?? `${thisMonth}-01`);
  const [note, setNote] = useState(existing?.note ?? "");
  const [left, setLeft] = useState(!!existing?.leftOn);
  const [leftOn, setLeftOn] = useState(existing?.leftOn ?? todayIST());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const back = existing ? `/pay/${existing.personId}` : BACK;
  const newPaise = rupeesToPaise(amount);
  const raised = !!existing && newPaise !== null && newPaise !== existing.monthlyPaise;
  // A change counts from a month: last month (arrears), this month or next month, never before the pay started.
  const fromChoices = [addMonths(thisMonth, -1), thisMonth, addMonths(thisMonth, 1)].filter((m) => m >= startDate.slice(0, 7));

  // Paid workers first, since they are who this screen is for.
  const free = (people.data ?? []).filter((p) => p.isActive && !taken.includes(p.id));
  const choices = [...free.filter((p) => p.kind === "staff" || p.kind === "doctor"), ...free.filter((p) => p.kind !== "staff" && p.kind !== "doctor")];

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!personId) return setError(t("errors.person_required_pay"));
    if (!newPaise) return setError(t("errors.amount_required"));
    if (left && leftOn < startDate) return setError(t("errors.bad_dates"));
    setBusy(true);
    setError(null);
    try {
      await api.put(`/salary/staff/${personId}`, {
        monthlyPaise: newPaise,
        startDate,
        fromMonth: raised ? fromMonth : null,
        leftOn: left ? leftOn : null,
        note: note.trim() || null,
      });
      await qc.invalidateQueries({ queryKey: ["salary"] });
      toast(t("common.saved"));
      navigate(`/pay/${personId}`, { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title={t(existing ? "pay.change" : "pay.setNew")} back={back}>
      <form className="space-y-5" onSubmit={save}>
        {!existing && (
          <Field label={t("pay.who")}>
            <select value={personId} onChange={(e) => setPersonId(e.target.value)} className={inputClass}>
              <option value="">{t("pay.choose")}</option>
              {choices.map((p) => (
                <option key={p.id} value={p.id}>
                  {fullName(p.name, p.honorific)}
                  {p.designation ? ` (${p.designation})` : ""}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field label={`${t("pay.monthly")} (₹)`}>
          <TextInput
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
            className="text-2xl font-bold tabular-nums"
          />
        </Field>
        {raised && fromChoices.length > 0 && (
          <div>
            <p className="mb-1.5 font-semibold">{t("pay.changeFrom")}</p>
            <Choices value={fromMonth} onChange={setFromMonth} options={fromChoices.map((m) => ({ value: m, label: monthText(m) }))} />
            <p className="mt-1.5 text-sm text-ink-soft">{t("pay.changeFromHelp")}</p>
          </div>
        )}
        <Field label={t("pay.startDate")} help={t("pay.startHelp")}>
          <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required className={inputClass} />
        </Field>
        <Field label={t("pay.note")}>
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </Field>
        {existing && <Check checked={left} onChange={setLeft} label={t("pay.hasLeft")} help={t("pay.hasLeftHelp")} />}
        {existing && left && (
          <Field label={t("pay.leftOn")}>
            <input type="date" value={leftOn} min={startDate} onChange={(e) => setLeftOn(e.target.value)} required className={inputClass} />
          </Field>
        )}
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy}>
          {t("common.save")}
        </Button>
      </form>
    </Shell>
  );
}

// ---- Recording money given to a worker

export function PayGiveForm() {
  const { personId = "" } = useParams();
  const { t } = useTranslation();
  const salary = useSalary();
  const [params] = useSearchParams();
  const back = `/pay/${personId}`;
  if (salary.isLoading) return <Shell title={t("pay.give")} back={back}><Loading /></Shell>;
  const pay = salary.data?.staff.find((s) => s.personId === personId);
  if (!pay) return <Shell title={t("pay.give")} back={back}><Empty>{t("errors.not_found")}</Empty></Shell>;
  return <PayGiveInner pay={pay} payments={salary.data?.payments ?? []} firstMonth={params.get("month") ?? todayIST().slice(0, 7)} />;
}

function PayGiveInner({ pay, payments, firstMonth }: { pay: StaffPay; payments: SalaryPayment[]; firstMonth: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const names = useNames();
  const monthText = useMonthText();
  const thisMonth = todayIST().slice(0, 7);
  const left = (m: string) => monthPay(pay, payments, m).leftPaise;
  const [month, setMonth] = useState(firstMonth);
  const [kind, setKind] = useState<SalaryPayment["kind"]>("salary");
  const [amount, setAmount] = useState(left(firstMonth) ? String(left(firstMonth) / 100) : "");
  const [paidOn, setPaidOn] = useState(todayIST());
  const [mode, setMode] = useState<SalaryPayment["mode"] | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // This month, the one before, and whichever month the person came here from.
  const months = [...new Set([firstMonth, thisMonth, addMonths(thisMonth, -1)])].sort().reverse();
  const pickMonth = (m: string) => {
    setMonth(m);
    if (kind !== "bonus") setAmount(left(m) ? String(left(m) / 100) : "");
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountPaise = rupeesToPaise(amount);
    if (!amountPaise) return setError(t("errors.amount_required"));
    if (!mode) return setError(t("errors.pay_mode_required"));
    setBusy(true);
    setError(null);
    try {
      await api.post("/salary/payments", { personId: pay.personId, month, kind, amountPaise, paidOn, mode, note: note.trim() || null });
      await qc.invalidateQueries({ queryKey: ["salary"] });
      toast(t("pay.givenDone"));
      navigate(`/pay/${pay.personId}?month=${month}`, { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title={t("pay.give")} back={`/pay/${pay.personId}?month=${firstMonth}`}>
      <form className="space-y-5" onSubmit={save}>
        <p className="text-xl font-bold">{names(pay.personId).name}</p>
        <div>
          <p className="mb-1.5 font-semibold">{t("pay.forMonth")}</p>
          <Choices value={month} onChange={pickMonth} options={months.map((m) => ({ value: m, label: monthText(m) }))} />
          <p className="mt-1.5 text-sm text-ink-soft">
            {monthPay(pay, payments, month).aheadPaise > 0
              ? t("pay.ahead", { amount: formatRupees(monthPay(pay, payments, month).aheadPaise) })
              : t("pay.leftThisMonth", { amount: formatRupees(left(month)) })}
          </p>
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("pay.what")}</p>
          <Choices value={kind} onChange={setKind} options={SALARY_KINDS.map((k) => ({ value: k, label: t(`pay.kinds.${k}`) }))} />
          <p className="mt-1.5 text-sm text-ink-soft">{t(`pay.kindHelp.${kind}`)}</p>
        </div>
        <Field label={`${t("pay.amount")} (₹)`}>
          <TextInput
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ""))}
            className="text-2xl font-bold tabular-nums"
          />
        </Field>
        <div>
          <p className="mb-1.5 font-semibold">{t("pay.how")}</p>
          <Choices<SalaryPayment["mode"] | null>
            value={mode}
            onChange={setMode}
            options={SALARY_MODES.map((m) => ({ value: m, label: t(`pay.modes.${m}`) }))}
          />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("pay.when")}</p>
          <DayChoice value={paidOn} onChange={setPaidOn} />
        </div>
        <Field label={t("pay.note")}>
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
