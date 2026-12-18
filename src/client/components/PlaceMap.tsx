import L from "leaflet";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { baseMap, type MapShape, shapeStyle } from "./mapBase";

export type { MapShape } from "./mapBase";

export interface MapPoint {
  id: string;
  name: string;
  lat: number;
  lng: number;
}

/** A pin drawn in the app's own red, so no picture files are needed. */
const pin = (on: boolean) =>
  L.divIcon({
    className: "",
    iconSize: [36, 46],
    iconAnchor: [18, 44],
    tooltipAnchor: [0, -40],
    html: `<svg width="36" height="46" viewBox="0 0 36 46" aria-hidden="true"><path d="M18 45C18 45 3 27.5 3 17a15 15 0 0 1 30 0c0 10.500-15 28-15 28Z" fill="${
      on ? "#f2a33a" : "#8e1b1b"
    }" stroke="#fffbf2" stroke-width="2.5"/><circle cx="18" cy="17" r="6" fill="#fffbf2"/></svg>`,
  });

/**
 * A map with a pin for each place. Tapping a pin tells the screen which place was chosen;
 * with `onPick`, tapping the map itself puts the pin there (for setting a place's position).
 * `shapes` are pieces of land drawn as filled outlines; tapping one tells `onShape` which.
 * `fitTo` frames the map on those spots instead of on the pins.
 */
export default function PlaceMap({
  points,
  selected,
  onSelect,
  onPick,
  shapes = [],
  selectedShape,
  onShape,
  fitTo,
  className = "h-72",
}: {
  points: MapPoint[];
  selected?: string | null;
  onSelect?: (id: string) => void;
  onPick?: (lat: number, lng: number) => void;
  shapes?: MapShape[];
  selectedShape?: string | null;
  onShape?: (id: string) => void;
  fitTo?: [number, number][];
  className?: string;
}) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  // Without internet the map pictures do not come; the pins and the rest of the page still work.
  const [noTiles, setNoTiles] = useState(false);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const shapeLayer = useRef<L.LayerGroup | null>(null);
  const handlers = useRef({ onSelect, onPick, onShape });
  handlers.current = { onSelect, onPick, onShape };
  // The map is framed again only when the places (or the spots asked for) move, not on every tap.
  const spots: [number, number][] = fitTo?.length ? fitTo : points.map((p) => [p.lat, p.lng]);
  const frame = spots.map(([lat, lng]) => `${lat},${lng}`).join("|");
  const drawn = shapes.map((s) => `${s.id}:${s.colour}:${s.corners.join(";")}`).join("|");

  useEffect(() => {
    if (!box.current) return;
    const m = baseMap(box.current, (ok) => setNoTiles(!ok));
    m.on("click", (e) => handlers.current.onPick?.(e.latlng.lat, e.latlng.lng));
    // The land goes under the pins, so a pin on its own land can still be tapped.
    shapeLayer.current = L.layerGroup().addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m || !spots.length) return;
    // Without the zoom animation: Leaflet drops a new view asked for while one is still zooming,
    // so a quick second tap on a place would leave the map where it was.
    if (spots.length === 1) m.setView(spots[0]!, 15, { animate: false });
    else m.fitBounds(L.latLngBounds(spots), { paddingTopLeft: [40, 60], paddingBottomRight: [40, 30], maxZoom: 17, animate: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame]);

  useEffect(() => {
    const group = shapeLayer.current;
    if (!group) return;
    group.clearLayers();
    for (const s of shapes) {
      L.polygon(s.corners, { ...shapeStyle(s.colour, s.id === selectedShape), className: `land-shape land-shape-${s.id}` })
        .bindTooltip(s.name, { sticky: true })
        .on("click", (e) => {
          // Tapping a piece of land opens it; it does not count as a tap on the map below.
          L.DomEvent.stopPropagation(e);
          handlers.current.onShape?.(s.id);
        })
        .addTo(group);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawn, selectedShape]);

  useEffect(() => {
    const group = layer.current;
    if (!group) return;
    group.clearLayers();
    for (const p of points) {
      L.marker([p.lat, p.lng], { icon: pin(p.id === selected), title: p.name, keyboard: true })
        .bindTooltip(p.name, { permanent: true, direction: "top", className: "map-name" })
        .on("click", () => handlers.current.onSelect?.(p.id))
        .addTo(group);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, selected, points.map((p) => p.name).join("|")]);

  return (
    <div className="relative">
      <div ref={box} className={`z-0 overflow-hidden rounded-2xl border border-line ${className}`} />
      {noTiles && (
        <p role="status" className="pointer-events-none absolute inset-x-2 bottom-2 z-[500] rounded-xl bg-card/95 px-3 py-2 text-sm font-semibold shadow">
          {t("land.tilesFailed")}
        </p>
      )}
    </div>
  );
}
