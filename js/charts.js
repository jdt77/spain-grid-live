// SVG charts in the game's dark, gold-trimmed style. Built with DOM calls (labels never go through innerHTML).
// Marks: 2px lines, <=24px columns with a 2px surface gap between stacked segments, rounded data ends, hairline grid.
import { madridHM } from "./api.js";

const NS = "http://www.w3.org/2000/svg";
const INK = "#efe8d8", INK2 = "#a69f8f", GRID = "#27303b", AXIS = "#3b4553", SURFACE = "#121a24", GOLD = "#f2d16b";

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
function text(parent, x, y, str, attrs = {}) {
  const t = el("text", { x, y, fill: INK2, "font-size": 10.5, ...attrs }, parent);
  t.textContent = str;
  return t;
}
export function h(tag, cls, txt) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (txt != null) e.textContent = txt;
  return e;
}

export function niceTicks(lo, hi, n = 4) {
  if (!(hi > lo)) hi = lo + 1;
  const raw = (hi - lo) / n;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) || 10 * p;
  const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step;
  const ticks = [];
  for (let v = a; v <= b + step * 1e-6; v += step) ticks.push(+v.toFixed(10));
  return ticks;
}

// --- tooltip (shared element) ---------------------------------------------------------------------------------
const tipEl = () => document.getElementById("tooltip");
export function showTip(node, x, y) {
  const t = tipEl();
  t.replaceChildren(node);
  t.hidden = false;
  const r = t.getBoundingClientRect();
  let tx = x + 14, ty = y + 14;
  if (tx + r.width > innerWidth - 6) tx = x - r.width - 14;
  if (ty + r.height > innerHeight - 6) ty = y - r.height - 10;
  t.style.transform = `translate(${Math.max(6, tx)}px, ${Math.max(6, ty)}px)`;
}
export const hideTip = () => { tipEl().hidden = true; };

// rows: [{ color, dash, value, label, swatch: "line"|"rect" }]
export function tipNode(title, rows, foot) {
  const box = h("div");
  box.appendChild(h("div", "tt-title", title));
  for (const r of rows) {
    const row = h("div", "tt-vrow");
    if (r.color) {
      const k = h("span", r.swatch === "rect" ? "tt-rect" : "tt-key");
      k.style.setProperty("--c", r.color);
      if (r.dash) k.classList.add("dash");
      row.appendChild(k);
    }
    row.appendChild(h("b", null, r.value));
    row.appendChild(h("span", "muted", r.label));
    box.appendChild(row);
  }
  if (foot) box.appendChild(h("div", "tt-row muted small", foot));
  return box;
}

// --- legend -------------------------------------------------------------------------------------------------
export function legend(items, kind = "line") {
  const ul = h("ul", "c-legend");
  for (const it of items) {
    const li = h("li");
    const k = h("span", kind === "rect" ? "lg-rect" : "lg-line");
    k.style.setProperty("--c", it.color);
    if (it.dash) k.classList.add("dash");
    li.appendChild(k);
    li.appendChild(h("span", null, it.name));
    ul.appendChild(li);
  }
  return ul;
}

// --- time-series line chart ---------------------------------------------------------------------------------
// opts: { series:[{key,name,color,dash,points:[[ts,v]],step,width,extra}], x0, x1, height, fmt(v), unit, now, nowSeries,
//         zero (bool: start y at 0), title }
export function lineChart(container, opts) {
  container.replaceChildren();
  const W = Math.max(260, container.clientWidth || 340), H = opts.height || 150;
  const m = { l: 38, r: 12, t: 10, b: 20 };
  const svg = el("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": opts.title || "chart" }, container);
  const all = opts.series.flatMap((s) => s.points.map((p) => p[1]));
  if (!all.length) {
    text(svg, W / 2, H / 2, "No data", { "text-anchor": "middle", fill: INK2, "font-size": 12 });
    return;
  }
  let lo = Math.min(...all), hi = Math.max(...all);
  if (opts.zero) lo = Math.min(0, lo);
  const pad = (hi - lo) * 0.08;
  const ticks = niceTicks(opts.zero ? lo : lo - pad, hi + pad, opts.nTicks || 4);
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const X = (ts) => m.l + ((ts - opts.x0) / (opts.x1 - opts.x0)) * (W - m.l - m.r);
  const Y = (v) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);
  for (const t of ticks) {
    el("line", { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), stroke: t === y0 ? AXIS : GRID, "stroke-width": 1, "shape-rendering": "crispEdges" }, svg);
    text(svg, m.l - 5, Y(t) + 3.5, opts.fmt(t), { "text-anchor": "end", "font-variant-numeric": "tabular-nums" });
  }
  const hours = opts.xTicks || [0, 6, 12, 18, 24];
  for (const hh of hours) {
    const ts = opts.x0 + hh * 3600000;
    if (ts > opts.x1 + 1) continue;
    text(svg, X(ts), H - 5, String(hh).padStart(2, "0") + ":00", { "text-anchor": hh === 0 ? "start" : hh === 24 ? "end" : "middle" });
  }
  for (const s of opts.series) {
    if (!s.points.length) continue;
    let d = "";
    s.points.forEach((p, i) => {
      const x = X(p[0]), y = Y(p[1]);
      if (i === 0) d += `M${x.toFixed(1)},${y.toFixed(1)}`;
      else if (s.step) d += `H${x.toFixed(1)}V${y.toFixed(1)}`;
      else d += `L${x.toFixed(1)},${y.toFixed(1)}`;
    });
    if (s.step) {
      const last = s.points[s.points.length - 1];
      d += `H${X(Math.min(opts.x1, last[0] + (s.stepMs || 3600000))).toFixed(1)}`;
    }
    el("path", { d, fill: "none", stroke: s.color, "stroke-width": s.width || 2, "stroke-linejoin": "round", "stroke-linecap": "round", "stroke-dasharray": s.dash ? "5 4" : null, opacity: s.opacity }, svg);
  }
  // now marker + end label on the lead series
  if (opts.now != null && opts.now >= opts.x0 && opts.now <= opts.x1) {
    const x = X(opts.now);
    el("line", { x1: x, x2: x, y1: m.t, y2: H - m.b, stroke: GOLD, "stroke-width": 1, opacity: 0.7 }, svg);
    text(svg, x + 3, m.t + 8, "now", { fill: GOLD, "font-size": 10, "font-weight": 700, "text-anchor": x > W - 50 ? "end" : "start", dx: x > W - 50 ? -6 : 0 });
  }
  const lead = opts.series.find((s) => s.key === opts.nowSeries);
  if (lead && lead.points.length) {
    const p = lead.points[lead.points.length - 1];
    const x = X(p[0]), y = Y(p[1]);
    el("circle", { cx: x, cy: y, r: 4.5, fill: lead.color, stroke: SURFACE, "stroke-width": 2 }, svg);
    const lab = text(svg, x + (x > W - 70 ? -8 : 8), y - 8, opts.fmtLong ? opts.fmtLong(p[1]) : opts.fmt(p[1]), { fill: INK, "font-size": 11.5, "font-weight": 700, "text-anchor": x > W - 70 ? "end" : "start" });
    lab.setAttribute("paint-order", "stroke");
    lab.setAttribute("stroke", SURFACE);
    lab.setAttribute("stroke-width", 3);
  }
  // crosshair layer
  const cross = el("line", { y1: m.t, y2: H - m.b, stroke: INK, "stroke-width": 1, opacity: 0, "pointer-events": "none" }, svg);
  const dots = opts.series.map((s) => el("circle", { r: 4, fill: s.color, stroke: SURFACE, "stroke-width": 2, opacity: 0, "pointer-events": "none" }, svg));
  const hit = el("rect", { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: "transparent", tabindex: 0 }, svg);
  const valueAt = (pts, ts, step) => {
    let best = null;
    for (const p of pts) {
      if (step) { if (p[0] <= ts) best = p; else break; }
      else if (!best || Math.abs(p[0] - ts) < Math.abs(best[0] - ts)) best = p;
    }
    if (!step && best && Math.abs(best[0] - ts) > 20 * 60000) return null;
    return best;
  };
  const show = (ts, cx, cy) => {
    ts = Math.max(opts.x0, Math.min(opts.x1, ts));
    const base = opts.series[0].points;
    const snap = valueAt(base, ts, false) || [ts];
    const sx = X(snap[0]);
    cross.setAttribute("x1", sx);
    cross.setAttribute("x2", sx);
    cross.setAttribute("opacity", 0.35);
    const rows = [];
    opts.series.forEach((s, i) => {
      const p = valueAt(s.points, snap[0], s.step);
      if (!p) { dots[i].setAttribute("opacity", 0); return; }
      dots[i].setAttribute("cx", s.step ? sx : X(p[0]));
      dots[i].setAttribute("cy", Y(p[1]));
      dots[i].setAttribute("opacity", 1);
      rows.push({ color: s.color, dash: s.dash, value: opts.fmtLong ? opts.fmtLong(p[1]) : opts.fmt(p[1]), label: s.name });
    });
    if (opts.extra) for (const e of opts.extra(snap[0])) rows.push(e);
    showTip(tipNode(madridHM(new Date(snap[0])), rows), cx, cy);
  };
  hit.addEventListener("pointermove", (e) => {
    const r = svg.getBoundingClientRect();
    const px = e.clientX - r.left;
    show(opts.x0 + ((px - m.l) / (W - m.l - m.r)) * (opts.x1 - opts.x0), e.clientX, e.clientY);
  });
  let kts = null;
  hit.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    e.stopPropagation();
    const step = (opts.x1 - opts.x0) / 48;
    kts = (kts ?? opts.now ?? opts.x0) + (e.key === "ArrowRight" ? step : -step);
    const r = svg.getBoundingClientRect();
    show(kts, r.left + X(kts), r.top + 20);
  });
  const off = () => { cross.setAttribute("opacity", 0); dots.forEach((d) => d.setAttribute("opacity", 0)); hideTip(); };
  hit.addEventListener("pointerleave", off);
  hit.addEventListener("blur", off);
}

// --- stacked columns ----------------------------------------------------------------------------------------
// cols: [{ key, label, sub, values:{tech:v}, flag }], techs:[{key,name,color}], fmt(v) axis, fmtLong(v)
export function stackedColumns(container, cols, techs, opts = {}) {
  container.replaceChildren();
  const W = Math.max(260, container.clientWidth || 340), H = opts.height || 170;
  const m = { l: 38, r: 8, t: 12, b: opts.sub ? 32 : 20 };
  const svg = el("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": opts.title || "stacked columns" }, container);
  const totals = cols.map((c) => techs.reduce((a, t) => a + Math.max(0, c.values[t.key] || 0), 0));
  const ticks = niceTicks(0, Math.max(1, ...totals), 4);
  const top = ticks[ticks.length - 1];
  const Y = (v) => H - m.b - (v / top) * (H - m.t - m.b);
  for (const t of ticks) {
    el("line", { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), stroke: t === 0 ? AXIS : GRID, "stroke-width": 1, "shape-rendering": "crispEdges" }, svg);
    text(svg, m.l - 5, Y(t) + 3.5, opts.fmt(t), { "text-anchor": "end", "font-variant-numeric": "tabular-nums" });
  }
  const band = (W - m.l - m.r) / cols.length;
  const bw = Math.min(24, band * 0.62);
  cols.forEach((c, i) => {
    const cx = m.l + band * (i + 0.5);
    const g = el("g", { class: "col" + (c.key === opts.selected ? " sel" : ""), tabindex: opts.onPick ? 0 : null, role: opts.onPick ? "button" : null, "aria-label": `${c.label}: ${opts.fmtLong(totals[i])}` }, svg);
    if (c.key === opts.selected) {
      el("rect", { x: cx - band / 2 + 2, y: m.t - 8, width: band - 4, height: H - m.t - m.b + 8 + (opts.sub ? 28 : 16), rx: 5, fill: "rgba(201,164,92,0.10)", stroke: "rgba(242,209,107,0.55)", "stroke-width": 1 }, g);
    }
    let acc = 0;
    const segs = techs.map((t) => [t, Math.max(0, c.values[t.key] || 0)]).filter(([, v]) => v > 0);
    segs.forEach(([t, v], j) => {
      const yTop = Y(acc + v), yBot = Y(acc);
      acc += v;
      const hh = Math.max(0, yBot - yTop - (j > 0 ? 2 : 0)); // 2px surface gap between stacked segments
      if (hh <= 0.2) return;
      const y = yTop;
      const isTop = j === segs.length - 1;
      const r = isTop ? Math.min(4, hh) : 0;
      const path = isTop
        ? `M${cx - bw / 2},${y + hh}V${y + r}Q${cx - bw / 2},${y} ${cx - bw / 2 + r},${y}H${cx + bw / 2 - r}Q${cx + bw / 2},${y} ${cx + bw / 2},${y + r}V${y + hh}Z`
        : `M${cx - bw / 2},${y}H${cx + bw / 2}V${y + hh}H${cx - bw / 2}Z`;
      const seg = el("path", { d: path, fill: t.color, class: "seg" }, g);
      seg.addEventListener("pointermove", (e) => {
        const share = totals[i] ? v / totals[i] : 0;
        showTip(tipNode(c.label, [
          { color: t.color, swatch: "rect", value: opts.fmtLong(v), label: `${t.name} · ${(share * 100).toFixed(1)}%` },
          { value: opts.fmtLong(totals[i]), label: "total" },
        ], c.note), e.clientX, e.clientY);
      });
      seg.addEventListener("pointerleave", hideTip);
    });
    text(g, cx, H - m.b + 13, c.label, { "text-anchor": "middle", fill: c.key === opts.selected ? GOLD : INK2, "font-weight": c.key === opts.selected ? 700 : 400 });
    if (opts.sub) text(g, cx, H - m.b + 25, c.sub || "", { "text-anchor": "middle", fill: INK2, "font-size": 10 });
    if (opts.onPick) {
      const hit = el("rect", { x: cx - band / 2, y: m.t, width: band, height: H - m.t, fill: "transparent", class: "col-hit" }, g);
      hit.addEventListener("click", () => opts.onPick(c.key));
      g.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); opts.onPick(c.key); } });
      // keep segment tooltips working: the hit rect sits behind the segments
      g.insertBefore(hit, g.firstChild);
    }
  });
}

// --- tall segmented bar (one whole split into parts) --------------------------------------------------------
export function segmentedBar(container, parts, opts = {}) {
  container.replaceChildren();
  const total = parts.reduce((a, p) => a + Math.max(0, p.value), 0);
  const bar = h("div", "segbar");
  bar.setAttribute("role", "img");
  bar.setAttribute("aria-label", parts.filter((p) => p.value > 0).map((p) => `${p.name} ${(100 * p.value / total).toFixed(0)}%`).join(", "));
  for (const p of parts) {
    if (!(p.value > 0) || !total) continue;
    const share = p.value / total;
    const s = h("div", "seg");
    s.style.flexGrow = String(share);
    s.style.background = p.color;
    s.style.color = p.ink || "#fff";
    if (share >= 0.075) s.textContent = Math.round(share * 100) + "%";
    s.addEventListener("pointermove", (e) => showTip(tipNode(p.name, [{ color: p.color, swatch: "rect", value: (share * 100).toFixed(1) + "%", label: opts.fmt ? opts.fmt(p.value) : "" }]), e.clientX, e.clientY));
    s.addEventListener("pointerleave", hideTip);
    bar.appendChild(s);
  }
  container.appendChild(bar);
}

// --- diverging daily bars (net exchange) --------------------------------------------------------------------
export function divergingBars(container, rows, opts) {
  container.replaceChildren();
  const W = Math.max(260, container.clientWidth || 340), H = opts.height || 150;
  const m = { l: 44, r: 8, t: 10, b: 20 };
  const svg = el("svg", { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": opts.title || "bars" }, container);
  const vals = rows.map((r) => r.value).filter((v) => v != null);
  const ext = Math.max(1, ...vals.map(Math.abs));
  const ticks = niceTicks(Math.min(0, ...vals), Math.max(0, ...vals), 4);
  const lo = Math.min(ticks[0], -ext * 0.1), hi = Math.max(ticks[ticks.length - 1], ext * 0.1);
  const Y = (v) => H - m.b - ((v - lo) / (hi - lo)) * (H - m.t - m.b);
  for (const t of ticks) {
    el("line", { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), stroke: t === 0 ? AXIS : GRID, "stroke-width": 1, "shape-rendering": "crispEdges" }, svg);
    text(svg, m.l - 5, Y(t) + 3.5, opts.fmt(t), { "text-anchor": "end" });
  }
  const band = (W - m.l - m.r) / rows.length;
  const bw = Math.min(24, band * 0.6);
  rows.forEach((r, i) => {
    const cx = m.l + band * (i + 0.5);
    text(svg, cx, H - 5, r.label, { "text-anchor": "middle", fill: r.key === opts.selected ? GOLD : INK2, "font-weight": r.key === opts.selected ? 700 : 400 });
    if (r.value == null) return;
    const ya = Y(Math.max(0, r.value)), yb = Y(Math.min(0, r.value));
    const hh = Math.max(1, yb - ya);
    const rr = Math.min(4, hh);
    const up = r.value > 0;
    const x0 = cx - bw / 2, x1 = cx + bw / 2;
    const d = up
      ? `M${x0},${yb}V${ya + rr}Q${x0},${ya} ${x0 + rr},${ya}H${x1 - rr}Q${x1},${ya} ${x1},${ya + rr}V${yb}Z`
      : `M${x0},${ya}H${x1}V${yb - rr}Q${x1},${yb} ${x1 - rr},${yb}H${x0 + rr}Q${x0},${yb} ${x0},${yb - rr}Z`;
    const p = el("path", { d, fill: r.color }, svg);
    p.addEventListener("pointermove", (e) => showTip(tipNode(r.label, [{ color: r.color, swatch: "rect", value: opts.fmtLong(r.value), label: r.note || "" }]), e.clientX, e.clientY));
    p.addEventListener("pointerleave", hideTip);
  });
}

// --- table view ---------------------------------------------------------------------------------------------
export function table(headers, rows) {
  const t = h("table", "tbl data-tbl");
  const tr = h("tr");
  for (const x of headers) tr.appendChild(h("th", null, x));
  const thead = h("thead");
  thead.appendChild(tr);
  t.appendChild(thead);
  const tb = h("tbody");
  for (const r of rows) {
    const row = h("tr");
    r.forEach((c, i) => {
      const td = h("td", i > 0 ? "num" : null, c);
      row.appendChild(td);
    });
    tb.appendChild(row);
  }
  t.appendChild(tb);
  return t;
}
