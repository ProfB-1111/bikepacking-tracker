// Stand-in for the Google Maps JavaScript API, for pages that load Google
// directly (Evan's tracker has a key in the pages). Leaflet plus the kit's
// free-maps.js (a copy in vendor/), which gives the part of google.maps the
// pages use. Then it calls the page's callback, like Google's loader does.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MODULES = path.resolve(HERE, "../node_modules");

export function googleMapsJs(url) {
  const cb = url.searchParams.get("callback") || "";
  const leaflet = fs.readFileSync(path.join(MODULES, "leaflet/dist/leaflet.js"), "utf8");
  // Its icons from the same (stubbed) CDN address the kit uses, not relative to the page.
  const css = fs.readFileSync(path.join(MODULES, "leaflet/dist/leaflet.css"), "utf8").replace(/url\(images\//g, "url(https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/images/");
  const shim = fs.readFileSync(path.join(HERE, "vendor/free-maps.js"), "utf8");
  return `${leaflet}
;(function(){var s=document.createElement("style");s.textContent=${JSON.stringify(css)};document.head.appendChild(s);})();
${shim}
;(function(){
  var g = window.google.maps;
  // Places search (Go somewhere): always finds "Testville". GUESS: only the fields go.js reads.
  var Place = { searchByText: function(){ return Promise.resolve({ places: [{ displayName: "Testville", formattedAddress: "Nowhere", location: new g.LatLng(42.45, -71.05) }] }); } };
  g.importLibrary = function(name){ return Promise.resolve(name === "places" ? { Place: Place } : g); };
  g.Map.prototype.moveCamera = function(o){ this.l.stop(); this.l.setView([o.center.lat, o.center.lng], o.zoom, { animate: false }); };
  // The map's bounds as Google gives them: also a centre and a corner.
  g.Map.prototype.getBounds = function(){ var b = this.l.getBounds(), at = function(p){ return new g.LatLng(p.lat, p.lng); }; return { contains: function(p){ return b.contains([typeof p.lat === "function" ? p.lat() : p.lat, typeof p.lng === "function" ? p.lng() : p.lng]); }, getCenter: function(){ return at(b.getCenter()); }, getNorthEast: function(){ return at(b.getNorthEast()); } }; };
  g.__standin = true;
  ${cb ? `if (typeof window[${JSON.stringify(cb)}] === "function") setTimeout(function(){ window[${JSON.stringify(cb)}](); });` : ""}
})();
`;
}
