import { useQueryClient } from "@tanstack/react-query";
import { History, MapPin, Navigation, Pencil, Plus, Spline, X } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { areaNumber, fromSqm, numberTyping, overUsed, parseArea, toSqm, usedSqm } from "../../shared/land";
import { AREA_UNITS, OWNERSHIPS } from "../../shared/schemas";
import type { AreaUnit, LandParcel, Place } from "../../shared/types";
import { type ColourBy, DrawnArea, Legend, OWNERSHIP_COLOUR, ParcelPeek, SafeMap, useLandColours } from "../components/LandMaps";
import { PhotoPicker, PhotoRow } from "../components/Photos";
import { type Column, SortChoice, TableList, useSortParam, useTable, useWide } from "../components/DataView";
import { Shell } from "../components/Shell";
import {
  bigLink,
  Button,
  Check,
  Choices,
  Empty,
  Field,
  inputClass,
  Loading,
  Notice,
  plainLink,
  RowLink,
  sectionTitle,
  SectionTitle,
  TextInput,
  useToast,
} from "../components/ui";
import { api } from "../lib/api";
import { useCan, useCattleSummary, useErrorText, useItems, useLabel, useLand, useLists, usePeople, usePlaces } from "../lib/data";

const BACK = "/land";
const bigLinkClass = bigLink("bg-m-land border-m-land-deep");

type Ownership = (typeof OWNERSHIPS)[number];

const sqmOf = usedSqm;

/** Words for an area: "12.5 વીઘા". */
function useAreaText() {
  const { t } = useTranslation();
  return {
    entered: (areaValue: number, unit: AreaUnit) => `${areaNumber(areaValue)} ${t(`land.units.${unit}`)}`,
    /** Any total, shown in vigha, the unit people here think in. */
    vigha: (sqm: number) => `${fromSqm(sqm, "vigha")} ${t("land.units.vigha")}`,
    acre: (sqm: number) => `${fromSqm(sqm, "acre")} ${t("land.units.acre")}`,
  };
}

// ---- Both places: the map, the land of each, and what it is used for

export function LandHome() {
  const { t } = useTranslation();
  const label = useLabel();
  const area = useAreaText();
  const places = usePlaces();
  const land = useLand();
  const lists = useLists();
  const cattle = useCattleSummary();
  const people = usePeople();
  const canManage = useCan("land.manage");
  const canPlace = useCan("places.manage");
  const [picked, setPicked] = useState<string | null>(null);
  // A piece of land tapped on the map, and what the colours on the map stand for.
  const [peek, setPeek] = useState<string | null>(null);
  const [colourBy, setColourBy] = useState<ColourBy>("ownership");
  // One order for the land of every place.
  const parcelColumns = useParcelColumns();
  const [landSort, setLandSort] = useSortParam(parcelColumns, LAND_SORT);
  const wide = useWide();

  const all = land.data ?? [];
  const active = all.filter((p) => p.isActive);
  const open = (places.data ?? []).filter((p) => p.isActive);
  // A place no longer in use still shows land the Gavshala has there, so the places add up to the total.
  const shownPlaces = (places.data ?? []).filter((p) => p.isActive || active.some((x) => x.placeId === p.id));
  const points = open.flatMap((p) => (p.lat !== null && p.lng !== null ? [{ id: p.id, name: label(p), lat: p.lat, lng: p.lng }] : []));
  const offMap = open.filter((p) => p.lat === null || p.lng === null);
  const chosen = open.find((p) => p.id === (picked ?? points[0]?.id));
  // Land still with the Gavshala at a place in use, with its boundary drawn.
  const drawn = active.filter((p) => p.boundary && open.some((x) => x.id === p.placeId));
  const colours = useLandColours(drawn, colourBy, lists.data);
  const shapes = drawn.map((p) => ({ id: p.id, name: p.name, corners: p.boundary!, colour: colours.colourOf(p) }));
  // Once a place is chosen, the map shows that place and its land; before that, everything.
  const fitTo: [number, number][] = [
    ...points.filter((p) => !picked || p.id === picked).map((p): [number, number] => [p.lat, p.lng]),
    ...drawn.filter((p) => !picked || p.placeId === picked).flatMap((p) => p.boundary!),
  ];
  const peeked = drawn.find((p) => p.id === peek);
  const notDrawn = active.filter((p) => !p.boundary && open.some((x) => x.id === p.placeId));
  const choosePlace = (id: string | null) => {
    setPicked(id);
    setPeek(null);
  };

  // Area by use, over every parcel, biggest first.
  const used = new Map<string, number>();
  for (const p of active) for (const u of p.uses) used.set(u.useId, (used.get(u.useId) ?? 0) + toSqm(u.areaValue, u.areaUnit));
  const byUse = [...used].sort((a, b) => b[1] - a[1]);
  const total = sqmOf(active);
  const top = Math.max(1, ...byUse.map(([, sqm]) => sqm));
  const useName = (id: string) => label(lists.data?.find((i) => i.id === id)) || "?";

  const useList = byUse.length > 0 && (
    <section className="mt-5">
      <h2 className={sectionTitle}>{t("land.byUse")}</h2>
      <ul className="overflow-hidden rounded-2xl border border-line bg-card">
        {byUse.map(([useId, sqm], i) => (
          <li key={useId} className={`px-4 py-2.5 ${i ? "border-t border-line" : ""}`}>
            <div className="flex items-baseline justify-between gap-3 text-lg">
              <span>{useName(useId)}</span>
              <span className="shrink-0 font-bold tabular-nums">{area.vigha(sqm)}</span>
            </div>
            <div className="mt-1 h-2 rounded-full bg-m-land/15">
              <div className="h-2 rounded-full bg-m-land" style={{ width: `${(sqm / top) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );

  const side = !land.isLoading && (
    <>
      <div className="rounded-3xl bg-m-land px-5 py-4 text-white">
        <p className="text-lg opacity-90">{t("land.total")}</p>
        <p className="text-5xl font-bold leading-tight tabular-nums">{area.vigha(total)}</p>
        <p className="opacity-90">
          {t("land.count", { count: active.length })}
          {total > 0 && `, ${t("land.about")} ${area.acre(total)}`}
        </p>
      </div>
      {canManage && (
        <Link to="/land/new" className={`${bigLinkClass} mt-3`}>
          <Plus className="size-7" aria-hidden />
          {t("land.add")}
        </Link>
      )}
      {/* On a phone the map comes first, so this list is shown lower down instead. */}
      <div className="hidden lg:block">{useList}</div>
    </>
  );
  return (
    <Shell title={t("land.title")} back="/" side={side}>
      {land.isLoading || places.isLoading ? (
        <Loading />
      ) : (
        <>
          <h2 className={sectionTitle}>{t("land.map")}</h2>
          {points.length === 0 ? (
            <div className="space-y-3">
              <Notice tone="info">{t(canPlace ? "land.noPositionAdmin" : "land.noPosition")}</Notice>
              {canPlace && (
                <Link to="/settings/places" className={plainLink}>
                  <MapPin className="size-5" aria-hidden />
                  {t("land.setPosition")}
                </Link>
              )}
            </div>
          ) : (
            <>
              <SafeMap
                points={points}
                selected={peeked ? null : chosen?.id}
                onSelect={choosePlace}
                shapes={shapes}
                selectedShape={peek}
                onShape={setPeek}
                fitTo={fitTo}
                className="h-72 lg:h-96"
              />
              {/* Right under the map, so the person sees what they tapped without scrolling. */}
              {peeked && <ParcelPeek p={peeked} lists={lists.data} onClose={() => setPeek(null)} />}
              {shapes.length > 0 && (
                <div className="mt-3">
                  <p className="mb-1.5 font-semibold">{t("land.shape.colourBy")}</p>
                  <Choices
                    value={colourBy}
                    onChange={setColourBy}
                    options={[
                      { value: "ownership" as ColourBy, label: t("land.shape.byOwnership") },
                      { value: "use" as ColourBy, label: t("land.shape.byUse") },
                    ]}
                  />
                  <Legend items={colours.legend} />
                </div>
              )}
              {shapes.length > 0 && notDrawn.length > 0 && (
                <p className="mt-2 text-ink-soft">{t("land.shape.notDrawn", { names: notDrawn.map((p) => p.name).join(", ") })}</p>
              )}
              {offMap.length > 0 && (
                <p className="mt-2 text-ink-soft">
                  {t("land.notOnMap", { names: offMap.map((p) => label(p)).join(", ") })}
                  {canPlace && (
                    <>
                      {" "}
                      <Link to="/settings/places" className="font-semibold text-brand underline">
                        {t("land.setPosition")}
                      </Link>
                    </>
                  )}
                </p>
              )}
              {points.length > 1 && (
                <div className="mt-3">
                  <Choices value={chosen?.id ?? null} onChange={choosePlace} options={points.map((p) => ({ value: p.id as string | null, label: p.name }))} />
                </div>
              )}
              {chosen && (
                <PlaceCard
                  place={chosen}
                  cattle={(cattle.data?.rows ?? []).filter((r) => r.placeId === chosen.id).reduce((s, r) => s + r.count, 0)}
                  members={(people.data ?? []).filter((p) => p.isActive && p.placeId === chosen.id).length}
                  land={area.vigha(sqmOf(active.filter((p) => p.placeId === chosen.id)))}
                />
              )}
            </>
          )}

          {!wide && all.length > 1 && (
            <div className="mt-6">
              <SortChoice columns={parcelColumns} sort={landSort} onChange={setLandSort} />
            </div>
          )}
          {shownPlaces.map((place, i) => {
            // Land the Gavshala still has comes first; land given back or sold stays below, greyed.
            const here = all.filter((p) => p.placeId === place.id);
            return (
              <section key={place.id}>
                <SectionTitle>
                  {place.isActive ? label(place) : t("land.inactivePlace", { name: label(place) })} (
                  {area.vigha(sqmOf(here.filter((p) => p.isActive)))})
                </SectionTitle>
                {here.length === 0 ? (
                  <Empty hint={canManage ? t("common.emptyAddHint", { button: t("land.add") }) : undefined}>{t("land.none")}</Empty>
                ) : (
                  <ParcelTable parcels={here} page={`p${i}`} />
                )}
              </section>
            );
          })}
          <div className="lg:hidden">{useList}</div>
        </>
      )}
    </Shell>
  );
}

function PlaceCard({ place, cattle, members, land }: { place: Place; cattle: number; members: number; land: string }) {
  const { t } = useTranslation();
  const label = useLabel();
  const stats: [string, string | number, string][] = [
    [t("land.cattleHere"), cattle, "/cattle"],
    [t("land.membersHere"), members, "/people"],
    [t("land.landHere"), land, ""],
  ];
  return (
    <div className="mt-3 rounded-2xl border-2 border-m-land bg-card p-4">
      <p className="text-xl font-bold">{label(place)}</p>
      <dl className="mt-2 grid grid-cols-3 gap-2 text-center">
        {stats.map(([name, value, to]) => {
          const inner = (
            <>
              <dd className="text-2xl font-bold tabular-nums leading-tight">{value}</dd>
              <dt className="text-sm text-ink-soft">{name}</dt>
            </>
          );
          return to ? (
            <Link key={name} to={to} className="rounded-xl bg-paper px-1 py-2">
              {inner}
            </Link>
          ) : (
            <div key={name} className="rounded-xl bg-paper px-1 py-2">
              {inner}
            </div>
          );
        })}
      </dl>
      <a
        href={`https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lng}`}
        target="_blank"
        rel="noreferrer"
        className={`${plainLink} mt-3`}
      >
        <Navigation className="size-5" aria-hidden />
        {t("land.directions")}
      </a>
    </div>
  );
}

function ParcelRow({ p }: { p: LandParcel }) {
  const { t } = useTranslation();
  const area = useAreaText();
  return (
    <RowLink
      to={`/land/${p.id}`}
      dim={!p.isActive}
      title={
        <span className="flex items-baseline justify-between gap-2">
          <span className="min-w-0">{p.name}</span>
          <span className="shrink-0 text-xl font-bold tabular-nums">{area.entered(p.areaValue, p.areaUnit)}</span>
        </span>
      }
      sub={[
        p.surveyNo && `${t("land.surveyNo")} ${p.surveyNo}`,
        p.village,
        p.isActive ? t(`land.ownership.${p.ownership}`) : t("land.inactiveTag"),
      ]
        .filter(Boolean)
        .join(", ")}
    />
  );
}

const LAND_SORT = { key: "name", dir: "asc" } as const;
const OWNERSHIP_ORDER: LandParcel["ownership"][] = ["owned", "donated", "leased"];

/** The columns of a place's land table, and the orders the land list offers. */
function useParcelColumns(): Column<LandParcel>[] {
  const { t } = useTranslation();
  const area = useAreaText();
  return [
    { key: "name", label: t("table.col.name"), sort: "text", value: (p) => p.name, cell: (p) => p.name },
    { key: "survey", label: t("land.surveyNo"), sort: "text", value: (p) => p.surveyNo, cell: (p) => p.surveyNo ?? "—" },
    { key: "village", label: t("table.col.village"), sort: "text", value: (p) => p.village, cell: (p) => p.village ?? "—" },
    {
      key: "ownership",
      label: t("table.col.ownership"),
      sort: "group",
      value: (p) => OWNERSHIP_ORDER.indexOf(p.ownership),
      cell: (p) => (p.isActive ? t(`land.ownership.${p.ownership}`) : t("land.inactiveTag")),
    },
    {
      key: "area",
      label: t("table.col.area"),
      sort: "amount",
      end: true,
      value: (p) => toSqm(p.areaValue, p.areaUnit),
      cell: (p) => <span className="font-bold">{area.entered(p.areaValue, p.areaUnit)}</span>,
    },
  ];
}

/** One place's land: cards on a phone, a table on a computer. Land still held comes before land given back or sold. */
function ParcelTable({ parcels, page }: { parcels: LandParcel[]; page: string }) {
  const { t } = useTranslation();
  const columns = useParcelColumns();
  const view = useTable(parcels, { columns, sort: LAND_SORT, pageName: page, rank: (p) => (p.isActive ? 0 : 1) });
  return (
    <TableList
      view={view}
      label={t("land.title")}
      noSort
      rowKey={(p) => p.id}
      href={(p) => `/land/${p.id}`}
      dim={(p) => !p.isActive}
      card={(p) => (
        <li key={p.id}>
          <ParcelRow p={p} />
        </li>
      )}
    />
  );
}

// ---- One piece of land

export function ParcelView() {
  const { id = "" } = useParams();
  const { t } = useTranslation();
  const label = useLabel();
  const area = useAreaText();
  const land = useLand();
  const places = usePlaces();
  const lists = useLists();
  const canManage = useCan("land.manage");
  const canSeeHistory = useCan("audit.view");

  const p = land.data?.find((x) => x.id === id);
  if (land.isLoading) return <Shell title={t("land.viewTitle")} back={BACK}><Loading /></Shell>;
  if (!p) return <Shell title={t("land.viewTitle")} back={BACK}><Empty>{t("errors.not_found")}</Empty></Shell>;

  const sqm = toSqm(p.areaValue, p.areaUnit);
  const left = sqm - sqmOf(p.uses);
  const place = places.data?.find((x) => x.id === p.placeId);
  const facts = (
    [
      [t("land.place"), label(places.data?.find((x) => x.id === p.placeId))],
      [t("land.surveyNo"), p.surveyNo],
      [t("land.village"), p.village],
      [t("land.owner"), t(`land.ownership.${p.ownership}`)],
      [t(p.ownership === "donated" ? "land.donor" : "land.lessor"), p.fromWhom],
      [t("land.about"), [p.areaUnit !== "vigha" && area.vigha(sqm), p.areaUnit !== "acre" && area.acre(sqm), `${Math.round(sqm).toLocaleString("en-IN")} ${t("land.units.sqm")}`].filter(Boolean).join(", ")],
      [t("history.fields.note"), p.note],
    ] as [string, string | null][]
  ).filter(([, v]) => v);

  return (
    <Shell title={t("land.viewTitle")} back={BACK}>
      <div className="text-center">
        <p className={`text-5xl font-bold tabular-nums ${p.isActive ? "" : "text-ink-soft line-through"}`}>{area.entered(p.areaValue, p.areaUnit)}</p>
        <p className="mt-1 text-2xl font-bold">{p.name}</p>
        {!p.isActive && <p className="mx-auto mt-2 w-fit rounded-full bg-line px-4 py-1 font-semibold">{t("land.inactiveTag")}</p>}
      </div>

      <dl className="mt-5 overflow-hidden rounded-2xl border border-line bg-card">
        {facts.map(([k, v], i) => (
          <div key={k} className={`flex items-baseline justify-between gap-4 px-4 py-3 ${i ? "border-t border-line" : ""}`}>
            <dt className="min-w-0 flex-1 text-ink-soft">{k}</dt>
            <dd className="max-w-[65%] text-right font-semibold [overflow-wrap:anywhere]">{v}</dd>
          </div>
        ))}
      </dl>

      <SectionTitle>{t("land.shape.title")}</SectionTitle>
      {p.boundary ? (
        <div className="space-y-3">
          <SafeMap
            points={place?.lat != null && place.lng != null ? [{ id: place.id, name: label(place), lat: place.lat, lng: place.lng }] : []}
            shapes={[{ id: p.id, name: p.name, corners: p.boundary, colour: OWNERSHIP_COLOUR[p.ownership] }]}
            fitTo={p.boundary}
          />
          <DrawnArea p={p} />
        </div>
      ) : (
        <p className="text-ink-soft">{t("land.shape.none")}</p>
      )}
      {canManage && (
        <Link to={`/land/${p.id}/boundary`} className={`${p.boundary ? plainLink : bigLink("bg-m-land border-m-land-deep")} mt-3`}>
          <Spline className="size-6" aria-hidden />
          {t(p.boundary ? "land.shape.change" : "land.shape.draw")}
        </Link>
      )}

      <SectionTitle>{t("land.uses")}</SectionTitle>
      {p.uses.length === 0 ? (
        <p className="text-ink-soft">{t("land.noUses")}</p>
      ) : (
        <ul className="overflow-hidden rounded-2xl border border-line bg-card">
          {p.uses.map((u, i) => (
            <li key={i} className={`px-4 py-2.5 ${i ? "border-t border-line" : ""}`}>
              <div className="flex items-baseline justify-between gap-3 text-lg">
                <span className="font-semibold">{label(lists.data?.find((x) => x.id === u.useId)) || "?"}</span>
                <span className="shrink-0 font-bold tabular-nums">{area.entered(u.areaValue, u.areaUnit)}</span>
              </div>
              {u.note && <p className="text-sm text-ink-soft">{u.note}</p>}
              <div className="mt-1 h-2 rounded-full bg-m-land/15">
                <div className="h-2 rounded-full bg-m-land" style={{ width: `${Math.min(100, (toSqm(u.areaValue, u.areaUnit) / sqm) * 100)}%` }} />
              </div>
            </li>
          ))}
          {left > sqm * 0.005 && (
            <li className="flex items-baseline justify-between gap-3 border-t border-line px-4 py-2.5 text-lg text-ink-soft">
              <span>{t("land.unused")}</span>
              <span className="shrink-0 tabular-nums">{area.vigha(left)}</span>
            </li>
          )}
        </ul>
      )}
      {left < -sqm * 0.005 && (
        <div className="mt-2">
          <Notice tone="info">{t("land.overUsed")}</Notice>
        </div>
      )}

      <SectionTitle>{t("land.papers")}</SectionTitle>
      {p.attachmentIds.length ? (
        <PhotoRow ids={p.attachmentIds} name={t("land.papers")} />
      ) : (
        <p className="text-ink-soft">{p.paperCount ? t("land.paperHidden", { count: p.paperCount }) : t("land.noPapers")}</p>
      )}

      <div className="mt-6 space-y-3">
        {canManage && (
          <Link to={`/land/${p.id}/edit`} className={plainLink}>
            <Pencil className="size-5" aria-hidden />
            {t("common.edit")}
          </Link>
        )}
        {canSeeHistory && (
          <Link to={`/history?entity=land&entityId=${p.id}`} className={plainLink}>
            <History className="size-5" aria-hidden />
            {t("common.history")}
          </Link>
        )}
      </div>
    </Shell>
  );
}

// ---- Adding or correcting a piece of land

export function ParcelForm() {
  const { id } = useParams();
  const { t } = useTranslation();
  const land = useLand();
  const existing = id ? land.data?.find((x) => x.id === id) : undefined;
  if (id && land.isLoading) return <Shell title={t("land.editTitle")} back={BACK}><Loading /></Shell>;
  if (id && !existing) return <Shell title={t("land.editTitle")} back={BACK}><Empty>{t("errors.not_found")}</Empty></Shell>;
  return <ParcelFormInner key={id ?? "new"} existing={existing} />;
}

interface UseRow {
  useId: string;
  area: string;
  unit: AreaUnit;
  note: string;
}

function ParcelFormInner({ existing }: { existing?: LandParcel }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const label = useLabel();
  const places = usePlaces();
  const [query] = useSearchParams();
  const kinds = useItems("land_use");
  const lists = useLists();

  const [placeId, setPlaceId] = useState<string | null>(existing?.placeId ?? query.get("place"));
  const [name, setName] = useState(existing?.name ?? "");
  const [surveyNo, setSurveyNo] = useState(existing?.surveyNo ?? "");
  const [village, setVillage] = useState(existing?.village ?? "");
  const [area, setArea] = useState(existing ? areaNumber(existing.areaValue) : "");
  const [unit, setUnit] = useState<AreaUnit>(existing?.areaUnit ?? "vigha");
  const [ownership, setOwnership] = useState<Ownership>(existing?.ownership ?? "owned");
  const [fromWhom, setFromWhom] = useState(existing?.fromWhom ?? "");
  const [note, setNote] = useState(existing?.note ?? "");
  const [uses, setUses] = useState<UseRow[]>(
    (existing?.uses ?? []).map((u) => ({ useId: u.useId, area: areaNumber(u.areaValue), unit: u.areaUnit, note: u.note ?? "" })),
  );
  const [papers, setPapers] = useState<string[]>(existing?.attachmentIds ?? []);
  const [isActive, setIsActive] = useState(existing?.isActive ?? true);
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = (places.data ?? []).filter((p) => p.isActive || p.id === placeId);
  const place = placeId ?? (open.length === 1 ? open[0]!.id : null);
  // A use that was hidden from the list later still shows on the land that has it.
  const kindOptions = (current: string) => (lists.data ?? []).filter((i) => i.list === "land_use" && (i.isActive || i.id === current));
  const setUse = (i: number, change: Partial<UseRow>) => setUses(uses.map((u, n) => (n === i ? { ...u, ...change } : u)));
  const unitOptions = AREA_UNITS.map((u) => ({ value: u, label: t(`land.units.${u}`) }));
  // While typing: how much of the land the uses written so far take.
  const sizeNow = parseArea(area);
  const usesNow = uses.flatMap((u) => {
    const v = parseArea(u.area);
    return v ? [{ areaValue: v, areaUnit: u.unit }] : [];
  });
  const tooMuch = !!sizeNow && overUsed({ areaValue: sizeNow, areaUnit: unit }, usesNow);
  const usedLine =
    sizeNow && usesNow.length
      ? t("land.usedOf", {
          used: `${fromSqm(sqmOf(usesNow), unit)} ${t(`land.units.${unit}`)}`,
          total: `${areaNumber(sizeNow)} ${t(`land.units.${unit}`)}`,
        })
      : null;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const areaValue = parseArea(area);
    if (!place) return setError(t("errors.place_required"));
    if (!areaValue) return setError(t("errors.area_required"));
    const rows = uses.map((u) => ({ useId: u.useId, areaValue: parseArea(u.area), areaUnit: u.unit, note: u.note.trim() || null }));
    if (rows.some((u) => !u.useId || !u.areaValue)) return setError(t("errors.use_area_required"));
    if (tooMuch) return setError(t("errors.land_overused"));
    setBusy(true);
    setError(null);
    const data = {
      placeId: place,
      name,
      surveyNo: surveyNo.trim() || null,
      village: village.trim() || null,
      areaValue,
      areaUnit: unit,
      ownership,
      fromWhom: ownership === "owned" ? null : fromWhom.trim() || null,
      note: note.trim() || null,
      uses: rows,
      attachmentIds: papers,
      ...(existing ? { isActive } : {}),
    };
    try {
      const parcelId = existing
        ? (await api.patch(`/land/${existing.id}`, data), existing.id)
        : (await api.post<{ id: string }>("/land", data)).id;
      await qc.invalidateQueries({ queryKey: ["land"] });
      toast(t("common.saved"));
      navigate(`/land/${parcelId}`, { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title={t(existing ? "land.editTitle" : "land.add")} back={existing ? `/land/${existing.id}` : BACK}>
      <form className="space-y-5" onSubmit={save}>
        <div>
          <p className="mb-1.5 font-semibold">{t("land.place")}</p>
          <Choices value={place} onChange={setPlaceId} options={open.map((p) => ({ value: p.id as string | null, label: label(p) }))} />
        </div>
        <Field label={t("land.name")} help={t("land.nameHelp")}>
          <TextInput value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
        </Field>
        <Field label={t("land.area")}>
          <TextInput inputMode="decimal" value={area} onChange={(e) => setArea(numberTyping(e.target.value))} />
        </Field>
        <Choices value={unit} onChange={setUnit} options={unitOptions} />
        <Field label={t("land.surveyNoLong")}>
          <TextInput value={surveyNo} onChange={(e) => setSurveyNo(e.target.value)} maxLength={40} />
        </Field>
        <Field label={t("land.village")} optional>
          <TextInput value={village} onChange={(e) => setVillage(e.target.value)} maxLength={60} />
        </Field>
        <div>
          <p className="mb-1.5 font-semibold">{t("land.owner")}</p>
          <Choices value={ownership} onChange={setOwnership} options={OWNERSHIPS.map((o) => ({ value: o, label: t(`land.ownership.${o}`) }))} />
        </div>
        {ownership !== "owned" && (
          <Field label={t(ownership === "donated" ? "land.donor" : "land.lessor")} optional>
            <TextInput value={fromWhom} onChange={(e) => setFromWhom(e.target.value)} maxLength={80} />
          </Field>
        )}

        <div>
          <p className="mb-1.5 font-semibold">{t("land.uses")}</p>
          <p className="mb-2 text-sm text-ink-soft">{t("land.usesHelp")}</p>
          <ul className="space-y-3">
            {uses.map((u, i) => (
              <li key={i} className="space-y-2 rounded-2xl border-2 border-line bg-card p-3">
                <div className="flex items-center gap-2">
                  <select
                    aria-label={t("land.useKind")}
                    className={inputClass}
                    value={u.useId}
                    onChange={(e) => setUse(i, { useId: e.target.value })}
                  >
                    {kindOptions(u.useId).map((k) => (
                      <option key={k.id} value={k.id}>
                        {label(k)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    aria-label={t("land.removeUse")}
                    onClick={() => setUses(uses.filter((_, n) => n !== i))}
                    className="flex size-12 shrink-0 items-center justify-center rounded-full border-2 border-line text-bad"
                  >
                    <X className="size-6" aria-hidden />
                  </button>
                </div>
                <div className="flex gap-2">
                  <div className="min-w-0 flex-1">
                    <TextInput
                      aria-label={t("land.area")}
                      placeholder={t("land.area")}
                      inputMode="decimal"
                      value={u.area}
                      onChange={(e) => setUse(i, { area: numberTyping(e.target.value) })}
                    />
                  </div>
                  <div className="w-32 shrink-0">
                    <select
                      aria-label={t("land.unit")}
                      className={inputClass}
                      value={u.unit}
                      onChange={(e) => setUse(i, { unit: e.target.value as AreaUnit })}
                    >
                      {unitOptions.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <TextInput
                  aria-label={t("land.useNote")}
                  placeholder={t("land.useNote")}
                  value={u.note}
                  onChange={(e) => setUse(i, { note: e.target.value })}
                  maxLength={120}
                />
              </li>
            ))}
          </ul>
          {usedLine && <p className={`mt-2 ${tooMuch ? "font-semibold text-bad" : "text-ink-soft"}`}>{usedLine}</p>}
          {tooMuch && (
            <div className="mt-2">
              <Notice>{t("land.overUsed")}</Notice>
            </div>
          )}
          {uses.length < 12 && kinds.length > 0 && (
            <Button
              variant="plain"
              className="mt-2"
              icon={<Plus className="size-5" aria-hidden />}
              onClick={() => setUses([...uses, { useId: kinds[0]!.id, area: "", unit, note: "" }])}
            >
              {t("land.addUse")}
            </Button>
          )}
        </div>

        <div>
          <p className="mb-1.5 font-semibold">{t("land.papersLong")}</p>
          <PhotoPicker ids={papers} onChange={setPapers} onBusy={setUploading} max={8} label={t("land.addPaper")} />
        </div>
        <Field label={t("expenses.note")}>
          <TextInput value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        </Field>
        {existing && <Check checked={isActive} onChange={setIsActive} label={t("land.active")} help={t("land.activeHelp")} />}
        {error && <Notice>{error}</Notice>}
        <Button type="submit" variant="ok" disabled={busy || uploading}>
          {t("common.save")}
        </Button>
      </form>
    </Shell>
  );
}

// ---- Setting where a place is on the map (used from the place form in settings)

export function PositionPicker({
  value,
  onChange,
  name,
}: {
  value: { lat: number; lng: number } | null;
  onChange: (value: { lat: number; lng: number } | null) => void;
  name: string;
}) {
  const { t } = useTranslation();
  const [finding, setFinding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const here = () => {
    if (!navigator.geolocation) return setError(t("land.gpsOff"));
    setFinding(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setFinding(false);
        onChange({ lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) });
      },
      () => {
        setFinding(false);
        setError(t("land.gpsOff"));
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  return (
    <div>
      <p className="mb-1.5 font-semibold">{t("land.position")}</p>
      <p className="mb-2 text-sm text-ink-soft">{t("land.positionHelp")}</p>
      <Button variant="plain" disabled={finding} icon={<MapPin className="size-5" aria-hidden />} onClick={here}>
        {finding ? t("land.finding") : t("land.iAmHere")}
      </Button>
      {error && (
        <div className="mt-2">
          <Notice>{error}</Notice>
        </div>
      )}
      <div className="mt-3">
        <SafeMap
          points={value ? [{ id: "this", name: name || "?", ...value }] : []}
          selected="this"
          onPick={(lat, lng) => onChange({ lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) })}
        />
      </div>
      {value ? (
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-sm text-ink-soft tabular-nums">
            {value.lat}, {value.lng}
          </p>
          <button type="button" className="min-h-11 px-2 font-semibold text-bad underline" onClick={() => onChange(null)}>
            {t("land.clearPosition")}
          </button>
        </div>
      ) : (
        <p className="mt-2 text-sm text-ink-soft">{t("land.noPositionYet")}</p>
      )}
    </div>
  );
}
