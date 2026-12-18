import L from "leaflet";
import "leaflet/dist/leaflet.css";

/**
 * A map with the OpenStreetMap pictures, shared by the land maps. `onTiles` says whether the
 * pictures come: without internet they do not, and the shapes and pins must still make sense.
 */
export function baseMap(box: HTMLElement, onTiles: (ok: boolean) => void, options: L.MapOptions = {}): L.Map {
  // Gariyadhar taluka, for a map that has nothing on it yet.
  const m = L.map(box, { scrollWheelZoom: false, ...options }).setView([21.54, 71.58], 11);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  })
    .on("tileerror", () => onTiles(false))
    .on("tileload", () => onTiles(true))
    .addTo(m);
  return m;
}

/** A piece of land drawn on a map. */
export interface MapShape {
  id: string;
  name: string;
  corners: [number, number][];
  colour: string;
}

/** The style of a piece of land: filled in its colour, with a thicker edge when it is the chosen one. */
export const shapeStyle = (colour: string, on = false): L.PathOptions => ({
  color: on ? "#1b1b1b" : colour,
  weight: on ? 4 : 2,
  fillColor: colour,
  fillOpacity: on ? 0.5 : 0.35,
});
