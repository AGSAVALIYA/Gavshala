import { useQueryClient } from "@tanstack/react-query";
import { ChevronRight, HandCoins, History, Lock, Megaphone, Pencil, Plus, Printer, ReceiptIndianRupee, ScrollText } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router";
import { todayIST } from "../../shared/dates";
import { asciiDigits } from "../../shared/digits";
import { formatRupees, rupeesToPaise } from "../../shared/money";
import { pledgeTotals } from "../../shared/slips";
import type { GsEvent, Pledge } from "../../shared/types";
import { WhatsAppButton } from "../components/Share";
import { Shell } from "../components/Shell";
import {
  Button,
  Choices,
  Empty,
  Field,
  inputClass,
  Loading,
  Notice,
  SectionTitle,
  TextInput,
  useToast,
} from "../components/ui";
import { api } from "../lib/api";
import {
  fullName,
  useCan,
  useDayText,
  useDuties,
  useErrorText,
  useEventAccount,
  useEvents,
  useLabel,
  useLists,
  useMe,
  usePeople,
  usePledges,
  useTeams,
} from "../lib/data";
import { Carer } from "./Duties";

const plainLink =
  "pressable flex min-h-14 items-center justify-center gap-2 rounded-2xl border-x border-t border-line bg-card px-4 text-center text-lg font-semibold leading-tight";
const bigLink =
  "pressable flex min-h-16 items-center justify-center gap-2 rounded-2xl border-m-events-deep bg-m-events px-5 text-center text-xl font-bold leading-tight text-white";

/** "5 ડિસે, 2026" for one day, "5 – 7 ડિસે, 2026" style for several. */
function useDates() {
  const dayText = useDayText();
  return (e: { fromDate: string; toDate: string }) =>
    e.fromDate === e.toDate ? dayText(e.fromDate, true) : `${dayText(e.fromDate, true)} – ${dayText(e.toDate, true)}`;
}

function useWhose() {
  const { t } = useTranslation();
  const teams = useTeams();
  const label = useLabel();
  return (e: GsEvent) => (e.teamId ? label(teams.data?.find((x) => x.id === e.teamId)) : t("events.wholeTrust"));
}

/** A choice of open events for an expense, a donation or a receipt book. Shows nothing when there are none. */
export function EventChoice({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const { t } = useTranslation();
  const events = useEvents();
  const open = (events.data ?? []).filter((e) => e.status === "open" || e.id === value);
  if (!open.length) return null;
  return (
    <div>
      <p className="mb-1.5 font-semibold">{t("events.forEvent")}</p>
      <Choices
        value={value}
        onChange={(v) => onChange(v === value ? null : v)}
        options={open.map((e) => ({ value: e.id as string | null, label: e.name }))}
      />
    </div>
  );
}

/**
 * The mandals someone may plan programs for: every one for those who manage all events,
 * otherwise the mandals they lead or belong to (if they may plan programs at all).
 */
function usePlannable() {
  const me = useMe();
  const teams = useTeams();
  const [all, own] = [useCan("events.manage_all"), useCan("events.manage")];
  const myId = me.data?.personId;
  const mine = (teams.data ?? []).filter((x) => x.leadPersonId === myId || (!!myId && x.memberIds.includes(myId)));
  return { all, teams: all ? (teams.data ?? []) : own ? mine : [], ready: !me.isLoading && !teams.isLoading };
}

// ---- All programs and events

function EventCard({ e }: { e: GsEvent }) {
  const { t } = useTranslation();
  const dates = useDates();
  const whose = useWhose();
  return (
    <Link to={`/events/${e.id}`} className="flex items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3">
      <span className="min-w-0 flex-1">
        <span className="block text-xl font-bold leading-tight">{e.name}</span>
        <span className="block leading-snug text-ink-soft">
          {dates(e)}
          {e.venue && `, ${e.venue}`}
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className="rounded-full bg-m-events/15 px-2.5 py-0.5 font-semibold text-m-events-deep">{whose(e)}</span>
          {e.status === "closed" && (
            <span className="rounded-full bg-ink-soft px-2.5 py-0.5 font-semibold text-white">{t("events.status.closed")}</span>
          )}
          {(e.inPaise > 0 || e.outPaise > 0) && (
            <span className="tabular-nums text-ink-soft">
              {t("events.moneyIn")} {formatRupees(e.inPaise)}, {t("events.moneyOut")} {formatRupees(e.outPaise)}
            </span>
          )}
        </span>
      </span>
      <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
    </Link>
  );
}

export function EventList() {
  const { t } = useTranslation();
  const events = useEvents();
  const plannable = usePlannable();
  const canManage = plannable.all || plannable.teams.length > 0;
  const today = todayIST();
  const all = events.data ?? [];
  const upcoming = all.filter((e) => e.toDate >= today).reverse();
  const past = all.filter((e) => e.toDate < today);

  const side = canManage && (
    <Link to="/events/new" className={bigLink}>
      <Plus className="size-7" aria-hidden />
      {t("events.add")}
    </Link>
  );

  return (
    <Shell title={t("events.title")} back="/" side={side}>
      {events.isLoading ? (
        <Loading />
      ) : all.length === 0 ? (
        <Empty>{t("events.empty")}</Empty>
      ) : (
        [
          { title: t("events.upcoming"), items: upcoming },
          { title: t("events.past"), items: past },
        ]
          .filter((g) => g.items.length)
          .map((g) => (
            <section key={g.title} className="mb-6">
              <h2 className="mb-2 text-xl font-bold">{g.title}</h2>
              <ul className="space-y-3">
                {g.items.map((e) => (
                  <li key={e.id}>
                    <EventCard e={e} />
                  </li>
                ))}
              </ul>
            </section>
          ))
      )}
    </Shell>
  );
}

export function EventForm() {
  const { id } = useParams();
  const { t } = useTranslation();
  const events = useEvents();
  const plannable = usePlannable();
  const existing = id ? events.data?.find((e) => e.id === id) : undefined;
  const back = id ? `/events/${id}` : "/events";
  // The mandals offered depend on who is asking, so wait for that before showing the form.
  if (!plannable.ready) return <Shell title={t(id ? "events.editTitle" : "events.add")} back={back}><Loading /></Shell>;
  if (id && events.isLoading) return <Shell title={t("events.editTitle")} back={back}><Loading /></Shell>;
  if (id && !existing) return <Shell title={t("events.editTitle")} back={back}><Empty>{t("errors.not_found")}</Empty></Shell>;
  return <EventFormInner key={id ?? "new"} existing={existing} />;
}

function EventFormInner({ existing }: { existing?: GsEvent }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const label = useLabel();
  const plannable = usePlannable();
  const people = usePeople();
  const [name, setName] = useState(existing?.name ?? "");
  // A mandal lead plans for their own mandal; only those who manage all events plan for the whole Gavshala.
  const [teamId, setTeamId] = useState<string | null>(
    existing ? existing.teamId : plannable.all ? null : (plannable.teams[0]?.id ?? null),
  );
  const [fromDate, setFromDate] = useState(existing?.fromDate ?? todayIST());
  const [toDate, setToDate] = useState(existing?.toDate ?? todayIST());
  const [venue, setVenue] = useState(existing?.venue ?? "");
  const [host, setHost] = useState(existing?.host ?? "");
  const [leadPersonId, setLead] = useState<string | null>(existing?.leadPersonId ?? null);
  const [note, setNote] = useState(existing?.note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Shell title={t(existing ? "events.editTitle" : "events.add")} back={existing ? `/events/${existing.id}` : "/events"}>
      <form
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          const data = {
            name,
            teamId,
            fromDate,
            toDate: toDate < fromDate ? fromDate : toDate,
            venue: venue.trim() || null,
            host: host.trim() || null,
            leadPersonId,
            note: note.trim() || null,
          };
          try {
            const eventId = existing
              ? (await api.patch(`/events/${existing.id}`, data), existing.id)
              : (await api.post<{ id: string }>("/events", data)).id;
            await qc.invalidateQueries({ queryKey: ["events"] });
            toast(t("common.saved"));
            navigate(`/events/${eventId}`, { replace: true });
          } catch (err) {
            setError(errorText(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label={t("events.name")} help={t("events.nameHelp")}>
          <TextInput value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
        </Field>
        <div>
          <p className="mb-1.5 font-semibold">{t("events.whose")}</p>
          <Choices
            value={teamId}
            onChange={setTeamId}
            options={[
              ...(plannable.all || teamId === null ? [{ value: null as string | null, label: t("events.wholeTrust") }] : []),
              ...plannable.teams
                .filter((x) => x.isActive || x.id === teamId)
                .map((x) => ({ value: x.id as string | null, label: label(x) })),
            ]}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t("events.fromDate")}>
            <input
              type="date"
              className={inputClass}
              value={fromDate}
              onChange={(e) => {
                setFromDate(e.target.value);
                if (toDate < e.target.value) setToDate(e.target.value);
              }}
              required
            />
          </Field>
          <Field label={t("events.toDate")}>
            <input type="date" className={inputClass} value={toDate} min={fromDate} onChange={(e) => setToDate(e.target.value)} required />
          </Field>
        </div>
        <Field label={t("events.venue")}>
          <TextInput value={venue} onChange={(e) => setVenue(e.target.value)} maxLength={80} />
        </Field>
        <Field label={t("events.host")}>
          <TextInput value={host} onChange={(e) => setHost(e.target.value)} maxLength={80} />
        </Field>
        <Field label={t("events.lead")}>
          <select className={inputClass} value={leadPersonId ?? ""} onChange={(e) => setLead(e.target.value || null)}>
            <option value="">{t("common.none")}</option>
            {(people.data ?? [])
              .filter((p) => p.isActive || p.id === leadPersonId)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {fullName(p.name, p.honorific)}
                </option>
              ))}
          </select>
        </Field>
        <Field label={t("events.note")}>
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </Field>
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy}>
          {t("common.save")}
        </Button>
      </form>
    </Shell>
  );
}

// ---- One event: the money so far, who does what, and what was announced

function Money({ e }: { e: GsEvent }) {
  const { t } = useTranslation();
  const left = e.inPaise - e.outPaise;
  const cells: [string, number, string][] = [
    [t("events.moneyIn"), e.inPaise, "text-ok"],
    [t("events.moneyOut"), e.outPaise, "text-bad"],
    [t(left >= 0 ? "events.left" : "events.short"), Math.abs(left), "text-ink"],
  ];
  return (
    <dl className="grid grid-cols-3 overflow-hidden rounded-2xl border border-line bg-card text-center">
      {cells.map(([k, v, tone], i) => (
        <div key={k} className={`px-1 py-3 ${i ? "border-l border-line" : ""}`}>
          <dt className="text-sm text-ink-soft">{k}</dt>
          <dd className={`text-xl font-bold tabular-nums ${tone}`}>{formatRupees(v)}</dd>
        </div>
      ))}
    </dl>
  );
}

export function EventView() {
  const { id = "" } = useParams();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const events = useEvents();
  const duties = useDuties();
  const people = usePeople();
  const pledges = usePledges(id);
  const dates = useDates();
  const whose = useWhose();
  // Closing and reopening an account is for those who look after every event's money.
  const closes = useCan("events.manage_all");
  const addsExpense = useCan("expenses.add");
  const addsDonation = useCan("slips.fill");
  const seesHistory = useCan("audit.view");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const e = events.data?.find((x) => x.id === id);
  if (events.isLoading) return <Shell title={t("events.title")} back="/events"><Loading /></Shell>;
  if (!e) return <Shell title={t("events.title")} back="/events"><Empty>{t("errors.not_found")}</Empty></Shell>;

  const open = e.status === "open";
  const find = (pid: string | null) => people.data?.find((p) => p.id === pid);
  const mine = (duties.data ?? []).filter((d) => d.eventId === e.id && d.isActive);
  const totals = pledgeTotals(pledges.data ?? []);

  const step = async (path: "close" | "reopen", done: string) => {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/events/${e.id}/${path}`, {});
      await qc.invalidateQueries({ queryKey: ["events"] });
      toast(done);
      setAsking(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title={t("events.title")} back="/events">
      <div className="rounded-3xl bg-m-events px-5 py-4 text-white">
        <div className="flex items-start justify-between gap-3">
          <p className="text-3xl font-bold leading-tight">{e.name}</p>
          {!open && (
            <span className="mt-1 flex shrink-0 items-center gap-1 rounded-full bg-white/90 px-3 py-0.5 text-sm font-semibold text-ink">
              <Lock className="size-3.5" aria-hidden />
              {t("events.status.closed")}
            </span>
          )}
        </div>
        <p className="mt-1 text-lg opacity-95">
          {dates(e)}
          {e.venue && `, ${e.venue}`}
        </p>
        <p className="opacity-90">
          {whose(e)}
          {e.host && `, ${t("history.fields.host")}: ${e.host}`}
        </p>
        {e.note && <p className="mt-1 opacity-90">{e.note}</p>}
      </div>

      <div className="mt-4 space-y-3">
        <Money e={e} />
        <Link to={`/events/${e.id}/account`} className={plainLink}>
          <ScrollText className="size-6 shrink-0" aria-hidden />
          {t("events.account")}
        </Link>
        {open && (addsExpense || addsDonation) && (
          <div className="grid grid-cols-2 gap-3">
            {addsExpense && (
              <Link to={`/expenses/new?event=${e.id}`} className={plainLink}>
                <ReceiptIndianRupee className="size-6 shrink-0" aria-hidden />
                {t("events.addExpense")}
              </Link>
            )}
            {addsDonation && (
              <Link to={`/slips/new?event=${e.id}`} className={plainLink}>
                <HandCoins className="size-6 shrink-0" aria-hidden />
                {t("events.addDonation")}
              </Link>
            )}
          </div>
        )}
      </div>

      {find(e.leadPersonId) && (
        <>
          <SectionTitle>{t("events.lead")}</SectionTitle>
          <div className="overflow-hidden rounded-2xl border border-line bg-card [&>div]:border-t-0">
            <Carer person={find(e.leadPersonId)} role={t("events.lead")} />
          </div>
        </>
      )}

      <SectionTitle>{t("events.duties")}</SectionTitle>
      {mine.length === 0 ? (
        <Empty>{t("events.noDuties")}</Empty>
      ) : (
        <ul className="space-y-3">
          {mine.map((d) => (
            <li key={d.id} className="overflow-hidden rounded-2xl border border-line bg-card">
              <div className="flex items-start justify-between gap-3 px-4 py-2.5">
                <div>
                  <p className="text-xl font-bold leading-tight">{d.name}</p>
                  {d.note && <p className="text-sm text-ink-soft">{d.note}</p>}
                </div>
                {e.canManage && open && (
                  <Link to={`/duties/${d.id}`} className="shrink-0 font-semibold text-brand underline">
                    {t("common.edit")}
                  </Link>
                )}
              </div>
              <Carer person={find(d.mainPersonId)} role={t("duties.main")} />
              <Carer person={find(d.backupPersonId)} role={t("duties.backup")} />
              {d.helperIds.length > 0 && (
                <p className="border-t border-line px-4 py-2.5 leading-snug">
                  <span className="text-ink-soft">{t("events.helpers")}: </span>
                  {d.helperIds
                    .map((pid) => find(pid))
                    .filter((p) => !!p)
                    .map((p) => fullName(p.name, p.honorific))
                    .join(", ")}
                </p>
              )}
              {!d.mainPersonId && !d.backupPersonId && d.helperIds.length === 0 && (
                <p className="border-t border-line px-4 py-2.5 font-semibold text-bad">{t("duties.nobody")}</p>
              )}
            </li>
          ))}
        </ul>
      )}
      {e.canManage && open && (
        <Link to={`/duties/new?event=${e.id}`} className={`${plainLink} mt-3`}>
          <Plus className="size-6 shrink-0" aria-hidden />
          {t("events.addDuty")}
        </Link>
      )}

      <SectionTitle>{t("events.pledges")}</SectionTitle>
      <Link to={`/events/${e.id}/pledges`} className="flex items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3">
        <Megaphone className="size-8 shrink-0 text-m-events" aria-hidden />
        <span className="min-w-0 flex-1 leading-snug">
          {totals.announced > 0 || totals.items.length > 0 ? (
            <>
              <span className="block text-lg font-semibold">
                {t("events.announced")}: {formatRupees(totals.announced)}
              </span>
              <span className="block text-ink-soft">
                {t("events.received")} {formatRupees(totals.received)}, {t("events.pending")} {formatRupees(totals.pending)}
                {totals.items.length > 0 && `, ${t("events.items")}: ${totals.items.length}`}
              </span>
            </>
          ) : (
            <span className="text-ink-soft">{t("events.noPledges")}</span>
          )}
        </span>
        <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
      </Link>

      <div className="mt-6 space-y-3">
        {error && <Notice>{error}</Notice>}
        {e.canManage && open && !asking && (
          <Link to={`/events/${e.id}/edit`} className={plainLink}>
            <Pencil className="size-5" aria-hidden />
            {t("common.edit")}
          </Link>
        )}
        {seesHistory && !asking && (
          <Link to={`/history?entity=event&entityId=${e.id}`} className={plainLink}>
            <History className="size-5" aria-hidden />
            {t("common.history")}
          </Link>
        )}
        {closes && open && !asking && (
          <Button variant="danger" icon={<Lock className="size-5 shrink-0" aria-hidden />} onClick={() => setAsking(true)}>
            {t("events.close")}
          </Button>
        )}
        {asking && (
          <div className="space-y-3 rounded-2xl border-2 border-bad bg-card p-4">
            <p>{t("events.closeHelp")}</p>
            {totals.pending > 0 && (
              <Notice tone="info">
                {t("events.pending")}: {formatRupees(totals.pending)}
              </Notice>
            )}
            <Button variant="bad" disabled={busy} onClick={() => step("close", t("events.closed"))}>
              {t("events.closeConfirm")}
            </Button>
            <Button variant="plain" onClick={() => setAsking(false)}>
              {t("common.back")}
            </Button>
          </div>
        )}
        {closes && !open && (
          <Button variant="plain" disabled={busy} onClick={() => step("reopen", t("events.reopened"))}>
            {t("events.reopen")}
          </Button>
        )}
      </div>
    </Shell>
  );
}

// ---- The account sheet: one page everyone can read, and print

function Lines({ title, total, rows }: { title: string; total: number; rows: [string, number][] }) {
  return (
    <section className="mt-5">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 className="text-xl font-bold">{title}</h2>
        <span className="text-2xl font-bold tabular-nums">{formatRupees(total)}</span>
      </div>
      {rows.length > 0 && (
        <ul className="overflow-hidden rounded-2xl border border-line bg-card">
          {rows.map(([name, paise], i) => (
            <li key={name} className={`flex items-baseline justify-between gap-3 px-4 py-2.5 text-lg ${i ? "border-t border-line" : ""}`}>
              <span>{name}</span>
              <span className="font-semibold tabular-nums">{formatRupees(paise)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function EventAccountPage() {
  const { id = "" } = useParams();
  const { t } = useTranslation();
  const events = useEvents();
  const account = useEventAccount(id);
  const pledges = usePledges(id);
  const lists = useLists();
  const label = useLabel();
  const dates = useDates();
  const e = events.data?.find((x) => x.id === id);
  const back = `/events/${id}`;
  if (events.isLoading || account.isLoading) return <Shell title={t("events.accountTitle")} back={back}><Loading /></Shell>;
  if (!e || !account.data) return <Shell title={t("events.accountTitle")} back={back}><Empty>{t("errors.not_found")}</Empty></Shell>;

  const a = account.data;
  const item = (itemId: string | null) => label(lists.data?.find((i) => i.id === itemId)) || t("slips.noPurpose");
  const totals = pledgeTotals(pledges.data ?? []);
  const pending = (pledges.data ?? []).filter((p) => p.status === "ok" && p.kind === "money" && p.receivedPaise < p.amountPaise);
  const left = e.inPaise - e.outPaise;

  return (
    <Shell title={t("events.accountTitle")} back={back}>
      <div className="text-center">
        <p className="text-3xl font-bold leading-tight">{e.name}</p>
        <p className="text-lg text-ink-soft">
          {dates(e)}
          {e.venue && `, ${e.venue}`}
        </p>
      </div>
      <div className="mt-4">
        <Money e={e} />
      </div>
      {e.inPaise === 0 && e.outPaise === 0 ? (
        <div className="mt-4">
          <Empty>{t("events.noMoney")}</Empty>
        </div>
      ) : (
        <div className="mt-3">
          <WhatsAppButton
            label={t("events.share")}
            text={[
              `${t("app.org")}: ${e.name}`,
              dates(e),
              `${t("events.moneyIn")}: ${formatRupees(e.inPaise)}`,
              `${t("events.moneyOut")}: ${formatRupees(e.outPaise)}`,
              `${t(left >= 0 ? "events.left" : "events.short")}: ${formatRupees(Math.abs(left))}`,
              ...(totals.announced > 0
                ? [
                    `${t("events.announced")}: ${formatRupees(totals.announced)} (${t("events.received")} ${formatRupees(totals.received)}, ${t("events.pending")} ${formatRupees(totals.pending)})`,
                  ]
                : []),
              ...(totals.items.length > 0
                ? [`${t("events.items")}: ${totals.items.map((p) => [p.item, p.quantity].filter(Boolean).join(" ")).join(", ")}`]
                : []),
            ].join("\n")}
          />
        </div>
      )}

      <Lines title={t("events.moneyIn")} total={e.inPaise} rows={a.inByMode.map(([mode, paise]) => [t(`slips.modes.${mode}`), paise])} />
      {a.inByPurpose.length > 1 && (
        <Lines title={t("slips.byPurpose")} total={e.inPaise} rows={a.inByPurpose.map(([purposeId, paise]) => [item(purposeId), paise])} />
      )}
      <Lines title={t("events.moneyOut")} total={e.outPaise} rows={a.outByCategory.map(([categoryId, paise]) => [item(categoryId), paise])} />
      <Lines title={t(left >= 0 ? "events.left" : "events.short")} total={Math.abs(left)} rows={[]} />

      {totals.announced > 0 && (
        <>
          <Lines
            title={t("events.announced")}
            total={totals.announced}
            rows={[
              [t("events.received"), totals.received],
              [t("events.pending"), totals.pending],
            ]}
          />
          {pending.length > 0 && (
            <section className="mt-5">
              <h2 className="mb-2 text-xl font-bold">{t("events.pendingList")}</h2>
              <ul className="overflow-hidden rounded-2xl border border-line bg-card">
                {pending.map((p, i) => (
                  <li key={p.id} className={`flex items-baseline justify-between gap-3 px-4 py-2.5 text-lg ${i ? "border-t border-line" : ""}`}>
                    <span>
                      {p.donorName}
                      {p.village && <span className="text-ink-soft">, {p.village}</span>}
                    </span>
                    <span className="font-semibold tabular-nums">{formatRupees(p.amountPaise - p.receivedPaise)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
      {totals.items.length > 0 && (
        <section className="mt-5">
          <h2 className="mb-2 text-xl font-bold">{t("events.items")}</h2>
          <ul className="overflow-hidden rounded-2xl border border-line bg-card">
            {totals.items.map((p, i) => (
              <li key={p.id} className={`px-4 py-2.5 ${i ? "border-t border-line" : ""}`}>
                <span className="block text-lg">
                  {p.item}
                  {p.quantity && `, ${p.quantity}`}
                </span>
                <span className="block text-sm text-ink-soft">
                  {p.donorName}
                  {p.village && `, ${p.village}`}
                  {p.amountPaise > 0 && `, ${formatRupees(p.amountPaise)}`}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mt-6 print:hidden">
        <Button variant="plain" icon={<Printer className="size-5 shrink-0" aria-hidden />} onClick={() => window.print()}>
          {t("events.print")}
        </Button>
      </div>
    </Shell>
  );
}

// ---- Announced donations and things given

export function PledgeList() {
  const { id = "" } = useParams();
  const { t } = useTranslation();
  const events = useEvents();
  const pledges = usePledges(id);
  const e = events.data?.find((x) => x.id === id);
  const list = pledges.data ?? [];
  const totals = pledgeTotals(list);
  const canEdit = !!e?.canManage && e.status === "open";

  return (
    <Shell title={t("events.pledges")} back={`/events/${id}`}>
      {canEdit && (
        <Link to={`/events/${id}/pledges/new`} className={`${bigLink} mb-4`}>
          <Plus className="size-7" aria-hidden />
          {t("events.addPledge")}
        </Link>
      )}
      {pledges.isLoading ? (
        <Loading />
      ) : list.length === 0 ? (
        <Empty>{t("events.noPledges")}</Empty>
      ) : (
        <>
          <dl className="grid grid-cols-3 overflow-hidden rounded-2xl border border-line bg-card text-center">
            {(
              [
                [t("events.announced"), totals.announced, "text-ink"],
                [t("events.received"), totals.received, "text-ok"],
                [t("events.pending"), totals.pending, "text-bad"],
              ] as [string, number, string][]
            ).map(([k, v, tone], i) => (
              <div key={k} className={`px-1 py-3 ${i ? "border-l border-line" : ""}`}>
                <dt className="text-sm text-ink-soft">{k}</dt>
                <dd className={`text-xl font-bold tabular-nums ${tone}`}>{formatRupees(v)}</dd>
              </div>
            ))}
          </dl>
          <ul className="mt-4 space-y-2">
            {list.map((p) => {
              const cancelled = p.status === "cancelled";
              const due = p.amountPaise - p.receivedPaise;
              const inner = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={`text-xl font-bold leading-tight ${cancelled ? "line-through" : ""}`}>
                        {p.kind === "money" ? formatRupees(p.amountPaise) : [p.item, p.quantity].filter(Boolean).join(", ")}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-3 py-0.5 text-sm font-semibold ${
                          cancelled ? "bg-bad text-white" : p.kind === "item" || due <= 0 ? "bg-ok text-white" : "bg-saffron text-ink"
                        }`}
                      >
                        {cancelled
                          ? t("events.cancelled")
                          : p.kind === "item"
                            ? t("events.pledgeKind.item")
                            : due <= 0
                              ? t("events.received")
                              : `${t("events.pending")} ${formatRupees(due)}`}
                      </span>
                    </span>
                    <span className="block text-lg font-semibold leading-tight">
                      {p.donorName}
                      {p.village && `, ${p.village}`}
                    </span>
                    {(p.note || (p.kind === "item" && p.amountPaise > 0)) && (
                      <span className="block text-sm text-ink-soft">
                        {[p.kind === "item" && p.amountPaise > 0 ? formatRupees(p.amountPaise) : null, p.note].filter(Boolean).join(", ")}
                      </span>
                    )}
                  </span>
                  {canEdit && !cancelled && <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />}
                </>
              );
              const shape = `flex min-h-16 items-center gap-3 rounded-2xl border border-line bg-card px-4 py-2.5 ${cancelled ? "opacity-60" : ""}`;
              return (
                <li key={p.id}>
                  {canEdit && !cancelled ? (
                    <Link to={`/events/${id}/pledges/${p.id}`} className={shape}>
                      {inner}
                    </Link>
                  ) : (
                    <div className={shape}>{inner}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Shell>
  );
}

export function PledgeForm() {
  const { id = "", pledgeId } = useParams();
  const { t } = useTranslation();
  const pledges = usePledges(id);
  const existing = pledgeId ? pledges.data?.find((p) => p.id === pledgeId) : undefined;
  const back = `/events/${id}/pledges`;
  if (pledgeId && pledges.isLoading) return <Shell title={t("events.editPledge")} back={back}><Loading /></Shell>;
  if (pledgeId && !existing) return <Shell title={t("events.editPledge")} back={back}><Empty>{t("errors.not_found")}</Empty></Shell>;
  return <PledgeFormInner key={pledgeId ?? "new"} eventId={id} existing={existing} />;
}

function PledgeFormInner({ eventId, existing }: { eventId: string; existing?: Pledge }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const addsDonation = useCan("slips.fill");
  const rupees = (paise: number | undefined) => (paise ? String(paise / 100) : "");
  const [kind, setKind] = useState<"money" | "item">(existing?.kind ?? "money");
  const [donorName, setDonorName] = useState(existing?.donorName ?? "");
  const [village, setVillage] = useState(existing?.village ?? "");
  const [phone, setPhone] = useState(existing?.phone ?? "");
  const [item, setItem] = useState(existing?.item ?? "");
  const [quantity, setQuantity] = useState(existing?.quantity ?? "");
  const [amount, setAmount] = useState(rupees(existing?.amountPaise));
  const [received, setReceived] = useState(rupees(existing?.receivedPaise));
  const [note, setNote] = useState(existing?.note ?? "");
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const back = `/events/${eventId}/pledges`;
  const money = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) =>
    set(asciiDigits(e.target.value).replace(/[^\d.]/g, ""));

  const finish = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await qc.invalidateQueries({ queryKey: ["events"] });
      toast(done);
      navigate(back, { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const amountPaise = rupeesToPaise(amount) ?? 0;
    if (kind === "money" && !amountPaise) return setError(t("errors.amount_required"));
    if (kind === "item" && !item.trim()) return setError(t("errors.item_required"));
    const data = {
      donorName,
      village: village.trim() || null,
      phone: phone.trim() || null,
      item: kind === "item" ? item.trim() : null,
      quantity: kind === "item" ? quantity.trim() || null : null,
      amountPaise,
      receivedPaise: kind === "money" ? (rupeesToPaise(received) ?? 0) : 0,
      note: note.trim() || null,
    };
    void finish(
      () => (existing ? api.patch(`/pledges/${existing.id}`, data) : api.post(`/events/${eventId}/pledges`, { kind, ...data })),
      t("common.saved"),
    );
  };

  return (
    <Shell title={t(existing ? "events.editPledge" : "events.addPledge")} back={back}>
      <form className="space-y-5" onSubmit={save}>
        {!existing && (
          <Choices
            value={kind}
            onChange={setKind}
            options={(["money", "item"] as const).map((k) => ({ value: k, label: t(`events.pledgeKind.${k}`) }))}
          />
        )}
        <Field label={t("events.donor")}>
          <TextInput value={donorName} onChange={(e) => setDonorName(e.target.value)} required maxLength={80} />
        </Field>
        <Field label={t("events.village")}>
          <TextInput value={village} onChange={(e) => setVillage(e.target.value)} maxLength={60} />
        </Field>
        {kind === "money" ? (
          <>
            <Field label={`${t("events.amountAnnounced")} (₹)`}>
              <TextInput inputMode="decimal" value={amount} onChange={money(setAmount)} className="text-2xl font-bold tabular-nums" />
            </Field>
            <Field label={`${t("events.amountReceived")} (₹)`} help={t("events.pledgeSlipHelp")}>
              <TextInput inputMode="decimal" value={received} onChange={money(setReceived)} className="text-2xl font-bold tabular-nums" />
            </Field>
            {amount && received !== amount && (
              <Button variant="plain" onClick={() => setReceived(amount)}>
                {t("events.allReceived")}
              </Button>
            )}
          </>
        ) : (
          <>
            <Field label={t("events.item")} help={t("events.itemHelp")}>
              <TextInput value={item} onChange={(e) => setItem(e.target.value)} maxLength={80} />
            </Field>
            <Field label={t("events.quantity")} help={t("events.quantityHelp")}>
              <TextInput value={quantity} onChange={(e) => setQuantity(e.target.value)} maxLength={40} />
            </Field>
            <Field label={`${t("events.value")} (₹)`}>
              <TextInput inputMode="decimal" value={amount} onChange={money(setAmount)} />
            </Field>
          </>
        )}
        <Field label={t("events.phone")}>
          <TextInput inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={15} />
        </Field>
        <Field label={t("events.note")}>
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </Field>
        {error && !asking && <Notice>{error}</Notice>}
        {!asking && (
          <Button type="submit" variant="ok" disabled={busy}>
            {t("common.save")}
          </Button>
        )}
        {existing?.kind === "money" && addsDonation && !asking && (
          <Link
            to={`/slips/new?${new URLSearchParams({
              event: eventId,
              donor: existing.donorName,
              village: existing.village ?? "",
              phone: existing.phone ?? "",
            })}`}
            className={plainLink}
          >
            <HandCoins className="size-6 shrink-0" aria-hidden />
            {t("events.writeSlip")}
          </Link>
        )}
        {existing && !asking && (
          <Button variant="danger" onClick={() => setAsking(true)}>
            {t("events.cancelPledge")}
          </Button>
        )}
        {asking && existing && (
          <div className="space-y-3 rounded-2xl border-2 border-bad bg-card p-4">
            <Field label={t("events.cancelWhy")}>
              <TextInput autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
            </Field>
            {error && <Notice>{error}</Notice>}
            <Button
              variant="bad"
              disabled={busy}
              onClick={() =>
                reason.trim()
                  ? void finish(() => api.post(`/pledges/${existing.id}/cancel`, { reason }), t("events.cancelled"))
                  : setError(t("errors.reason_required"))
              }
            >
              {t("events.cancelPledge")}
            </Button>
            <Button variant="plain" onClick={() => setAsking(false)}>
              {t("common.back")}
            </Button>
          </div>
        )}
      </form>
    </Shell>
  );
}
