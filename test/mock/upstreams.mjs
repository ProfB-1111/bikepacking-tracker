// Fake versions of the outside services the Worker calls. The Worker uses the
// global fetch, so server.mjs swaps in fakeFetch before loading worker.js.
// Anything not listed here gets a 599 and is logged, so a test can see that
// the Worker tried to reach the real internet.
export const state = {
  pings: [], // MapShare / SPOT positions: {t: ISO, lon, lat, ele?, event?, velocity?}
  calls: [], // every outside call the Worker made: {method, url}
  runs: [], // the "Update Worker" workflow: {id, status, conclusion, ...}, newest first
  mapshareStatus: 200, // e.g. 401 to act like a MapShare with a password
};

export function resetUpstreams() {
  state.pings = [];
  state.calls = [];
  state.runs = [];
  state.mapshareStatus = 200;
}

const realFetch = globalThis.fetch;

const garminParam = (s) => (s ? Date.parse(s.replace(/z$/i, ":00Z")) : NaN); // 2026-07-04T00:00z

function mapshareKml(url) {
  const d1 = garminParam(url.searchParams.get("d1"));
  const d2 = garminParam(url.searchParams.get("d2"));
  let pts = state.pings.filter((p) => (Number.isNaN(d1) || Date.parse(p.t) >= d1) && (Number.isNaN(d2) || Date.parse(p.t) <= d2));
  if (!url.searchParams.get("d1")) pts = pts.slice(-1); // no dates: Garmin sends the latest point only
  const pm = pts.map((p, i) => `
    <Placemark>
      <TimeStamp><when>${p.t}</when></TimeStamp>
      <ExtendedData>
        <Data name="Id"><value>${1000 + i}</value></Data>
        <Data name="Name"><value>Test Rider</value></Data>
        <Data name="IMEI"><value>300000000000000</value></Data>
        <Data name="Event"><value>${p.event || "Tracking message received."}</value></Data>
        ${p.ele === null ? "" : `<Data name="Elevation"><value>${p.ele ?? 100} m from MSL</value></Data>`}
        <Data name="Velocity"><value>${p.velocity ?? 15} km/h</value></Data>
        <Data name="Course"><value>90.00 ° True</value></Data>
        <Data name="Valid GPS Fix"><value>True</value></Data>
        <Data name="Device Type"><value>inReach Mini 2</value></Data>
      </ExtendedData>
      <Point><extrude>false</extrude><altitudeMode>absolute</altitudeMode><coordinates>${p.lon},${p.lat}${p.ele === null ? "" : `,${p.ele ?? 100}`}</coordinates></Point>
    </Placemark>`).join("");
  return `<?xml version="1.0" encoding="utf-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>KML Export</name><Folder><name>Test Rider</name>${pm}</Folder></Document></kml>`;
}

function spotFeed() {
  const messages = state.pings.map((p, i) => ({
    id: 5000 + i, messengerId: "0-0000000", messengerName: "Test", unixTime: Math.floor(Date.parse(p.t) / 1000),
    messageType: "TRACK", latitude: p.lat, longitude: p.lon, dateTime: p.t.replace("Z", "+0000"), altitude: p.ele ?? 100,
  })).reverse();
  if (!messages.length) return { response: { errors: { error: { code: "E-0195", text: "No Messages to display" } } } };
  return { response: { feedMessageResponse: { count: messages.length, totalCount: messages.length, feed: { id: "x", name: "Test" }, messages: { message: messages } } } };
}

const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

export async function fakeFetch(input, init) {
  const req = new Request(input, init);
  const url = new URL(req.url);
  state.calls.push({ method: req.method, url: req.url });
  // Loopback stays real (tests may run other local helpers).
  if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return realFetch(input, init);
  if (url.hostname === "share.garmin.com") {
    if (state.mapshareStatus !== 200) return new Response("", { status: state.mapshareStatus });
    return new Response(mapshareKml(url), { headers: { "Content-Type": "application/vnd.google-earth.kml+xml" } });
  }
  if (url.hostname === "api.findmespot.com") return json(spotFeed());
  // GUESS: shapes below are minimal; the Worker's beta features (Garmin Connect,
  // Ride with GPS, GitHub workflows, iCloud) only get "nothing here" answers.
  if (url.hostname === "personal.connectapi.garmin.com") return json([]);
  if (url.hostname === "ridewithgps.com") return json({ results: [], user: { id: 1 } });
  if (url.hostname === "api.github.com") {
    // The fake GITHUB_TOKEN says how GitHub answers: "expired" → 401, "other-repo" → 404,
    // "read-only" → may look (any token can, in a public copy) but not start a job.
    const token = (req.headers.get("authorization") || "").replace(/^Bearer /, "");
    if (token === "expired") return json({ message: "Bad credentials" }, 401);
    if (token === "other-repo") return json({ message: "Not Found" }, 404);
    if (token === "read-only" && req.method === "POST") return json({ message: "Resource not accessible by personal access token" }, 403);
    // "Update Worker": a run moves on a step each time it's asked about; token "fails" → red.
    if (url.pathname.includes("/update-worker.yml/")) {
      if (req.method === "POST") {
        const { ref, inputs } = await req.json();
        if (ref !== "main") return json({ message: "No ref" }, 422);
        const id = 100 + state.runs.length;
        state.runs.unshift({ id, status: "queued", conclusion: null, created_at: new Date().toISOString(), html_url: `https://github.com/t/t/actions/runs/${id}`, display_title: inputs.what });
        return new Response(null, { status: 204 });
      }
      const run = state.runs[0];
      const answer = json({ workflow_runs: run ? [{ ...run }] : [] });
      if (run?.status === "in_progress") Object.assign(run, { status: "completed", conclusion: token === "fails" ? "failure" : "success" });
      else if (run?.status === "queued") run.status = "in_progress";
      return answer;
    }
    if (/\/runs/.test(url.pathname)) return new Response(JSON.stringify({ total_count: 0, workflow_runs: [] }), { headers: { "Content-Type": "application/json", "github-authentication-token-expiration": "2027-12-15 09:00:00 +0900" } });
    if (req.method === "POST") return new Response(null, { status: 204 });
    return json({});
  }
  if (url.hostname === "github.com" && /\/releases\/download\//.test(url.pathname)) return new Response("Not Found", { status: 404 });
  return new Response(`mock: outside call blocked (${url.hostname})`, { status: 599 });
}
