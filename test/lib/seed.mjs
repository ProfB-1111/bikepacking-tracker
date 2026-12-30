// Test data, made through the mock Worker's own admin API.
import { mock } from "./site.mjs";

// A 40 km out-and-along route in Vermont (made up), with elevation.
export function routeLine(n = 40, from = [-72.70, 44.20], step = [0.01, 0.004]) {
  return Array.from({ length: n }, (_, i) => [+(from[0] + step[0] * i).toFixed(5), +(from[1] + step[1] * i + 0.002 * Math.sin(i / 3)).toFixed(5), 200 + 15 * i]);
}
export const geo = (coords, name = "Main route") => ({ type: "FeatureCollection", features: [{ type: "Feature", properties: { name }, geometry: { type: "LineString", coordinates: coords } }] });

const iso = (ms) => new Date(ms).toISOString().replace(".000Z", "Z");
// The date where the ride is (Vermont): in the UTC evening it is still the day before there.
const dayStr = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);

/**
 * kind: "live" (started 3 h ago, pings every 10 min), "planned" (starts in 5 days),
 * "archived" (finished last month).
 */
export async function seedRide({ kind = "live", name = "Green Mountain Loop", pings = true } = {}) {
  const now = Date.now();
  const start = kind === "live" ? now - 3 * 3600e3 : kind === "planned" ? now + 5 * 864e5 : now - 30 * 864e5;
  const ride = await mock.admin("POST", "/admin/rides", { name, startUtc: iso(start), startDate: dayStr(start), intervalMin: 10, note: "Test ride" });
  const line = routeLine();
  await mock.admin("PUT", `/admin/rides/${ride.id}/routes/main?name=Main%20route&role=main&file=main.gpx`, geo(line));
  await mock.admin("PUT", `/admin/rides/${ride.id}/routes/alt-1?name=Rain%20option&role=alt&file=alt.gpx`, geo(routeLine(15, [-72.6, 44.25], [0.008, 0.002]), "Rain option"));
  let list = [];
  if (pings && kind !== "planned") {
    list = line.slice(0, 18).map((c, i) => ({ t: iso(start + i * 10 * 60e3), lon: c[0], lat: c[1], ele: c[2] }));
    await mock.pings(list);
  }
  if (kind === "archived") await mock.admin("POST", `/admin/rides/${ride.id}/archive`, { endUtc: iso(start + 6 * 3600e3) });
  return { ...ride, line, pings: list };
}
