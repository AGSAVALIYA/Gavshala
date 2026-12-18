import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  ChevronRight,
  Download,
  HandHeart,
  History,
  ListChecks,
  Minus,
  Plus,
  Printer,
  TableProperties,
} from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { countMessage } from "../../shared/cattle";
import { monthRange, todayIST } from "../../shared/dates";
import { formatRupees } from "../../shared/money";
import type { CattleDaily, CattleEntry, CattleSummary, ListItem, Place } from "../../shared/types";
import { PhotoPicker, PhotoRow } from "../components/Photos";
import { WhatsAppButton } from "../components/Share";
import { type Column, TableList, useServerTable } from "../components/DataView";
import { Shell } from "../components/Shell";
import {
  Button,
  Choices,
  DayChoice,
  Empty,
  Field,
  inputClass,
  Loading,
  MonthNav,
  Notice,
  sectionTitle,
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
} from "../lib/data";

const BACK = "/cattle";
const linkButton =
  "pressable flex min-h-14 items-center justify-center gap-2 rounded-2xl px-4 text-center text-lg font-semibold leading-tight";
const plainLink = `${linkButton} border-x border-t border-line bg-card`;

type Rows = CattleSummary["rows"];

/** The count of one type at one place today, from the summary rows. */
function countOf(rows: Rows | undefined, placeId: string, typeId: string) {
  return rows?.find((r) => r.placeId === placeId && r.typeId === typeId)?.count ?? 0;
}

const activePlaces = (places: Place[] | undefined) => (places ?? []).filter((p) => p.isActive);

/**
 * Places to show with today's count: those in use, and any place switched off that still has animals,
 * so the places always add up to the total.
 */
const placesWithCount = (places: Place[] | undefined, rows: Rows) =>
  (places ?? []).filter((p) => p.isActive || rows.some((r) => r.placeId === p.id && r.count !== 0));

/** A place's name, marked when it is no longer in use. */
function usePlaceName() {
  const { t } = useTranslation();
  const label = useLabel();
  return (place: Place | undefined) => (place && !place.isActive ? t("cattle.inactivePlace", { name: label(place) }) : label(place));
}

// ---- Home of the module: today's count and the three things people do

export function CattleHome() {
  const { t } = useTranslation();
  const summary = useCattleSummary();
  const places = usePlaces();
  const lists = useLists();
  const recent = useCattleEntries(5);
  const label = useLabel();
  const placeName = usePlaceName();
  const dayText = useDayText();
  const canRecord = useCan("cattle.record");

  const rows = summary.data?.rows ?? [];
  const total = rows.reduce((sum, r) => sum + r.count, 0);
  const types = (lists.data ?? []).filter((i) => i.list === "cattle_type");
  const shown = placesWithCount(places.data, rows);

  const loading = summary.isLoading || places.isLoading || lists.isLoading;
  // Today's count as a short message: one line per place, then the total. The day is the day the count is for.
  const shareText = countMessage({
    title: `${t("app.org")}: ${t("cattle.shareTitle", { day: dayText(summary.data?.date ?? todayIST(), true) })}`,
    places: shown.map((p) => ({ id: p.id, name: label(p) })),
    types: types.map((ty) => ({ id: ty.id, name: label(ty) })),
    rows,
    totalLabel: t("cattle.total"),
  });
  const side = !loading && (
    <>
      <div className="rounded-3xl bg-m-cattle px-5 py-4 text-white">
        <p className="text-lg opacity-90">{t("cattle.total")}</p>
        <p className="text-6xl font-bold leading-none tabular-nums" data-testid="cattle-total">
          {total}
        </p>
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
          <Link to="/cattle/in" className={`${linkButton} min-h-20 flex-col gap-0.5 border-ok-deep bg-ok py-2 text-xl font-bold text-white`}>
            <Plus className="size-8 shrink-0" aria-hidden />
            {t("cattle.in")}
          </Link>
          <Link to="/cattle/out" className={`${linkButton} min-h-20 flex-col gap-0.5 border-bad-deep bg-bad py-2 text-xl font-bold text-white`}>
            <Minus className="size-8 shrink-0" aria-hidden />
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
        <Link to="/cattle/report" className={`${plainLink} flex-col gap-0.5 py-2`}>
          <TableProperties className="size-6 shrink-0" aria-hidden />
          {t("cattle.report")}
        </Link>
        <Link to="/cattle/entries" className={`${plainLink} flex-col gap-0.5 py-2`}>
          <ListChecks className="size-6 shrink-0" aria-hidden />
          {t("cattle.entries")}
        </Link>
        <Link to="/cattle/aid" className={`${plainLink} col-span-2`}>
          <HandHeart className="size-6 shrink-0" aria-hidden />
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
            {shown.map((place) => {
              const here = rows.filter((r) => r.placeId === place.id && r.count !== 0);
              if (!here.length) return null;
              return (
                <section key={place.id} className="overflow-hidden rounded-2xl border border-line bg-card" data-testid={`place-${place.id}`}>
                  <h2 className="flex items-baseline justify-between gap-3 bg-m-cattle/10 px-4 py-2.5 text-xl font-bold">
                    <span>{placeName(place)}</span>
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

/** "Virdi → Nandishala" for a move, else the place. */
function useWhere() {
  const places = usePlaces();
  const placeName = usePlaceName();
  const name = (id: string | null) => placeName(places.data?.find((p) => p.id === id));
  return (e: CattleEntry) =>
    e.transferId && e.otherPlaceId
      ? e.sign === -1
        ? `${name(e.placeId)} → ${name(e.otherPlaceId)}`
        : `${name(e.otherPlaceId)} → ${name(e.placeId)}`
      : name(e.placeId);
}

function EntryRows({ entries }: { entries: CattleEntry[] }) {
  return (
    <ul className="space-y-2">
      {entries.map((e) => (
        <EntryRow key={e.id} e={e} />
      ))}
    </ul>
  );
}

function EntryRow({ e }: { e: CattleEntry }) {
  const { t } = useTranslation();
  const lists = useLists();
  const label = useLabel();
  const dayText = useDayText();
  const where = useWhere();
  const item = (id: string) => label(lists.data?.find((i) => i.id === id));
  return (
        <li>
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
                {where(e)}, {dayText(e.date)}
              </span>
            </span>
            <ChevronRight className="size-5 shrink-0 text-ink-soft" aria-hidden />
          </Link>
        </li>
  );
}

export function CattleEntries() {
  const { t } = useTranslation();
  const places = usePlaces();
  const placeName = usePlaceName();
  const [params, setParams] = useSearchParams();
  const placeId = params.get("place") ?? "";
  const sign = params.get("sign") ?? "";
  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const lists = useLists();
  const label = useLabel();
  const dayText = useDayText();
  const where = useWhere();
  const item = (id: string) => label(lists.data?.find((i) => i.id === id));
  const columns: Column<CattleEntry>[] = [
    { key: "date", label: t("table.col.date"), sort: "date", cell: (e) => dayText(e.date), className: "w-28" },
    {
      key: "count",
      label: t("table.col.count"),
      sort: "count",
      end: true,
      cell: (e) => (
        <span className={`font-bold ${e.cancelledAt ? "text-ink-soft line-through" : e.sign === 1 ? "text-ok" : "text-bad"}`}>
          {e.sign === 1 ? "+" : "−"}
          {e.count}
        </span>
      ),
    },
    {
      key: "what",
      label: t("table.col.what"),
      cell: (e) => (
        <>
          {item(e.typeId)}, {item(e.reasonId)}
          {e.cancelledAt && <span className="block text-sm text-bad">{t("cattle.cancelled")}</span>}
        </>
      ),
    },
    { key: "where", label: t("table.col.place"), cell: (e) => where(e) },
  ];
  // A page at a time, each starting where the last one ended, so even a long register can be read to the end.
  const filter = `${placeId ? `placeId=${placeId}` : ""}${sign ? `&sign=${sign}` : ""}`;
  const entries = useServerTable<CattleEntry, CattleEntry[]>(["cattle", "entries", "pages", placeId, sign], `/cattle/entries?${filter}`, {
    columns,
    sort: { key: "date", dir: "desc" },
    side: false,
    itemsOf: (page) => page,
    // These pages go by offset: the next one starts after every row already fetched.
    nextOf: (last, size, all) => (last.length < size ? null : String(all.reduce((n, p) => n + p.length, 0))),
    cursorOf: (offset) => `offset=${offset}`,
  });
  const list = entries.items;
  // Places that ever had animals, even one no longer in use, so its old entries can still be found.
  const placeList = places.data ?? [];
  const placeOptions = [{ value: "", label: t("cattle.allPlaces") }, ...placeList.map((p) => ({ value: p.id, label: placeName(p) }))];
  const filtered = !!(placeId || sign);
  return (
    <Shell title={t("cattle.entries")} back={BACK}>
      {/* The entries are only numbers, kinds and reasons, so they are narrowed by place and by came or left, not searched. */}
      <div className="mb-4 space-y-3">
        {placeOptions.length <= 4 ? (
          placeList.length > 1 && <Choices value={placeId} onChange={(v) => set("place", v)} options={placeOptions} />
        ) : (
          <select className={inputClass} aria-label={t("cattle.place")} value={placeId} onChange={(e) => set("place", e.target.value)}>
            {placeOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        )}
        <Choices
          value={sign}
          onChange={(v) => set("sign", v)}
          options={[
            { value: "", label: t("cattle.allEntries") },
            { value: "1", label: t("cattle.cameOnly") },
            { value: "-1", label: t("cattle.leftOnly") },
          ]}
        />
      </div>
      {entries.isLoading ? (
        <Loading />
      ) : !list.length ? (
        <Empty>{t(filtered ? "common.noMatch" : "cattle.noEntries")}</Empty>
      ) : (
        <>
          <TableList
            view={entries}
            label={t("cattle.entries")}
            rowKey={(e) => e.id}
            href={(e) => `/cattle/entries/${e.id}`}
            dim={(e) => !!e.cancelledAt}
            card={(e) => <EntryRow key={e.id} e={e} />}
          />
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
    // Claims compare their numbers with the register, so they are read again too.
    await qc.invalidateQueries({ queryKey: ["aid"] });
    toast(t("common.saved"));
    navigate(BACK, { replace: true });
  };
}

function named(items: (ListItem | Place)[], label: (i: ListItem | Place) => string) {
  return items.map((i) => ({ value: i.id, label: label(i) }));
}

/**
 * Kinds of animals to choose from: the ones in use, and for animals leaving also a kind
 * hidden from the list that still has animals at the place.
 */
function useTypesFor(placeId: string | null, leaving: boolean, rows: Rows) {
  const lists = useLists();
  return (lists.data ?? []).filter(
    (i) => i.list === "cattle_type" && (i.isActive || (leaving && !!placeId && countOf(rows, placeId, i.id) > 0)),
  );
}

/** How many can leave a place on a day without any later day going below zero. */
function useAvailable(placeId: string | null, typeId: string | null, date: string, enabled: boolean) {
  return useQuery({
    queryKey: ["cattle", "available", placeId, typeId, date],
    queryFn: () => api.get<{ have: number }>(`/cattle/available?placeId=${placeId}&typeId=${typeId}&date=${date}`),
    enabled: enabled && !!placeId && !!typeId,
  });
}

export function CattleAdd({ direction }: { direction: "in" | "out" }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const saved = useSaved();
  const placeName = usePlaceName();
  const label = useLabel();
  const places = usePlaces();
  const summary = useCattleSummary();
  // Moves between places have their own screen.
  const reasons = useItems(direction === "in" ? "cattle_in" : "cattle_out").filter((r) => r.key !== "transfer");
  const myPlace = useMyPlace();
  const rows = summary.data?.rows ?? [];
  const leaving = direction === "out";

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

  // Animals can still leave a place that was switched off.
  const placeList = leaving ? placesWithCount(places.data, rows) : activePlaces(places.data);
  const place = placeId ?? myPlace ?? null;
  const types = useTypesFor(place, leaving, rows);
  const type = typeId && types.some((ty) => ty.id === typeId) ? typeId : (types[0]?.id ?? null);
  const available = useAvailable(place, type, date, leaving);
  const most = available.data?.have;
  const tooMany = leaving && most !== undefined && count > most;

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
          <Choices value={place} onChange={setPlaceId} options={placeList.map((p) => ({ value: p.id as string | null, label: placeName(p) }))} />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.type")}</p>
          <Choices value={type} onChange={setTypeId} options={named(types, label)} />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.date")}</p>
          <DayChoice value={date} onChange={setDate} />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.count")}</p>
          <Stepper value={count} onChange={setCount} label={t("cattle.count")} />
          {leaving ? (
            most !== undefined && (
              <p className={`mt-1.5 ${tooMany ? "font-semibold text-bad" : "text-ink-soft"}`} data-testid="can-leave">
                {most > 0 ? t("cattle.canLeave", { count: most }) : t("cattle.noneToLeave")}
              </p>
            )
          ) : (
            <p className="mt-1.5 text-ink-soft">{t("cattle.have", { count: place && type ? countOf(rows, place, type) : 0 })}</p>
          )}
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.reason")}</p>
          <Choices value={reasonId} onChange={setReasonId} options={named(reasons, label)} />
        </div>
        <Field label={t("cattle.note")}>
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </Field>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.photo")}</p>
          <PhotoPicker ids={photos} onChange={setPhotos} onBusy={setUploading} max={4} label={t("cattle.addPhoto")} pdf={false} />
        </div>
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy || uploading || tooMany}>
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
  const placeName = usePlaceName();
  const places = usePlaces();
  const summary = useCattleSummary();
  const myPlace = useMyPlace();
  const rows = summary.data?.rows ?? [];
  const open = activePlaces(places.data);
  // Animals can be moved away from a place that was switched off, never to one.
  const fromList = placesWithCount(places.data, rows);

  const [fromId, setFromId] = useState<string | null>(null);
  const [toId, setToId] = useState<string | null>(null);
  const [typeId, setTypeId] = useState<string | null>(null);
  const [count, setCount] = useState(1);
  const [date, setDate] = useState(todayIST());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const from = fromId ?? myPlace ?? null;
  const toList = open.filter((p) => p.id !== from);
  const to = toId && toId !== from ? toId : (toList[0]?.id ?? null);
  const types = useTypesFor(from, true, rows);
  const type = typeId && types.some((ty) => ty.id === typeId) ? typeId : (types[0]?.id ?? null);
  const available = useAvailable(from, type, date, true);
  const most = available.data?.have;
  const tooMany = most !== undefined && count > most;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!count) return setError(t("errors.count_required"));
    if (!to) return setError(t("cattle.noOtherPlace"));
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
          <Choices value={from} onChange={setFromId} options={fromList.map((p) => ({ value: p.id as string | null, label: placeName(p) }))} />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.to")}</p>
          {toList.length ? (
            <Choices value={to} onChange={setToId} options={named(toList, label)} />
          ) : (
            <Notice tone="info">{t("cattle.noOtherPlace")}</Notice>
          )}
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.type")}</p>
          <Choices value={type} onChange={setTypeId} options={named(types, label)} />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.date")}</p>
          <DayChoice value={date} onChange={setDate} />
        </div>
        <div>
          <p className="mb-1.5 font-semibold">{t("cattle.count")}</p>
          <Stepper value={count} onChange={setCount} label={t("cattle.count")} />
          {most !== undefined && (
            <p className={`mt-1.5 ${tooMany ? "font-semibold text-bad" : "text-ink-soft"}`} data-testid="can-leave">
              {most > 0 ? t("cattle.canLeave", { count: most }) : t("cattle.noneToLeave")}
            </p>
          )}
        </div>
        <Field label={t("cattle.note")}>
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </Field>
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy || tooMany || !to}>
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
  const placeName = usePlaceName();
  const dayText = useDayText();
  const lists = useLists();
  const places = usePlaces();
  const people = usePeople();
  const canRecord = useCan("cattle.record");
  const canSeeHistory = useCan("audit.view");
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
  const place = (placeId: string | null) => placeName(places.data?.find((p) => p.id === placeId));
  const person = (personId: string | null) => {
    const p = people.data?.find((x) => x.id === personId);
    return p ? fullName(p.name, p.honorific) : "—";
  };
  const when = new Intl.DateTimeFormat(i18n.language === "en" ? "en-IN" : "gu-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  });
  const isMove = !!e.transferId;
  const [fromPlace, toPlace] = e.sign === -1 ? [e.placeId, e.otherPlaceId] : [e.otherPlaceId, e.placeId];
  const facts: [string, string][] = [
    ...(isMove
      ? ([
          [t("cattle.from"), place(fromPlace)],
          [t("cattle.to"), place(toPlace)],
        ] as [string, string][])
      : ([
          [t("cattle.place"), place(e.placeId)],
          [t("cattle.reason"), item(e.reasonId)],
        ] as [string, string][])),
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
  // A move's history is kept on its "left" half.
  const historyId = isMove && e.sign === 1 ? (e.otherEntryId ?? e.id) : e.id;

  const cancel = async () => {
    if (!reason.trim()) return setError(t("errors.reason_required"));
    setBusy(true);
    setError(null);
    try {
      await api.post(`/cattle/entries/${e.id}/cancel`, { reason });
      await qc.invalidateQueries({ queryKey: ["cattle"] });
      await qc.invalidateQueries({ queryKey: ["aid"] });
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
        {isMove && <p className="text-lg">{t("cattle.move")}</p>}
        {e.cancelledAt && (
          <p className="mx-auto mt-2 w-fit rounded-full bg-bad px-4 py-1 font-semibold text-white">
            {t("cattle.cancelled")}
          </p>
        )}
      </div>

      <dl className="mt-5 overflow-hidden rounded-2xl border border-line bg-card">
        {facts.map(([k, v], i) => (
          <div key={k} className={`flex items-baseline justify-between gap-4 px-4 py-3 ${i ? "border-t border-line" : ""}`}>
            <dt className="min-w-0 flex-1 text-ink-soft">{k}</dt>
            <dd className="max-w-[65%] text-right font-semibold [overflow-wrap:anywhere]">{v}</dd>
          </div>
        ))}
      </dl>

      {e.attachmentIds.length > 0 && (
        <>
          <SectionTitle>{t("cattle.photo")}</SectionTitle>
          <PhotoRow ids={e.attachmentIds} name={t("cattle.photo")} />
        </>
      )}

      {e.canCancel && !asking && (
        <div className="mt-5">
          <Button variant="danger" onClick={() => setAsking(true)}>
            {t("cattle.cancelEntry")}
          </Button>
        </div>
      )}
      {!e.canCancel && !e.cancelledAt && canRecord && (
        <div className="mt-5">
          <Notice tone="info">{t("cattle.cancelWho")}</Notice>
        </div>
      )}
      {asking && (
        <div className="mt-5 space-y-3 rounded-2xl border-2 border-bad bg-card p-4">
          <p>{t("cattle.cancelHelp")}</p>
          {isMove && <p className="font-semibold">{t("cattle.cancelBoth")}</p>}
          <Field label={t("cattle.cancelWhy")}>
            <TextInput autoFocus value={reason} onChange={(ev) => setReason(ev.target.value)} maxLength={200} />
          </Field>
          {error && <Notice>{error}</Notice>}
          <Button variant="bad" disabled={busy} onClick={cancel}>
            {t("cattle.cancelConfirm")}
          </Button>
          <Button variant="plain" onClick={() => setAsking(false)}>
            {t("common.keep")}
          </Button>
        </div>
      )}

      {canSeeHistory && (
        <Link to={`/history?entity=cattle_entry&entityId=${historyId}`} className={`${plainLink} mt-5`}>
          <History className="size-5" aria-hidden />
          {t("common.history")}
        </Link>
      )}
    </Shell>
  );
}

// ---- The day-wise register, the paper that goes with the aid claim

type Day = CattleDaily["days"][number];
const total = (counts: Record<string, number>, typeId: string | null) =>
  typeId ? (counts[typeId] ?? 0) : Object.values(counts).reduce((s, n) => s + n, 0);

export function CattleReport() {
  const { t, i18n } = useTranslation();
  const label = useLabel();
  const placeName = usePlaceName();
  const places = usePlaces();
  const lists = useLists();
  const today = todayIST();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [placeId, setPlaceId] = useState<string | null>(null);
  const [kind, setKind] = useState<string | null>(null);

  const range = monthRange(month);
  // The register stops at today: later days have not happened yet.
  const to = range.to > today ? today : range.to;
  const daily = useQuery({
    queryKey: ["cattle", "daily", month, placeId, to],
    queryFn: () =>
      api.get<CattleDaily>(`/cattle/daily?from=${range.from}&to=${to}${placeId ? `&placeId=${placeId}` : ""}`),
  });

  const days = daily.data?.days ?? [];
  const aid = daily.data?.aid;
  const touched = (d: Day, id: string) => !!(d.counts[id] || d.opening[id] || d.in[id] || d.out[id]);
  // Every kind in use, plus any old kind that still had animals in this month.
  const types = (lists.data ?? []).filter((i) => i.list === "cattle_type" && (i.isActive || days.some((d) => touched(d, i.id))));
  const shownKind = kind && types.some((ty) => ty.id === kind) ? kind : null;
  const empty = days.every((d) => !Object.keys(d.counts).some((id) => touched(d, id)));
  const sumOf = (pick: (d: Day) => Record<string, number>, typeId: string | null) => days.reduce((s, d) => s + total(pick(d), typeId), 0);
  const first = days[0];
  const last = days[days.length - 1];

  const locale = i18n.language === "en" ? "en-IN" : "gu-IN";
  const monthName = new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${month}-01T00:00:00Z`),
  );
  const number = new Intl.NumberFormat("en-IN");
  const allPlaces = places.data ?? [];
  const thePlace = allPlaces.find((p) => p.id === placeId);
  const where = placeId ? placeName(thePlace) : t("cattle.allPlaces");
  const aidedNames = (aid?.aidedTypeIds ?? []).flatMap((id) => {
    const ty = lists.data?.find((i) => i.id === id);
    return ty && (ty.isActive || days.some((d) => touched(d, id))) ? [label(ty)] : [];
  });

  const download = () => {
    const cell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const four = (name: string) => [
      `${name}: ${t("cattle.opening")}`,
      `${name}: ${t("cattle.came")}`,
      `${name}: ${t("cattle.left")}`,
      `${name}: ${t("cattle.closing")}`,
    ];
    const cols: (string | null)[] = [null, ...types.map((ty) => ty.id)];
    const lines: (string | number)[][] = [
      [`${t("app.org")}, ${t("cattle.title")}: ${monthName}, ${where}`],
      [t("cattle.day"), ...cols.flatMap((id) => four(id ? label(types.find((ty) => ty.id === id)) : t("cattle.sum")))],
      ...days.map((d) => [d.date, ...cols.flatMap((id) => [total(d.opening, id), total(d.in, id), total(d.out, id), total(d.counts, id)])]),
      [
        t("cattle.monthTotal"),
        ...cols.flatMap((id) => [first ? total(first.opening, id) : 0, sumOf((d) => d.in, id), sumOf((d) => d.out, id), last ? total(last.counts, id) : 0]),
      ],
      [t("cattle.animalDays"), ...cols.flatMap((id) => ["", "", "", sumOf((d) => d.counts, id)])],
      ...(aid
        ? [
            [
              t("cattle.aidTitle"),
              t("cattle.aidLine", { days: aid.animalDays, rate: aid.ratePaise / 100 }),
              formatRupees(aid.expectedPaise),
            ],
          ]
        : []),
    ];
    // The mark at the start tells Excel the file is Unicode, so Gujarati shows correctly.
    const csv = "\uFEFF" + lines.map((l) => l.map(cell).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `cattle-register-${month}${thePlace ? `-${thePlace.nameEn.replace(/[^\w]+/g, "-")}` : ""}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    // Some browsers read the file only after the click has been handled.
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  };

  const cellNum = "px-2 py-1.5 sm:px-3";
  return (
    <Shell wide title={t("cattle.report")} back={BACK}>
      <div className="space-y-3 print:hidden">
        <MonthNav month={month} onChange={setMonth} />
        <Choices
          value={placeId}
          onChange={setPlaceId}
          options={[{ value: null, label: t("cattle.allPlaces") }, ...allPlaces.map((p) => ({ value: p.id as string | null, label: placeName(p) }))]}
        />
        <Choices
          value={shownKind}
          onChange={setKind}
          options={[{ value: null, label: t("cattle.allTypes") }, ...types.map((ty) => ({ value: ty.id as string | null, label: label(ty) }))]}
        />
      </div>

      <p className="hidden text-xl font-bold print:block">
        {t("app.org")}, {t("cattle.title")}: {monthName}, {where}
      </p>

      {daily.isLoading || !daily.data ? (
        <Loading />
      ) : empty ? (
        <div className="mt-4">
          <Notice tone="info">{t("cattle.noAnimalsMonth")}</Notice>
        </div>
      ) : (
        <>
          {to < range.to && <p className="mt-3 text-ink-soft">{t("cattle.tillToday")}</p>}
          <h2 className={sectionTitle}>{shownKind ? label(types.find((ty) => ty.id === shownKind)) : t("cattle.allTypes")}</h2>
          <div className="mt-2 overflow-x-auto rounded-2xl border border-line bg-card print:overflow-visible print:rounded-none">
            <table className="w-full border-collapse text-right tabular-nums" data-testid="register">
              <thead>
                <tr className="bg-m-cattle text-white print:bg-transparent print:text-ink">
                  <th className="px-2 py-2 sm:px-3 text-left font-semibold">{t("cattle.day")}</th>
                  <th className="px-2 py-2 sm:px-3 font-semibold">{t("cattle.opening")}</th>
                  <th className="px-2 py-2 sm:px-3 font-semibold">{t("cattle.came")}</th>
                  <th className="px-2 py-2 sm:px-3 font-semibold">{t("cattle.left")}</th>
                  <th className="px-2 py-2 sm:px-3 font-bold">{t("cattle.closing")}</th>
                </tr>
              </thead>
              <tbody>
                {days.map((d) => {
                  const came = total(d.in, shownKind);
                  const left = total(d.out, shownKind);
                  return (
                    <tr key={d.date} className={`border-t border-line ${came || left ? "bg-m-cattle/5" : ""}`} data-day={d.date}>
                      <th className="px-2 py-1.5 sm:px-3 text-left font-semibold">{Number(d.date.slice(8))}</th>
                      <td className={cellNum}>{total(d.opening, shownKind)}</td>
                      <td className={`${cellNum} ${came ? "font-semibold text-ok" : "text-ink-soft"}`}>{came ? `+${came}` : "–"}</td>
                      <td className={`${cellNum} ${left ? "font-semibold text-bad" : "text-ink-soft"}`}>{left ? `−${left}` : "–"}</td>
                      <td className={`${cellNum} font-bold`}>{total(d.counts, shownKind)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-ink font-bold" data-testid="register-total">
                  <th className="px-2 py-2 sm:px-3 text-left">{t("cattle.monthTotal")}</th>
                  <td className="px-2 py-2 sm:px-3">{first ? total(first.opening, shownKind) : 0}</td>
                  <td className="px-2 py-2 sm:px-3 text-ok">+{sumOf((d) => d.in, shownKind)}</td>
                  <td className="px-2 py-2 sm:px-3 text-bad">−{sumOf((d) => d.out, shownKind)}</td>
                  <td className="px-2 py-2 sm:px-3">{last ? total(last.counts, shownKind) : 0}</td>
                </tr>
                <tr className="font-bold" data-testid="register-animal-days">
                  <th className="px-2 py-2 sm:px-3 text-left" colSpan={4}>
                    {t("cattle.animalDays")}
                  </th>
                  <td className="px-2 py-2 sm:px-3">{number.format(sumOf((d) => d.counts, shownKind))}</td>
                </tr>
              </tfoot>
            </table>
          </div>

          {aid && (
            <div className="mt-4 rounded-2xl border-2 border-m-cattle bg-card p-4" data-testid="register-aid">
              <p className="font-semibold">{t("cattle.aidTitle")}</p>
              <p className="text-3xl font-bold tabular-nums">{formatRupees(aid.expectedPaise)}</p>
              <p className="text-ink-soft">
                {t("cattle.aidLine", { days: number.format(aid.animalDays), rate: number.format(aid.ratePaise / 100) })}
              </p>
              {aidedNames.length > 0 && <p className="text-sm text-ink-soft">{t("cattle.aidKinds", { kinds: aidedNames.join(", ") })}</p>}
              {aid.maxAnimals > 0 && <p className="text-sm text-ink-soft">{t("cattle.aidCap", { count: aid.maxAnimals })}</p>}
              <p className="mt-1 text-sm text-ink-soft print:hidden">{t("cattle.aidNote")}</p>
            </div>
          )}

          <h2 className={sectionTitle}>{t("cattle.byType")}</h2>
          <div className="mt-2 overflow-x-auto rounded-2xl border border-line bg-card print:overflow-visible print:rounded-none">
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
                    <th className="sticky left-0 bg-card px-3 py-1.5 text-left font-semibold print:static">{Number(d.date.slice(8))}</th>
                    <td className="px-3 py-1.5 font-bold">{total(d.counts, null)}</td>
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
                  <td className="px-3 py-2">{number.format(sumOf((d) => d.counts, null))}</td>
                  {types.map((ty) => (
                    <td key={ty.id} className="px-3 py-2">
                      {number.format(sumOf((d) => d.counts, ty.id))}
                    </td>
                  ))}
                </tr>
              </tfoot>
            </table>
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
