import { makeGrid } from "./hex.js";
import { Camera } from "./camera.js";
import { prepare, TileLayer, drawLabels, outlineCells } from "./render.js";
import { makeProjection, sunElevation, nextSunEvent } from "./geo.js";
import { ReeClient, madridDate, addDays, pruneLS } from "./api.js";
import { TECHS, TECH, computeState, advise, tDemand, tPrices, tBalance, tCO2, tExchanges, tLink, tHourlyGen, mixOf } from "./model.js";
import { drawShade, drawPlants, drawFields, drawLinks, nearCurve, setGlyphScale } from "./layers.js";
import {
  renderTopbar, renderClock, renderCouncil, renderFeed, initLedger, renderLedger, renderDock, renderLegend, plantPanel,
  renderTechHistory, fieldPanel, communityPanel, renderCommunityCharts, renderLiveSystem, borderPanel, renderBorderHistory,
  plantTip, fieldTip, borderTip, cellTip, initModals, dayLabel, LENSES, LAYERS, setStatusSource,
} from "./ui.js";
import { showTip, hideTip } from "./charts.js";
import { hexToRgb, rgbStr } from "./format.js";

const $ = (id) => document.getElementById(id);
const isMobile = () => matchMedia("(max-width: 760px)").matches;
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const MIN = 60000;

async function loadJSON(name) {
  const r = await fetch(`data/${name}.json`);
  if (!r.ok) throw new Error(`data/${name}.json: HTTP ${r.status}`);
  return r.json();
}

// island systems: community id -> REData geo params
const SYSTEMS = {
  "04": { name: "Balearic", geo_limit: "baleares", geo_ids: "8743" },
  "05": { name: "Canary", geo_limit: "canarias", geo_ids: "8742" },
  "18": { name: "Ceuta", geo_limit: "ceuta", geo_ids: "8744" },
  "19": { name: "Melilla", geo_limit: "melilla", geo_ids: "8745" },
};

function regionStatsOf(regions) {
  const out = {};
  for (const [id, reg] of Object.entries(regions.regions)) {
    const months = Object.keys(reg.months).sort();
    if (!months.length) continue;
    const lm = months[months.length - 1];
    const m = mixOf(reg.months[lm].gen);
    const last12 = months.slice(-12);
    let ren = 0, tot = 0, gen = 0, dem = 0, demOk = true;
    for (const k of last12) {
      const r = reg.months[k];
      for (const t of TECHS) {
        const v = Math.max(0, r.gen[t.key] || 0);
        tot += v;
        if (t.renewable) ren += v;
      }
      gen += r.total || 0;
      if (r.demand == null) demOk = false;
      dem += r.demand || 0;
    }
    out[id] = { month: lm, lead: m.lead.key, leadShare: m.share[m.lead.key], ren12: tot ? ren / tot : null, self12: demOk && dem > 0 ? gen / dem : null, months: last12.length };
  }
  return out;
}

function buildLenses(world, grid, P, stats) {
  const n = grid.n;
  const per = world.communities.map((c) => stats[c.id] || null);
  const vals = (f) => {
    const a = new Array(n).fill(null);
    for (let i = 0; i < n; i++) {
      if (!P.isSpain[i]) continue;
      const s = per[P.ccaa[i]];
      if (s) { const v = f(s); a[i] = v == null ? null : v; }
    }
    return a;
  };
  const present = [...new Set(Object.values(stats).map((s) => TECHS.findIndex((t) => t.key === s.lead)))];
  return {
    dominant: { id: "dominant", title: "Top source", unit: "Largest share of each community's generation, latest month REData has (mostly a few months back)", values: vals((s) => TECHS.findIndex((t) => t.key === s.lead)), categories: TECHS.map((t) => ({ color: t.color, name: t.short, glyph: t.glyph })), present, ramp: ["#000000", "#ffffff"], domain: [0, 1], scale: "linear" },
    renew: { id: "renew", title: "Renewable share", unit: "Of each community's generation, last 12 months available (REData, monthly)", values: vals((s) => s.ren12), ramp: ["#24382f", "#1d4f36", "#277a49", "#3fa35c", "#79cc7a", "#c4efb4"], domain: [0, 1], scale: "linear", ticks: ["0%", "25%", "50%", "75%", "100%"] },
    self: { id: "self", title: "Self-supply", unit: "Generation ÷ demand, last 12 months available: blue communities export power, red ones import", values: vals((s) => (s.self12 ? Math.log2(s.self12) : null)), ramp: ["#b23b36", "#d27a63", "#4b5058", "#6aa0e0", "#2c68c8"], domain: [-3, 3], scale: "diverging", ticks: ["≤13%", "35%", "100%", "280%", "≥800%"] },
  };
}

async function main() {
  pruneLS();
  const [world, plants, links, regions, fields] = await Promise.all(["world", "plants", "links", "regions", "fields"].map(loadJSON));
  const grid = makeGrid(world);
  const P = prepare(world, grid);
  const proj = makeProjection(world.projection);
  const S_UNITS = world.projection.units_per_km;
  const inInset = (x, y) => world.inset && x >= world.inset.box[0] && x <= world.inset.box[2] && y >= world.inset.box[1] && y <= world.inset.box[3];
  const lonLatOf = (x, y) => (inInset(x, y) ? proj.toLonLat(x - world.projection.canary_shift_km[0] * S_UNITS, y + world.projection.canary_shift_km[1] * S_UNITS) : proj.toLonLat(x, y));
  for (const p of plants.items) [p.lon, p.lat] = lonLatOf(p.x, p.y);
  for (const f of fields.items) [f.lon, f.lat] = lonLatOf(f.x, f.y);
  const nuclearMW = plants.items.filter((p) => p.tech === "nuclear").reduce((a, p) => a + p.mw, 0);
  const regionStats = regionStatsOf(regions);
  const lenses = buildLenses(world, grid, P, regionStats);
  const client = new ReeClient({ gapMs: 900 });
  const ctx = { world, plants, links, regions, fields, regionStats, nuclearMW, client, dayLabel };
  const ccaaIndex = new Map(world.communities.map((c, k) => [c.id, k]));

  const canvas = $("map");
  const g = canvas.getContext("2d");
  const cam = new Camera(world.width, world.height);
  const layer = new TileLayer(world, grid, P);
  let dpr = 1;
  let dirty = true;
  let hits = [];
  const R = { demand: {}, priceLive: null, priceByDay: {}, balance: null, co2: null, exchanges: null, link: null, hourlyGen: null, island: {} };
  const state = { day: madridDate(), live: true, lens: null, hide: new Set(), sel: null, hover: null, hoverCell: -1, hoverValue: null };
  let S = null;
  let nextRefreshAt = Date.now() + MIN;

  // ---- framing
  let sx0 = Infinity, sy0 = Infinity, sx1 = -Infinity, sy1 = -Infinity;
  let px0 = Infinity, py0 = Infinity, px1 = -Infinity, py1 = -Infinity; // peninsula + Balearics only
  for (let i = 0; i < grid.n; i++) {
    if (!P.isSpain[i]) continue;
    sx0 = Math.min(sx0, grid.cx[i]); sx1 = Math.max(sx1, grid.cx[i]);
    sy0 = Math.min(sy0, grid.cy[i]); sy1 = Math.max(sy1, grid.cy[i]);
    if (inInset(grid.cx[i], grid.cy[i]) || P.ccaa[i] >= 17) continue; // skip the Canary inset, Ceuta, Melilla
    px0 = Math.min(px0, grid.cx[i]); px1 = Math.max(px1, grid.cx[i]);
    py0 = Math.min(py0, grid.cy[i]); py1 = Math.max(py1, grid.cy[i]);
  }
  const insets = () => {
    if (isMobile()) return { top: 48, bottom: 158, left: 0, right: 0 };
    const cs = getComputedStyle(document.documentElement);
    return { top: 52, bottom: 70, left: parseFloat(cs.getPropertyValue("--side-w")) + 14, right: parseFloat(cs.getPropertyValue("--ledger-w")) + 14 };
  };
  const frameSpain = (animate) => (isMobile()
    ? cam.frame(px0, py0, px1, py1, { pad: 6, insets: insets(), animate })
    : cam.frame(sx0, sy0 - 60, sx1, sy1, { pad: 18, insets: insets(), animate }));

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    cam.resize(w, h);
    setGlyphScale(isMobile() ? 0.78 : 1);
    dirty = true;
  }
  new ResizeObserver(resize).observe(canvas);
  resize();

  // ---- sun
  let sunCache = { t: 0 };
  function sun(now) {
    if (now - sunCache.t < 30000) return sunCache;
    const el = sunElevation(new Date(now), -3.7, 40.42);
    const day = (p) => {
      const e = sunElevation(new Date(now), p.lon, p.lat);
      return Math.max(0, Math.min(1, (e + 2) / 12));
    };
    const cacheDay = new Map();
    sunCache = { t: now, el, up: el > -0.83, next: nextSunEvent(new Date(now), -3.7, 40.42), daylight: (p) => { let v = cacheDay.get(p); if (v == null) { v = day(p); cacheDay.set(p, v); } return v; } };
    return sunCache;
  }

  // ---- data
  const view = () => ({ ...R, prices: state.day === madridDate() ? R.priceLive : R.priceByDay[state.day] });
  let updT = 0;
  function update() {
    clearTimeout(updT);
    updT = setTimeout(updateNow, 30);
  }
  function updateNow() {
    const now = new Date();
    S = computeState(view(), state.day, now, ctx);
    const sn = sun(now.getTime());
    const advice = advise(S, { nuclearMW, dayLabel, sun: { el: sn.el, up: sn.up, next: sn.next } });
    renderTopbar(S);
    renderCouncil(S, advice);
    renderLedger(S, (d) => setDay(d));
    renderFeed(client);
    renderClock(now, S, client, nextRefreshAt);
    if (state.sel) refreshPanel();
    modals.refresh();
    dirty = true;
  }

  const q = (a, b, trunc, extra = {}) => ({ start_date: a, end_date: b, time_trunc: trunc, ...extra });
  let refreshing = false;
  async function refresh() {
    if (document.hidden || refreshing) return;
    refreshing = true;
    const today = madridDate();
    if (state.live && state.day !== today) { state.day = today; dock(); } // midnight rollover
    const d0 = addDays(today, -7);
    const tomorrow = addDays(today, 1);
    const jobs = [
      client.get("demand", "demanda/demanda-tiempo-real", q(`${today}T00:00`, `${today}T23:59`, "hour"), { ttl: 5 * MIN, transform: tDemand }).then((v) => { R.demand[today] = v; }),
      client.get("balance", "balance/balance-electrico", q(`${d0}T00:00`, `${today}T23:59`, "day"), { ttl: 15 * MIN, transform: tBalance }).then((v) => { R.balance = v; }),
      client.get("prices", "mercados/precios-mercados-tiempo-real", q(`${today}T00:00`, `${tomorrow}T23:59`, "hour"), { ttl: 30 * MIN, transform: tPrices }).then((v) => { R.priceLive = v; }),
      client.get("exchanges", "intercambios/todas-fronteras-programados", q(`${d0}T00:00`, `${today}T23:59`, "day"), { ttl: 30 * MIN, transform: tExchanges }).then((v) => { R.exchanges = v; }),
      client.get("co2", "generacion/no-renovables-detalle-emisiones-CO2", q(`${d0}T00:00`, `${today}T23:59`, "day"), { ttl: 30 * MIN, transform: tCO2 }).then((v) => { R.co2 = v; }),
      client.get("link", "intercambios/enlace-baleares", q(`${d0}T00:00`, `${today}T23:59`, "day"), { ttl: 30 * MIN, transform: tLink }).then((v) => { R.link = v; }),
      // hourly generation: not served by REData at the time of writing; tried at most every 15 min and used if it appears
      client.get("hourly", "generacion/estructura-generacion", q(`${today}T00:00`, `${today}T23:59`, "hour"), { ttl: 10 * MIN, transform: tHourlyGen, backoffBase: 60 * MIN }).then((v) => { R.hourlyGen = v && v.hours.length ? v : null; }),
    ];
    if (!state.live) jobs.push(ensureDay(state.day));
    await Promise.all(jobs.map((p) => p.then(update, (e) => { console.info("REData:", e.message); update(); })));
    refreshing = false;
    nextRefreshAt = Date.now() + MIN;
  }

  async function ensureDay(day) {
    if (day === madridDate()) return;
    const ttl = 12 * 60 * MIN;
    await Promise.all([
      client.get("demand-" + day, "demanda/demanda-tiempo-real", q(`${day}T00:00`, `${day}T23:59`, "hour"), { ttl, transform: tDemand }).then((v) => { R.demand[day] = v; }).catch(() => {}),
      client.get("prices-" + day, "mercados/precios-mercados-tiempo-real", q(`${day}T00:00`, `${day}T23:59`, "hour"), { ttl, transform: tPrices }).then((v) => { R.priceByDay[day] = v; }).catch(() => {}),
    ]);
    update();
  }

  // ---- ui wiring
  const modals = initModals(ctx);
  setStatusSource(client);
  $("trade-rows").addEventListener("click", (e) => { const b = e.target.closest("[data-border]"); if (b) select({ kind: "border", id: b.dataset.border }); });
  initLedger(() => update());
  $("btn-help").addEventListener("click", () => modals.help.open());
  $("btn-about").addEventListener("click", () => modals.about.open());
  document.body.addEventListener("click", (e) => {
    const a = e.target.closest("[data-about]");
    if (a) { e.preventDefault(); modals.about.open(a.dataset.about); }
  });
  function days() {
    const t = madridDate();
    return Array.from({ length: 8 }, (_, k) => addDays(t, k - 7));
  }
  function dock() {
    renderDock(state, days(), madridDate(), { layer: toggleLayer, lens: setLens, day: setDay });
  }
  function setDay(d) {
    const today = madridDate();
    state.day = d;
    state.live = d === today;
    replayBtn();
    dock();
    if (!state.live) ensureDay(d);
    update();
    scheduleHash();
  }
  function replayBtn() {
    const b = $("replay");
    b.hidden = state.live;
    b.textContent = state.live ? "" : `⏪ Replay · ${dayLabel(state.day)} — back to live`;
  }
  $("replay").addEventListener("click", () => setDay(madridDate()));
  function toggleLayer(id) {
    if (state.hide.has(id)) state.hide.delete(id);
    else state.hide.add(id);
    dock();
    dirty = true;
    scheduleHash();
  }
  function setLens(id) {
    state.lens = id;
    const lens = id ? lenses[id] : null;
    layer.setLens(lens);
    renderLegend(lens, null);
    dock();
    dirty = true;
    scheduleHash();
  }
  $("legend").addEventListener("click", (e) => { if (e.target.closest("[data-about]")) e.stopPropagation(); });

  // mobile tabs
  const setTab = (t) => {
    document.body.dataset.tab = t;
    document.querySelectorAll("#mobile-tabs button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.tab === t)));
    if (t !== "map" && state.sel) select(null);
    if (t === "ledger") setTimeout(update, 0);
  };
  document.querySelectorAll("#mobile-tabs button").forEach((b) => b.addEventListener("click", () => setTab(b.dataset.tab)));
  setTab("map");

  // ---- selection
  const panel = $("detail");
  const cellSets = new Map();
  function ccaaCells(id) {
    if (cellSets.has(id)) return cellSets.get(id);
    const k = ccaaIndex.get(id);
    const set = new Set();
    for (let i = 0; i < grid.n; i++) if (P.isSpain[i] && P.ccaa[i] === k) set.add(i);
    cellSets.set(id, set);
    return set;
  }
  function select(sel, fly = false) {
    state.sel = sel;
    document.body.classList.toggle("detail-open", !!sel);
    if (!sel) {
      panel.hidden = true;
      $("ledger").hidden = false;
      scheduleHash();
      dirty = true;
      return;
    }
    if (isMobile() && document.body.dataset.tab !== "map") setTab("map");
    refreshPanel(true);
    panel.hidden = false;
    if (!isMobile()) $("ledger").hidden = true;
    if (fly) flyToSel();
    scheduleHash();
    dirty = true;
  }
  function flyToSel() {
    const sel = state.sel;
    const ins = isMobile() ? { top: 50, bottom: innerHeight * 0.62 } : insets();
    if (sel.kind === "plant" || sel.kind === "field") {
      const it = sel.kind === "plant" ? plants.items[sel.idx] : fields.items[sel.idx];
      cam.frame(it.x - 260, it.y - 200, it.x + 260, it.y + 200, { insets: ins, animate: true, scale: Math.max(cam.scale, 0.45) });
    } else if (sel.kind === "ccaa") {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const i of ccaaCells(sel.id)) { x0 = Math.min(x0, grid.cx[i]); x1 = Math.max(x1, grid.cx[i]); y0 = Math.min(y0, grid.cy[i]); y1 = Math.max(y1, grid.cy[i]); }
      cam.frame(x0 - 60, y0 - 60, x1 + 60, y1 + 60, { insets: ins, animate: true, pad: 30 });
    }
  }
  function refreshPanel(first = false) {
    const sel = state.sel;
    if (!sel || !S) return;
    const top = panel.scrollTop;
    if (sel.kind === "plant") {
      panel.innerHTML = plantPanel(plants.items[sel.idx], S, ctx);
      renderTechHistory($("plant-hist"), S, plants.items[sel.idx].tech);
    } else if (sel.kind === "field") {
      panel.innerHTML = fieldPanel(fields.items[sel.idx], S, ctx);
    } else if (sel.kind === "ccaa") {
      const sys = SYSTEMS[sel.id];
      panel.innerHTML = communityPanel(sel.id, S, ctx, sys);
      renderCommunityCharts(sel.id, ctx);
      if (sys) {
        if (R.island[sel.id]) renderLiveSystem($("ccaa-live"), R.island[sel.id], S);
        else loadSystem(sel.id);
      }
    } else if (sel.kind === "border") {
      panel.innerHTML = borderPanel(sel.id, S, ctx, R);
      renderBorderHistory(sel.id, S, R);
    }
    panel.scrollTop = first ? 0 : top;
  }
  async function loadSystem(cid) {
    const sys = SYSTEMS[cid];
    const today = madridDate();
    try {
      const v = await client.get("system-" + sys.geo_limit, "balance/balance-electrico", q(`${addDays(today, -7)}T00:00`, `${today}T23:59`, "day", { geo_trunc: "electric_system", geo_limit: sys.geo_limit, geo_ids: sys.geo_ids }), { ttl: 30 * MIN, transform: tBalance });
      R.island[cid] = v;
      if (state.sel && state.sel.kind === "ccaa" && state.sel.id === cid) renderLiveSystem($("ccaa-live"), v, S);
    } catch (e) {
      const el = $("ccaa-live");
      if (el) el.innerHTML = `<h4>Today in this system</h4><p class="muted small">REData did not answer (${e.message}).</p>`;
    }
  }
  panel.addEventListener("click", (e) => {
    const t = e.target.closest("[data-close],[data-ccaa]");
    if (!t) return;
    e.preventDefault();
    if (t.dataset.close !== undefined) select(null);
    else if (t.dataset.ccaa) select({ kind: "ccaa", id: t.dataset.ccaa }, true);
  });

  // ---- drawing
  let lastDraw = 0;
  const t0 = performance.now();
  function levels() {
    const L = { nuclear: 0, gas: 0, hydro: 0, solar: 0, wind: 0 };
    if (S && S.mix) {
      for (const k of Object.keys(L)) L[k] = Math.min(1, (S.mix.share[k] || 0) / 0.35);
      if (S.mix.nuclearCF != null) L.nuclear = Math.max(0, Math.min(1, S.mix.nuclearCF));
    }
    return L;
  }
  function frame(now) {
    requestAnimationFrame(frame);
    const animating = cam.step(now);
    if (!dirty && !animating && (reduced || now - lastDraw < 33)) return;
    lastDraw = now;
    dirty = false;
    const missing = layer.draw(g, cam, dpr);
    if (missing) dirty = true;
    const wall = Date.now();
    const sn = sun(wall);
    const daylight = state.live ? sn.daylight : () => 1;
    drawShade(g, cam, dpr, world, proj, new Date(wall), !!state.lens);
    if (state.sel && state.sel.kind === "ccaa") {
      const c = world.communities[ccaaIndex.get(state.sel.id)];
      outlineCells(g, grid, ccaaCells(state.sel.id), cam, dpr, { stroke: "#fff6d8", width: 2.2, glow: rgbStr(hexToRgb(c.color), 0.6), glowWidth: 8, fill: "rgba(255,240,200,0.06)" });
    }
    if (state.hoverCell >= 0 && !state.hover && P.isSpain[state.hoverCell]) {
      const id = world.communities[P.ccaa[state.hoverCell]].id;
      if (!state.sel || state.sel.id !== id) outlineCells(g, grid, ccaaCells(id), cam, dpr, { stroke: "rgba(255,248,230,0.55)", width: 1.4 });
    }
    drawLabels(g, cam, world, P, dpr, { lens: state.lens, avoid: [] });
    const t = (now - t0) / 1000;
    const L = levels();
    const flows = {};
    if (S && S.exchange) for (const [b, v] of Object.entries(S.exchange.borders)) flows[b] = v.avgMW;
    if (S && S.link) flows.baleares = S.link.avgMW;
    const still = reduced;
    const sel = state.sel, hov = state.hover;
    const routeHits = state.hide.has("trade") ? [] : drawLinks(g, cam, dpr, links, flows, t, { still, selected: sel && sel.kind === "border" ? sel.id : null, hover: hov && (hov.kind === "border" || hov.kind === "route") ? hov.border : null });
    const fieldHits = state.hide.has("fields") ? [] : drawFields(g, cam, dpr, fields, t, L, { still, daylight });
    const plantHits = state.hide.has("plants") ? [] : drawPlants(g, cam, dpr, plants, t, L, { still, daylight, selected: sel && sel.kind === "plant" ? sel.idx : null, hover: hov && hov.kind === "plant" ? hov.idx : null });
    if (sel && sel.kind === "field") {
      const f = fields.items[sel.idx];
      const [x, y] = cam.toScreen(f.x, f.y);
      g.save();
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.strokeStyle = "#f2d16b";
      g.lineWidth = 2;
      g.beginPath();
      g.arc(x, y - 4, 14, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }
    hits = [...routeHits, ...fieldHits, ...plantHits];
    if (animating || cam.anim) scheduleHash();
    if (!reduced) dirty = true; // keep animating
  }
  requestAnimationFrame(frame);

  // ---- input
  const pointers = new Map();
  let drag = null, pinch = null, lastClick = 0;
  function hitTest(x, y) {
    for (let k = hits.length - 1; k >= 0; k--) {
      const h = hits[k];
      if (h.kind === "border" && x >= h.x0 && x <= h.x1 && y >= h.y0 && y <= h.y1) return h;
    }
    for (let k = hits.length - 1; k >= 0; k--) {
      const h = hits[k];
      if ((h.kind === "plant" || h.kind === "field") && (x - h.x) ** 2 + (y - h.y) ** 2 <= h.r * h.r) return h;
    }
    for (const h of hits) if (h.kind === "route" && nearCurve(x, y, h.path, Math.max(6, h.w))) return h;
    return null;
  }
  function hover(x, y, cx, cy) {
    const h = hitTest(x, y);
    const [wx, wy] = cam.toWorld(x, y);
    const cell = grid.cellAt(wx, wy);
    const prev = state.hover, prevCell = state.hoverCell;
    state.hover = h;
    state.hoverCell = cell;
    if (S && h) {
      if (h.kind === "plant") showTip(plantTip(h.item, S, ctx), cx, cy);
      else if (h.kind === "field") showTip(fieldTip(h.item, S, ctx), cx, cy);
      else showTip(borderTip(h.border, S, ctx), cx, cy);
    } else if (cell >= 0 && P.isSpain[cell]) {
      const n = cellTip(P.ccaa[cell], ctx, state.lens);
      if (n) showTip(n, cx, cy); else hideTip();
    } else hideTip();
    canvas.style.cursor = h || (cell >= 0 && P.isSpain[cell]) ? "pointer" : "default";
    if (state.lens && !lenses[state.lens].categories) {
      const v = cell >= 0 && P.isSpain[cell] ? lenses[state.lens].values[cell] : null;
      if (v !== state.hoverValue) { state.hoverValue = v; renderLegend(lenses[state.lens], v); }
    }
    if (prev !== h || prevCell !== cell) dirty = true;
  }
  function click(x, y) {
    const h = hitTest(x, y);
    if (h && h.kind === "plant") return select({ kind: "plant", idx: h.idx });
    if (h && h.kind === "field") return select({ kind: "field", idx: fields.items.indexOf(h.item) });
    if (h && (h.kind === "border" || h.kind === "route")) return select({ kind: "border", id: h.border });
    const [wx, wy] = cam.toWorld(x, y);
    const cell = grid.cellAt(wx, wy);
    if (cell < 0 || !P.isSpain[cell]) return select(null);
    select({ kind: "ccaa", id: world.communities[P.ccaa[cell]].id });
  }
  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (pointers.size === 1) drag = { x: e.offsetX, y: e.offsetY, x0: e.offsetX, y0: e.offsetY, moved: false };
    else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2 };
      drag = null;
    }
  });
  canvas.addEventListener("pointermove", (e) => {
    if (pointers.has(e.pointerId)) pointers.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
      cam.pan(cx - pinch.cx, cy - pinch.cy);
      cam.zoomAt(cx, cy, d / pinch.d);
      pinch = { d, cx, cy };
      dirty = true;
      return;
    }
    if (drag) {
      if (!drag.moved && Math.hypot(e.offsetX - drag.x0, e.offsetY - drag.y0) > 4) drag.moved = true;
      if (drag.moved) {
        cam.pan(e.offsetX - drag.x, e.offsetY - drag.y);
        drag.x = e.offsetX;
        drag.y = e.offsetY;
        hideTip();
        canvas.style.cursor = "grabbing";
        dirty = true;
      }
      return;
    }
    if (e.pointerType === "mouse") hover(e.offsetX, e.offsetY, e.clientX, e.clientY);
  });
  const end = (e) => {
    pointers.delete(e.pointerId);
    if (pinch && pointers.size < 2) { pinch = null; scheduleHash(); return; }
    if (drag && !drag.moved && e.type === "pointerup") {
      const now = performance.now();
      if (now - lastClick < 300) {
        const [wx, wy] = cam.toWorld(e.offsetX, e.offsetY);
        const s2 = Math.min(cam.maxScale, cam.scale * 2);
        cam.flyTo(wx - (e.offsetX - cam.vw / 2) / s2, wy - (e.offsetY - cam.vh / 2) / s2, s2, 260);
      } else click(e.offsetX, e.offsetY);
      lastClick = now;
    }
    drag = null;
    canvas.style.cursor = "default";
    scheduleHash();
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("pointerleave", () => { if (!drag) { hideTip(); state.hover = null; state.hoverCell = -1; dirty = true; } });
  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    cam.zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)));
    hideTip();
    dirty = true;
    scheduleHash();
  }, { passive: false });

  window.addEventListener("keydown", (e) => {
    if (e.target.matches("input, textarea") || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === "Escape") {
      if (modals.about.isOpen()) modals.about.close();
      else if (modals.help.isOpen()) modals.help.close();
      else select(null);
      return;
    }
    if (modals.about.isOpen() || modals.help.isOpen()) return;
    const step = 120;
    const ds = days();
    switch (e.key) {
      case "ArrowLeft": cam.pan(step, 0); break;
      case "ArrowRight": cam.pan(-step, 0); break;
      case "ArrowUp": cam.pan(0, step); break;
      case "ArrowDown": cam.pan(0, -step); break;
      case "+": case "=": cam.flyTo(cam.x, cam.y, cam.scale * 1.6, 200); break;
      case "-": case "_": cam.flyTo(cam.x, cam.y, cam.scale / 1.6, 200); break;
      case "0": frameSpain(true); break;
      case ",": case "<": { const i = ds.indexOf(state.day); if (i > 0) setDay(ds[i - 1]); break; }
      case ".": case ">": { const i = ds.indexOf(state.day); if (i >= 0 && i < ds.length - 1) setDay(ds[i + 1]); break; }
      case "n": case "N": setDay(madridDate()); break;
      case "?": modals.help.open(); break;
      case "i": case "I": modals.about.open(); break;
      default: {
        const lens = LENSES.find((l) => l.key === e.key);
        if (lens) { setLens(lens.id); break; }
        const lay = LAYERS.find((l) => l.key === e.key.toUpperCase());
        if (lay) { toggleLayer(lay.id); break; }
        return;
      }
    }
    dirty = true;
    scheduleHash();
  });

  // ---- URL hash: #@x,y,scale&day=YYYY-MM-DD&lens=id&sel=kind:id&hide=a,b
  let hashT = 0;
  function scheduleHash() { clearTimeout(hashT); hashT = setTimeout(writeHash, 400); }
  function writeHash() {
    const parts = [`@${Math.round(cam.x)},${Math.round(cam.y)},${cam.scale.toFixed(3)}`];
    if (!state.live) parts.push("day=" + state.day);
    if (state.lens) parts.push("lens=" + state.lens);
    const s = state.sel;
    if (s) parts.push("sel=" + s.kind + ":" + (s.idx ?? s.id));
    if (state.hide.size) parts.push("hide=" + [...state.hide].join(","));
    history.replaceState(null, "", "#" + parts.join("&"));
  }
  function readHash() {
    const h = decodeURIComponent(location.hash.slice(1));
    if (!h) return false;
    let framed = false;
    for (const part of h.split("&")) {
      if (part.startsWith("@")) {
        const [x, y, s] = part.slice(1).split(",").map(Number);
        if ([x, y, s].every(Number.isFinite)) { cam.x = x; cam.y = y; cam.scale = s; cam.clamp(); framed = true; }
        continue;
      }
      const [k, v] = part.split("=");
      if (k === "day" && /^\d{4}-\d\d-\d\d$/.test(v) && days().includes(v)) { state.day = v; state.live = v === madridDate(); }
      else if (k === "lens" && lenses[v]) setLens(v);
      else if (k === "hide") {
        for (const x of v.split(",")) if (LAYERS.some((l) => l.id === x)) state.hide.add(x);
      } else if (k === "sel") {
        const [kind, id] = v.split(":");
        if (kind === "plant" && plants.items[+id]) state.sel = { kind, idx: +id };
        else if (kind === "field" && fields.items[+id]) state.sel = { kind, idx: +id };
        else if (kind === "ccaa" && ccaaIndex.has(id)) state.sel = { kind, id };
        else if (kind === "border" && links.borders[id]) state.sel = { kind, id };
      }
    }
    return framed;
  }

  // ---- start
  if (!readHash()) frameSpain(false);
  replayBtn();
  dock();
  renderLegend(state.lens ? lenses[state.lens] : null, null);
  update();
  const pendingSel = state.sel;
  if (pendingSel) { state.sel = null; select(pendingSel); }
  $("loading").hidden = true;
  setInterval(() => { renderClock(new Date(), S, client, nextRefreshAt); }, 1000);
  setInterval(refresh, MIN);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
  let resizeT = 0;
  new ResizeObserver(() => { clearTimeout(resizeT); resizeT = setTimeout(update, 150); }).observe($("ledger"));
  refresh();
  window.grid = { R, state, get S() { return S; }, client, cam, setDay, setLens, select };
}

main().catch((err) => {
  console.error(err);
  const el = $("loading");
  el.hidden = false;
  el.textContent = "Could not start: " + err.message + ". Serve this folder over HTTP (python3 -m http.server).";
});
