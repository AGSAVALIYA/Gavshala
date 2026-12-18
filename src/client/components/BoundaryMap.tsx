import L from "leaflet";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Corner } from "../../shared/land";
import { baseMap, type MapShape, shapeStyle } from "./mapBase";

/** Where the phone is, as GPS gives it: the spot and how many metres it may be off. */
export interface Fix {
  lat: number;
  lng: number;
  accuracy: number;
}

/**
 * A numbered corner, big enough to press and drag with a thumb. The circle is drawn by the
 * page itself, so no picture files are needed and it works without internet.
 */
const cornerIcon = (n: number, colour: string) =>
  L.divIcon({
    className: "",
    iconSize: [44, 44],
    iconAnchor: [22, 22],
    html: `<div style="width:44px;height:44px;display:flex;align-items:center;justify-content:center"><div style="width:32px;height:32px;border-radius:999px;background:#fffbf2;border:4px solid ${colour};color:#1b1b1b;font:700 15px/24px system-ui,sans-serif;text-align:center;box-shadow:0 1px 4px rgb(0 0 0 / .35)">${n}</div></div>`,
  });

/**
 * The map for drawing a piece of land's boundary. Corners are shown as numbered circles that can
 * be dragged; with `onAdd`, tapping the map adds a corner there. Other land of the place is shown
 * faintly, so a shared edge can be followed. `here` is the phone's own spot while walking.
 */
export default function BoundaryMap({
  corners,
  colour,
  onAdd,
  onMove,
  others = [],
  here,
  centre,
  className = "h-[55vh] min-h-72",
}: {
  corners: Corner[];
  colour: string;
  onAdd?: (corner: Corner) => void;
  onMove: (index: number, corner: Corner) => void;
  others?: MapShape[];
  here?: Fix | null;
  /** Where to look when there is nothing drawn yet: the place's pin. */
  centre?: Corner | null;
  className?: string;
}) {
  const { t } = useTranslation();
  const box = useRef<HTMLDivElement>(null);
  const [noTiles, setNoTiles] = useState(false);
  const map = useRef<L.Map | null>(null);
  const shapeLayer = useRef<L.LayerGroup | null>(null);
  const hereLayer = useRef<L.LayerGroup | null>(null);
  const handlers = useRef({ onAdd, onMove });
  handlers.current = { onAdd, onMove };
  // The map is framed once, when it opens; after that it stays where the person moved it.
  const framed = useRef(false);

  useEffect(() => {
    if (!box.current) return;
    const m = baseMap(box.current, (ok) => setNoTiles(!ok), { doubleClickZoom: false });
    m.on("click", (e) => handlers.current.onAdd?.([round(e.latlng.lat), round(e.latlng.lng)]));
    L.layerGroup(
      others.map((o) => L.polygon(o.corners, { ...shapeStyle(o.colour), fillOpacity: 0.15, dashArray: "6 6", interactive: false })),
    ).addTo(m);
    shapeLayer.current = L.layerGroup().addTo(m);
    hereLayer.current = L.layerGroup().addTo(m);
    map.current = m;
    const spots: Corner[] = corners.length ? corners : others.flatMap((o) => o.corners);
    if (spots.length > 1) {
      m.fitBounds(L.latLngBounds(spots), { padding: [40, 40], maxZoom: 18 });
      framed.current = true;
    } else if (centre) {
      m.setView(centre, 17);
      framed.current = true;
    }
    return () => {
      m.remove();
      map.current = null;
    };
    // The other land and the first view only matter when the map opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The shape being drawn, and a handle on each corner.
  useEffect(() => {
    const group = shapeLayer.current;
    if (!group) return;
    group.clearLayers();
    const outline =
      corners.length >= 3
        ? L.polygon(corners, { ...shapeStyle(colour), interactive: false, className: "boundary-draft" })
        : L.polyline(corners, { color: colour, weight: 3, interactive: false, className: "boundary-draft" });
    outline.addTo(group);
    corners.forEach((c, i) => {
      const handle = L.marker(c, { icon: cornerIcon(i + 1, colour), draggable: true, title: t("land.shape.cornerN", { n: i + 1 }), keyboard: true });
      // While dragging, the outline follows the finger; the corner is saved when it is let go.
      handle.on("drag", () => {
        const moved = corners.map((x, n) => (n === i ? ([handle.getLatLng().lat, handle.getLatLng().lng] as Corner) : x));
        (outline as L.Polyline).setLatLngs(moved);
      });
      handle.on("dragend", () => {
        const at = handle.getLatLng();
        handlers.current.onMove(i, [round(at.lat), round(at.lng)]);
      });
      handle.addTo(group);
    });
  }, [corners, colour, t]);

  // Where the phone is: a blue dot, with a ring as wide as the GPS may be off.
  useEffect(() => {
    const group = hereLayer.current;
    const m = map.current;
    if (!group || !m) return;
    group.clearLayers();
    if (!here) return;
    L.circle([here.lat, here.lng], { radius: here.accuracy, color: "#1d5fa8", weight: 1, fillOpacity: 0.12, interactive: false }).addTo(group);
    L.circleMarker([here.lat, here.lng], { radius: 9, color: "#fff", weight: 3, fillColor: "#1d5fa8", fillOpacity: 1, interactive: false })
      .bindTooltip(t("land.shape.here"), { permanent: true, direction: "top", offset: [0, -10] })
      .addTo(group);
    // The first time the phone knows where it is, show that spot if nothing else framed the map.
    if (!framed.current) {
      m.setView([here.lat, here.lng], 18);
      framed.current = true;
    }
  }, [here, t]);

  return (
    <div className="relative">
      <div ref={box} className={`z-0 overflow-hidden rounded-2xl border border-line ${className}`} data-testid="boundary-map" />
      {noTiles && (
        <p role="status" className="pointer-events-none absolute inset-x-2 bottom-2 z-[500] rounded-xl bg-card/95 px-3 py-2 text-sm font-semibold shadow">
          {t("land.shape.tilesFailed")}
        </p>
      )}
    </div>
  );
}

/** Six decimals of a degree is about 10 cm: finer than any GPS, and short to save. */
const round = (deg: number) => Math.round(deg * 1e6) / 1e6;
