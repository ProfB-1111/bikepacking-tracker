// Answers for the outside services the web pages call (not the Worker's).
// GUESS: shapes are the parts of each API the pages read, not full copies.

// 1×1 transparent PNG, for map tiles and sprites.
export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=", "base64");

const VALUE = { weather_code: 2, is_day: 1, precipitation: 0, precipitation_probability: 10, precipitation_probability_max: 20, wind_direction_10m: 270, temperature_2m_max: 14, temperature_2m_min: 4 };
const value = (k) => VALUE[k] ?? 10;

// Open-Meteo /v1/forecast and /v1/elevation, for one or several places.
export function openMeteo(url) {
  const q = url.searchParams;
  const lats = (q.get("latitude") || "0").split(",").map(Number);
  const lons = (q.get("longitude") || "0").split(",").map(Number);
  if (url.pathname.endsWith("/elevation")) return { elevation: lats.map(() => 120) };
  const days = Number(q.get("forecast_days") || 7);
  const start = new Date(); start.setUTCHours(0, 0, 0, 0);
  const iso = (d) => d.toISOString().slice(0, 16);
  const hours = Array.from({ length: days * 24 }, (_, i) => iso(new Date(+start + i * 3600e3)));
  const dates = Array.from({ length: days }, (_, i) => iso(new Date(+start + i * 864e5)).slice(0, 10));
  const one = (lat, lon) => {
    const out = { latitude: lat, longitude: lon, timezone: "GMT", utc_offset_seconds: 0, elevation: 100 };
    const vars = (k) => (q.get(k) || "").split(",").filter(Boolean);
    if (vars("current").length) out.current = Object.fromEntries([["time", iso(new Date())], ["interval", 900], ...vars("current").map((k) => [k, value(k)])]);
    if (vars("hourly").length) out.hourly = Object.fromEntries([["time", hours], ...vars("hourly").map((k) => [k, hours.map(() => value(k))])]);
    if (vars("daily").length) out.daily = Object.fromEntries([["time", dates], ...vars("daily").map((k) => [k, dates.map((d) => (k === "sunrise" ? `${d}T07:00` : k === "sunset" ? `${d}T17:00` : value(k)))])]);
    return out;
  };
  const all = lats.map((lat, i) => one(lat, lons[i]));
  return all.length === 1 ? all[0] : all;
}

// Photon place search (Go somewhere).
export const photon = { type: "FeatureCollection", features: [{ type: "Feature", properties: { name: "Testville", country: "Nowhere", osm_key: "place", osm_value: "town" }, geometry: { type: "Point", coordinates: [-71.05, 42.45] } }] };

// BRouter: a straight two-point route as GeoJSON.
export function brouter(url) {
  const pts = (url.searchParams.get("lonlats") || "").split("|").map((p) => p.split(",").map(Number)).filter((p) => p.length === 2);
  const coords = pts.map(([lon, lat]) => [lon, lat, 100]);
  return { type: "FeatureCollection", features: [{ type: "Feature", properties: { "track-length": "5000", "filtered ascend": "50", "total-time": "1200", messages: [] }, geometry: { type: "LineString", coordinates: coords } }] };
}
