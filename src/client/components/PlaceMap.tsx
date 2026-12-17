import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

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
 */
export default function PlaceMap({
  points,
  selected,
  onSelect,
  onPick,
  className = "h-72",
}: {
  points: MapPoint[];
  selected?: string | null;
  onSelect?: (id: string) => void;
  onPick?: (lat: number, lng: number) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  // Without internet the map pictures do not come; the pins and the rest of the page still work.
  const [noTiles, setNoTiles] = useState(false);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const handlers = useRef({ onSelect, onPick });
  handlers.current = { onSelect, onPick };
  // The map is framed again only when the places themselves move, not on every tap.
  const frame = points.map((p) => `${p.lat},${p.lng}`).join("|");

  useEffect(() => {
    if (!box.current) return;
    // Gariyadhar taluka, for a map that has no pin yet.
    const m = L.map(box.current, { scrollWheelZoom: false }).setView([21.54, 71.58], 11);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    })
      .on("tileerror", () => setNoTiles(true))
      .on("tileload", () => setNoTiles(false))
      .addTo(m);
    m.on("click", (e) => handlers.current.onPick?.(e.latlng.lat, e.latlng.lng));
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    const m = map.current;
    if (!m || !points.length) return;
    if (points.length === 1) m.setView([points[0]!.lat, points[0]!.lng], 15);
    else m.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lng])), { paddingTopLeft: [50, 80], paddingBottomRight: [50, 30], maxZoom: 15 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame]);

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
