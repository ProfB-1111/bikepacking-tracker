// In-memory stand-in for a Workers KV namespace (the subset worker.js uses,
// plus list/getWithMetadata so later Worker code keeps working).
export class MemoryKV {
  constructor() { this.map = new Map(); }
  #live(key) {
    const e = this.map.get(key);
    if (!e) return null;
    if (e.expires && e.expires <= Date.now()) { this.map.delete(key); return null; }
    return e;
  }
  async get(key, opt) {
    const e = this.#live(key);
    if (!e) return null;
    const type = typeof opt === "string" ? opt : opt?.type || "text";
    if (type === "json") return JSON.parse(e.value);
    if (type === "arrayBuffer") return new TextEncoder().encode(e.value).buffer;
    return e.value;
  }
  async getWithMetadata(key, opt) {
    const e = this.#live(key);
    return { value: e ? await this.get(key, opt) : null, metadata: e?.metadata ?? null };
  }
  async put(key, value, opt = {}) {
    if (typeof value !== "string") value = value instanceof ArrayBuffer || ArrayBuffer.isView(value) ? new TextDecoder().decode(value) : String(value);
    // Real KV refuses values over 25 MiB.
    if (value.length > 25 * 1024 * 1024) throw new Error("KV value too large");
    if (opt.metadata && new TextEncoder().encode(JSON.stringify(opt.metadata)).length > 1024) throw new Error("KV metadata too large");
    const expires = opt.expirationTtl ? Date.now() + opt.expirationTtl * 1000 : opt.expiration ? opt.expiration * 1000 : 0;
    this.map.set(key, { value, expires, metadata: opt.metadata ?? null });
  }
  async delete(key) { this.map.delete(key); }
  lag(on) { this.old = null; if (on) { const old = new MemoryKV(); this.map.forEach((e, k) => old.map.set(k, { ...e })); this.old = old; } }
  async list(opt = {}) {
    if (this.old) return this.old.list(opt);
    const { prefix = "", limit = 1000, cursor } = opt;
    const keys = [...this.map.keys()].filter((k) => k.startsWith(prefix) && this.#live(k)).sort();
    const start = cursor ? Number(cursor) : 0;
    const page = keys.slice(start, start + limit);
    const done = start + limit >= keys.length;
    return { keys: page.map((name) => ({ name, metadata: this.map.get(name).metadata ?? undefined })), list_complete: done, cursor: done ? undefined : String(start + limit) };
  }
  dump() { return Object.fromEntries([...this.map].filter(([k]) => this.#live(k)).map(([k, e]) => [k, e.value])); }
  meta() { return Object.fromEntries([...this.map].filter(([k]) => this.#live(k)).map(([k, e]) => [k, e.metadata])); }
  clear() { this.map.clear(); this.old = null; }
}

// caches.default: an in-memory Cache honouring Cache-Control max-age.
export class MemoryCache {
  constructor() { this.map = new Map(); }
  #key(req) { return typeof req === "string" ? req : req.url; }
  async match(req) {
    const e = this.map.get(this.#key(req));
    if (!e) return undefined;
    if (e.expires <= Date.now()) { this.map.delete(this.#key(req)); return undefined; }
    return new Response(e.body, { status: e.status, headers: e.headers });
  }
  async put(req, res) {
    const cc = res.headers.get("Cache-Control") || "";
    const age = Number(/max-age=(\d+)/.exec(cc)?.[1] || 0);
    const body = await res.arrayBuffer();
    if (/no-store|private/.test(cc) || !age) return;
    this.map.set(this.#key(req), { body, status: res.status, headers: [...res.headers], expires: Date.now() + age * 1000 });
  }
  async delete(req) { return this.map.delete(this.#key(req)); }
  clear() { this.map.clear(); }
}
