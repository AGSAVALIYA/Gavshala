import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check as CheckIcon, ChevronRight, Download, HandCoins, History, Paperclip, Pencil, Plus, TableProperties } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { todayIST } from "../../shared/dates";
import { csvCell, plainAmount } from "../../shared/expenses";
import { formatRupees, rupeesToPaise } from "../../shared/money";
import { PAID_FROM, expenseSchema } from "../../shared/schemas";
import type { Expense, ExpenseStatus, PaidFrom } from "../../shared/types";
import { PhotoPicker, PhotoRow } from "../components/Photos";
import { type Column, TableList, useTable } from "../components/DataView";
import { Shell } from "../components/Shell";
import {
  bigLink,
  Button,
  Check,
  Choices,
  DayChoice,
  Empty,
  Field,
  inputClass,
  Loading,
  MonthNav,
  Notice,
  matches,
  plainLink,
  SearchBox,
  sectionTitle,
  SectionTitle,
  TextInput,
  useToast,
} from "../components/ui";
import { api } from "../lib/api";
import {
  fullName,
  useCan,
  useDayText,
  useErrorText,
  useEvents,
  useExpenses,
  useItems,
  useLabel,
  useLists,
  useMe,
  usePayback,
  usePeople,
  usePlaces,
  useSettings,
  useTeams,
} from "../lib/data";
import { KindIcon } from "../lib/pictures";
import { EventChoice } from "./Events";

const BACK = "/expenses";

const badge: Record<ExpenseStatus, string> = {
  open: "bg-saffron text-ink",
  checked: "bg-ok text-white",
  rejected: "bg-bad text-white",
};

function StatusBadge({ status }: { status: ExpenseStatus }) {
  const { t } = useTranslation();
  return (
    <span className={`shrink-0 whitespace-nowrap rounded-full px-3 py-0.5 text-sm font-semibold ${badge[status]}`}>
      {t(`expenses.status.${status}`)}
    </span>
  );
}

/** Names for the things an expense points at. */
function useNames() {
  const { t } = useTranslation();
  const label = useLabel();
  const lists = useLists();
  const places = usePlaces();
  const teams = useTeams();
  const people = usePeople();
  return {
    category: (e: Expense) => label(lists.data?.find((i) => i.id === e.categoryId)),
    where: (e: Pick<Expense, "placeId" | "teamId">) =>
      e.placeId
        ? label(places.data?.find((p) => p.id === e.placeId))
        : e.teamId
          ? label(teams.data?.find((x) => x.id === e.teamId))
          : t("expenses.general"),
    person: (id: string | null) => {
      const p = people.data?.find((x) => x.id === id);
      return p ? fullName(p.name, p.honorific) : "—";
    },
  };
}

/** Those still to be checked first when sorted by what state they are in. */
const STATUS_ORDER: ExpenseStatus[] = ["open", "checked", "rejected"];

const counted = (list: Expense[]) => list.filter((e) => e.status !== "rejected");
const sum = (list: Expense[]) => list.reduce((s, e) => s + e.amountPaise, 0);

// ---- The month's expenses

export function ExpensesHome() {
  const { t } = useTranslation();
  const canAdd = useCan("expenses.add");
  const seesAll = useCan("expenses.view_all");
  const [params, setParams] = useSearchParams();
  const month = params.get("month") ?? todayIST().slice(0, 7);
  const scope = seesAll && params.get("scope") !== "mine" ? "all" : "mine";
  const onlyOpen = params.get("open") === "1";
  const q = params.get("q") ?? "";
  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value === null) next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  const expenses = useExpenses(month, scope);
  const names = useNames();
  const dayText = useDayText();
  const me = useMe();
  const canRefund = useCan("expenses.refund");
  const payback = usePayback();
  const owed = payback.data?.rows ?? [];
  const mine = owed.find((r) => r.personId === me.data?.personId);
  const mineOwed = (mine?.readyPaise ?? 0) + (mine?.waitingPaise ?? 0);
  const toGive = owed.filter((r) => r.readyPaise > 0);
  const all = expenses.data ?? [];
  const filtered = (onlyOpen ? all.filter((e) => e.status === "open") : all).filter((e) =>
    matches(q, names.category(e), names.where(e), names.person(e.spentBy), e.amountPaise / 100, formatRupees(e.amountPaise), e.vendor, e.note, dayText(e.date)),
  );
  const open = all.filter((e) => e.status === "open").length;
  const columns: Column<Expense>[] = [
    { key: "date", label: t("table.col.date"), sort: "date", value: (e) => `${e.date}|${e.createdAt}`, cell: (e) => dayText(e.date), className: "w-28" },
    {
      key: "what",
      label: t("table.col.what"),
      sort: "text",
      value: (e) => names.category(e),
      cell: (e) => (
        <>
          <span className="block font-semibold">{names.category(e)}</span>
          <span className="block text-sm text-ink-soft">
            {names.where(e)}
            {e.attachmentIds.length > 0 && <Paperclip className="ml-1.5 inline size-4" aria-label={t("expenses.bill")} />}
          </span>
        </>
      ),
    },
    { key: "who", label: t("table.col.spentBy"), sort: "text", value: (e) => names.person(e.spentBy), cell: (e) => names.person(e.spentBy) },
    { key: "status", label: t("table.col.status"), sort: "group", value: (e) => STATUS_ORDER.indexOf(e.status), cell: (e) => <StatusBadge status={e.status} /> },
    {
      key: "amount",
      label: t("table.col.amount"),
      sort: "amount",
      end: true,
      value: (e) => e.amountPaise,
      cell: (e) => <span className={`font-bold ${e.status === "rejected" ? "line-through" : ""}`}>{formatRupees(e.amountPaise)}</span>,
    },
  ];
  const view = useTable(filtered, { columns, sort: { key: "date", dir: "desc" }, resetKey: `${month}|${scope}|${onlyOpen}|${q}` });

  const side = (
    <>
      {canAdd && (
        <Link
          to="/expenses/new"
          className={`${bigLink("bg-m-expense border-m-expense-deep")} mb-4`}
        >
          <Plus className="size-7" aria-hidden />
          {t("expenses.add")}
        </Link>
      )}
      {canRefund && toGive.length > 0 && (
        <Link
          to="/expenses/payback"
          className="mb-4 flex min-h-16 items-center gap-3 rounded-2xl border-2 border-saffron bg-saffron/20 px-4 py-2.5"
        >
          <HandCoins className="size-8 shrink-0 text-m-expense" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-semibold leading-tight">{t("payback.toGive")}</span>
            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-sm text-ink-soft">{t("payback.people", { count: toGive.length })}</span>
              <span className="text-2xl font-bold tabular-nums">{formatRupees(toGive.reduce((s, r) => s + r.readyPaise, 0))}</span>
            </span>
          </span>
          <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
        </Link>
      )}
      {mine && mineOwed > 0 && (
        <Link
          to={`/expenses/payback/${mine.personId}`}
          className="mb-4 flex min-h-16 items-center gap-3 rounded-2xl border border-line bg-card px-4 py-2.5"
        >
          <HandCoins className="size-8 shrink-0 text-m-expense" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="text-lg font-semibold leading-tight">{t("payback.mine")}</span>
              <span className="text-2xl font-bold tabular-nums">{formatRupees(mineOwed)}</span>
            </span>
            <span className="block text-sm text-ink-soft">{t("payback.mineHelp")}</span>
          </span>
          <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
        </Link>
      )}
      {!canRefund && !mineOwed && (payback.data?.reimbursements.length ?? 0) > 0 && (
        <Link to={`/expenses/payback/${me.data?.personId}`} className={`${plainLink} mb-4`}>
          <HandCoins className="size-6 shrink-0" aria-hidden />
          {t("payback.given")}
        </Link>
      )}
      {canRefund && toGive.length === 0 && (
        <Link to="/expenses/payback" className={`${plainLink} mb-4`}>
          <HandCoins className="size-6 shrink-0" aria-hidden />
          {t("payback.title")}
        </Link>
      )}
      <MonthNav month={month} onChange={(m) => set("month", m)} />
      {seesAll && (
        <div className="mt-3">
          <Choices
            value={scope}
            onChange={(v) => set("scope", v)}
            options={[
              { value: "all", label: t("expenses.all") },
              { value: "mine", label: t("expenses.mine") },
            ]}
          />
        </div>
      )}

      {!expenses.isLoading && (
        <>
          <div className="mt-4 rounded-3xl bg-m-expense px-5 py-4 text-white">
            <p className="text-lg opacity-90">{t("expenses.total")}</p>
            <p className="text-5xl font-bold leading-tight tabular-nums">{formatRupees(sum(counted(all)))}</p>
            <p className="opacity-90">
              {t("expenses.count", { count: counted(all).length })}
              {open > 0 && `, ${t("expenses.toCheck")}: ${open}`}
            </p>
          </div>
          {all.length > 0 && (
            <div className="mt-3 space-y-3">
              <Link to={`/expenses/report?month=${month}&scope=${scope}`} className={plainLink}>
                <TableProperties className="size-6 shrink-0" aria-hidden />
                {t("expenses.report")}
              </Link>
              {open > 0 && (
                <Check checked={onlyOpen} onChange={(on) => set("open", on ? "1" : null)} label={t("expenses.onlyToCheck")} />
              )}
              {/* A short month needs no search; one that is long, or already searched, gets it. */}
              {(all.length > 10 || q) && <SearchBox value={q} onChange={(v) => set("q", v || null)} label={t("expenses.search")} />}
            </div>
          )}

        </>
      )}
    </>
  );

  return (
    <Shell title={t("expenses.title")} back="/" side={side}>
      {expenses.isLoading ? (
        <Loading />
      ) : (
        <>
          {filtered.length === 0 ? (
            q ? (
              <Empty>{t("common.noMatch")}</Empty>
            ) : (
              <Empty hint={canAdd && !onlyOpen ? t("common.emptyAddHint", { button: t("expenses.add") }) : undefined}>{t("expenses.empty")}</Empty>
            )
          ) : (
            <>
              <TableList
                view={view}
                label={t("expenses.title")}
                testId="expense-list"
                rowKey={(e) => e.id}
                href={(e) => `/expenses/${e.id}`}
                dim={(e) => e.status === "rejected"}
                card={(e) => (
                  <li key={e.id}>
                    <Link
                      to={`/expenses/${e.id}`}
                      className={`flex min-h-16 items-center gap-3 rounded-2xl border border-line bg-card px-4 py-2.5 ${e.status === "rejected" ? "opacity-60" : ""}`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className={`text-2xl font-bold tabular-nums ${e.status === "rejected" ? "line-through" : ""}`}>
                            {formatRupees(e.amountPaise)}
                          </span>
                          <StatusBadge status={e.status} />
                        </span>
                        <span className="block text-lg font-semibold leading-tight">{names.category(e)}</span>
                        <span className="block text-sm leading-snug text-ink-soft">
                          {names.where(e)}, {dayText(e.date)}
                          {(scope === "all" || e.spentBy !== me.data?.personId) && `, ${names.person(e.spentBy)}`}
                          {e.attachmentIds.length > 0 && <Paperclip className="ml-1.5 inline size-4" aria-label={t("expenses.bill")} />}
                        </span>
                      </span>
                      <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
                    </Link>
                  </li>
                )}
              />
            </>
          )}
        </>
      )}
    </Shell>
  );
}

// ---- Adding or correcting an expense

export function ExpenseForm() {
  const { id } = useParams();
  const { t } = useTranslation();
  const existing = useQuery({
    queryKey: ["expenses", "one", id],
    queryFn: () => api.get<Expense>(`/expenses/${id}`),
    enabled: !!id,
  });
  if (id && existing.isLoading) return <Shell title={t("expenses.editTitle")} back={true}><Loading /></Shell>;
  if (id && !existing.data) return <Shell title={t("expenses.editTitle")} back={true}><Empty>{t("errors.not_found")}</Empty></Shell>;
  // A rejected expense, or one whose money was given back, stays as it is.
  if (existing.data && !existing.data.canEdit) {
    return (
      <Shell title={t("expenses.editTitle")} back={`/expenses/${existing.data.id}`}>
        <Empty>{t(existing.data.reimbursementId ? "expenses.lockedPaid" : "errors.forbidden")}</Empty>
      </Shell>
    );
  }
  return <ExpenseFormInner key={id ?? "new"} existing={existing.data} />;
}

function ExpenseFormInner({ existing }: { existing?: Expense }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const label = useLabel();
  const me = useMe();
  const people = usePeople();
  const places = usePlaces();
  const teams = useTeams();
  const seesAll = useCan("expenses.view_all");
  const categories = useItems("expense_category");
  const myself = people.data?.find((p) => p.id === me.data?.personId);

  const [amount, setAmount] = useState(existing ? String(existing.amountPaise / 100) : "");
  const [categoryId, setCategoryId] = useState<string | null>(existing?.categoryId ?? null);
  const [where, setWhere] = useState<string | null>(
    existing ? (existing.placeId ? `place:${existing.placeId}` : existing.teamId ? `team:${existing.teamId}` : "general") : null,
  );
  const [query] = useSearchParams();
  const [eventId, setEventId] = useState<string | null>(existing ? existing.eventId : query.get("event"));
  const [paidFrom, setPaidFrom] = useState<PaidFrom | null>(existing?.paidFrom ?? null);
  const [date, setDate] = useState(existing?.date ?? todayIST());
  const [spentBy, setSpentBy] = useState<string | null>(existing?.spentBy ?? null);
  const [vendor, setVendor] = useState(existing?.vendor ?? "");
  const [note, setNote] = useState(existing?.note ?? "");
  const [bills, setBills] = useState<string[]>(existing?.attachmentIds ?? []);
  const [payPhotos, setPayPhotos] = useState<string[]>(existing?.payPhotoIds ?? []);
  const [payBusy, setPayBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A doctor's expense is nearly always medicine, and a person usually spends for their own place.
  const category = categoryId ?? (myself?.kind === "doctor" ? categories.find((c) => c.key === "medical")?.id : null) ?? null;
  const place = where ?? (myself?.placeId ? `place:${myself.placeId}` : null);
  const spender = spentBy ?? me.data?.personId ?? null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountPaise = rupeesToPaise(amount);
    if (!amountPaise) return setError(t("errors.amount_required"));
    if (!expenseSchema.shape.amountPaise.safeParse(amountPaise).success) return setError(t("errors.amount_too_big"));
    if (!category) return setError(t("errors.category_required"));
    if (!paidFrom) return setError(t("errors.paid_required"));
    setBusy(true);
    setError(null);
    const [kind, whereId] = (place ?? "general").split(":");
    const data = {
      date,
      amountPaise,
      categoryId: category,
      placeId: kind === "place" ? whereId : null,
      teamId: kind === "team" ? whereId : null,
      eventId,
      paidFrom,
      ...(seesAll && spender ? { spentBy: spender } : {}),
      vendor: vendor.trim() || null,
      note: note.trim() || null,
      attachmentIds: bills,
      // Cash from the Gavshala's box has no payment screenshot, even one added before switching to cash.
      payPhotoIds: paidFrom === "cash" ? [] : payPhotos,
    };
    try {
      const expenseId = existing
        ? (await api.patch(`/expenses/${existing.id}`, data), existing.id)
        : (await api.post<{ id: string }>("/expenses", data)).id;
      await qc.invalidateQueries({ queryKey: ["expenses"] });
      toast(t("common.saved"));
      await qc.invalidateQueries({ queryKey: ["events"] });
      navigate(existing ? `/expenses/${expenseId}` : query.get("event") ? `/events/${query.get("event")}` : BACK, { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const active = <T extends { isActive: boolean }>(list: T[] | undefined) => (list ?? []).filter((x) => x.isActive);
  const whereOptions = [
    ...active(places.data).map((p) => ({ value: `place:${p.id}`, label: label(p) })),
    ...active(teams.data).map((x) => ({ value: `team:${x.id}`, label: label(x) })),
    { value: "general", label: t("expenses.general") },
  ];
  const mine = spender === me.data?.personId;
  const typed = rupeesToPaise(amount);

  return (
    <Shell title={t(existing ? "expenses.editTitle" : "expenses.add")} back={existing ? `/expenses/${existing.id}` : BACK}>
      <form className="space-y-5" onSubmit={save}>
        <Field label={t("expenses.amount")}>
          <span className="flex items-center gap-2">
            <span className="text-4xl font-bold text-ink-soft">₹</span>
            <input
              autoFocus={!existing}
              inputMode="decimal"
              value={amount}
              aria-label={t("expenses.amount")}
              onChange={(e) => setAmount(plainAmount(e.target.value))}
              className="block min-h-16 w-full min-w-0 rounded-2xl border-2 border-line bg-card px-4 text-4xl font-bold tabular-nums text-ink focus:border-brand focus:outline-none"
            />
          </span>
          {/* Written out the Indian way, so a missing or extra zero shows before saving. */}
          {typed !== null && typed >= 1000_00 && (
            <span className="mt-1 block text-xl font-semibold tabular-nums text-ink-soft" data-testid="amount-words">
              {formatRupees(typed)}
            </span>
          )}
        </Field>
        <div>
          <p className="mb-1.5 font-semibold">{t("expenses.category")}</p>
          <Choices value={category} onChange={setCategoryId} options={categories.map((c) => ({ value: c.id, label: label(c), icon: <KindIcon id={c.id} /> }))} />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("expenses.where")}</p>
          <Choices value={place} onChange={setWhere} options={whereOptions} />
        </div>
        <EventChoice value={eventId} onChange={setEventId} />
        <div>
          <p className="mb-1.5 font-semibold">{t("expenses.paidFrom")}</p>
          <Choices<PaidFrom | null>
            value={paidFrom}
            onChange={setPaidFrom}
            options={PAID_FROM.map((p) => ({
              value: p,
              label: p === "own" && !mine ? t("expenses.paidOwnOther") : t(`expenses.paid.${p}`),
            }))}
          />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("expenses.date")}</p>
          <DayChoice value={date} onChange={setDate} />
        </div>

        <div>
          <p className="mb-1.5 font-semibold">{t("expenses.bill")}</p>
          <PhotoPicker
            ids={bills}
            onChange={setBills}
            onBusy={setUploading}
            max={6}
            label={t("expenses.addBill")}
            name={t("expenses.bill")}
          />
        </div>

        {paidFrom && paidFrom !== "cash" && (
          <div>
            <p className="mb-1.5 font-semibold">{t("expenses.payPhoto")}</p>
            <PhotoPicker
              ids={payPhotos}
              onChange={setPayPhotos}
              onBusy={setPayBusy}
              max={4}
              label={t("expenses.addPayPhoto")}
              name={t("expenses.payPhotoTitle")}
            />
          </div>
        )}

        <Field label={t("expenses.vendor")} optional>
          <TextInput value={vendor} onChange={(e) => setVendor(e.target.value)} maxLength={80} />
        </Field>
        {seesAll && (
          <Field label={t("expenses.spentBy")}>
            <select className={inputClass} value={spender ?? ""} onChange={(e) => setSpentBy(e.target.value)}>
              {(people.data ?? [])
                .filter((p) => p.isActive || p.id === spender)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {fullName(p.name, p.honorific)}
                  </option>
                ))}
            </select>
          </Field>
        )}
        <Field label={t("expenses.note")}>
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </Field>
        {existing?.status === "checked" && <Notice tone="info">{t("expenses.editRecheck")}</Notice>}
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy || uploading || payBusy}>
          {uploading || payBusy ? t("expenses.uploading") : t("common.save")}
        </Button>
      </form>
    </Shell>
  );
}

// ---- One expense: the facts, the bill, and checking it

export function ExpenseView() {
  const { id = "" } = useParams();
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const names = useNames();
  const dayText = useDayText();
  const events = useEvents();
  const settings = useSettings();
  const canSeeHistory = useCan("audit.view");
  const checksSmall = useCan("expenses.check");
  const checksLarge = useCan("expenses.check_large");
  const expense = useQuery({ queryKey: ["expenses", "one", id], queryFn: () => api.get<Expense>(`/expenses/${id}`) });
  const payback = usePayback();
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const me = useMe();
  const e = expense.data;
  if (expense.isLoading) return <Shell title={t("expenses.viewTitle")} back={BACK}><Loading /></Shell>;
  if (!e) return <Shell title={t("expenses.viewTitle")} back={BACK}><Empty>{t("errors.not_found")}</Empty></Shell>;

  const when = new Intl.DateTimeFormat(i18n.language === "en" ? "en-IN" : "gu-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
  const facts: [string, string][] = [
    [t("expenses.where"), names.where(e)],
    ...(e.eventId
      ? ([[t("history.fields.eventId"), events.data?.find((x) => x.id === e.eventId)?.name ?? "—"]] as [string, string][])
      : []),
    [t("expenses.date"), dayText(e.date, true)],
    [t("expenses.paidFrom"), e.paidFrom === "own" ? t("expenses.paidOwnOther") : t(`expenses.paid.${e.paidFrom}`)],
    [t("expenses.spentBy"), names.person(e.spentBy)],
    ...(e.vendor ? ([[t("history.fields.vendor"), e.vendor]] as [string, string][]) : []),
    ...(e.note ? ([[t("expenses.note"), e.note]] as [string, string][]) : []),
    [t("expenses.enteredBy"), names.person(e.createdByPersonId)],
    [t("expenses.enteredAt"), when.format(e.createdAt)],
    ...(e.status === "checked" ? ([[t("expenses.checkedBy"), names.person(e.checkedByPersonId)]] as [string, string][]) : []),
    ...(e.status === "rejected"
      ? ([
          [t("expenses.rejectedBy"), names.person(e.checkedByPersonId)],
          [t("common.reason"), e.rejectReason ?? "—"],
        ] as [string, string][])
      : []),
  ];
  // Someone who checks small expenses should know why this one has no button for them.
  const waitsForTrustee =
    e.status === "open" &&
    !e.canCheck &&
    checksSmall &&
    !checksLarge &&
    e.amountPaise > (settings.data?.expenseTrusteeAbovePaise ?? Infinity);
  // A checker who spent, entered or changed it is told why someone else has to tick it.
  const own = e.spentBy === me.data?.personId || e.createdByPersonId === me.data?.personId;
  const notMine = e.status === "open" && !e.canCheck && !waitsForTrustee && (checksSmall || checksLarge);

  // Money from someone's own pocket: has it come back to them yet?
  const paidBack = payback.data?.reimbursements.find((r) => r.id === e.reimbursementId);
  const owes = e.paidFrom === "own" && e.status !== "rejected";

  const act = async (path: string, data: unknown, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/expenses/${e.id}/${path}`, data);
      await qc.invalidateQueries({ queryKey: ["expenses"] });
      toast(done);
      setAsking(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title={t("expenses.viewTitle")} back={BACK}>
      <div className="text-center">
        <p className={`text-6xl font-bold tabular-nums ${e.status === "rejected" ? "text-ink-soft line-through" : ""}`}>
          {formatRupees(e.amountPaise)}
        </p>
        <p className="mt-1 text-2xl font-bold">{names.category(e)}</p>
        <p className="mt-2">
          <StatusBadge status={e.status} />
        </p>
      </div>

      <dl className="mt-5 overflow-hidden rounded-2xl border border-line bg-card">
        {facts.map(([k, v], i) => (
          <div key={k} className={`flex items-baseline justify-between gap-4 px-4 py-3 ${i ? "border-t border-line" : ""}`}>
            <dt className="min-w-0 flex-1 text-ink-soft">{k}</dt>
            <dd className="max-w-[65%] text-right font-semibold [overflow-wrap:anywhere]">{v}</dd>
          </div>
        ))}
      </dl>

      <SectionTitle>{t("expenses.bill")}</SectionTitle>
      {e.attachmentIds.length ? (
        <PhotoRow ids={e.attachmentIds} name={t("expenses.bill")} />
      ) : (
        <p className="text-ink-soft">{t("expenses.noBill")}</p>
      )}
      {e.payPhotoIds.length > 0 && (
        <>
          <SectionTitle>{t("expenses.payPhotoTitle")}</SectionTitle>
          <PhotoRow ids={e.payPhotoIds} name={t("expenses.payPhotoTitle")} />
        </>
      )}

      {owes && (
        <>
          <SectionTitle>{t("payback.section")}</SectionTitle>
          {e.reimbursementId ? (
            <div className="rounded-2xl border-2 border-ok bg-card p-4">
              <p className="flex items-center gap-2 text-lg font-bold text-ok">
                <CheckIcon className="size-6 shrink-0" aria-hidden />
                {t("payback.done")}
              </p>
              {paidBack && (
                <>
                  <p className="mt-1 text-ink-soft">
                    {dayText(paidBack.date, true)}, {t(`payback.modes.${paidBack.mode}`)}, {names.person(paidBack.paidByPersonId)}
                  </p>
                  {paidBack.attachmentIds.length > 0 && (
                    <div className="mt-3">
                      <PhotoRow ids={paidBack.attachmentIds} name={t("payback.proof")} />
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            <Link
              to={`/expenses/payback/${e.spentBy}`}
              className="flex min-h-14 items-center gap-3 rounded-2xl border-2 border-saffron bg-saffron/20 px-4 py-3"
            >
              <HandCoins className="size-7 shrink-0 text-m-expense" aria-hidden />
              <span className="min-w-0 flex-1 font-semibold">{t(e.status === "checked" ? "payback.pending" : "payback.afterCheck")}</span>
              <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
            </Link>
          )}
        </>
      )}

      <div className="mt-6 space-y-3">
        {error && !asking && <Notice>{error}</Notice>}
        {waitsForTrustee && <Notice tone="info">{t("expenses.needsTrustee")}</Notice>}
        {notMine && <Notice tone="info">{t(own ? "errors.own_expense" : "errors.own_edit")}</Notice>}
        {e.reimbursementId && <Notice tone="info">{t("expenses.lockedPaid")}</Notice>}
        {e.canCheck && !asking && (
          <Button
            variant="ok"
            disabled={busy}
            icon={<CheckIcon className="size-6 shrink-0" aria-hidden />}
            onClick={() => act("check", {}, t("expenses.checked"))}
          >
            {t("expenses.check")}
          </Button>
        )}
        {e.canEdit && !asking && (
          <Link to={`/expenses/${e.id}/edit`} className={plainLink}>
            <Pencil className="size-5" aria-hidden />
            {t("common.edit")}
          </Link>
        )}
        {canSeeHistory && !asking && (
          <Link to={`/history?entity=expense&entityId=${e.id}`} className={plainLink}>
            <History className="size-5" aria-hidden />
            {t("common.history")}
          </Link>
        )}
        {e.canReject && !asking && (
          <Button variant="danger" onClick={() => setAsking(true)}>
            {t("expenses.reject")}
          </Button>
        )}
        {asking && (
          <div className="space-y-3 rounded-2xl border-2 border-bad bg-card p-4">
            <p>{t("expenses.rejectHelp")}</p>
            <Field label={t("expenses.rejectWhy")}>
              <TextInput autoFocus value={reason} onChange={(ev) => setReason(ev.target.value)} maxLength={200} />
            </Field>
            {error && <Notice>{error}</Notice>}
            <Button
              variant="bad"
              disabled={busy}
              onClick={() =>
                reason.trim() ? act("reject", { reason }, t("expenses.rejected")) : setError(t("errors.reason_required"))
              }
            >
              {t("expenses.rejectConfirm")}
            </Button>
            <Button variant="plain" onClick={() => setAsking(false)}>
              {t("common.keep")}
            </Button>
          </div>
        )}
      </div>
    </Shell>
  );
}

// ---- The month added up three ways, and the Excel file

function Totals({ title, rows }: { title: string; rows: [string, number][] }) {
  const top = Math.max(1, ...rows.map(([, paise]) => paise));
  return (
    <section className="mt-5">
      <h2 className={sectionTitle}>{title}</h2>
      <ul className="overflow-hidden rounded-2xl border border-line bg-card">
        {rows.map(([name, paise], i) => (
          <li key={name} className={`px-4 py-2.5 ${i ? "border-t border-line" : ""}`}>
            <div className="flex items-baseline justify-between gap-3 text-lg">
              <span>{name}</span>
              <span className="font-bold tabular-nums">{formatRupees(paise)}</span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-m-expense/15 print:hidden">
              <div className="h-2 rounded-full bg-m-expense" style={{ width: `${(paise / top) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function grouped(list: Expense[], nameOf: (e: Expense) => string): [string, number][] {
  const totals = new Map<string, number>();
  for (const e of list) totals.set(nameOf(e), (totals.get(nameOf(e)) ?? 0) + e.amountPaise);
  return [...totals].sort((a, b) => b[1] - a[1]);
}

export function ExpenseReport() {
  const { t } = useTranslation();
  const seesAll = useCan("expenses.view_all");
  const [params, setParams] = useSearchParams();
  const month = params.get("month") ?? todayIST().slice(0, 7);
  const scope = seesAll && params.get("scope") !== "mine" ? "all" : "mine";
  const expenses = useExpenses(month, scope);
  const events = useEvents();
  const names = useNames();
  const list = counted(expenses.data ?? []);
  const unchecked = list.filter((e) => e.status === "open");
  const paidName = (e: Expense) => (e.paidFrom === "own" ? t("expenses.paidOwnOther") : t(`expenses.paid.${e.paidFrom}`));
  const eventName = (e: Expense) => events.data?.find((x) => x.id === e.eventId)?.name ?? "—";
  const withEvent = list.filter((e) => e.eventId);

  const download = () => {
    const lines = [
      [
        t("expenses.date"),
        t("expenses.amount"),
        t("expenses.category"),
        t("expenses.where"),
        t("history.fields.eventId"),
        t("expenses.paidFrom"),
        t("expenses.spentBy"),
        t("expenses.vendor"),
        t("expenses.note"),
        t("history.fields.status"),
        t("expenses.checkedBy"),
        t("expenses.enteredBy"),
        t("expenses.bill"),
      ],
      ...[...list]
        .reverse()
        .map((e) => [
          e.date,
          e.amountPaise / 100,
          names.category(e),
          names.where(e),
          e.eventId ? eventName(e) : "",
          paidName(e),
          names.person(e.spentBy),
          e.vendor ?? "",
          e.note ?? "",
          t(`expenses.status.${e.status}`),
          e.status === "checked" ? names.person(e.checkedByPersonId) : "",
          names.person(e.createdByPersonId),
          e.attachmentIds.length,
        ]),
      [t("expenses.total"), sum(list) / 100],
    ];
    // The mark at the start tells Excel the file is Unicode, so Gujarati shows correctly.
    const csv = "\uFEFF" + lines.map((l) => l.map(csvCell).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `expenses-${month}${scope === "mine" ? "-mine" : ""}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    // Some phones read the file a moment after the click; let go of it only then.
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  };

  return (
    <Shell title={t("expenses.report")} back={`${BACK}?month=${month}&scope=${scope}`}>
      <MonthNav
        month={month}
        onChange={(m) => {
          const next = new URLSearchParams(params);
          next.set("month", m);
          setParams(next, { replace: true });
        }}
      />
      {expenses.isLoading ? (
        <Loading />
      ) : list.length === 0 ? (
        <div className="mt-4">
          <Empty>{t("expenses.empty")}</Empty>
        </div>
      ) : (
        <>
          <div className="mt-4 rounded-3xl bg-m-expense px-5 py-4 text-white print:bg-transparent print:px-0 print:text-ink">
            <p className="text-lg opacity-90">
              {t("expenses.total")} ({t(scope === "all" ? "expenses.all" : "expenses.mine")})
            </p>
            <p className="text-5xl font-bold leading-tight tabular-nums" data-testid="report-total">
              {formatRupees(sum(list))}
            </p>
            <p className="opacity-90">{t("expenses.count", { count: list.length })}</p>
            {unchecked.length > 0 && (
              <p className="opacity-90">
                {t("expenses.uncheckedPart", { amount: formatRupees(sum(unchecked)), count: unchecked.length })}
              </p>
            )}
          </div>
          <p className="mt-2 text-ink-soft">{t("expenses.reportHelp")}</p>
          <Totals title={t("expenses.byCategory")} rows={grouped(list, names.category)} />
          <Totals title={t("expenses.byWhere")} rows={grouped(list, names.where)} />
          <Totals title={t("expenses.byPaid")} rows={grouped(list, paidName)} />
          {withEvent.length > 0 && <Totals title={t("expenses.byEvent")} rows={grouped(withEvent, eventName)} />}
          <div className="mt-5 print:hidden">
            <Button variant="plain" icon={<Download className="size-5 shrink-0" aria-hidden />} onClick={download}>
              {t("expenses.download")}
            </Button>
          </div>
        </>
      )}
    </Shell>
  );
}
