import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, CircleX, History, Hourglass, Plus, Undo2 } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router";
import { addMonths, monthRange, todayIST } from "../../shared/dates";
import { numberTyping } from "../../shared/land";
import { formatRupees, rupeesToPaise } from "../../shared/money";
import type { AidClaim } from "../../shared/types";
import { type Column, TableList, useServerTable } from "../components/DataView";
import { Shell } from "../components/Shell";
import {
  bigLink,
  Button,
  Choices,
  DayChoice,
  Empty,
  Field,
  Loading,
  MonthNav,
  Notice,
  plainLink,
  RowLink,
  SectionTitle,
  sectionTitle,
  TextInput,
  useToast,
} from "../components/ui";
import { api } from "../lib/api";
import { useCan, useDayText, useErrorText, useLabel, usePlaces, useSettings } from "../lib/data";
import type { Page } from "../lib/paging";

/** A page of claims, with the totals of every claim. */
type ClaimPage = Page<AidClaim> & { totals: { waitingCount: number; waitingPaise: number; receivedPaise: number; count: number } };

const BACK = "/cattle/aid";
const bigLinkClass = bigLink("bg-m-cattle border-m-cattle-deep");

/** What a period brings as per the register today, for one place or all together. */
function useExpected(placeId: string | null, from: string, to: string, enabled: boolean) {
  return useQuery({
    queryKey: ["aid", "expected", placeId, from, to],
    queryFn: () =>
      api.get<{ animalDays: number; ratePaise: number; expectedPaise: number }>(
        `/aid/expected?from=${from}&to=${to}${placeId ? `&placeId=${placeId}` : ""}`,
      ),
    enabled,
  });
}


/** "ઑક્ટોબર 2026" for a whole month, "જુલાઈ – સપ્ટેમ્બર 2026" for whole months, else the two days. */
function usePeriodText() {
  const { i18n } = useTranslation();
  const dayText = useDayText();
  const locale = i18n.language === "en" ? "en-IN" : "gu-IN";
  const month = (m: string, year: boolean) =>
    new Intl.DateTimeFormat(locale, { month: "long", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" }).format(
      new Date(`${m}-01T00:00:00Z`),
    );
  return (from: string, to: string): string => {
    const a = from.slice(0, 7);
    const b = to.slice(0, 7);
    if (monthRange(a).from !== from || monthRange(b).to !== to) return `${dayText(from, true)} – ${dayText(to, true)}`;
    return a === b ? month(a, true) : `${month(a, a.slice(0, 4) !== b.slice(0, 4))} – ${month(b, true)}`;
  };
}

function StatusIcon({ status }: { status: AidClaim["status"] }) {
  const box = "flex size-11 shrink-0 items-center justify-center rounded-full text-white";
  if (status === "received") return <span className={`${box} bg-ok`}><BadgeCheck className="size-6" aria-hidden /></span>;
  if (status === "rejected") return <span className={`${box} bg-ink-soft`}><CircleX className="size-6" aria-hidden /></span>;
  return <span className={`${box} bg-m-events`}><Hourglass className="size-6" aria-hidden /></span>;
}

// ---- All claims: what is awaited, what came

export function AidHome() {
  const { t } = useTranslation();
  const label = useLabel();
  const period = usePeriodText();
  const dayText = useDayText();
  const places = usePlaces();
  const canManage = useCan("aid.manage");
  const placeName = (c: AidClaim) => (c.placeId ? label(places.data?.find((p) => p.id === c.placeId)) : t("aid.allPlaces"));
  const columns: Column<AidClaim>[] = [
    { key: "period", label: t("table.col.period"), sort: "date", cell: (c) => period(c.fromDate, c.toDate) },
    { key: "place", label: t("table.col.place"), cell: placeName },
    {
      key: "state",
      label: t("table.col.status"),
      cell: (c) =>
        c.status === "received" && c.receivedOn
          ? t("aid.cameOn", { day: dayText(c.receivedOn, true) })
          : c.status === "rejected"
            ? t("aid.status.rejected")
            : t("aid.appliedOnDay", { day: dayText(c.appliedOn, true) }),
    },
    {
      key: "amount",
      label: t("table.col.amount"),
      sort: "amount",
      end: true,
      cell: (c) => (
        <span className={`font-bold ${c.status === "rejected" ? "line-through" : c.status === "received" ? "text-ok" : ""}`}>
          {formatRupees(c.status === "received" ? (c.receivedPaise ?? 0) : c.expectedPaise)}
        </span>
      ),
    },
  ];
  // A claim is made every month or so, for years: both lists come a page at a time.
  const waiting = useServerTable<AidClaim, ClaimPage>(["aid", "claims", "applied"], "/aid/claims?status=applied", {
    columns,
    sort: { key: "period", dir: "desc" },
    name: "w",
  });
  const done = useServerTable<AidClaim, ClaimPage>(["aid", "claims", "done"], "/aid/claims?status=done", {
    columns,
    sort: { key: "period", dir: "desc" },
    name: "d",
  });
  const totals = waiting.first?.totals;
  const loading = waiting.isLoading || done.isLoading;

  const row = (c: AidClaim) => (
    <li key={c.id}>
      <RowLink
        to={`/cattle/aid/${c.id}`}
        dim={c.status === "rejected"}
        lead={<StatusIcon status={c.status} />}
        title={
          <span className="flex items-baseline justify-between gap-2">
            <span className="min-w-0">{period(c.fromDate, c.toDate)}</span>
            <span className={`shrink-0 text-xl font-bold tabular-nums ${c.status === "rejected" ? "line-through" : ""}`}>
              {formatRupees(c.status === "received" ? (c.receivedPaise ?? 0) : c.expectedPaise)}
            </span>
          </span>
        }
        sub={[
          placeName(c),
          c.status === "received" && c.receivedOn
            ? t("aid.cameOn", { day: dayText(c.receivedOn, true) })
            : c.status === "rejected"
              ? t("aid.status.rejected")
              : t("aid.appliedOnDay", { day: dayText(c.appliedOn, true) }),
        ].join(", ")}
      />
    </li>
  );

  const side = !loading && (
    <>
      <div className="rounded-3xl bg-m-cattle px-5 py-4 text-white">
        <p className="text-lg opacity-90">{t("aid.waiting")}</p>
        <p className="text-5xl font-bold leading-tight tabular-nums">{formatRupees(totals?.waitingPaise ?? 0)}</p>
        <p className="opacity-90">{t("aid.waitingCount", { count: totals?.waitingCount ?? 0 })}</p>
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-3 text-lg">
        <span>{t("aid.receivedTotal")}</span>
        <span className="font-bold tabular-nums text-ok">{formatRupees(totals?.receivedPaise ?? 0)}</span>
      </div>
      {canManage && (
        <Link to="/cattle/aid/new" className={`${bigLinkClass} mt-3`}>
          <Plus className="size-7" aria-hidden />
          {t("aid.add")}
        </Link>
      )}
      <p className="mt-3 text-sm text-ink-soft">{t("aid.help")}</p>
    </>
  );

  return (
    <Shell title={t("aid.title")} back="/cattle" side={side}>
      {loading ? (
        <Loading />
      ) : waiting.items.length === 0 && done.items.length === 0 ? (
        <Empty hint={canManage ? t("common.emptyAddHint", { button: t("aid.add") }) : undefined}>{t("aid.none")}</Empty>
      ) : (
        <>
          {waiting.items.length > 0 && (
            <>
              <h2 className={sectionTitle}>{t("aid.waitingList")}</h2>
              <TableList view={waiting} label={t("aid.waitingList")} rowKey={(c) => c.id} href={(c) => `/cattle/aid/${c.id}`} card={row} />
            </>
          )}
          {done.items.length > 0 && (
            <>
              <SectionTitle>{t("aid.doneList")}</SectionTitle>
              <TableList
                view={done}
                label={t("aid.doneList")}
                testId="aid-done"
                rowKey={(c) => c.id}
                href={(c) => `/cattle/aid/${c.id}`}
                dim={(c) => c.status === "rejected"}
                card={row}
              />
            </>
          )}
        </>
      )}
    </Shell>
  );
}

// ---- A new claim: the register works out the amount

export function AidNew() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const label = useLabel();
  const places = usePlaces();
  const number = new Intl.NumberFormat("en-IN");

  const thisMonth = todayIST().slice(0, 7);
  const [placeId, setPlaceId] = useState<string | null>(null);
  const [month, setMonth] = useState(addMonths(thisMonth, -1));
  const [months, setMonths] = useState<"1" | "3">("1");
  const [appliedOn, setAppliedOn] = useState(todayIST());
  const [applicationNo, setApplicationNo] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const last = addMonths(month, Number(months) - 1);
  const fromDate = monthRange(month).from;
  const toDate = monthRange(last).to;
  const finished = last < thisMonth;

  const expected = useExpected(placeId, fromDate, toDate, finished);
  const settings = useSettings();
  // The same days cannot be claimed twice; say so before the form is filled in. Refused claims do not count.
  const overlap = useQuery({
    queryKey: ["aid", "taken", placeId, fromDate, toDate],
    queryFn: () => api.get<{ taken: boolean }>(`/aid/taken?from=${fromDate}&to=${toDate}${placeId ? `&placeId=${placeId}` : ""}`),
    enabled: finished,
  });
  const taken = overlap.data?.taken ?? false;

  const open = (places.data ?? []).filter((p) => p.isActive);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!finished) return setError(t("aid.notFinished"));
    if (taken) return setError(t("errors.aid_overlap"));
    setBusy(true);
    setError(null);
    try {
      const made = await api.post<{ id: string }>("/aid", {
        placeId,
        fromDate,
        toDate,
        appliedOn,
        applicationNo: applicationNo.trim() || null,
        note: note.trim() || null,
      });
      await qc.invalidateQueries({ queryKey: ["aid"] });
      toast(t("common.saved"));
      navigate(`/cattle/aid/${made.id}`, { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title={t("aid.add")} back={BACK}>
      <form className="space-y-5" onSubmit={save}>
        <div>
          <p className="mb-1.5 font-semibold">{t("aid.place")}</p>
          <Choices
            value={placeId}
            onChange={setPlaceId}
            options={[{ value: null as string | null, label: t("aid.allPlaces") }, ...open.map((p) => ({ value: p.id as string | null, label: label(p) }))]}
          />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("aid.fromMonth")}</p>
          <MonthNav month={month} onChange={setMonth} />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("aid.howLong")}</p>
          <Choices
            value={months}
            onChange={setMonths}
            options={[
              { value: "1", label: t("aid.oneMonth") },
              { value: "3", label: t("aid.threeMonths") },
            ]}
          />
        </div>

        {!finished ? (
          <Notice tone="info">{t("aid.notFinished")}</Notice>
        ) : (
          <div className="rounded-2xl border-2 border-m-cattle bg-card p-4">
            <p className="font-semibold">{t("aid.expected")}</p>
            {expected.data ? (
              <>
                <p className="text-4xl font-bold tabular-nums">{formatRupees(expected.data.expectedPaise)}</p>
                <p className="text-ink-soft">
                  {t("cattle.aidLine", {
                    days: number.format(expected.data.animalDays),
                    rate: number.format(expected.data.ratePaise / 100),
                  })}
                </p>
                {!!settings.data?.aidMaxAnimals && (
                  <p className="text-sm text-ink-soft">{t("aid.capLine", { count: settings.data.aidMaxAnimals })}</p>
                )}
                <p className="mt-1 text-sm text-ink-soft">{t("aid.expectedHelp")}</p>
              </>
            ) : (
              <p className="text-ink-soft">{expected.isError ? t("errors.server_error") : t("common.loading")}</p>
            )}
          </div>
        )}

        <div>
          <p className="mb-1.5 font-semibold">{t("aid.appliedOn")}</p>
          <DayChoice value={appliedOn} onChange={setAppliedOn} />
        </div>
        <Field label={t("aid.applicationNo")}>
          <TextInput value={applicationNo} onChange={(e) => setApplicationNo(e.target.value)} maxLength={40} />
        </Field>
        <Field label={t("expenses.note")}>
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </Field>
        {taken && finished && <Notice>{t("errors.aid_overlap")}</Notice>}
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy || !finished || taken}>
          {t("common.save")}
        </Button>
      </form>
    </Shell>
  );
}

// ---- One claim: mark the money as come, or as refused

export function AidView() {
  const { id = "" } = useParams();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const label = useLabel();
  const dayText = useDayText();
  const period = usePeriodText();
  const aid = useQuery({ queryKey: ["aid", "one", id], queryFn: () => api.get<AidClaim>(`/aid/${id}`) });
  const places = usePlaces();
  const canManage = useCan("aid.manage");
  const canSeeHistory = useCan("audit.view");
  const number = new Intl.NumberFormat("en-IN");

  const [asking, setAsking] = useState<"receive" | "reject" | "undo" | null>(null);
  const [amount, setAmount] = useState("");
  const [receivedOn, setReceivedOn] = useState(todayIST());
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const c = aid.data;
  // The register as it is now, for the same days and place, to see whether it changed since the claim.
  const now = useExpected(c?.placeId ?? null, c?.fromDate ?? "", c?.toDate ?? "", !!c);
  if (aid.isLoading) return <Shell title={t("aid.viewTitle")} back={BACK}><Loading /></Shell>;
  if (!c) return <Shell title={t("aid.viewTitle")} back={BACK}><Empty>{t("errors.not_found")}</Empty></Shell>;

  const short = c.status === "received" ? c.expectedPaise - (c.receivedPaise ?? 0) : 0;
  // Rupees as typed: Gujarati digits are fine, and so are commas between thousands.
  const typed = rupeesToPaise(numberTyping(amount));
  const changed = c.status !== "rejected" && now.data && now.data.animalDays !== c.animalDays;
  const facts = (
    [
      [t("aid.place"), c.placeId ? label(places.data?.find((p) => p.id === c.placeId)) : t("aid.allPlaces")],
      [t("aid.worked"), t("cattle.aidLine", { days: number.format(c.animalDays), rate: number.format(c.ratePaise / 100) })],
      [t("aid.expected"), formatRupees(c.expectedPaise)],
      [t("aid.appliedOn"), dayText(c.appliedOn, true)],
      [t("aid.applicationNo"), c.applicationNo],
      [t("aid.received"), c.status === "received" ? formatRupees(c.receivedPaise ?? 0) : null],
      [t("aid.receivedOn"), c.receivedOn ? dayText(c.receivedOn, true) : null],
      [t("aid.short"), short > 0 ? formatRupees(short) : null],
      [t("aid.more"), short < 0 ? formatRupees(-short) : null],
      [t("aid.rejectReason"), c.rejectReason],
      [t("history.fields.note"), c.note],
    ] as [string, string | null][]
  ).filter(([, v]) => v);

  const send = async (path: string, data: unknown, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/aid/${c.id}/${path}`, data);
      await qc.invalidateQueries({ queryKey: ["aid"] });
      toast(done);
      setAsking(null);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };
  const receive = () => {
    if (!typed) return setError(t("errors.amount_required"));
    void send("receive", { receivedPaise: typed, receivedOn }, t("aid.receiveDone"));
  };
  const undo = () => {
    if (!reason.trim()) return setError(t("errors.reason_required"));
    void send("undo", { reason }, t("aid.undoDone"));
  };
  const reject = () => {
    if (!reason.trim()) return setError(t("errors.reason_required"));
    void send("reject", { reason }, t("aid.rejectDone"));
  };
  const ask = (what: "receive" | "reject" | "undo") => {
    setError(null);
    setReason("");
    setAmount(String(c.expectedPaise / 100));
    setAsking(what);
  };

  return (
    <Shell title={t("aid.viewTitle")} back={BACK}>
      <div className="text-center">
        <p className={`text-5xl font-bold tabular-nums ${c.status === "rejected" ? "text-ink-soft line-through" : c.status === "received" ? "text-ok" : ""}`}>
          {formatRupees(c.status === "received" ? (c.receivedPaise ?? 0) : c.expectedPaise)}
        </p>
        <p className="mt-1 text-2xl font-bold">{period(c.fromDate, c.toDate)}</p>
        <p
          className={`mx-auto mt-2 w-fit rounded-full px-4 py-1 font-semibold text-white ${
            c.status === "received" ? "bg-ok" : c.status === "rejected" ? "bg-ink-soft" : "bg-m-events"
          }`}
        >
          {t(`aid.status.${c.status}`)}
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

      {changed && (
        <div className="mt-4">
          <Notice tone="info">
            {t("aid.changed", { days: number.format(now.data.animalDays), amount: formatRupees(now.data.expectedPaise) })}
          </Notice>
        </div>
      )}
      {c.status === "rejected" && <p className="mt-4 text-ink-soft">{t("aid.refusedHelp")}</p>}

      {canManage && !asking && (
        <div className="mt-5 space-y-3">
          {c.status === "applied" ? (
            <>
              <Button variant="ok" icon={<BadgeCheck className="size-6" aria-hidden />} onClick={() => ask("receive")}>
                {t("aid.receive")}
              </Button>
              <Button variant="danger" onClick={() => ask("reject")}>
                {t("aid.reject")}
              </Button>
            </>
          ) : (
            <Button variant="plain" icon={<Undo2 className="size-5" aria-hidden />} onClick={() => ask("undo")}>
              {t(c.status === "received" ? "aid.undoReceived" : "aid.undoRejected")}
            </Button>
          )}
        </div>
      )}

      {asking === "receive" && (
        <div className="mt-5 space-y-3 rounded-2xl border-2 border-ok bg-card p-4">
          <Field label={t("aid.receivedAmount")} help={t("aid.receivedHelp")}>
            <TextInput autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(numberTyping(e.target.value))} />
          </Field>
          {!!typed && typed > c.expectedPaise && <Notice tone="info">{t("aid.moreHelp", { amount: formatRupees(c.expectedPaise) })}</Notice>}
          <div>
            <p className="mb-1.5 font-semibold">{t("aid.receivedOn")}</p>
            <DayChoice value={receivedOn} onChange={setReceivedOn} />
          </div>
          {error && <Notice>{error}</Notice>}
          <Button variant="ok" disabled={busy} onClick={receive}>
            {t("aid.receiveConfirm")}
          </Button>
          <Button variant="plain" onClick={() => setAsking(null)}>
            {t("common.keep")}
          </Button>
        </div>
      )}
      {asking === "reject" && (
        <div className="mt-5 space-y-3 rounded-2xl border-2 border-bad bg-card p-4">
          <p>{t("aid.rejectHelp")}</p>
          <Field label={t("aid.rejectWhy")}>
            <TextInput autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
          </Field>
          {error && <Notice>{error}</Notice>}
          <Button variant="bad" disabled={busy} onClick={reject}>
            {t("aid.rejectConfirm")}
          </Button>
          <Button variant="plain" onClick={() => setAsking(null)}>
            {t("common.keep")}
          </Button>
        </div>
      )}

      {asking === "undo" && (
        <div className="mt-5 space-y-3 rounded-2xl border-2 border-line bg-card p-4">
          <p>{t("aid.undoHelp")}</p>
          <Field label={t("aid.rejectWhy")}>
            <TextInput autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
          </Field>
          {error && <Notice>{error}</Notice>}
          <Button variant="primary" disabled={busy} onClick={undo}>
            {t("aid.undoConfirm")}
          </Button>
          <Button variant="plain" onClick={() => setAsking(null)}>
            {t("common.keep")}
          </Button>
        </div>
      )}

      {canSeeHistory && (
        <Link to={`/history?entity=aid_claim&entityId=${c.id}`} className={`${plainLink} mt-5`}>
          <History className="size-5" aria-hidden />
          {t("common.history")}
        </Link>
      )}
    </Shell>
  );
}
