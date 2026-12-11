import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  ChevronRight,
  Download,
  HandCoins,
  ListChecks,
  Minus,
  Plus,
  Printer,
  TableProperties,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router";
import { aidEstimate } from "../../shared/cattle";
import { monthRange, todayIST } from "../../shared/dates";
import type { CattleDaily, CattleEntry, ListItem, Place } from "../../shared/types";
import { PhotoPicker, PhotoRow } from "../components/Photos";
import { WhatsAppButton } from "../components/Share";
import { Shell } from "../components/Shell";
import {
  Button,
  Choices,
  DayChoice,
  Empty,
  Field,
  Loading,
  MonthNav,
  Notice,
  SectionTitle,
  Stepper,
  TextInput,
  useToast,
} from "../components/ui";
import { api } from "../lib/api";
import {
  fullName,
  useCan,
  useCattleEntries,
  useCattleSummary,
  useDayText,
  useErrorText,
  useItems,
  useLabel,
  useLists,
  useMe,
  usePeople,
  usePlaces,
  useSettings,
} from "../lib/data";

const BACK = "/cattle";
const linkButton =
  "pressable flex min-h-14 items-center justify-center gap-2 rounded-2xl px-4 text-center text-lg font-semibold leading-tight";
const plainLink = `${linkButton} border-x border-t border-line bg-card`;

/** The count of one type at one place today, from the summary rows. */
function countOf(rows: { placeId: string; typeId: string; count: number }[] | undefined, placeId: string, typeId: string) {
  return rows?.find((r) => r.placeId === placeId && r.typeId === typeId)?.count ?? 0;
}

const activePlaces = (places: Place[] | undefined) => (places ?? []).filter((p) => p.isActive);

// ---- Home of the module: today's count and the three things people do

export function CattleHome() {
  const { t } = useTranslation();
  const summary = useCattleSummary();
  const places = usePlaces();
  const lists = useLists();
  const recent = useCattleEntries(5);
  const label = useLabel();
  const dayText = useDayText();
  const canRecord = useCan("cattle.record");

  const rows = summary.data?.rows ?? [];
  const total = rows.reduce((sum, r) => sum + r.count, 0);
  const types = (lists.data ?? []).filter((i) => i.list === "cattle_type");

  const loading = summary.isLoading || places.isLoading || lists.isLoading;
  // Today's count as a short message: one line per place, then the total.
  const shareText = [
    `${t("app.org")}: ${t("cattle.shareTitle", { day: dayText(todayIST(), true) })}`,
    ...activePlaces(places.data).flatMap((place) => {
      const here = rows.filter((r) => r.placeId === place.id && r.count !== 0);
      if (!here.length) return [];
      const kinds = types.flatMap((type) => {
        const n = countOf(here, place.id, type.id);
        return n ? [`${label(type)} ${n}`] : [];
      });
      return [`${label(place)}: ${here.reduce((s, r) => s + r.count, 0)} (${kinds.join(", ")})`];
    }),
    `${t("cattle.total")}: ${total}`,
  ].join("\n");
  const side = !loading && (
        <>
          <div className="rounded-3xl bg-m-cattle px-5 py-4 text-white">
            <p className="text-lg opacity-90">{t("cattle.total")}</p>
            <p className="text-6xl font-bold leading-none tabular-nums">{total}</p>
            <p className="mt-1 opacity-90">{t("cattle.asOf")}</p>
          </div>

          {total === 0 && (
            <div className="mt-3">
              <Notice tone="info">
                {t("cattle.none")} {canRecord && t("cattle.startHelp")}
              </Notice>
            </div>
          )}

          {canRecord && (
            <div className="mt-5 grid grid-cols-2 gap-3">
              <Link to="/cattle/in" className={`${linkButton} min-h-20 border-ok-deep bg-ok text-white`}>
                <Plus className="size-7 shrink-0" aria-hidden />
                {t("cattle.in")}
              </Link>
              <Link to="/cattle/out" className={`${linkButton} min-h-20 border-bad-deep bg-bad text-white`}>
                <Minus className="size-7 shrink-0" aria-hidden />
                {t("cattle.out")}
              </Link>
              {activePlaces(places.data).length > 1 && (
                <Link to="/cattle/move" className={`${plainLink} col-span-2`}>
                  <ArrowLeftRight className="size-6 shrink-0" aria-hidden />
                  {t("cattle.move")}
                </Link>
              )}
            </div>
          )}

          <div className="mt-3 grid grid-cols-2 gap-3">
            <Link to="/cattle/report" className={plainLink}>
              <TableProperties className="size-6 shrink-0" aria-hidden />
              {t("cattle.report")}
            </Link>
            <Link to="/cattle/entries" className={plainLink}>
              <ListChecks className="size-6 shrink-0" aria-hidden />
              {t("cattle.entries")}
            </Link>
            <Link to="/cattle/aid" className={`${plainLink} col-span-2`}>
              <HandCoins className="size-6 shrink-0" aria-hidden />
              {t("aid.title")}
            </Link>
          </div>
          {total > 0 && (
            <div className="mt-3">
              <WhatsAppButton text={shareText} label={t("cattle.share")} />
            </div>
          )}

        </>
  );

  return (
    <Shell title={t("cattle.title")} back="/" side={side}>
      {loading ? (
        <Loading />
      ) : (
        <>
          <div className="space-y-3">
            {activePlaces(places.data).map((place) => {
              const here = rows.filter((r) => r.placeId === place.id);
              if (!here.length) return null;
              return (
                <section key={place.id} className="overflow-hidden rounded-2xl border border-line bg-card">
                  <h2 className="flex items-baseline justify-between gap-3 bg-m-cattle/10 px-4 py-2.5 text-xl font-bold">
                    <span>{label(place)}</span>
                    <span className="tabular-nums">{here.reduce((s, r) => s + r.count, 0)}</span>
                  </h2>
                  <ul>
                    {types
                      .filter((type) => countOf(here, place.id, type.id) !== 0)
                      .map((type) => (
                        <li key={type.id} className="flex items-baseline justify-between gap-3 border-t border-line px-4 py-2 text-lg">
                          <span>{label(type)}</span>
                          <span className="font-semibold tabular-nums">{countOf(here, place.id, type.id)}</span>
                        </li>
                      ))}
                  </ul>
                </section>
              );
            })}
          </div>

          {!!recent.data?.length && (
            <>
              <SectionTitle>{t("cattle.recent")}</SectionTitle>
              <EntryRows entries={recent.data} />
            </>
          )}
        </>
      )}
    </Shell>
  );
}

// ---- One line per entry, used on the home screen and in the full list

function EntryRows({ entries }: { entries: CattleEntry[] }) {
  const { t } = useTranslation();
  const lists = useLists();
  const places = usePlaces();
  const label = useLabel();
  const dayText = useDayText();
  const item = (id: string) => label(lists.data?.find((i) => i.id === id));
  return (
    <ul className="space-y-2">
      {entries.map((e) => (
        <li key={e.id}>
          <Link
            to={`/cattle/entries/${e.id}`}
            className={`flex min-h-16 items-center gap-3 rounded-2xl border border-line bg-card px-3 py-2.5 ${e.cancelledAt ? "opacity-60" : ""}`}
          >
            <span
              className={`flex h-12 min-w-16 shrink-0 items-center justify-center rounded-xl px-2 text-xl font-bold tabular-nums text-white ${
                e.cancelledAt ? "bg-ink-soft line-through" : e.sign === 1 ? "bg-ok" : "bg-bad"
              }`}
            >
              {e.sign === 1 ? "+" : "−"}
              {e.count}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-lg font-semibold leading-tight">
                {item(e.typeId)}, {item(e.reasonId)}
              </span>
              <span className="block text-sm leading-snug text-ink-soft">
                {e.cancelledAt ? `${t("cattle.cancelled")}, ` : ""}
                {label(places.data?.find((p) => p.id === e.placeId))}, {dayText(e.date)}
              </span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}

const PAGE = 30;

export function CattleEntries() {
  const { t } = useTranslation();
  const [limit, setLimit] = useState(PAGE);
  const entries = useCattleEntries(limit);
  return (
    <Shell title={t("cattle.entries")} back={BACK}>
      {entries.isLoading ? (
        <Loading />
      ) : !entries.data?.length ? (
        <Empty>{t("cattle.noEntries")}</Empty>
      ) : (
        <>
          <EntryRows entries={entries.data} />
          {entries.data.length >= limit && (
            <div className="mt-4">
              <Button variant="plain" onClick={() => setLimit(limit + PAGE)}>
                {t("common.showMore")}
              </Button>
            </div>
          )}
        </>
      )}
    </Shell>
  );
}

// ---- Adding animals that came or left

/** The place a person usually works at is the best first guess. */
function useMyPlace(): string | undefined {
  const me = useMe();
  const people = usePeople();
  const places = usePlaces();
  const open = activePlaces(places.data);
  const mine = people.data?.find((p) => p.id === me.data?.personId)?.placeId;
  return open.find((p) => p.id === mine)?.id ?? open[0]?.id;
}

function useSaved() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  return async () => {
    await qc.invalidateQueries({ queryKey: ["cattle"] });
    toast(t("common.saved"));
    navigate(BACK, { replace: true });
  };
}

function named(items: (ListItem | Place)[], label: (i: ListItem | Place) => string) {
  return items.map((i) => ({ value: i.id, label: label(i) }));
}

export function CattleAdd({ direction }: { direction: "in" | "out" }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const saved = useSaved();
  const label = useLabel();
  const places = usePlaces();
  const summary = useCattleSummary();
  const types = useItems("cattle_type");
  // Moves between places have their own screen.
  const reasons = useItems(direction === "in" ? "cattle_in" : "cattle_out").filter((r) => r.key !== "transfer");
  const myPlace = useMyPlace();

  const [placeId, setPlaceId] = useState<string | null>(null);
  const [typeId, setTypeId] = useState<string | null>(null);
  const [count, setCount] = useState(1);
  const [reasonId, setReasonId] = useState<string | null>(null);
  const [date, setDate] = useState(todayIST());
  const [note, setNote] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const place = placeId ?? myPlace ?? null;
  const type = typeId ?? types[0]?.id ?? null;
  const have = place && type ? countOf(summary.data?.rows, place, type) : 0;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reasonId) return setError(t("errors.reason_required"));
    if (!count) return setError(t("errors.count_required"));
    setBusy(true);
    setError(null);
    try {
      await api.post("/cattle/entries", {
        date,
        placeId: place,
        typeId: type,
        direction,
        count,
        reasonId,
        note: note.trim() || null,
        attachmentIds: photos,
      });
      await saved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title={t(direction === "in" ? "cattle.in" : "cattle.out")} back={BACK}>
      <form className="space-y-5" onSubmit={save}>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.place")}</p>
          <Choices value={place} onChange={setPlaceId} options={named(activePlaces(places.data), label)} />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.type")}</p>
          <Choices value={type} onChange={setTypeId} options={named(types, label)} />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.count")}</p>
          <Stepper value={count} onChange={setCount} label={t("cattle.count")} />
          {direction === "out" && <p className="mt-1.5 text-ink-soft">{t("cattle.have", { count: have })}</p>}
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.reason")}</p>
          <Choices value={reasonId} onChange={setReasonId} options={named(reasons, label)} />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.date")}</p>
          <DayChoice value={date} onChange={setDate} />
        </div>
        <Field label={t("cattle.note")}>
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </Field>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.photo")}</p>
          <PhotoPicker ids={photos} onChange={setPhotos} onBusy={setUploading} max={4} label={t("cattle.addPhoto")} />
        </div>
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy || uploading}>
          {t("common.save")}
        </Button>
      </form>
    </Shell>
  );
}

export function CattleMove() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const saved = useSaved();
  const label = useLabel();
  const places = usePlaces();
  const summary = useCattleSummary();
  const types = useItems("cattle_type");
  const myPlace = useMyPlace();
  const open = activePlaces(places.data);

  const [fromId, setFromId] = useState<string | null>(null);
  const [toId, setToId] = useState<string | null>(null);
  const [typeId, setTypeId] = useState<string | null>(null);
  const [count, setCount] = useState(1);
  const [date, setDate] = useState(todayIST());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const from = fromId ?? myPlace ?? null;
  const to = toId ?? open.find((p) => p.id !== from)?.id ?? null;
  const type = typeId ?? types[0]?.id ?? null;
  const have = from && type ? countOf(summary.data?.rows, from, type) : 0;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!count) return setError(t("errors.count_required"));
    setBusy(true);
    setError(null);
    try {
      await api.post("/cattle/moves", {
        date,
        fromPlaceId: from,
        toPlaceId: to,
        typeId: type,
        count,
        note: note.trim() || null,
      });
      await saved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title={t("cattle.moveTitle")} back={BACK}>
      <form className="space-y-5" onSubmit={save}>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.from")}</p>
          <Choices
            value={from}
            onChange={(id) => {
              setFromId(id);
              // With two places the other one is the only sensible destination.
              if (id === to) setToId(open.find((p) => p.id !== id)?.id ?? null);
            }}
            options={named(open, label)}
          />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.to")}</p>
          <Choices value={to} onChange={setToId} options={named(open.filter((p) => p.id !== from), label)} />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.type")}</p>
          <Choices value={type} onChange={setTypeId} options={named(types, label)} />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.count")}</p>
          <Stepper value={count} onChange={setCount} label={t("cattle.count")} />
          <p className="mt-1.5 text-ink-soft">{t("cattle.have", { count: have })}</p>
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.date")}</p>
          <DayChoice value={date} onChange={setDate} />
        </div>
        <Field label={t("cattle.note")}>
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

// ---- One entry, with the way to cancel it

export function CattleEntryView() {
  const { id = "" } = useParams();
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const label = useLabel();
  const dayText = useDayText();
  const lists = useLists();
  const places = usePlaces();
  const people = usePeople();
  const entry = useQuery({
    queryKey: ["cattle", "entry", id],
    queryFn: () => api.get<CattleEntry>(`/cattle/entries/${id}`),
  });
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const e = entry.data;
  if (entry.isLoading) return <Shell title={t("cattle.entryTitle")} back={true}><Loading /></Shell>;
  if (!e) return <Shell title={t("cattle.entryTitle")} back={true}><Empty>{t("errors.not_found")}</Empty></Shell>;

  const item = (itemId: string) => label(lists.data?.find((i) => i.id === itemId));
  const person = (personId: string | null) => {
    const p = people.data?.find((x) => x.id === personId);
    return p ? fullName(p.name, p.honorific) : "—";
  };
  const when = new Intl.DateTimeFormat(i18n.language === "en" ? "en-IN" : "gu-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
  const facts: [string, string][] = [
    [t("cattle.place"), label(places.data?.find((p) => p.id === e.placeId))],
    [t("cattle.reason"), item(e.reasonId)],
    [t("cattle.date"), dayText(e.date, true)],
    ...(e.note ? ([[t("cattle.note"), e.note]] as [string, string][]) : []),
    [t("cattle.enteredBy"), person(e.byPersonId)],
    [t("cattle.enteredAt"), when.format(e.createdAt)],
    ...(e.cancelledAt
      ? ([
          [t("cattle.cancelledBy"), person(e.cancelledByPersonId)],
          [t("cattle.cancelReason"), e.cancelReason ?? "—"],
        ] as [string, string][])
      : []),
  ];

  const cancel = async () => {
    if (!reason.trim()) return setError(t("errors.reason_required"));
    setBusy(true);
    setError(null);
    try {
      await api.post(`/cattle/entries/${e.id}/cancel`, { reason });
      await qc.invalidateQueries({ queryKey: ["cattle"] });
      toast(t("cattle.cancelDone"));
      setAsking(false);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title={t("cattle.entryTitle")} back={true}>
      <div className="text-center">
        <p
          className={`text-6xl font-bold tabular-nums ${
            e.cancelledAt ? "text-ink-soft line-through" : e.sign === 1 ? "text-ok" : "text-bad"
          }`}
        >
          {e.sign === 1 ? "+" : "−"}
          {e.count}
        </p>
        <p className="mt-1 text-2xl font-bold">{item(e.typeId)}</p>
        {e.cancelledAt && (
          <p className="mx-auto mt-2 w-fit rounded-full bg-bad px-4 py-1 font-semibold text-white">
            {t("cattle.cancelled")}
          </p>
        )}
      </div>

      <dl className="mt-5 overflow-hidden rounded-2xl border border-line bg-card">
        {facts.map(([k, v], i) => (
          <div key={k} className={`flex items-baseline justify-between gap-4 px-4 py-3 ${i ? "border-t border-line" : ""}`}>
            <dt className="shrink-0 text-ink-soft">{k}</dt>
            <dd className="text-right font-semibold">{v}</dd>
          </div>
        ))}
      </dl>

      {e.attachmentIds.length > 0 && (
        <>
          <SectionTitle>{t("cattle.photo")}</SectionTitle>
          <PhotoRow ids={e.attachmentIds} />
        </>
      )}

      {e.canCancel && !asking && (
        <div className="mt-5">
          <Button variant="danger" onClick={() => setAsking(true)}>
            {t("cattle.cancelEntry")}
          </Button>
        </div>
      )}
      {asking && (
        <div className="mt-5 space-y-3 rounded-2xl border-2 border-bad bg-card p-4">
          <p>{t("cattle.cancelHelp")}</p>
          {e.transferId && <p className="font-semibold">{t("cattle.cancelBoth")}</p>}
          <Field label={t("cattle.cancelWhy")}>
            <TextInput autoFocus value={reason} onChange={(ev) => setReason(ev.target.value)} maxLength={200} />
          </Field>
          {error && <Notice>{error}</Notice>}
          <Button variant="bad" disabled={busy} onClick={cancel}>
            {t("cattle.cancelConfirm")}
          </Button>
          <Button variant="plain" onClick={() => setAsking(false)}>
            {t("common.back")}
          </Button>
        </div>
      )}
    </Shell>
  );
}

// ---- The day-wise register, the paper that goes with the aid claim

export function CattleReport() {
  const { t, i18n } = useTranslation();
  const label = useLabel();
  const places = usePlaces();
  const lists = useLists();
  const settings = useSettings();
  const today = todayIST();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [placeId, setPlaceId] = useState<string | null>(null);

  const range = monthRange(month);
  const to = range.to > today ? today : range.to;
  const daily = useQuery({
    queryKey: ["cattle", "daily", month, placeId, to],
    queryFn: () =>
      api.get<CattleDaily>(`/cattle/daily?from=${range.from}&to=${to}${placeId ? `&placeId=${placeId}` : ""}`),
  });

  const days = daily.data?.days ?? [];
  // Show every type in use, plus any old type that still has animals in this month.
  const types = (lists.data ?? []).filter(
    (i) => i.list === "cattle_type" && (i.isActive || days.some((d) => d.counts[i.id])),
  );
  const rowTotal = (counts: Record<string, number>) => types.reduce((s, ty) => s + (counts[ty.id] ?? 0), 0);
  const columnDays = (typeId: string) => days.reduce((s, d) => s + (d.counts[typeId] ?? 0), 0);
  const allDays = days.reduce((s, d) => s + rowTotal(d.counts), 0);
  const aid = aidEstimate(
    days,
    new Set(types.filter((ty) => ty.aid).map((ty) => ty.id)),
    settings.data?.aidRatePaise ?? 0,
    settings.data?.aidMaxAnimals ?? 0,
  );

  const locale = i18n.language === "en" ? "en-IN" : "gu-IN";
  const monthName = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}-01T00:00:00Z`),
  );
  const number = new Intl.NumberFormat("en-IN");
  const placeName = placeId ? label(places.data?.find((p) => p.id === placeId)) : t("cattle.allPlaces");

  const download = () => {
    const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = [
      [t("cattle.day"), t("cattle.sum"), ...types.map((ty) => label(ty))],
      ...days.map((d) => [d.date, rowTotal(d.counts), ...types.map((ty) => d.counts[ty.id] ?? 0)]),
      [t("cattle.animalDays"), allDays, ...types.map((ty) => columnDays(ty.id))],
    ];
    // The mark at the start tells Excel the file is Unicode, so Gujarati shows correctly.
    const csv = "﻿" + lines.map((l) => l.map(cell).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `cattle-count-${month}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <Shell wide title={t("cattle.report")} back={BACK}>
      <div className="print:hidden">
        <MonthNav month={month} onChange={setMonth} />
        <div className="mt-3">
          <Choices
            value={placeId}
            onChange={setPlaceId}
            options={[{ value: null, label: t("cattle.allPlaces") }, ...named(activePlaces(places.data), label)]}
          />
        </div>
      </div>

      <p className="hidden text-xl font-bold print:block">
        {t("app.org")}, {t("cattle.title")}: {monthName}, {placeName}
      </p>

      {daily.isLoading ? (
        <Loading />
      ) : (
        <>
          <div className="mt-4 overflow-x-auto rounded-2xl border border-line bg-card print:overflow-visible print:rounded-none">
            <table className="w-full border-collapse text-right tabular-nums">
              <thead>
                <tr className="bg-m-cattle text-white print:bg-transparent print:text-ink">
                  <th className="sticky left-0 bg-m-cattle px-3 py-2 text-left font-semibold print:static print:bg-transparent">
                    {t("cattle.day")}
                  </th>
                  <th className="px-3 py-2 font-bold">{t("cattle.sum")}</th>
                  {types.map((ty) => (
                    <th key={ty.id} className="px-3 py-2 font-semibold">
                      {label(ty)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {days.map((d) => (
                  <tr key={d.date} className="border-t border-line">
                    <th className="sticky left-0 bg-card px-3 py-1.5 text-left font-semibold print:static">
                      {Number(d.date.slice(8))}
                    </th>
                    <td className="px-3 py-1.5 font-bold">{rowTotal(d.counts)}</td>
                    {types.map((ty) => (
                      <td key={ty.id} className="px-3 py-1.5">
                        {d.counts[ty.id] ?? 0}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-ink font-bold">
                  <th className="sticky left-0 bg-card px-3 py-2 text-left print:static">{t("cattle.animalDays")}</th>
                  <td className="px-3 py-2">{number.format(allDays)}</td>
                  {types.map((ty) => (
                    <td key={ty.id} className="px-3 py-2">
                      {number.format(columnDays(ty.id))}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="mt-4 rounded-2xl border-2 border-m-cattle bg-card p-4">
            <p className="font-semibold">{t("cattle.aidTitle")}</p>
            <p className="text-3xl font-bold tabular-nums">₹{number.format(aid.amountPaise / 100)}</p>
            <p className="text-ink-soft">
              {t("cattle.aidLine", {
                days: number.format(aid.animalDays),
                rate: number.format((settings.data?.aidRatePaise ?? 0) / 100),
              })}
            </p>
            <p className="mt-1 text-sm text-ink-soft print:hidden">{t("cattle.aidNote")}</p>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 print:hidden">
            <Button variant="plain" icon={<Download className="size-5 shrink-0" aria-hidden />} onClick={download}>
              {t("cattle.download")}
            </Button>
            <Button variant="plain" icon={<Printer className="size-5 shrink-0" aria-hidden />} onClick={() => window.print()}>
              {t("cattle.print")}
            </Button>
          </div>
        </>
      )}
    </Shell>
  );
}
