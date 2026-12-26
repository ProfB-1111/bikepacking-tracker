// The smallest useful .pmtiles file (v3): one empty-looking tile covering the world.
export function tinyMap() {
  const varint = (n) => { const out = []; while (n > 127) { out.push((n & 127) | 128); n = Math.floor(n / 128); } out.push(n); return out; };
  // One vector tile: a layer "earth" with no features.
  const name = Buffer.from("earth");
  const layer = [0x78, 2, 0x0a, name.length, ...name, 0x28, ...varint(4096)];
  const tile = Buffer.from([0x1a, layer.length, ...layer]);
  const meta = Buffer.from(JSON.stringify({ vector_layers: [{ id: "earth", fields: {} }] }));
  const dir = Buffer.from([1, 0, 1, ...varint(tile.length), 1]); // 1 entry: tile 0, run 1, length, offset 0
  const head = Buffer.alloc(127);
  head.write("PMTiles", 0);
  head[7] = 3;
  const u64 = (v, at) => head.writeBigUInt64LE(BigInt(v), at);
  const metaAt = 127 + dir.length, tileAt = metaAt + meta.length;
  [127, dir.length, metaAt, meta.length, tileAt, 0, tileAt, tile.length, 1, 1, 1].forEach((v, i) => u64(v, 8 + i * 8));
  head[96] = 1; head[97] = 1; head[98] = 1; head[99] = 1; // clustered, no compression, vector tiles
  head[100] = 0; head[101] = 0;
  [-1800000000, -850000000, 1800000000, 850000000].forEach((v, i) => head.writeInt32LE(v, 102 + i * 4));
  return Buffer.concat([head, dir, meta, tile]);
}
