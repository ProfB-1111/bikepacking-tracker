#!/usr/bin/env node
/**
 * Freezes a finished trip into static files, so the site no longer needs
 * the Worker (or Garmin) to show it.
 *
 * Usage:
 *   node scripts/archive_trip.mjs <trip-id> <garmin-export.kml> [route.geojson]
 *
 * Get the KML by opening this in a browser and saving the file:
 *   https://share.garmin.com/Feed/Share/EBsMap?d1=<start>z&d2=<end>z
 *   (e.g. d1=2026-07-04T00:00z&d2=2026-08-16T00:00z)
 * or simply save the Worker's /track response (already GeoJSON) as
 * data/trips/<trip-id>/track.geojson instead of running this.
 *
 * Writes data/trips/<trip-id>/track.geojson (and route.geojson if given).
 * Uses the same parser as the Worker, so archived and live data match.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseGarminKml } from "../worker/worker.js";

const [tripId, kmlPath, routePath] = process.argv.slice(2);
if (!tripId || !kmlPath || !/^[a-z0-9-]+$/.test(tripId)) {
  console.error("Usage: node scripts/archive_trip.mjs <trip-id> <garmin-export.kml> [route.geojson]");
  process.exit(1);
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(repoRoot, "data", "trips", tripId);
fs.mkdirSync(outDir, { recursive: true });

const features = parseGarminKml(fs.readFileSync(kmlPath, "utf8"));
features.sort((a, b) => a.properties.timestamp.localeCompare(b.properties.timestamp));
const track = { type: "FeatureCollection", features, meta: { source: "garmin-export", archived: new Date().toISOString() } };
fs.writeFileSync(path.join(outDir, "track.geojson"), JSON.stringify(track));
console.log(`track: ${features.length} points, ${features[0]?.properties.timestamp} → ${features.at(-1)?.properties.timestamp}`);

if (routePath) {
  // Round to 5 decimals (~1 m) and drop whitespace: My Maps routes can be
  // tens of thousands of points, and this file loads on every page view.
  const round = (v) => (Array.isArray(v) ? v.map(round) : Math.round(v * 1e5) / 1e5);
  const route = JSON.parse(fs.readFileSync(routePath, "utf8"));
  route.features.forEach((f) => (f.geometry.coordinates = round(f.geometry.coordinates)));
  fs.writeFileSync(path.join(outDir, "route.geojson"), JSON.stringify(route));
  console.log(`route: ${route.features.length} features`);
}
console.log(`wrote ${path.relative(repoRoot, outDir)}/`);
