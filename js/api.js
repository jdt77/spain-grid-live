// A polite client for Red Eléctrica's REData API (https://www.ree.es/es/apidatos).
// - one request at a time, staggered by `gapMs`
// - responses are transformed to compact objects and cached in memory + localStorage with timestamps
// - a fresh cache entry is always used instead of the network (TTL per call, >= 5 minutes for live data)
// - failures back off exponentially (also persisted), and the last good value is served while backing off
export const API_BASE = "https://apidatos.ree.es/es/datos/";
const LS = "sgl:v1:";
const MIN = 60000;

export class ReeError extends Error {
  constructor(msg, status) {
    super(msg);
    this.status = status;
  }
}

export class ReeClient {
  constructor({ gapMs = 700, timeoutMs = 30000 } = {}) {
    this.gapMs = gapMs;
    this.timeoutMs = timeoutMs;
    this.mem = new Map();
    this.chain = Promise.resolve();
    this.lastStart = 0;
    this.status = new Map(); // id -> { ok, at, error, lastUpdate, cached, url }
    this.listeners = new Set();
    this.requests = 0;
  }

  url(path, params) {
    const q = Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%3A/g, ":")}`).join("&");
    return `${API_BASE}${path}?${q}`;
  }

  onStatus(fn) { this.listeners.add(fn); }
  setStatus(id, s) {
    this.status.set(id, { ...(this.status.get(id) || {}), ...s });
    for (const fn of this.listeners) fn(id, this.status.get(id));
  }

  // id: a stable name for status reporting. ttl in ms. transform(json) -> compact value (must be JSON-serialisable).
  async get(id, path, params, { ttl = 5 * MIN, transform = (j) => j, backoffBase = 2 * MIN } = {}) {
    const url = this.url(path, params);
    const key = LS + url;
    const now = Date.now();
    let m = this.mem.get(key) || readLS(key);
    if (m && !(m.t <= now + MIN)) m = null; // a timestamp from the future (clock change): not trustworthy
    if (m && now - m.t < ttl) {
      this.mem.set(key, m);
      this.setStatus(id, { ok: true, at: m.t, cached: true, url, lastUpdate: m.v && m.v.lastUpdate, error: null });
      return m.v;
    }
    let bo = readLS(key + "#bo");
    if (bo && !(bo.t <= now + MIN)) bo = null;
    if (bo && now < bo.until) {
      this.setStatus(id, { ok: false, error: bo.msg, retryAt: bo.until, url, stale: !!m });
      if (m) return m.v;
      throw new ReeError(bo.msg, bo.status);
    }
    try {
      const json = await this.enqueue(url);
      if (json && json.errors) {
        const e = json.errors[0] || {};
        throw new ReeError(e.detail || e.title || "REData error", +e.status || 400);
      }
      const v = transform(json);
      const entry = { t: Date.now(), v };
      this.mem.set(key, entry);
      writeLS(key, entry);
      localStorage.removeItem(key + "#bo");
      this.setStatus(id, { ok: true, at: entry.t, cached: false, url, lastUpdate: v && v.lastUpdate, error: null, retryAt: null });
      return v;
    } catch (err) {
      const n = bo ? bo.n + 1 : 0;
      // "datos no disponibles" answers are not going to change in a minute: back off longer
      const base = err instanceof ReeError && err.status === 400 ? Math.max(backoffBase, 15 * MIN) : backoffBase;
      const until = Date.now() + Math.min(2 * 60 * MIN, base * Math.pow(2, n));
      writeLS(key + "#bo", { t: Date.now(), until, n, msg: String(err.message || err), status: err.status || 0 });
      this.setStatus(id, { ok: false, error: String(err.message || err), retryAt: until, url, stale: !!m });
      if (m) return m.v; // serve the last good value
      throw err;
    }
  }

  enqueue(url) {
    const run = async () => {
      const wait = this.lastStart + this.gapMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      this.lastStart = Date.now();
      this.requests++;
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), this.timeoutMs);
      try {
        const r = await fetch(url, { headers: { Accept: "application/json" }, signal: ctl.signal });
        let body = null;
        try { body = await r.json(); } catch { body = null; }
        if (!r.ok) {
          const e = body && body.errors && body.errors[0];
          throw new ReeError(e ? e.detail || e.title : `HTTP ${r.status}`, r.status);
        }
        if (!body) throw new ReeError("Empty or invalid JSON", r.status);
        return body;
      } catch (err) {
        if (err.name === "AbortError") throw new ReeError("Request timed out", 0);
        if (err instanceof ReeError) throw err;
        throw new ReeError("Network error: " + err.message, 0);
      } finally {
        clearTimeout(timer);
      }
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => {});
    return p;
  }
}

function readLS(key) {
  try {
    const s = localStorage.getItem(key);
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
}

function writeLS(key, entry) {
  const s = JSON.stringify(entry);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      localStorage.setItem(key, s);
      return;
    } catch {
      pruneLS({ half: true });
    }
  }
}

// Drop our entries older than maxAgeMs; when the storage quota is hit (half: true), also drop the oldest half.
export function pruneLS({ maxAgeMs = 3 * 24 * 60 * MIN, half = false } = {}) {
  const mine = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(LS)) {
        const e = readLS(k);
        mine.push([k, e ? e.t || 0 : 0]);
      }
    }
    mine.sort((a, b) => a[1] - b[1]);
    const now = Date.now();
    const cut = half ? Math.floor(mine.length / 2) : 0;
    mine.forEach(([k, t], i) => { if (i < cut || now - t > maxAgeMs) localStorage.removeItem(k); });
  } catch { /* storage unavailable */ }
}

// --- Madrid calendar helpers -------------------------------------------------------------------------------------
const ymdFmt = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" });
export const madridDate = (d = new Date()) => ymdFmt.format(d); // YYYY-MM-DD
export function addDays(ymd, n) {
  const [y, m, d] = ymd.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n, 12));
  return t.toISOString().slice(0, 10);
}
const hmFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const madridHM = (d) => hmFmt.format(d);
const hmsFmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
export const madridHMS = (d) => hmsFmt.format(d);
// minutes since local midnight in Madrid
export function madridMinutes(d = new Date()) {
  const [h, m] = madridHM(d).split(":").map(Number);
  return h * 60 + m;
}
