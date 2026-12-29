// A made-up Drive photo folder: `list` is [{ id, t (ms), video? }]. The pictures are
// drawn, each in its own colour; pass `body(id)` to answer with something else.
export const FOLDER = "folder123456789012345";
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z/, "Z");
const drawn = (i) => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="1200" height="900" fill="hsl(${i * 67},45%,72%)"/><path d="M0 900V540l330-240 270 180 240-120 360 240v300z" fill="hsl(${i * 67},35%,38%)"/></svg>`;

export async function drivePhotos(context, list) {
  const files = list.map((p, i) => ({ id: p.id, name: `PXL_${iso(p.t).replace(/[-:Z]/g, "").replace("T", "_")}123.${p.video ? "mp4" : "jpg"}`, mimeType: p.video ? "video/mp4" : "image/jpeg", modifiedTime: iso(p.t), thumbnailLink: `https://maps.gstatic.com/x${i}=s220` }));
  await context.route("https://www.googleapis.com/drive/v3/files?**", (r) => r.fulfill({ json: { files }, headers: { "Access-Control-Allow-Origin": "*" } }));
  await context.route("https://maps.gstatic.com/x*", (r) => r.fulfill({ body: drawn(Number(/x(\d+)/.exec(r.request().url())[1])), contentType: "image/svg+xml", headers: { "Access-Control-Allow-Origin": "*" } }));
}
