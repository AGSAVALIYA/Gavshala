import { useQueryClient } from "@tanstack/react-query";
import { Eraser, Footprints, Hand, LocateFixed, Undo2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useParams } from "react-router";
import {
  BIG_MISMATCH,
  type Corner,
  crossesItself,
  drawnVsPapers,
  fromSqm,
  MAX_CORNERS,
  metresBetween,
  polygonSqm,
  toSqm,
} from "../../shared/land";
import type { LandParcel } from "../../shared/types";
import type { Fix } from "../components/BoundaryMap";
import { OWNERSHIP_COLOUR, SafeBoundaryMap } from "../components/LandMaps";
import { Shell } from "../components/Shell";
import { Button, Choices, Empty, Loading, Notice, useToast } from "../components/ui";
import { api } from "../lib/api";
import { useCan, useErrorText, useLand, usePlaces } from "../lib/data";

type Way = "tap" | "walk";

/** A reading worse than this many metres is pointed out, so the person can wait for a better one. */
const ROUGH_GPS = 25;
/** A corner closer than this to the last one is the same corner pressed twice. */
const SAME_CORNER = 2;

// ---- Drawing the boundary of a piece of land on the map

export function ParcelBoundary() {
  const { id = "" } = useParams();
  const { t } = useTranslation();
  const land = useLand();
  const canManage = useCan("land.manage");
  const p = land.data?.find((x) => x.id === id);
  const title = t("land.shape.drawTitle");
  if (land.isLoading) return <Shell title={title} back={`/land/${id}`}><Loading /></Shell>;
  if (!p) return <Shell title={title} back="/land"><Empty>{t("errors.not_found")}</Empty></Shell>;
  if (!canManage) return <Shell title={title} back={`/land/${id}`}><Notice>{t("errors.forbidden")}</Notice></Shell>;
  return <Drawing key={p.id} p={p} others={(land.data ?? []).filter((x) => x.id !== p.id && x.isActive && x.placeId === p.placeId && x.boundary)} />;
}

function Drawing({ p, others }: { p: LandParcel; others: LandParcel[] }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const errorText = useErrorText();
  const places = usePlaces();
  const place = places.data?.find((x) => x.id === p.placeId);

  const [corners, setCorners] = useState<Corner[]>(p.boundary ?? []);
  // Every earlier drawing, so "undo" can step back over adding, moving and clearing alike.
  const [past, setPast] = useState<Corner[][]>([]);
  const [way, setWay] = useState<Way>("tap");
  const [fix, setFix] = useState<Fix | null>(null);
  const [gpsError, setGpsError] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const change = (next: Corner[]) => {
    setPast([...past, corners]);
    setCorners(next);
    setNote(null);
    setError(null);
  };
  const add = (c: Corner) => {
    if (corners.length >= MAX_CORNERS) return setNote(t("land.shape.full", { count: MAX_CORNERS }));
    const last = corners.at(-1);
    if (last && metresBetween(last, c) < SAME_CORNER) return setNote(t("land.shape.sameCorner"));
    change([...corners, c]);
  };
  const undo = () => {
    const before = past.at(-1);
    if (!before) return;
    setPast(past.slice(0, -1));
    setCorners(before);
    setNote(null);
    setError(null);
  };

  // While walking, follow the phone's position, so the corner is taken where the person stands.
  useEffect(() => {
    if (way !== "walk") return;
    if (!navigator.geolocation) {
      setGpsError(true);
      return;
    }
    setGpsError(false);
    const watch = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsError(false);
        setFix({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: Math.round(pos.coords.accuracy) });
      },
      () => setGpsError(true),
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
    );
    return () => navigator.geolocation.clearWatch(watch);
  }, [way]);

  const crossing = corners.length >= 4 && crossesItself(corners);
  const papers = toSqm(p.areaValue, p.areaUnit);
  const drawn = polygonSqm(corners);
  const off = corners.length >= 3 && !crossing ? drawnVsPapers(papers, drawn) : null;
  const removing = corners.length === 0 && !!p.boundary;
  const canSave = !busy && !crossing && ((corners.length >= 3 && drawn >= 1) || removing);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/land/${p.id}`, { boundary: corners.length ? corners : null });
      await qc.invalidateQueries({ queryKey: ["land"] });
      toast(t("common.saved"));
      navigate(`/land/${p.id}`, { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  const vigha = (sqm: number) => `${fromSqm(sqm, "vigha")} ${t("land.units.vigha")}`;

  return (
    <Shell title={t("land.shape.drawTitle")} back={`/land/${p.id}`} wide>
      <p className="text-2xl font-bold">{p.name}</p>
      <div className="mt-3">
        <p className="mb-1.5 font-semibold">{t("land.shape.how")}</p>
        <Choices
          value={way}
          onChange={setWay}
          options={[
            { value: "tap" as Way, label: t("land.shape.tap"), icon: <Hand className="size-5" aria-hidden /> },
            { value: "walk" as Way, label: t("land.shape.walk"), icon: <Footprints className="size-5" aria-hidden /> },
          ]}
        />
        <p className="mt-2 text-ink-soft">
          {t(way === "tap" ? "land.shape.tapHelp" : "land.shape.walkHelp")} {t("land.shape.dragHelp")}
        </p>
      </div>

      <div className="mt-3 lg:grid lg:grid-cols-[1fr_22rem] lg:gap-5">
        <SafeBoundaryMap
          corners={corners}
          colour={OWNERSHIP_COLOUR[p.ownership]}
          onAdd={way === "tap" ? add : undefined}
          onMove={(i, c) => change(corners.map((x, n) => (n === i ? c : x)))}
          others={others.map((o) => ({ id: o.id, name: o.name, corners: o.boundary!, colour: OWNERSHIP_COLOUR[o.ownership] }))}
          here={way === "walk" ? fix : null}
          centre={place?.lat != null && place.lng != null ? [place.lat, place.lng] : null}
        />

        <div className="mt-3 space-y-3 lg:mt-0">
          {way === "walk" && (
            <div className="space-y-2">
              <Button
                variant="ok"
                className="min-h-16 text-xl"
                disabled={!fix || corners.length >= MAX_CORNERS}
                icon={<LocateFixed className="size-7" aria-hidden />}
                onClick={() => fix && add([round(fix.lat), round(fix.lng)])}
              >
                {t("land.shape.addCorner")}
              </Button>
              {gpsError ? (
                <Notice>{t("land.gpsOff")}</Notice>
              ) : !fix ? (
                <p role="status" className="text-ink-soft">{t("land.finding")}</p>
              ) : (
                <p role="status" className={fix.accuracy > ROUGH_GPS ? "font-semibold text-bad" : "text-ink-soft"}>
                  {t(fix.accuracy > ROUGH_GPS ? "land.shape.rough" : "land.shape.accuracy", { m: fix.accuracy })}
                </p>
              )}
            </div>
          )}

          <div className="rounded-2xl border border-line bg-card px-4 py-3" aria-live="polite">
            <p className="text-lg font-semibold" data-testid="corner-count">
              {t("land.shape.corners", { count: corners.length })}
              {corners.length >= 3 && !crossing && ` · ${vigha(drawn)}`}
            </p>
            <p className="text-ink-soft">
              {t("land.shape.papers")}: {vigha(papers)}
            </p>
            {corners.length > 0 && corners.length < 3 && <p className="text-ink-soft">{t("land.shape.needMore", { count: 3 - corners.length })}</p>}
          </div>
          {crossing && <Notice>{t("land.shape.crosses")}</Notice>}
          {off !== null && Math.abs(off) > BIG_MISMATCH && (
            <Notice tone="info">{t(off > 0 ? "land.shape.bigger" : "land.shape.smaller", { pct: Math.round(Math.abs(off) * 100) })}</Notice>
          )}
          {removing && <Notice tone="info">{t("land.shape.willRemove")}</Notice>}
          {note && <Notice tone="info">{note}</Notice>}

          <div className="grid grid-cols-2 gap-2">
            <Button variant="plain" disabled={!past.length} icon={<Undo2 className="size-6" aria-hidden />} onClick={undo}>
              {t("land.shape.undo")}
            </Button>
            <Button variant="danger" disabled={!corners.length} icon={<Eraser className="size-6" aria-hidden />} onClick={() => change([])}>
              {t("land.shape.clear")}
            </Button>
          </div>
          {error && <Notice>{error}</Notice>}
          <Button variant="ok" disabled={!canSave} onClick={save}>
            {t("common.save")}
          </Button>
        </div>
      </div>
    </Shell>
  );
}

/** Six decimals of a degree is about 10 cm: finer than any GPS, and short to save. */
const round = (deg: number) => Math.round(deg * 1e6) / 1e6;
