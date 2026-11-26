// Turning REData responses into game numbers. Every value here is read or computed from REData; nothing is made up.
import { madridHM, madridDate, addDays } from "./api.js";

// Technology groups, in stacking order (bottom -> top). Colours validated as a categorical set on the dark panel
// surface (dataviz validate_palette.js: worst adjacent CVD dE 11.1, normal-vision dE 21.1).
export const TECHS = [
  { key: "coal", name: "Coal, oil & steam", short: "Coal/oil", color: "#eb6263", renewable: false, glyph: "⛏" },
  { key: "nuclear", name: "Nuclear", short: "Nuclear", color: "#9887ef", renewable: false, glyph: "☢" },
  { key: "gas", name: "Combined cycle (gas)", short: "Gas", color: "#e76624", renewable: false, glyph: "🔥" },
  { key: "wind", name: "Wind", short: "Wind", color: "#00a888", renewable: true, glyph: "🌬" },
  { key: "solar", name: "Solar", short: "Solar", color: "#d28e05", renewable: true, glyph: "☀" },
  { key: "cogen", name: "Cogeneration & waste", short: "Cogen", color: "#e24d8b", renewable: false, glyph: "🏭" },
  { key: "hydro", name: "Hydro", short: "Hydro", color: "#338ced", renewable: true, glyph: "💧" },
  { key: "otherren", name: "Other renewables", short: "Other ren.", color: "#0aac23", renewable: true, glyph: "🌿" },
];
export const TECH = Object.fromEntries(TECHS.map((t) => [t.key, t]));
// REData technology titles -> group
export const GROUP_OF = {
  "Carbón": "coal", "Motores diésel": "coal", "Turbina de gas": "coal", "Turbina de vapor": "coal", "Fuel + Gas": "coal",
  "Nuclear": "nuclear", "Ciclo combinado": "gas", "Eólica": "wind", "Solar fotovoltaica": "solar", "Solar térmica": "solar",
  "Cogeneración": "cogen", "Residuos no renovables": "cogen", "Hidráulica": "hydro", "Hidroeólica": "otherren",
  "Otras renovables": "otherren", "Residuos renovables": "otherren",
};
export const TECH_MEMBERS = {};
for (const [title, g] of Object.entries(GROUP_OF)) (TECH_MEMBERS[g] ||= []).push(title);

export const BORDER_KEYS = ["francia", "portugal", "marruecos", "andorra"];

const dayOf = (dt) => dt.slice(0, 10);
const lastUpdateOf = (j) => (j && j.data && j.data.attributes && j.data.attributes["last-update"]) || null;

// --- transforms (raw JSON -> compact cacheable objects) ----------------------------------------------------------
export function tDemand(j) {
  const out = { lastUpdate: lastUpdateOf(j), real: [], forecast: [], scheduled: [] };
  const map = { Real: "real", Prevista: "forecast", Programada: "scheduled" };
  for (const inc of j.included || []) {
    const k = map[inc.attributes.title];
    if (!k) continue;
    out[k] = inc.attributes.values.map((v) => [Date.parse(v.datetime), v.value]).sort((a, b) => a[0] - b[0]);
  }
  return out;
}

export function tPrices(j) {
  const out = { lastUpdate: lastUpdateOf(j), pvpc: [], spot: [] };
  for (const inc of j.included || []) {
    const t = inc.attributes.title;
    const k = t === "PVPC" ? "pvpc" : /spot/i.test(t) ? "spot" : null;
    if (!k) continue;
    out[k] = inc.attributes.values.map((v) => [Date.parse(v.datetime), v.value]).sort((a, b) => a[0] - b[0]);
  }
  return out;
}

const BAL_FIELDS = {
  "Generación renovable": "ren", "Generación no renovable": "nonren", "Turbinación bombeo": "pumpGen",
  "Consumo bombeo": "pumpUse", "Saldo almacenamiento": "storage", "Entrega baterías": "battGen", "Carga baterías": "battUse",
  "Saldo I. internacionales": "exchange", "Saldo de intercambios": "exchange", "Enlace Península-Baleares": "link",
  "Demanda en b.c.": "demand",
};
export function tBalance(j) {
  const days = {};
  const unknown = new Set();
  for (const grp of j.included || []) {
    for (const c of grp.attributes.content || []) {
      const title = c.attributes.title;
      for (const v of c.attributes.values || []) {
        const d = (days[dayOf(v.datetime)] ||= { gen: {} });
        const tech = GROUP_OF[title];
        if (tech) d.gen[tech] = (d.gen[tech] || 0) + v.value;
        else if (BAL_FIELDS[title]) d[BAL_FIELDS[title]] = (d[BAL_FIELDS[title]] || 0) + v.value;
        else unknown.add(title);
      }
    }
  }
  return { lastUpdate: lastUpdateOf(j), days, unknown: [...unknown] };
}

export function tCO2(j) {
  const days = {};
  for (const inc of j.included || []) {
    const title = inc.attributes.title;
    for (const v of inc.attributes.values || []) {
      const d = (days[dayOf(v.datetime)] ||= { t: 0, reeTotal: null, reeFactor: null, byTech: {} });
      if (title === "Total tCO2 eq.") d.reeTotal = v.value;
      else if (/MWh/.test(title)) d.reeFactor = v.value;
      else {
        d.t += v.value;
        const g = GROUP_OF[title] || "other";
        d.byTech[g] = (d.byTech[g] || 0) + v.value;
      }
    }
  }
  return { lastUpdate: lastUpdateOf(j), days };
}

export function tExchanges(j) {
  const days = {};
  for (const grp of j.included || []) {
    const border = String(grp.type || grp.attributes.title || "").toLowerCase();
    if (!BORDER_KEYS.includes(border)) continue;
    for (const c of grp.attributes.content || []) {
      const t = c.attributes.title;
      const k = /export/i.test(t) ? "exp" : /import/i.test(t) ? "imp" : /saldo/i.test(t) ? "net" : null;
      if (!k) continue;
      for (const v of c.attributes.values || []) {
        const d = (days[dayOf(v.datetime)] ||= {});
        (d[border] ||= { exp: 0, imp: 0, net: 0 })[k] = v.value;
      }
    }
  }
  return { lastUpdate: lastUpdateOf(j), days };
}

export function tLink(j) {
  const days = {};
  for (const inc of j.included || []) for (const v of inc.attributes.values || []) days[dayOf(v.datetime)] = v.value;
  return { lastUpdate: lastUpdateOf(j), days };
}

export function tHourlyGen(j) {
  const hours = new Map();
  for (const inc of j.included || []) {
    const tech = GROUP_OF[inc.attributes.title];
    if (!tech) continue;
    for (const v of inc.attributes.values || []) {
      const ts = Date.parse(v.datetime);
      const h = hours.get(ts) || { ts, gen: {} };
      h.gen[tech] = (h.gen[tech] || 0) + v.value;
      hours.set(ts, h);
    }
  }
  return { lastUpdate: lastUpdateOf(j), hours: [...hours.values()].sort((a, b) => a.ts - b.ts) };
}

// --- derived numbers ---------------------------------------------------------------------------------------------
export function mixOf(gen) {
  const total = TECHS.reduce((a, t) => a + Math.max(0, gen[t.key] || 0), 0);
  const share = {};
  for (const t of TECHS) share[t.key] = total > 0 ? Math.max(0, gen[t.key] || 0) / total : 0;
  const ren = TECHS.filter((t) => t.renewable).reduce((a, t) => a + share[t.key], 0);
  const lead = TECHS.reduce((best, t) => (share[t.key] > share[best.key] ? t : best), TECHS[0]);
  return { gen, total, share, ren, lead };
}

const lastAtOrBefore = (series, ts) => {
  let r = null;
  for (const p of series) {
    if (p[0] <= ts) r = p;
    else break;
  }
  return r;
};
const valueAt = (series, ts) => {
  const p = lastAtOrBefore(series, ts);
  return p ? p[1] : null;
};

// The state of the grid for `day` (YYYY-MM-DD, Madrid). `R` holds whatever responses arrived (some may be missing).
export function computeState(R, day, now, ctx) {
  const today = madridDate(now);
  const isToday = day === today;
  const S = { day, today, isToday, now };

  // demand curve (5-min) for the day
  const dem = R.demand && R.demand[day];
  if (dem && dem.real.length) {
    const last = dem.real[dem.real.length - 1];
    const fc = valueAt(dem.forecast, last[0]);
    const sc = valueAt(dem.scheduled, last[0]);
    let peak = dem.real[0];
    for (const p of dem.real) if (p[1] > peak[1]) peak = p;
    let fpeak = dem.forecast[0] || null;
    for (const p of dem.forecast) if (p[1] > fpeak[1]) fpeak = p;
    let low = dem.real[0];
    for (const p of dem.real) if (p[1] < low[1]) low = p;
    S.demand = {
      ts: last[0], mw: last[1], forecast: fc, scheduled: sc, delta: fc ? last[1] / fc - 1 : null,
      peak, low, fpeak, series: dem, lastUpdate: dem.lastUpdate,
      ageMin: (now - last[0]) / 60000,
    };
  }

  // generation mix: the latest hour if REData serves hourly data, otherwise the day's balance
  const hourly = isToday && R.hourlyGen && R.hourlyGen.hours && R.hourlyGen.hours.length ? R.hourlyGen.hours : null;
  const bal = R.balance && R.balance.days[day];
  if (hourly) {
    const h = hourly[hourly.length - 1];
    S.mix = { ...mixOf(h.gen), basis: "hour", ts: h.ts };
    S.mix.avgMW = Object.fromEntries(TECHS.map((t) => [t.key, h.gen[t.key] || 0]));
  } else if (bal) {
    S.mix = { ...mixOf(bal.gen), basis: "day" };
    S.mix.avgMW = Object.fromEntries(TECHS.map((t) => [t.key, (bal.gen[t.key] || 0) / 24]));
  }
  if (S.mix) {
    S.mix.totalMW = S.mix.basis === "hour" ? S.mix.total : S.mix.total / 24;
    S.mix.provisional = isToday;
    if (ctx.nuclearMW && S.mix.avgMW.nuclear != null) S.mix.nuclearCF = S.mix.avgMW.nuclear / ctx.nuclearMW;
  }
  if (bal) {
    S.balance = bal;
    S.balanceUpdate = R.balance.lastUpdate;
    if (bal.ren != null && bal.nonren != null && bal.ren + bal.nonren > 0) S.renShare = bal.ren / (bal.ren + bal.nonren);
  }
  if (S.mix && S.mix.basis === "hour") S.renShare = S.mix.ren;
  else if (S.renShare == null && S.mix) S.renShare = S.mix.ren;

  // CO2 intensity: tonnes CO2-eq of the day's generation / MWh generated (= kg/MWh = g/kWh)
  const co2 = R.co2 && R.co2.days[day];
  if (co2 && bal && S.mix && S.mix.total > 0 && co2.t > 0) {
    S.co2 = { t: co2.t, g: (co2.t / S.mix.total) * 1000, byTech: co2.byTech, reeFactor: co2.reeFactor };
    if (S.mix.basis === "hour" && bal) {
      const tot = TECHS.reduce((a, t) => a + Math.max(0, bal.gen[t.key] || 0), 0);
      S.co2.g = (co2.t / tot) * 1000;
    }
  }

  // exchanges (scheduled, per border) and the Balearic link
  const ex = R.exchanges && R.exchanges.days[day];
  if (ex) {
    const borders = {};
    let net = 0;
    for (const b of BORDER_KEYS) {
      const v = ex[b] || { exp: 0, imp: 0, net: 0 };
      borders[b] = { ...v, avgMW: v.net / 24 };
      net += v.net;
    }
    S.exchange = { borders, net, avgMW: net / 24, basis: "scheduled" };
  }
  if (bal && bal.exchange != null) S.exchangeBalance = { net: bal.exchange, avgMW: bal.exchange / 24 };
  const link = R.link && R.link.days[day];
  if (link != null) S.link = { mwh: link, avgMW: link / 24 };

  // prices (day-ahead spot every 15 min, PVPC hourly)
  const pr = R.prices;
  if (pr) {
    const inDay = (s) => s.filter((p) => madridDate(new Date(p[0])) === day);
    const spot = inDay(pr.spot || []);
    const pvpc = inDay(pr.pvpc || []);
    const ts = isToday ? now.getTime() : null;
    const ext = (s, f) => (s.length ? s.reduce((a, p) => (f(p[1], a[1]) ? p : a)) : null);
    S.price = {
      spot, pvpc,
      spotNow: ts != null ? valueAt(spot, ts) : null,
      pvpcNow: ts != null ? valueAt(pvpc, ts) : null,
      spotMin: ext(spot, (a, b) => a < b), spotMax: ext(spot, (a, b) => a > b),
      pvpcMin: ext(pvpc, (a, b) => a < b), pvpcMax: ext(pvpc, (a, b) => a > b),
      spotAvg: spot.length ? spot.reduce((a, p) => a + p[1], 0) / spot.length : null,
      pvpcAvg: pvpc.length ? pvpc.reduce((a, p) => a + p[1], 0) / pvpc.length : null,
      lastUpdate: pr.lastUpdate,
    };
    const tomorrow = addDays(day, 1);
    const tSpot = (pr.spot || []).filter((p) => madridDate(new Date(p[0])) === tomorrow);
    if (isToday && tSpot.length >= 90) S.price.tomorrowSpotAvg = tSpot.reduce((a, p) => a + p[1], 0) / tSpot.length;
  }

  // 8-day history from the balance / CO2 responses
  S.history = [];
  if (R.balance) {
    for (const d of Object.keys(R.balance.days).sort()) {
      const b = R.balance.days[d];
      const m = mixOf(b.gen);
      const c = R.co2 && R.co2.days[d];
      S.history.push({
        day: d, mix: m, ren: b.ren != null && b.ren + b.nonren > 0 ? b.ren / (b.ren + b.nonren) : m.ren,
        co2g: c && m.total > 0 ? (c.t / m.total) * 1000 : null, demand: b.demand, exchange: b.exchange,
      });
    }
  }
  return S;
}

// --- the advisors ------------------------------------------------------------------------------------------------
const gw = (mw, d = 1) => (Math.abs(mw) >= 1000 ? (mw / 1000).toFixed(d) + " GW" : Math.round(mw) + " MW");
const pct = (v, d = 0) => (v * 100).toFixed(d) + "%";
const hm = (ts) => madridHM(new Date(ts));
const BORDER_NAME = { francia: "France", portugal: "Portugal", marruecos: "Morocco", andorra: "Andorra" };
const fromTo = (b, mw) => (mw < 0 ? `to ${BORDER_NAME[b]}` : `from ${BORDER_NAME[b]}`);

// Each message: { role, icon, tone: good|warn|bad|info, text } - text is plain (escaped by the UI).
export function advise(S, ctx) {
  const out = [];
  const when = S.isToday ? "today" : "on " + ctx.dayLabel(S.day);
  if (S.demand && S.isToday) {
    const d = S.demand;
    let txt = `Demand stands at ${gw(d.mw)} (${hm(d.ts)})`;
    if (d.delta != null) {
      const a = Math.abs(d.delta);
      txt += a < 0.01 ? ", right on REE's forecast." : `, ${pct(a, 1)} ${d.delta > 0 ? "above" : "below"} REE's forecast.`;
    } else txt += ".";
    if (d.fpeak && d.fpeak[0] > d.ts) txt += ` The forecast peak, ${gw(d.fpeak[1])}, comes at ${hm(d.fpeak[0])}.`;
    else if (d.peak) txt += ` Peak so far: ${gw(d.peak[1])} at ${hm(d.peak[0])}.`;
    out.push({ role: "Steward of demand", icon: "👥", tone: d.delta != null && Math.abs(d.delta) > 0.03 ? "warn" : "info", text: txt });
  } else if (S.demand) {
    out.push({ role: "Steward of demand", icon: "👥", tone: "info", text: `Demand peaked at ${gw(S.demand.peak[1])} at ${hm(S.demand.peak[0])} ${when}; the low was ${gw(S.demand.low[1])}.` });
  }
  if (S.mix) {
    const m = S.mix;
    const lead = m.lead;
    const basis = m.basis === "hour" ? `in the ${hm(m.ts)} hour` : S.isToday ? "in today's provisional balance" : when;
    const second = TECHS.filter((t) => t !== lead).reduce((b, t) => (m.share[t.key] > m.share[b.key] ? t : b));
    out.push({ role: "Master of works", icon: "🏗️", tone: lead.renewable ? "good" : "info",
      text: `${lead.name} is carrying ${pct(m.share[lead.key])} of generation ${basis}, ahead of ${second.name.toLowerCase()} (${pct(m.share[second.key])}).` });
    if (m.nuclearCF != null) {
      const cf = m.nuclearCF;
      out.push({ role: "Master of works", icon: "☢️", tone: cf < 0.6 ? "warn" : "info",
        text: `The nuclear fleet averages ${gw(m.avgMW.nuclear)}, ${pct(Math.min(cf, 1.2))} of its ${gw(ctx.nuclearMW)} capacity${cf < 0.8 ? " – some reactors are offline or throttled" : ""}.` });
    }
  }
  if (S.renShare != null) {
    const hist = S.history.filter((h) => h.day !== S.day && h.ren != null);
    const avg = hist.length ? hist.reduce((a, h) => a + h.ren, 0) / hist.length : null;
    let txt = `Renewables supply ${pct(S.renShare)} of generation ${S.isToday ? "today" : when}`;
    if (avg != null) txt += `, ${Math.abs(S.renShare - avg) < 0.02 ? "close to" : S.renShare > avg ? "above" : "below"} the ${pct(avg)} average of the other ${hist.length} days.`;
    else txt += ".";
    out.push({ role: "Keeper of the land", icon: "🌿", tone: S.renShare >= 0.5 ? "good" : S.renShare < 0.35 ? "warn" : "info", text: txt });
  }
  if (S.co2) {
    const vals = S.history.filter((h) => h.co2g != null);
    const rank = vals.length > 2 ? vals.filter((h) => h.co2g < S.co2.g - 1e-9).length : null;
    let txt = `Carbon intensity ${S.isToday ? "today" : when}: ${Math.round(S.co2.g)} g CO₂/kWh (${Math.round(S.co2.t).toLocaleString("en-GB")} t)`;
    if (rank === 0) txt += ", the cleanest of the past " + vals.length + " days.";
    else if (rank === vals.length - 1) txt += ", the dirtiest of the past " + vals.length + " days.";
    else txt += ".";
    out.push({ role: "Keeper of the land", icon: "☁️", tone: S.co2.g < 100 ? "good" : S.co2.g > 200 ? "bad" : "info", text: txt });
  }
  if (S.exchange) {
    const bs = Object.entries(S.exchange.borders).filter(([, v]) => Math.abs(v.avgMW) >= 50).sort((a, b) => Math.abs(b[1].avgMW) - Math.abs(a[1].avgMW));
    if (bs.length) {
      const [b, v] = bs[0];
      let txt = `We are ${v.avgMW < 0 ? "exporting" : "importing"} ${gw(Math.abs(v.avgMW))} ${fromTo(b, v.avgMW)}`;
      if (bs[1]) txt += ` and ${bs[1][1].avgMW < 0 ? "exporting" : "importing"} ${gw(Math.abs(bs[1][1].avgMW))} ${fromTo(bs[1][0], bs[1][1].avgMW)}`;
      txt += ` (scheduled, ${S.isToday ? "today's" : "that day's"} average). Net: ${S.exchange.avgMW < 0 ? "export" : "import"} of ${gw(Math.abs(S.exchange.avgMW))}.`;
      out.push({ role: "Trade envoy", icon: "⚓", tone: "info", text: txt });
    }
  }
  if (S.price && (S.price.spot.length || S.price.pvpc.length)) {
    const p = S.price;
    if (S.isToday && p.spotNow != null) {
      let txt = `Spot power trades at ${Math.round(p.spotNow)} €/MWh right now`;
      if (p.spotMin) txt += `; the cheapest quarter-hour is ${hm(p.spotMin[0])} (${Math.round(p.spotMin[1])} €/MWh), the dearest ${hm(p.spotMax[0])} (${Math.round(p.spotMax[1])}).`;
      else txt += ".";
      out.push({ role: "Treasurer", icon: "💰", tone: p.spotNow > 150 ? "warn" : "info", text: txt });
    } else if (p.spotAvg != null) {
      out.push({ role: "Treasurer", icon: "💰", tone: "info", text: `Spot power averaged ${Math.round(p.spotAvg)} €/MWh ${when} (range ${Math.round(p.spotMin[1])}–${Math.round(p.spotMax[1])}).` });
    }
    if (p.pvpcMin && S.isToday) {
      out.push({ role: "Treasurer", icon: "🧾", tone: "info", text: `Households on the PVPC tariff pay least at ${hm(p.pvpcMin[0])}–${hm(p.pvpcMin[0] + 3600000)} (${Math.round(p.pvpcMin[1])} €/MWh) and most at ${hm(p.pvpcMax[0])} (${Math.round(p.pvpcMax[1])} €/MWh).` });
    }
    if (p.tomorrowSpotAvg != null && p.spotAvg != null) {
      const r = p.tomorrowSpotAvg / p.spotAvg - 1;
      out.push({ role: "Treasurer", icon: "📜", tone: "info", text: `Tomorrow's day-ahead auction has cleared at an average of ${Math.round(p.tomorrowSpotAvg)} €/MWh, ${Math.abs(r) < 0.02 ? "about the same as" : pct(Math.abs(r)) + (r > 0 ? " dearer than" : " cheaper than")} today.` });
    }
  }
  if (S.balance && S.balance.pumpUse != null && S.balance.pumpGen != null) {
    const use = Math.abs(S.balance.pumpUse), gen = S.balance.pumpGen;
    if (use + gen > 500) {
      out.push({ role: "Master of works", icon: "🔋", tone: "info",
        text: `Pumped-storage hydro is ${use > gen ? "net charging" : "net discharging"}: ${(use / 1000).toFixed(1)} GWh pumped up, ${(gen / 1000).toFixed(1)} GWh returned ${S.isToday ? "today" : when}.` });
    }
  }
  if (ctx.sun && S.isToday) {
    const s = ctx.sun;
    out.push({ role: "Astronomer", icon: s.up ? "🌞" : "🌙", tone: "info",
      text: s.up ? `The sun is ${Math.round(s.el)}° above Madrid; it sets at ${s.next ? madridHM(s.next.at) : "—"}.` : `Night over Madrid: photovoltaic panels are dark until sunrise at ${s.next ? madridHM(s.next.at) : "—"}.` });
  }
  return out;
}
