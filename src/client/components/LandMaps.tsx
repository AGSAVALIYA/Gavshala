import { ArrowRight, X } from "lucide-react";
import { Component, lazy, type ReactNode, Suspense, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router";
import { areaNumber, BIG_MISMATCH, drawnVsPapers, fromSqm, polygonSqm, toSqm } from "../../shared/land";
import type { LandParcel, ListItem } from "../../shared/types";
import { useLabel } from "../lib/data";
import { bigLink, Loading, Notice } from "./ui";

// The map library is big and only the land screens need it, so it is fetched when first shown.
const PlaceMap = lazy(() => import("./PlaceMap"));
const BoundaryMap = lazy(() => import("./BoundaryMap"));

/** If the map cannot be fetched (no internet on first use), the rest of the page must still work. */
export class MapGuard extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function SafeMap(props: Parameters<typeof PlaceMap>[0]) {
  const { t } = useTranslation();
  return (
    <MapGuard fallback={<Notice tone="info">{t("land.mapFailed")}</Notice>}>
      <Suspense fallback={<Loading />}>
        <PlaceMap {...props} />
      </Suspense>
    </MapGuard>
  );
}

export function SafeBoundaryMap(props: Parameters<typeof BoundaryMap>[0]) {
  const { t } = useTranslation();
  return (
    <MapGuard fallback={<Notice tone="info">{t("land.mapFailed")}</Notice>}>
      <Suspense fallback={<Loading />}>
        <BoundaryMap {...props} />
      </Suspense>
    </MapGuard>
  );
}

// ---- Colours of the land on the map

/** Owned land green, leased land orange, donated land purple: far apart, and readable for most colour-blind eyes. */
export const OWNERSHIP_COLOUR = { owned: "#1f7a3a", leased: "#c26a00", donated: "#6d3fc0" } as const;
/** Colours for the uses, in the order of the list of uses in settings. */
const USE_PALETTE = ["#1f7a3a", "#c26a00", "#1d5fa8", "#a3226b", "#0f7f7a", "#7a4a21", "#6d3fc0", "#5c6b00"];
/** Land with no use written yet. */
export const NO_USE_COLOUR = "#6b6b6b";

export type ColourBy = "ownership" | "use";

/** The use that takes the most of a piece of land, or null when none is written. */
export function mainUse(p: LandParcel): string | null {
  let best: { id: string; sqm: number } | null = null;
  for (const u of p.uses) {
    const sqm = toSqm(u.areaValue, u.areaUnit);
    if (!best || sqm > best.sqm) best = { id: u.useId, sqm };
  }
  return best?.id ?? null;
}

/**
 * The colour of each piece of land, and the legend that explains them: by whose land it is,
 * or by what most of it is used for. The legend lists only the colours on the map.
 */
export function useLandColours(parcels: LandParcel[], by: ColourBy, lists: ListItem[] | undefined) {
  const { t } = useTranslation();
  const label = useLabel();
  const uses = (lists ?? []).filter((i) => i.list === "land_use");
  const useColour = (id: string | null) => {
    const at = id ? uses.findIndex((u) => u.id === id) : -1;
    return at < 0 ? NO_USE_COLOUR : USE_PALETTE[at % USE_PALETTE.length]!;
  };
  const colourOf = (p: LandParcel) => (by === "ownership" ? OWNERSHIP_COLOUR[p.ownership] : useColour(mainUse(p)));
  const legend: { colour: string; label: string }[] = [];
  if (by === "ownership") {
    for (const o of ["owned", "leased", "donated"] as const) {
      if (parcels.some((p) => p.ownership === o)) legend.push({ colour: OWNERSHIP_COLOUR[o], label: t(`land.ownership.${o}`) });
    }
  } else {
    const ids = [...new Set(parcels.map(mainUse))];
    for (const id of ids) legend.push({ colour: useColour(id), label: id ? label(uses.find((u) => u.id === id)) || "?" : t("land.shape.noUse") });
  }
  return { colourOf, legend };
}

export function Legend({ items }: { items: { colour: string; label: string }[] }) {
  const { t } = useTranslation();
  if (!items.length) return null;
  return (
    <ul aria-label={t("land.shape.legend")} className="mt-2 flex flex-wrap gap-x-4 gap-y-1" data-testid="land-legend">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-2">
          <span aria-hidden className="inline-block size-5 rounded-md border-2" style={{ background: `${i.colour}66`, borderColor: i.colour }} />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

// ---- The size from the drawing, next to the size on the papers

/** The area of the drawn boundary, in vigha, beside the area on the papers; a big difference is pointed out. */
export function DrawnArea({ p }: { p: LandParcel }) {
  const { t } = useTranslation();
  if (!p.boundary) return null;
  const papers = toSqm(p.areaValue, p.areaUnit);
  const drawn = polygonSqm(p.boundary);
  const off = drawnVsPapers(papers, drawn);
  const vigha = (sqm: number) => `${fromSqm(sqm, "vigha")} ${t("land.units.vigha")}`;
  return (
    <div data-testid="drawn-area">
      <dl className="grid grid-cols-2 gap-2 text-center">
        <div className="rounded-xl bg-paper px-2 py-2">
          <dd className="text-xl font-bold tabular-nums leading-tight">{vigha(drawn)}</dd>
          <dt className="text-sm text-ink-soft">{t("land.shape.drawn")}</dt>
        </div>
        <div className="rounded-xl bg-paper px-2 py-2">
          <dd className="text-xl font-bold tabular-nums leading-tight">
            {p.areaUnit === "vigha" ? vigha(papers) : `${areaNumber(p.areaValue)} ${t(`land.units.${p.areaUnit}`)}`}
          </dd>
          <dt className="text-sm text-ink-soft">{t("land.shape.papers")}</dt>
        </div>
      </dl>
      {off !== null && Math.abs(off) > BIG_MISMATCH && (
        <div className="mt-2">
          <Notice tone="info">{t(off > 0 ? "land.shape.bigger" : "land.shape.smaller", { pct: Math.round(Math.abs(off) * 100) })}</Notice>
        </div>
      )}
    </div>
  );
}

// ---- A piece of land tapped on the map

export function ParcelPeek({ p, lists, onClose }: { p: LandParcel; lists: ListItem[] | undefined; onClose: () => void }) {
  const { t } = useTranslation();
  const label = useLabel();
  const box = useRef<HTMLElement>(null);
  // On a phone the card may open below the fold; bring it into view.
  useEffect(() => {
    box.current?.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
  }, [p.id]);
  return (
    <section ref={box} aria-label={p.name} data-testid="parcel-peek" className="mt-3 rounded-2xl border-2 border-m-land bg-card p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xl font-bold leading-tight">{p.name}</p>
          <p className="text-ink-soft">
            {[p.surveyNo && `${t("land.surveyNo")} ${p.surveyNo}`, t(`land.ownership.${p.ownership}`)].filter(Boolean).join(", ")}
          </p>
        </div>
        <button
          type="button"
          aria-label={t("land.shape.close")}
          onClick={onClose}
          className="flex size-12 shrink-0 items-center justify-center rounded-full border-2 border-line"
        >
          <X className="size-6" aria-hidden />
        </button>
      </div>
      <div className="mt-3">
        <DrawnArea p={p} />
      </div>
      {p.uses.length > 0 && (
        <p className="mt-2">
          <span className="text-ink-soft">{t("land.uses")}: </span>
          {p.uses.map((u) => `${label(lists?.find((x) => x.id === u.useId)) || "?"} ${areaNumber(u.areaValue)} ${t(`land.units.${u.areaUnit}`)}`).join(", ")}
        </p>
      )}
      <Link to={`/land/${p.id}`} className={`${bigLink("bg-m-land border-m-land-deep")} mt-3`}>
        {t("land.shape.open")}
        <ArrowRight className="size-6" aria-hidden />
      </Link>
    </section>
  );
}
