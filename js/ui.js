// Panels, top bar, advisors, ledger charts, detail panels, legend, dock, modals.
import { TECHS, TECH, BORDER_KEYS, mixOf } from "./model.js";
import { madridHM, madridHMS, madridMinutes } from "./api.js";
import { lineChart, stackedColumns, segmentedBar, divergingBars, legend, table, h, showTip, hideTip, tipNode } from "./charts.js";
import { esc, isNum } from "./format.js";
import { shortName } from "./layers.js";

const $ = (id) => document.getElementById(id);
export const C = { real: "#bf9530", forecast: "#8a96a6", spot: "#bf9530", pvpc: "#2fa6d6", exp: "#bf9530", imp: "#2fa6d6" };

const nf0 = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
export const fmtGW = (mw, d = 1) => (!isNum(mw) ? "—" : Math.abs(mw) >= 1000 ? (mw / 1000).toFixed(d) + " GW" : nf0.format(Math.round(mw)) + " MW");
export const fmtGWh = (mwh) => (!isNum(mwh) ? "—" : Math.abs(mwh) >= 1e6 ? nf1.format(mwh / 1e6) + " TWh" : Math.abs(mwh) >= 1000 ? nf0.format(mwh / 1000) + " GWh" : nf0.format(mwh) + " MWh");
const fmtT = (t) => (!isNum(t) ? "—" : t >= 1000 ? nf1.format(t / 1000) + " kt" : nf0.format(t) + " t");
const pct = (v, d = 0) => (isNum(v) ? (v * 100).toFixed(d) + "%" : "—");
const eur = (v) => (isNum(v) ? nf0.format(Math.round(v)) + " €/MWh" : "—");
const dayFmt = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const dayShort = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });
const dayNum = new Intl.DateTimeFormat("en-GB", { day: "numeric", timeZone: "UTC" });
const ymdDate = (ymd) => new Date(ymd + "T12:00:00Z");
export const dayLabel = (ymd) => dayFmt.format(ymdDate(ymd));
const monthFmt = new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
const monthLabel = (ym) => monthFmt.format(new Date(ym + "-15T12:00:00Z"));
const monthLong = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

let statusSrc = null;
export const setStatusSource = (client) => { statusSrc = client; };
function waitText(id, loading) {
  const s = statusSrc && statusSrc.status.get(id);
  if (s && !s.ok) return `REData did not answer (${s.error}). ${s.retryAt ? "Next try at " + madridHM(new Date(s.retryAt)) + "." : ""}`;
  return loading;
}

// --- top bar -----------------------------------------------------------------------------------------------
export function renderTopbar(S) {
  const chips = [];
  const chip = (cls, ic, lbl, val, sub, title) => chips.push(`<div class="yield ${cls}" title="${esc(title)}" tabindex="0"><span class="y-ic" aria-hidden="true">${ic}</span><span class="y-lbl">${lbl}</span><span class="y-val">${val}</span>${sub ? `<span class="y-sub">${sub}</span>` : ""}</div>`);
  if (S.demand) {
    const d = S.demand;
    if (S.isToday) {
      const dl = d.delta != null ? `${d.delta >= 0 ? "+" : "−"}${Math.abs(d.delta * 100).toFixed(1)}% vs fc` : "";
      chip(d.ageMin > 20 ? "stale" : "", "⚡", "Demand", fmtGW(d.mw), dl, `Electricity demand at ${madridHM(new Date(d.ts))} (REE real-time, 5-minute values). Forecast at that time: ${fmtGW(d.forecast)}.`);
    } else chip("", "⚡", "Peak demand", fmtGW(d.peak[1]), madridHM(new Date(d.peak[0])), "Highest 5-minute demand of the selected day (REE real-time demand).");
  } else chip("stale", "⚡", "Demand", "—", "", "Waiting for REE real-time demand");
  if (S.mix) chip("opt3", "🏭", S.mix.basis === "hour" ? "Generation" : "Gen. (day avg)", fmtGW(S.mix.totalMW), S.mix.basis === "hour" ? madridHM(new Date(S.mix.ts)) : "", S.mix.basis === "hour" ? "Generation in the latest hour REData serves." : "Average power over the day: REE's daily generation (MWh) divided by 24 h. Hourly generation is not served by the REData API at the moment." + (S.mix.provisional ? " Today's figure is REE's provisional value for the day." : ""));
  else chip("opt3 stale", "🏭", "Generation", "—", "", "Waiting for the REE balance");
  chip(S.renShare == null ? "stale" : "", "🌿", "Renewable", pct(S.renShare), "", "Renewable share of generation (REE balance: renewable / (renewable + non-renewable)).");
  chip("opt" + (S.co2 ? "" : " stale"), "☁️", "CO₂", S.co2 ? Math.round(S.co2.g) + " g/kWh" : "—", "", "Carbon intensity of generation: tonnes CO₂-eq of the day's non-renewable generation (REE) ÷ the day's total generation.");
  if (S.price && S.isToday && S.price.spotNow != null) chip("", "💰", "Spot", `${Math.round(S.price.spotNow)}<span class="y-unit"> €/MWh</span>`, S.price.pvpcNow != null ? `PVPC ${Math.round(S.price.pvpcNow)}` : "", "Day-ahead market price for the current quarter-hour, and the PVPC regulated household price for the current hour (REE).");
  else if (S.price && S.price.spotAvg != null) chip("", "💰", "Spot avg", eur(S.price.spotAvg), "", "Average day-ahead price of the selected day.");
  else chip("stale", "💰", "Spot", "—", "", "Waiting for REE market prices");
  if (S.exchange) {
    const v = S.exchange.avgMW;
    chip("opt2", "⚓", v < 0 ? "Net export" : "Net import", fmtGW(Math.abs(v)), "", "Net scheduled international exchange, average of the day (France, Portugal, Morocco, Andorra).");
  }
  $("yields").innerHTML = chips.join("");
}

export function renderClock(now, S, client, nextRefreshAt) {
  const mins = madridMinutes(now);
  const turn = Math.floor(mins / 5) + 1;
  const live = S && S.demand && S.isToday && S.demand.ageMin < 20;
  const nxt = Math.max(0, Math.round((nextRefreshAt - Date.now()) / 1000));
  $("turn").innerHTML = `<span class="live ${live ? "" : "off"}" title="${live ? "Live: demand data is less than 20 minutes old" : "Not live"}"></span><span class="turn-lbl">Turn</span><span class="turn-n">${turn}/288</span><b>${madridHMS(now)}</b>`;
  const cd = document.getElementById("countdown");
  if (cd) cd.textContent = `next check in ${Math.floor(nxt / 60)}:${String(nxt % 60).padStart(2, "0")}`;
}

// --- council (left) ---------------------------------------------------------------------------------------
export function renderCouncil(S, advice) {
  const prov = S.isToday;
  $("council-day").textContent = S.isToday ? "Today" : dayLabel(S.day);
  $("council-day").className = "p-badge";
  const mb = $("mix-block");
  mb.replaceChildren();
  if (S.mix) {
    const head = h("div", "mix-title");
    head.appendChild(h("h3", null, S.mix.basis === "hour" ? `Mix at ${madridHM(new Date(S.mix.ts))}` : S.isToday ? "Today's mix" : `Mix · ${dayLabel(S.day)}`));
    const stamp = S.balanceUpdate ? madridHM(new Date(S.balanceUpdate)) : null;
    const b = h("span", "p-badge" + (prov ? " prov" : ""), S.mix.basis === "hour" ? "hourly" : prov ? `provisional${stamp ? " · REE " + stamp : ""}` : "daily");
    b.title = prov ? `REE's provisional balance for the whole of today${stamp ? ", produced at " + stamp : ""}. It is a daily figure, not a live reading.` : "Daily balance from REE.";
    head.appendChild(b);
    mb.appendChild(head);
    const bar = h("div");
    segmentedBar(bar, TECHS.map((t) => ({ name: t.name, color: t.color, value: S.mix.gen[t.key] || 0, ink: t.key === "solar" || t.key === "otherren" || t.key === "wind" ? "#0b0b0b" : "#fff" })), { fmt: (v) => fmtGWh(v) });
    mb.appendChild(bar);
    const ul = h("ul", "mix-rows");
    for (const t of TECHS) {
      const li = h("li");
      const sw = h("span", "sw");
      sw.style.background = t.color;
      li.appendChild(sw);
      li.appendChild(h("span", "nm", t.short));
      li.appendChild(h("b", null, fmtGW(S.mix.avgMW[t.key] || 0)));
      li.title = `${t.name}: ${fmtGW(S.mix.avgMW[t.key] || 0)} average, ${pct(S.mix.share[t.key], 1)} of generation`;
      ul.appendChild(li);
    }
    mb.appendChild(ul);
    const stats = h("div", "mix-stats");
    const tile = (lbl, val, dl) => {
      const d = h("div", "stat-tile");
      d.appendChild(h("div", "lbl", lbl));
      d.appendChild(h("div", "val", val));
      if (dl) d.appendChild(h("div", "dl", dl));
      stats.appendChild(d);
    };
    tile("Renewable", pct(S.renShare), S.mix.lead ? `lead: ${S.mix.lead.short.toLowerCase()}` : "");
    tile("CO₂ intensity", S.co2 ? Math.round(S.co2.g) + " g/kWh" : "—", S.co2 ? fmtT(S.co2.t) + " CO₂" : "");
    const ex = S.exchange;
    tile(ex && ex.avgMW < 0 ? "Net export" : "Net import", ex ? fmtGW(Math.abs(ex.avgMW)) : "—", ex ? "scheduled avg" : "");
    mb.appendChild(stats);
  } else {
    mb.appendChild(h("p", "muted small", waitText("balance", "Waiting for the generation balance from REData…")));
  }
  const ul = $("advice");
  ul.replaceChildren();
  for (const a of advice) {
    const li = h("li");
    const ic = h("div", "adv-ic " + a.tone, a.icon);
    ic.setAttribute("aria-hidden", "true");
    li.appendChild(ic);
    const body = h("div");
    const role = h("div", "adv-role", a.role);
    const tone = { good: "✓ good news", warn: "! watch", bad: "▲ concern", info: "" }[a.tone];
    if (tone) role.appendChild(h("span", "adv-tone", tone));
    body.appendChild(role);
    body.appendChild(h("div", "adv-text", a.text));
    li.appendChild(body);
    ul.appendChild(li);
  }
  if (!advice.length) ul.appendChild(h("li", "muted small", "The council awaits the first dispatches from Red Eléctrica…"));
}

const FEEDS = [
  ["demand", "Demand (5-min)"], ["balance", "Daily balance"], ["prices", "Prices"], ["exchanges", "Exchanges"],
  ["co2", "CO₂"], ["link", "Balearic link"], ["hourly", "Hourly mix"],
];
export function renderFeed(client) {
  const parts = [];
  for (const [id, name] of FEEDS) {
    const s = client.status.get(id);
    if (!s) continue;
    const ok = s.ok;
    const col = ok ? "#0aac23" : s.stale ? "#fbb315" : id === "hourly" ? "#6b7280" : "#dc3c3d";
    const when = ok && s.at ? madridHM(new Date(s.at)) : id === "hourly" && !ok ? "not served" : "failed";
    parts.push(`<span title="${esc(ok ? "OK" : s.error || "")}"><i class="dot" style="background:${col}"></i>${esc(name)} <span class="muted">${esc(when)}</span></span>`);
  }
  $("feed").innerHTML = `<div style="display:flex;flex-wrap:wrap;gap:2px 10px">${parts.join("")}</div><div style="margin-top:4px">Fuente: Red Eléctrica (REData) · <span id="countdown"></span> · <a data-about="feeds">feed status</a></div>`;
}

// --- ledger (right) ---------------------------------------------------------------------------------------
const tableMode = new Set();
export function initLedger(onToggle) {
  document.querySelectorAll(".tbl-toggle").forEach((b) => {
    b.addEventListener("click", () => {
      const k = b.dataset.for;
      if (tableMode.has(k)) tableMode.delete(k);
      else tableMode.add(k);
      b.setAttribute("aria-pressed", String(tableMode.has(k)));
      b.textContent = tableMode.has(k) ? "📈 Chart" : "⊞ Table";
      onToggle();
    });
  });
}

const dayStart = (ymd) => Date.parse(ymd + "T00:00:00" + madridOffset(ymd));
function madridOffset(ymd) {
  // Europe/Madrid offset for the given date at noon
  const d = new Date(ymd + "T12:00:00Z");
  const hh = +new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", hour: "2-digit", hourCycle: "h23" }).format(d);
  const off = hh - 12;
  return (off >= 0 ? "+" : "-") + String(Math.abs(off)).padStart(2, "0") + ":00";
}
export { dayStart };

export function renderLedger(S, onPickDay) {
  $("ledger-day").textContent = S.isToday ? "Today" : dayLabel(S.day);
  const x0 = dayStart(S.day), x1 = x0 + 24 * 3600000;
  // demand
  const dc = $("chart-demand");
  $("demand-legend").replaceChildren(legend([{ name: "Real", color: C.real }, { name: "Forecast (REE)", color: C.forecast, dash: true }]));
  if (S.demand) {
    const d = S.demand.series;
    $("demand-sub").textContent = S.isToday ? `${fmtGW(S.demand.mw)} at ${madridHM(new Date(S.demand.ts))}` : `peak ${fmtGW(S.demand.peak[1])}`;
    if (tableMode.has("demand")) {
      const rows = [];
      for (let hh = 0; hh < 24; hh++) {
        const ts = x0 + hh * 3600000;
        const at = (s) => { const p = s.find((q) => q[0] === ts); return p ? fmtGW(p[1], 2) : "—"; };
        rows.push([String(hh).padStart(2, "0") + ":00", at(d.real), at(d.forecast), at(d.scheduled)]);
      }
      const w = h("div", "tbl-wrap");
      w.appendChild(table(["Time", "Real", "Forecast", "Scheduled"], rows));
      dc.replaceChildren(w);
    } else {
      lineChart(dc, {
        title: "Demand: real vs forecast, GW", x0, x1, height: 150,
        series: [
          { key: "real", name: "Real", color: C.real, points: d.real, width: 2 },
          { key: "forecast", name: "Forecast", color: C.forecast, dash: true, points: d.forecast, width: 1.5 },
        ],
        nowSeries: S.isToday ? "real" : null, now: S.isToday ? S.demand.ts : null,
        fmt: (v) => (v / 1000).toFixed(0), fmtLong: (v) => fmtGW(v, 2), zero: false,
        extra: (ts) => { const p = d.scheduled.find((q) => q[0] === ts); return p ? [{ value: fmtGW(p[1], 2), label: "Scheduled" }] : []; },
      });
    }
  } else {
    $("demand-sub").textContent = "";
    dc.replaceChildren(h("p", "muted small", waitText(S.isToday ? "demand" : "demand-" + S.day, "Loading REE real-time demand…")));
  }
  // prices
  const pc = $("chart-price");
  $("price-legend").replaceChildren(legend([{ name: "Day-ahead spot (15 min)", color: C.spot }, { name: "PVPC household (hourly)", color: C.pvpc }]));
  if (S.price && (S.price.spot.length || S.price.pvpc.length)) {
    $("price-sub").textContent = S.isToday && S.price.spotNow != null ? `€/MWh · spot now ${Math.round(S.price.spotNow)}` : `€/MWh · spot avg ${Math.round(S.price.spotAvg)}`;
    if (tableMode.has("price")) {
      const rows = [];
      for (let hh = 0; hh < 24; hh++) {
        const ts = x0 + hh * 3600000;
        const sp = S.price.spot.filter((p) => p[0] >= ts && p[0] < ts + 3600000);
        const pv = S.price.pvpc.find((p) => p[0] === ts);
        rows.push([String(hh).padStart(2, "0") + ":00", sp.length ? (sp.reduce((a, p) => a + p[1], 0) / sp.length).toFixed(1) : "—", pv ? pv[1].toFixed(1) : "—"]);
      }
      const w = h("div", "tbl-wrap");
      w.appendChild(table(["Hour", "Spot (avg of 15-min)", "PVPC"], rows));
      pc.replaceChildren(w);
    } else {
      lineChart(pc, {
        title: "Electricity prices, €/MWh", x0, x1, height: 140,
        series: [
          { key: "spot", name: "Spot", color: C.spot, points: S.price.spot, step: true, stepMs: 900000, width: 2 },
          { key: "pvpc", name: "PVPC", color: C.pvpc, points: S.price.pvpc, step: true, stepMs: 3600000, width: 2 },
        ],
        now: S.isToday ? S.now.getTime() : null, fmt: (v) => nf0.format(v), fmtLong: (v) => v.toFixed(2) + " €/MWh", zero: true, nTicks: 5,
      });
    }
  } else {
    $("price-sub").textContent = "€/MWh";
    pc.replaceChildren(h("p", "muted small", S.price ? "No prices published for this day." : waitText(S.isToday ? "prices" : "prices-" + S.day, "Loading REE market prices…")));
  }
  // trade & storage (ranked bars)
  const tr = $("trade-rows");
  tr.replaceChildren();
  if (S.exchange) {
    const rows = BORDER_KEYS.map((b) => [b, S.exchange.borders[b].avgMW]);
    if (S.link) rows.push(["baleares", S.link.avgMW]);
    rows.sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
    const max = Math.max(1, ...rows.map((r) => Math.abs(r[1])));
    const NAMES = { francia: "France", portugal: "Portugal", marruecos: "Morocco", andorra: "Andorra", baleares: "Balearic link" };
    for (const [b, v] of rows) {
      const row = h("button", "trow");
      row.dataset.border = b;
      const out = v < 0;
      row.title = `${NAMES[b]}: ${b === "baleares" ? (out ? "peninsula → islands" : "islands → peninsula") : out ? "net export" : "net import"} ${fmtGW(Math.abs(v), 2)} (day average). Click for 8 days.`;
      row.appendChild(h("span", "tname", NAMES[b]));
      const track = h("span", "ttrack");
      const bar = h("span", "tbar");
      bar.style.width = Math.max(1.5, (Math.abs(v) / max) * 100) + "%";
      bar.style.background = Math.abs(v) < 5 ? "#5a6270" : out ? C.exp : C.imp;
      track.appendChild(bar);
      row.appendChild(track);
      row.appendChild(h("b", "tval", Math.abs(v) < 5 ? "idle" : fmtGW(Math.abs(v), 2)));
      row.appendChild(h("span", "tdir", Math.abs(v) < 5 ? "" : b === "baleares" ? (out ? "to islands" : "to mainland") : out ? "export" : "import"));
      tr.appendChild(row);
    }
    if (S.balance && S.balance.pumpUse != null) {
      const p = h("div", "small muted");
      p.style.marginTop = "6px";
      p.textContent = `🔋 Pumped storage: ${fmtGWh(Math.abs(S.balance.pumpUse))} pumped, ${fmtGWh(S.balance.pumpGen || 0)} returned${S.isToday ? " (provisional)" : ""}.`;
      tr.appendChild(p);
    }
  } else tr.appendChild(h("p", "muted small", waitText("exchanges", "Loading REE scheduled exchanges…")));
  // 8 days of generation
  const mc = $("chart-mix");
  if (S.history.length) {
    const cols = S.history.map((x) => ({
      key: x.day, label: x.day === S.today ? "Today" : dayShort.format(ymdDate(x.day)), sub: `🌿${Math.round(x.ren * 100)}%`,
      values: x.mix.gen, note: x.day === S.today ? "Today: provisional daily value" : dayLabel(x.day),
    }));
    if (tableMode.has("mix")) {
      const rows = S.history.map((x) => [x.day === S.today ? "Today" : dayLabel(x.day), ...TECHS.map((t) => nf0.format((x.mix.gen[t.key] || 0) / 1000)), pct(x.ren), x.co2g != null ? Math.round(x.co2g) : "—"]);
      const w = h("div", "tbl-wrap");
      w.appendChild(table(["Day", ...TECHS.map((t) => t.short), "Ren.", "g/kWh"], rows));
      mc.replaceChildren(w);
    } else {
      stackedColumns(mc, cols, TECHS, { title: "Generation by technology, last 8 days, GWh", selected: S.day, onPick: onPickDay, sub: true, height: 178, fmt: (v) => nf0.format(v / 1000), fmtLong: (v) => fmtGWh(v) });
    }
    $("mix-legend").replaceChildren(legend(TECHS.map((t) => ({ name: t.short, color: t.color })), "rect"));
    $("mix-note").textContent = "Click a day to replay it on the map. Daily energy from REE's balance; REData does not serve hourly generation right now.";
  } else mc.replaceChildren(h("p", "muted small", waitText("balance", "Loading the REE daily balance…")));
}

// --- dock --------------------------------------------------------------------------------------------------
export const LENSES = [
  { id: null, name: "Grid", ic: "🗺️", key: "1" },
  { id: "dominant", name: "Top source", ic: "👑", key: "2" },
  { id: "renew", name: "Renewables", ic: "🌿", key: "3" },
  { id: "self", name: "Self-supply", ic: "⚖️", key: "4" },
];
export const LAYERS = [
  { id: "plants", name: "Plants", ic: "🏭", key: "P" },
  { id: "fields", name: "Fields", ic: "🌬️", key: "F" },
  { id: "trade", name: "Trade", ic: "⚓", key: "T" },
];
export function renderDock(state, days, today, on) {
  const L = $("dock-layers");
  L.replaceChildren();
  for (const l of LAYERS) {
    const b = h("button", "dock-btn");
    b.setAttribute("aria-pressed", String(!state.hide.has(l.id)));
    b.title = `${l.name} on/off (${l.key})`;
    b.appendChild(h("span", "ic", l.ic));
    b.appendChild(h("span", null, l.name));
    b.addEventListener("click", () => on.layer(l.id));
    L.appendChild(b);
  }
  const N = $("dock-lenses");
  N.replaceChildren();
  for (const l of LENSES) {
    const b = h("button", "dock-btn");
    b.setAttribute("aria-pressed", String(state.lens === l.id));
    b.title = `${l.name} lens (${l.key})`;
    b.appendChild(h("span", "ic", l.ic));
    b.appendChild(h("span", null, l.name));
    b.addEventListener("click", () => on.lens(l.id));
    N.appendChild(b);
  }
  const D = $("dock-days");
  D.replaceChildren();
  for (const d of days) {
    const b = h("button", "dock-btn" + (d === today ? " today" : ""));
    b.setAttribute("aria-pressed", String(state.day === d));
    b.title = (d === today ? "Today (live)" : dayLabel(d)) + " — , and . step days";
    b.appendChild(h("span", "ic", d === today ? "●" : dayNum.format(ymdDate(d))));
    b.appendChild(h("span", null, d === today ? "Live" : dayShort.format(ymdDate(d))));
    b.addEventListener("click", () => on.day(d));
    D.appendChild(b);
  }
}

// --- lens legend ---------------------------------------------------------------------------------------------
let gridLegendClosed = matchMedia("(max-width: 760px)").matches; // phones: start without it, the map is small
export function renderLegend(lens, hoverValue) {
  const el = $("legend");
  if (!lens) {
    if (gridLegendClosed) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = `<div class="lg-title">Reading the grid <span><a class="small" data-about="map">more</a> <button class="icon-btn small" data-hide-legend aria-label="Hide this legend">✕</button></span></div>
      <div class="lg-cats">${["nuclear", "gas", "hydro", "solar", "wind"].map((k) => `<span><i style="background:${TECH[k].color}"></i>${esc(TECH[k].short)}</span>`).join("")}
      <span><i style="background:var(--export)"></i>Spain exports</span><span><i style="background:var(--import)"></i>Spain imports</span></div>
      <div class="lg-unit" style="margin:5px 0 0">Buildings glow, and their bar fills, with their technology's national output: nuclear by utilisation, the rest by share of generation. Dots on the routes carry power from seller to buyer.</div>`;
    el.querySelector("[data-hide-legend]").addEventListener("click", () => { gridLegendClosed = true; el.hidden = true; });
    return;
  }
  el.hidden = false;
  if (lens.categories) {
    const present = new Set(lens.present || []);
    el.innerHTML = `<div class="lg-title">${esc(lens.title)}<a class="small" data-about="map">how?</a></div><div class="lg-unit">${esc(lens.unit)}</div>
      <div class="lg-cats">${lens.categories.filter((c, i) => present.has(i)).map((c) => `<span><i style="background:${c.color}"></i>${esc(c.name)}</span>`).join("")}</div>`;
    return;
  }
  const stops = lens.ramp.map((c, i) => `${c} ${(i / (lens.ramp.length - 1)) * 100}%`).join(",");
  let marker = "";
  if (isNum(hoverValue)) {
    const t = Math.max(0, Math.min(1, (hoverValue - lens.domain[0]) / (lens.domain[1] - lens.domain[0])));
    marker = `<div class="lg-marker" style="left:${(t * 100).toFixed(1)}%"></div>`;
  }
  el.innerHTML = `<div class="lg-title">${esc(lens.title)}<a class="small" data-about="map">how?</a></div><div class="lg-unit">${esc(lens.unit)}</div>
    <div class="lg-bar" style="background:linear-gradient(90deg,${stops})">${marker}</div>
    <div class="lg-ticks">${lens.ticks.map((t) => `<span>${esc(t)}</span>`).join("")}</div>`;
}

// --- detail panels -------------------------------------------------------------------------------------------
function head(color, glyph, title, sub) {
  return `<div class="d-head" style="--cc:${color}"><div class="d-crest" aria-hidden="true">${glyph}</div><div class="d-titles"><h2>${esc(title)}</h2><div class="d-sub">${sub}</div></div><button class="icon-btn" data-close aria-label="Close details">✕</button></div>`;
}

export function plantPanel(p, S, ctx) {
  const t = TECH[p.tech];
  const m = S.mix;
  const out = m ? m.avgMW[p.tech] : null;
  const share = m ? m.share[p.tech] : null;
  const typeName = { nuclear: "Nuclear power station", gas: "Combined-cycle gas plant", hydro: "Hydroelectric plant", solar: "Solar power station" }[p.tech];
  const nat = p.tech === "nuclear" && m && ctx.nuclearMW
    ? `<div class="lbl">Fleet utilisation ${S.isToday ? "today" : dayLabel(S.day)}</div><div class="meter"><span style="width:${Math.min(100, m.nuclearCF * 100).toFixed(1)}%;background:${t.color}"></span></div><div class="small">${pct(m.nuclearCF)} of the ${fmtGW(ctx.nuclearMW)} of nuclear capacity on the map (the sum of the five sites).</div>`
    : `<div class="lbl">Share of Spain's generation</div><div class="meter"><span style="width:${Math.min(100, (share || 0) * 100).toFixed(1)}%;background:${t.color}"></span></div>`;
  return `${head(t.color, t.glyph, p.name, `${typeName} · ${esc(provinceName(ctx, p.province))}`)}
  <section><dl class="stats">
    <div class="stat"><dt>Capacity (Wikidata)</dt><dd>${nf0.format(p.mw)} MW</dd></div>
    <div class="stat"><dt>In service</dt><dd>${esc(p.detail || "—")}</dd></div>
  </dl></section>
  <section><h4>${esc(t.name)} nationally <span class="muted">${S.mix ? (S.mix.basis === "hour" ? "latest hour" : S.isToday ? "today, provisional daily average" : dayLabel(S.day) + ", daily average") : ""}</span></h4>
    <div class="big">${fmtGW(out)}</div><div class="lbl">${pct(share, 1)} of generation · ${fmtGWh(m ? m.gen[p.tech] : null)} in the day</div>
    ${nat}
  </section>
  <section><h4>${esc(t.name)} output, last 8 days <span class="muted">GWh/day</span></h4><div class="chart" id="plant-hist"></div></section>
  <div class="d-foot">REData reports output per technology, not per plant, so this building glows with the whole ${esc(t.name.toLowerCase())} fleet. ${p.wikidata ? `<a href="https://www.wikidata.org/wiki/${esc(p.wikidata)}" target="_blank" rel="noopener">Wikidata ${esc(p.wikidata)}</a>` : ""}</div>`;
}

export function renderTechHistory(container, S, tech) {
  const t = TECH[tech];
  if (!container || !S.history.length) return;
  stackedColumns(container, S.history.map((x) => ({ key: x.day, label: x.day === S.today ? "Today" : dayShort.format(ymdDate(x.day)), values: { [tech]: x.mix.gen[tech] || 0 }, note: `${pct(x.mix.share[tech], 1)} of generation` })), [t], { selected: S.day, height: 120, fmt: (v) => nf0.format(v / 1000), fmtLong: (v) => fmtGWh(v) });
}

function provinceName(ctx, id) {
  const p = ctx.world.provinces.find((q) => q.id === id);
  return p ? p.name.split("/")[0] : "";
}

export function fieldPanel(f, S, ctx) {
  const t = TECH[f.tech];
  const c = ctx.world.communities.find((q) => q.id === f.ccaa);
  const reg = ctx.regions.regions[f.ccaa];
  const months = reg ? Object.keys(reg.months).sort().slice(-12) : [];
  const own = months.reduce((a, m) => a + (reg.months[m].gen[f.tech] || 0), 0);
  let nat = 0;
  for (const r of Object.values(ctx.regions.regions)) {
    const ms = Object.keys(r.months).sort().slice(-12);
    nat += ms.reduce((a, m) => a + (r.months[m].gen[f.tech] || 0), 0);
  }
  const n = ctx.fields.items.filter((q) => q.ccaa === f.ccaa && q.tech === f.tech).length;
  return `${head(t.color, t.glyph, `${t.name} fields of ${c ? c.name : ""}`, `Symbolic: one glyph per ~${ctx.fields.twh_per_glyph} TWh a year`)}
  <section><dl class="stats">
    <div class="stat"><dt>${esc(c ? c.name : "")}, last 12 months</dt><dd>${fmtGWh(own)}</dd></div>
    <div class="stat"><dt>Share of Spain's ${esc(t.name.toLowerCase())}</dt><dd>${pct(nat ? own / nat : null, 1)}</dd></div>
    <div class="stat"><dt>Glyphs on the map</dt><dd>${n}</dd></div>
    <div class="stat"><dt>Period</dt><dd>${months.length ? monthLabel(months[0]) + " – " + monthLabel(months[months.length - 1]) : "—"}</dd></div>
  </dl></section>
  <section><h4>${esc(t.name)} nationally <span class="muted">${S.isToday ? "today, provisional daily average" : dayLabel(S.day)}</span></h4>
    <div class="big">${fmtGW(S.mix ? S.mix.avgMW[f.tech] : null)}</div><div class="lbl">${pct(S.mix ? S.mix.share[f.tech] : null, 1)} of generation</div></section>
  <div class="d-foot">REData has no per-farm data. These glyphs show where ${esc(t.name.toLowerCase())} comes from, by community (REData regional monthly data), placed on ${f.tech === "wind" ? "the community's high and rugged hexes" : "the community's flat open land"}. <a data-ccaa="${esc(f.ccaa)}">Open ${esc(c ? c.name : "")}</a></div>`;
}

export function communityPanel(cid, S, ctx, live) {
  const c = ctx.world.communities.find((q) => q.id === cid);
  const reg = ctx.regions.regions[cid];
  let body = "";
  if (reg) {
    const months = Object.keys(reg.months).sort();
    const last12 = months.slice(-12);
    const lm = months[months.length - 1];
    const latest = reg.months[lm];
    const m = mixOf(latest.gen);
    const gen12 = last12.reduce((a, k) => a + (reg.months[k].total || 0), 0);
    const dem12 = last12.reduce((a, k) => a + (reg.months[k].demand || 0), 0);
    const ren12 = last12.reduce((a, k) => a + TECHS.filter((t) => t.renewable).reduce((b, t) => b + (reg.months[k].gen[t.key] || 0), 0), 0);
    const tot12 = last12.reduce((a, k) => a + TECHS.reduce((b, t) => b + Math.max(0, reg.months[k].gen[t.key] || 0), 0), 0);
    const self = dem12 > 0 ? gen12 / dem12 : null;
    body += `<section><h4>${esc(monthLong.format(new Date(lm + "-15T12:00:00Z")))} <span class="muted">latest month REData has for this community</span></h4>
      <div id="ccaa-seg"></div>
      <dl class="stats" style="margin-top:8px">
        <div class="stat"><dt>Top source</dt><dd>${esc(m.lead.glyph)} ${esc(m.lead.name)} · ${pct(m.share[m.lead.key])}</dd></div>
        <div class="stat"><dt>Generation</dt><dd>${fmtGWh(latest.total)}</dd></div>
        <div class="stat"><dt>Demand</dt><dd>${fmtGWh(latest.demand)}</dd></div>
        <div class="stat"><dt>Renewable share</dt><dd>${pct(m.ren)}</dd></div>
      </dl></section>
      <section><h4>Last 12 months <span class="muted">${esc(monthLabel(last12[0]))} – ${esc(monthLabel(lm))}</span></h4>
      <dl class="stats">
        <div class="stat"><dt>Self-sufficiency</dt><dd>${self != null ? pct(self) : "—"} <span class="muted small">${self == null ? "" : self >= 1.05 ? "exporter" : self <= 0.95 ? "importer" : "balanced"}</span></dd></div>
        <div class="stat"><dt>Renewable share</dt><dd>${pct(tot12 ? ren12 / tot12 : null)}</dd></div>
        <div class="stat"><dt>Generation</dt><dd>${fmtGWh(gen12)}</dd></div>
        <div class="stat"><dt>Demand</dt><dd>${fmtGWh(dem12)}</dd></div>
      </dl>
      <div class="chart" id="ccaa-months" style="margin-top:8px"></div><div id="ccaa-legend"></div></section>`;
  } else body += `<section><p class="muted">REData did not return regional data for ${esc(c ? c.name : cid)} when this site's data was built.</p></section>`;
  if (live) body += `<section id="ccaa-live"><h4>Today in the ${esc(live.name)} system <span class="muted">REE daily balance, provisional</span></h4><div class="muted small">Loading…</div></section>`;
  return `${head(c ? c.color : "#888", "⚑", c ? c.full || c.name : cid, "Autonomous community · regional figures from REData (monthly)")}${body}
  <div class="d-foot">Regional data: REData <code>generacion/estructura-generacion</code> and <code>demanda/evolucion</code> with <code>geo_limit=ccaa</code>, monthly. REData publishes regions with a delay of a few months; it does not serve live regional figures.</div>`;
}

export function renderCommunityCharts(cid, ctx) {
  const reg = ctx.regions.regions[cid];
  if (!reg) return;
  const months = Object.keys(reg.months).sort();
  const lm = months[months.length - 1];
  const seg = $("ccaa-seg");
  if (seg) segmentedBar(seg, TECHS.map((t) => ({ name: t.name, color: t.color, value: reg.months[lm].gen[t.key] || 0, ink: t.key === "solar" || t.key === "otherren" || t.key === "wind" ? "#0b0b0b" : "#fff" })), { fmt: fmtGWh });
  const mc = $("ccaa-months");
  if (mc) {
    const last12 = months.slice(-12);
    stackedColumns(mc, last12.map((k) => ({ key: k, label: monthFmt.format(new Date(k + "-15T12:00:00Z")).slice(0, 3), values: reg.months[k].gen, note: monthLong.format(new Date(k + "-15T12:00:00Z")) })), TECHS, { height: 150, fmt: (v) => nf0.format(v / 1000), fmtLong: fmtGWh });
    const present = TECHS.filter((t) => last12.some((k) => (reg.months[k].gen[t.key] || 0) > 0));
    $("ccaa-legend").replaceChildren(legend(present.map((t) => ({ name: t.short, color: t.color })), "rect"));
  }
}

export function renderLiveSystem(el, bal, S) {
  if (!el) return;
  const d = bal && bal.days[S.day];
  if (!d) {
    el.innerHTML = `<h4>Selected day in this system</h4><p class="muted small">No daily balance for this system and day from REData.</p>`;
    return;
  }
  const m = mixOf(d.gen);
  el.innerHTML = `<h4>${S.isToday ? "Today" : esc(dayLabel(S.day))} in this system <span class="muted">REE daily balance${S.isToday ? ", provisional" : ""}</span></h4><div id="live-seg"></div>
    <dl class="stats" style="margin-top:8px">
      <div class="stat"><dt>Generation</dt><dd>${fmtGWh(m.total)} · ${fmtGW(m.total / 24)} avg</dd></div>
      <div class="stat"><dt>Demand</dt><dd>${fmtGWh(d.demand)}</dd></div>
      <div class="stat"><dt>Renewable share</dt><dd>${pct(d.ren != null && d.ren + d.nonren > 0 ? d.ren / (d.ren + d.nonren) : m.ren)}</dd></div>
      <div class="stat"><dt>Top source</dt><dd>${esc(m.lead.name)} · ${pct(m.share[m.lead.key])}</dd></div>
      ${d.link != null ? `<div class="stat"><dt>From the peninsula (link)</dt><dd>${fmtGWh(d.link)}</dd></div>` : ""}
    </dl>`;
  segmentedBar(el.querySelector("#live-seg"), TECHS.map((t) => ({ name: t.name, color: t.color, value: m.gen[t.key] || 0, ink: t.key === "solar" || t.key === "otherren" || t.key === "wind" ? "#0b0b0b" : "#fff" })), { fmt: fmtGWh });
}

const BORDER_INFO = {
  francia: "France: lines across the western and central Pyrenees and the Santa Llogaia–Baixàs HVDC link in Catalonia.",
  portugal: "Portugal: a dozen lines from Galicia to Andalucía; the Iberian market usually clears both countries at the same price.",
  marruecos: "Morocco: two submarine AC cables under the Strait of Gibraltar, Tarifa – Fardioua.",
  andorra: "Andorra: lines from Catalonia (Adrall) into the Principality.",
};
export function borderPanel(key, S, ctx, R) {
  const b = ctx.links.borders[key];
  const corridors = ctx.links.links.filter((l) => l.border === key);
  if (key === "baleares") {
    const v = S.link;
    return `${head(b.color, "⚓", "Balearic link", "Submarine HVDC cable Morvedre (Valencia) – Santa Ponsa (Mallorca)")}
    <section><h4>${S.isToday ? "Today" : esc(dayLabel(S.day))} <span class="muted">REE daily balance${S.isToday ? ", provisional" : ""}</span></h4>
    <div class="big">${v ? fmtGW(Math.abs(v.avgMW)) : "—"}</div><div class="lbl">${v ? (v.avgMW < 0 ? "average flow from the peninsula to the islands" : "average flow from the islands to the peninsula") : "no data"} · ${v ? fmtGWh(Math.abs(v.mwh)) : ""} in the day</div></section>
    <section><h4>Last 8 days <span class="muted">GWh/day to the islands</span></h4><div class="chart" id="border-hist"></div></section>
    <div class="d-foot">REData widget <code>intercambios/enlace-baleares</code> (negative = peninsula → Balearics).</div>`;
  }
  const v = S.exchange && S.exchange.borders[key];
  return `${head(b.color, "⚓", b.name, "International interconnection · scheduled exchanges")}
  <section><h4>${S.isToday ? "Today" : esc(dayLabel(S.day))} <span class="muted">scheduled, daily average</span></h4>
    <div class="big" style="color:${v && v.avgMW < 0 ? "var(--export)" : "var(--import)"}">${v ? (Math.abs(v.avgMW) < 5 ? "Idle" : (v.avgMW < 0 ? "Export " : "Import ") + fmtGW(Math.abs(v.avgMW), 2)) : "—"}</div>
    <dl class="stats" style="margin-top:6px">
      <div class="stat"><dt>Spain → ${esc(b.name)}</dt><dd>${v ? fmtGWh(Math.abs(v.exp)) : "—"}</dd></div>
      <div class="stat"><dt>${esc(b.name)} → Spain</dt><dd>${v ? fmtGWh(Math.abs(v.imp)) : "—"}</dd></div>
    </dl></section>
  <section><h4>Last 8 days <span class="muted">net export, GWh/day</span></h4><div class="chart" id="border-hist"></div><div id="border-legend"></div></section>
  <section><h4>Corridors drawn</h4><ul class="small" style="margin:0;padding-left:18px">${corridors.map((l) => `<li>${esc(l.name)}</li>`).join("")}</ul><p class="small muted">${esc(BORDER_INFO[key] || "")}</p></section>
  <div class="d-foot">REData widget <code>intercambios/todas-fronteras-programados</code> (daily scheduled programmes per border). Physical flows and per-line data (<code>frontera-fisicos</code>, <code>lineas-*</code>) returned errors when this was built, and hourly values are not served, so the route shows the day's average split evenly across corridors.</div>`;
}

export function renderBorderHistory(key, S, R) {
  const el = $("border-hist");
  if (!el) return;
  const days = Object.keys((key === "baleares" ? R.link : R.exchanges)?.days || {}).sort();
  const rows = days.map((d) => {
    const v = key === "baleares" ? R.link.days[d] : R.exchanges.days[d][key] ? R.exchanges.days[d][key].net : null;
    const val = v == null ? null : -v; // positive = flow out of the peninsula
    return { key: d, label: d === S.today ? "Today" : dayShort.format(ymdDate(d)), value: val, color: val >= 0 ? C.exp : C.imp, note: val >= 0 ? (key === "baleares" ? "to the islands" : "net export") : (key === "baleares" ? "to the peninsula" : "net import") };
  });
  divergingBars(el, rows, { selected: S.day, height: 140, fmt: (v) => nf0.format(v / 1000), fmtLong: (v) => fmtGWh(Math.abs(v)) });
  const lg = $("border-legend");
  if (lg) lg.replaceChildren(legend([{ name: "Net export", color: C.exp }, { name: "Net import", color: C.imp }], "rect"));
}

// --- tooltips for the map ---------------------------------------------------------------------------------
export function plantTip(p, S, ctx) {
  const t = TECH[p.tech];
  const rows = [{ color: t.color, swatch: "rect", value: nf0.format(p.mw) + " MW", label: "capacity" }];
  if (S.mix) rows.push({ value: fmtGW(S.mix.avgMW[p.tech]), label: `${t.name.toLowerCase()} nationally · ${pct(S.mix.share[p.tech])}` });
  if (p.tech === "nuclear" && S.mix && S.mix.nuclearCF != null) rows.push({ value: pct(S.mix.nuclearCF), label: "fleet utilisation" });
  return tipNode(p.name, rows, "Click for details");
}
export function fieldTip(f, S, ctx) {
  const t = TECH[f.tech];
  const c = ctx.world.communities.find((q) => q.id === f.ccaa);
  return tipNode(`${t.name} · ${c ? c.name : ""}`, [{ color: t.color, swatch: "rect", value: S.mix ? fmtGW(S.mix.avgMW[f.tech]) : "—", label: "nationally" }], "Symbolic field: count ∝ the community's output");
}
export function borderTip(key, S, ctx) {
  const b = ctx.links.borders[key];
  if (key === "baleares") {
    const v = S.link;
    return tipNode("Balearic link", [{ value: v ? fmtGW(Math.abs(v.avgMW)) : "—", label: v ? (v.avgMW < 0 ? "to the islands (day avg)" : "to the peninsula") : "" }], "Click for 8 days");
  }
  const v = S.exchange && S.exchange.borders[key];
  return tipNode(b.name, v ? [
    { color: C.exp, swatch: "rect", value: fmtGWh(Math.abs(v.exp)), label: "scheduled export" },
    { color: C.imp, swatch: "rect", value: fmtGWh(Math.abs(v.imp)), label: "scheduled import" },
    { value: fmtGW(Math.abs(v.avgMW), 2), label: v.avgMW < 0 ? "net export, day average" : "net import, day average" },
  ] : [{ value: "—", label: "no data" }], "Click for 8 days");
}
export function cellTip(ccaaIdx, ctx, lens) {
  const c = ctx.world.communities[ccaaIdx];
  if (!c) return null;
  const reg = ctx.regions.regions[c.id];
  const rows = [];
  if (reg) {
    const s = ctx.regionStats[c.id];
    if (s) {
      rows.push({ color: TECH[s.lead].color, swatch: "rect", value: `${TECH[s.lead].name} ${pct(s.leadShare)}`, label: `top source, ${monthLabel(s.month)}` });
      rows.push({ value: pct(s.ren12), label: "renewable, 12 months" });
      if (s.self12 != null) rows.push({ value: pct(s.self12), label: "self-sufficiency, 12 months" });
    }
  }
  return tipNode(c.name, rows, "Click for regional figures");
}

// --- about & help --------------------------------------------------------------------------------------------
export function initModals(ctx) {
  const about = $("about"), help = $("help");
  const card = help.querySelector(".help-card");
  card.innerHTML = `<button class="close icon-btn" data-close aria-label="Close help">✕</button><h2 id="help-title">Controls</h2>
    <table class="tbl keys">
    <tr><td>Drag · arrow keys</td><td>Pan</td></tr>
    <tr><td>Scroll · pinch · <kbd>+</kbd> <kbd>−</kbd></td><td>Zoom</td></tr>
    <tr><td>Click a plant, field or trade banner</td><td>Details</td></tr>
    <tr><td>Click land</td><td>Regional figures for the community</td></tr>
    <tr><td><kbd>1</kbd>–<kbd>4</kbd></td><td>Lenses: grid, top source, renewables, self-supply</td></tr>
    <tr><td><kbd>P</kbd> <kbd>F</kbd> <kbd>T</kbd></td><td>Plants, wind/solar fields, trade routes on or off</td></tr>
    <tr><td><kbd>,</kbd> <kbd>.</kbd> · <kbd>N</kbd></td><td>Previous / next day · back to live</td></tr>
    <tr><td><kbd>0</kbd></td><td>Whole country</td></tr>
    <tr><td><kbd>I</kbd> · <kbd>?</kbd></td><td>About &amp; sources · this help</td></tr>
    <tr><td><kbd>Esc</kbd></td><td>Close panels</td></tr>
    </table>
    <p class="small muted">Animations follow your system's reduced-motion setting. The view, lens, day and selection are kept in the URL.</p>`;
  const nav = $("about-nav"), body = $("about-body");
  const pages = ABOUT_PAGES;
  let current = "overview";
  const show = (id) => {
    current = pages[id] ? id : "overview";
    nav.innerHTML = Object.entries(pages).map(([k, p]) => `<button data-page="${k}" class="${k === current ? "on" : ""}">${p.title}</button>`).join("");
    body.innerHTML = pages[current].html(ctx);
    body.scrollTop = 0;
  };
  nav.addEventListener("click", (e) => { const b = e.target.closest("[data-page]"); if (b) show(b.dataset.page); });
  const mk = (modal, onOpen) => ({
    open(arg) { if (onOpen) onOpen(arg); modal.hidden = false; modal.querySelector(".close").focus(); },
    close() { modal.hidden = true; },
    isOpen: () => !modal.hidden,
  });
  const A = mk(about, (id) => show(id || current));
  const Hh = mk(help);
  for (const [m, o] of [[about, A], [help, Hh]]) m.addEventListener("click", (e) => { if (e.target === m || e.target.closest("[data-close]")) o.close(); });
  return { about: A, help: Hh, refresh: () => { if (!about.hidden) show(current); } };
}

const code = (s) => `<code>${esc(s)}</code>`;
const ABOUT_PAGES = {
  overview: {
    title: "Overview",
    html: () => `<h2>La Red</h2>
      <p>Spain's electricity system, live, shown as the overview screen of a power-plant strategy game. Demand is the population to be supplied, power plants are buildings that glow with their technology's output, interconnectors are trade routes, and the council of advisors reads the numbers out loud.</p>
      <p>Every number comes from <b>Red Eléctrica de España (REE)</b> through its public <a href="https://www.ree.es/es/apidatos" target="_blank" rel="noopener">REData API</a>, fetched directly by your browser. Nothing is simulated: when a figure is not available, the screen says so instead of guessing.</p>
      <h3>How "live" is it?</h3>
      <ul>
        <li><b>Live (5 minutes):</b> national demand, real vs REE's forecast (${code("demanda/demanda-tiempo-real")}).</li>
        <li><b>Live (published day-ahead):</b> spot prices per quarter-hour and the PVPC household price per hour (${code("mercados/precios-mercados-tiempo-real")}).</li>
        <li><b>Daily:</b> generation by technology, renewable share, pumped storage, CO₂ and international exchanges. REData currently answers "datos no disponibles" to hourly requests for these widgets, so the game uses REE's daily balance. For <i>today</i> this is REE's provisional figure for the whole day (the badge shows the time REE produced it), which REE may revise later. The site keeps trying the hourly widget (at most once an hour, then less often) and switches to it automatically if REE serves it.</li>
        <li><b>Monthly, a few months behind:</b> regional (autonomous community) figures, used by the lenses and the community panels. They are a snapshot taken when the site's data was built.</li>
      </ul>
      <h3>The turn</h3>
      <p>The clock in the top bar is Madrid time; the "turn" counts the day's 5-minute intervals (288 per day), the rhythm at which REE publishes demand. The page checks the feeds every minute but only calls the API when a cached answer is older than its refresh time (5 minutes for demand), and never while the tab is hidden.</p>
      <p class="muted small">An independent, unofficial project. Not affiliated with Red Eléctrica. The visual style follows the sibling project <a href="https://jdt77.github.io/espana-strategy-map/" target="_blank" rel="noopener">España strategy map</a>.</p>`,
  },
  numbers: {
    title: "The numbers",
    html: (ctx) => `<h2>What every number means</h2>
      <table class="tbl">
      <tr><td>Demand</td><td>Latest 5-minute value of the "Real" series of ${code("demanda/demanda-tiempo-real")} (the widget is titled "Demanda nacional en tiempo real"). "vs fc" compares it with REE's "Prevista" (forecast) for the same 5 minutes. Peak and low are taken from the same series.</td></tr>
      <tr><td>Generation</td><td>The day's total generation in REE's balance (${code("balance/balance-electrico")}, daily) divided by 24 h, i.e. the average power. Pumped-storage turbining is shown separately, as REE does.</td></tr>
      <tr><td>Mix &amp; shares</td><td>REE's technologies grouped in eight: <b>Coal, oil &amp; steam</b> (coal, plus the diesel engines, gas turbines and steam turbines that mostly run the island systems), <b>Nuclear</b>, <b>Combined cycle</b>, <b>Wind</b>, <b>Solar</b> (photovoltaic + solar thermal), <b>Cogeneration &amp; waste</b> (cogeneration + non-renewable waste), <b>Hydro</b>, <b>Other renewables</b> (biomass, biogas, renewable waste, …). Shares are of total generation.</td></tr>
      <tr><td>Renewables</td><td>REE's "Generación renovable" ÷ ("Generación renovable" + "Generación no renovable"), same day.</td></tr>
      <tr><td>CO₂ intensity</td><td>Sum of the tonnes of CO₂-eq per technology in ${code("generacion/no-renovables-detalle-emisiones-CO2")} for the day ÷ the day's total generation (MWh), giving kg/MWh = g/kWh. The factor series that widget also returns did not line up with its own totals, so it is not used.</td></tr>
      <tr><td>Spot / PVPC</td><td>${code("mercados/precios-mercados-tiempo-real")}: "Precio mercado spot" (day-ahead market, one price per 15 minutes) and "PVPC" (regulated price for households, per hour), €/MWh, for the current quarter-hour/hour in Madrid.</td></tr>
      <tr><td>Exchanges</td><td>${code("intercambios/todas-fronteras-programados")}: the scheduled programmes per border for the day (export negative, import positive), divided by 24 h for an average. "Net" sums France, Portugal, Morocco and Andorra.</td></tr>
      <tr><td>Balearic link</td><td>${code("intercambios/enlace-baleares")}, daily, peninsula → islands when negative.</td></tr>
      <tr><td>Nuclear utilisation</td><td>Nuclear output (daily average) ÷ ${esc(String(ctx.nuclearMW))} MW, the capacity of the five nuclear sites on the map (Wikidata), which together are Spain's whole nuclear fleet.</td></tr>
      <tr><td>Pumped storage</td><td>"Consumo bombeo" (energy pumped uphill) and "Turbinación bombeo" (energy returned) in the daily balance.</td></tr>
      <tr><td>Advisors</td><td>Each message is generated from the numbers above with fixed rules (e.g. "above forecast" when demand is more than 1% over REE's forecast; a tone dot turns amber when demand misses the forecast by over 3%, spot exceeds 150 €/MWh or nuclear utilisation drops under 60%).</td></tr>
      </table>`,
  },
  map: {
    title: "The map",
    html: (ctx) => `<h2>Reading the map</h2>
      <h3>Terrain</h3><p>The hex terrain of Spain from the sibling project (CORINE land cover, IGN boundaries, DEM relief; Canary Islands in an inset). It is dimmed like a control room, and darkens further where the sun is down: the sun's elevation is computed in the browser for each part of the map from the current time.</p>
      <h3>Buildings</h3><p>${ctx.plants.items.length} power plants from Wikidata (CC0): the 5 nuclear sites, combined-cycle gas plants of 400 MW or more, hydro plants of 200 MW or more and the 2 solar stations Wikidata has above 100 MW. Size grows with capacity. REData reports output per technology, not per plant, so every building of a technology shows the same level: the bar under it and its glow follow <b>nuclear: output ÷ nuclear capacity</b>; <b>other technologies: their share of generation</b> (full bar at a 35% share). Steam, smoke and water move faster when the level is higher; solar glints fade after sunset.</p>
      <h3>Wind and solar fields</h3><p>Spain has more than a thousand wind farms and solar parks; they are not plotted individually. Instead, each community gets one turbine or panel glyph per ~${esc(String(ctx.fields.twh_per_glyph))} TWh of wind or solar output over the last 12 months REData has for it, placed on its higher, rugged hexes (wind) or flat open land (solar). Turbines spin faster when the national wind share is higher.</p>
      <h3>Trade routes</h3><p>Interconnectors to France, Portugal, Morocco and Andorra, and the Balearic link. Gold = Spain is exporting, cyan = importing; moving dots travel from seller to buyer, and the line thickens with the flow. Flows are the day's scheduled average per border, split evenly across the corridors drawn (approximate substation positions).</p>
      <h3>Lenses</h3>
      <table class="tbl">
      <tr><td>👑 Top source</td><td>The technology with the largest share of the community's generation in the latest month REData has for it.</td></tr>
      <tr><td>🌿 Renewables</td><td>Renewable share of the community's generation over its last 12 available months.</td></tr>
      <tr><td>⚖️ Self-supply</td><td>Generation ÷ demand over the same 12 months: above 100% the community exports power to its neighbours, below it imports.</td></tr>
      </table>
      <p class="small muted">Regional data fetched ${esc(ctx.regions.fetched || "?")} (months ${esc((ctx.regions.months || [])[0] || "?")} to ${esc((ctx.regions.months || []).slice(-1)[0] || "?")}).</p>`,
  },
  feeds: {
    title: "Data feeds",
    html: (ctx) => {
      const rows = [...ctx.client.status.entries()].map(([id, s]) => `<tr><td>${esc(id)}</td><td class="${s.ok ? "status-ok" : s.stale ? "status-warn" : "status-bad"}">${s.ok ? "OK" + (s.cached ? " (from cache)" : "") : esc(s.error || "error")}${!s.ok && s.retryAt ? `<br><span class="muted small">next try after ${madridHM(new Date(s.retryAt))}</span>` : ""}</td><td class="num">${s.at ? madridHM(new Date(s.at)) : "—"}</td><td class="num">${s.lastUpdate ? esc(String(s.lastUpdate).replace("T", " ").slice(0, 16)) : "—"}</td></tr>
        <tr class="req-row"><td colspan="4"><a href="${esc(s.url || "")}" target="_blank" rel="noopener"><code>${esc((s.url || "").replace("https://apidatos.ree.es/es/datos/", ""))}</code></a></td></tr>`).join("");
      return `<h2>Data feeds</h2>
      <p>Requests go one at a time, about a second apart, and each answer is cached in memory and in your browser's localStorage with a timestamp. A cached answer is reused until it is older than its refresh time: demand 5 min, balance 15 min, prices, exchanges, CO₂ and the Balearic link 30 min, past days 12 h. Errors back off (2 min, doubling, up to 2 h; "not available" answers start at 15 min, the hourly-mix probe at 60 min) and the last good value stays on screen.</p>
      <table class="tbl feeds"><tr class="hdr"><td>Feed</td><td>Status</td><td class="num">Fetched</td><td class="num">REE "last-update"</td></tr>${rows}</table>
      <p class="small muted">${ctx.client.requests} network requests made by this page so far.</p>
      <h3>Widgets that did not work when this was built</h3>
      <ul class="small">
        <li>${code("generacion/estructura-generacion")}, ${code("generacion/evolucion-renovable-no-renovable")}, ${code("balance/balance-electrico")}, exchange widgets: <b>time_trunc=hour</b> → 400 "Los datos solicitados no están disponibles en este momento" (for today, yesterday, older dates). Daily works.</li>
        <li>${code("generacion/potencia-instalada")} (installed capacity) → HTTP 500 for every combination tried.</li>
        <li>${code("intercambios/francia-frontera")}, ${code("frontera-fisicos")}, ${code("todas-fronteras-fisicos")}, ${code("lineas-francia")} (physical flows) → HTTP 502. The scheduled programmes work.</li>
        <li>Regional data (${code("geo_limit=ccaa")}) → only monthly / yearly; daily → 500. Balearic, Canary, Ceuta and Melilla systems work daily with ${code("geo_limit=baleares|canarias|ceuta|melilla")}.</li>
        <li>${code("demanda/demanda-tiempo-real")} for the island systems → 400.</li>
      </ul>`;
    },
  },
  sources: {
    title: "Sources & credits",
    html: () => `<h2>Sources &amp; credits</h2>
      <p><b>Fuente: Red Eléctrica (REData).</b> Electricity data © Red Eléctrica de España, from the REData API (<a href="https://www.ree.es/es/apidatos" target="_blank" rel="noopener">ree.es/es/apidatos</a>), used under REE's conditions for the reuse of its data, which require citing the source.</p>
      <p><b>Power plants:</b> Wikidata (CC0), selected by the sibling project's pipeline.</p>
      <p><b>Basemap:</b> the sibling project's hex grid: boundaries from IGN via es-atlas, land cover from CORINE Land Cover (Copernicus, via IGN/IDEE), relief from the Terrarium DEM tiles (AWS Open Data), neighbouring countries from Natural Earth.</p>
      <p><b>Interconnector positions</b> are approximate (main cross-border substations as shown on REE and ENTSO-E grid maps) and drawn for orientation only.</p>
      <p class="small muted">No tracking, no cookies; localStorage holds only cached REData answers (keys starting with <code>sgl:</code>).</p>`,
  },
};
