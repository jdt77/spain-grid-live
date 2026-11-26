// Animated, data-driven map layers drawn every frame in screen space: day/night shading, power plants as
// buildings, symbolic wind and solar fields, interconnectors as trade routes.
import { sunElevation } from "./geo.js";
import { TECH } from "./model.js";
import { roundRect } from "./render.js";

const TAU = Math.PI * 2;
const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// --- day / night ---------------------------------------------------------------------------------------------
// Darkness for a solar elevation: a constant "control room" dim plus night (civil -> nautical twilight).
export function darkness(el, lens) {
  const night = smooth(4, -10, el);
  return lens ? 0.05 + 0.3 * night : 0.3 + 0.4 * night;
}

export function drawShade(ctx, cam, dpr, world, proj, now, lens) {
  const W = cam.vw, H = cam.vh;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (!lens) {
    // mute the terrain colours so buildings and routes carry the colour
    ctx.globalCompositeOperation = "saturation";
    ctx.fillStyle = "rgba(128,128,128,0.45)";
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = "source-over";
  }
  // the sun's elevation varies mostly with longitude across the map: a horizontal gradient is enough
  const g = ctx.createLinearGradient(0, 0, W, 0);
  const steps = 8;
  for (let k = 0; k <= steps; k++) {
    const sx = (W * k) / steps;
    const [wx, wy] = cam.toWorld(sx, H / 2);
    const [lon] = proj.toLonLat(wx, Math.min(Math.max(wy, 0), world.height * 0.7));
    const el = sunElevation(now, Math.max(-12, Math.min(6, lon)), 40.2);
    g.addColorStop(k / steps, `rgba(4,8,22,${darkness(el, lens).toFixed(3)})`);
  }
  let inset = null;
  if (world.inset) {
    const [a, b, c, d] = world.inset.box;
    const [x0, y0] = cam.toScreen(a, b);
    const [x1, y1] = cam.toScreen(c, d);
    inset = [x0, y0, x1 - x0, y1 - y0];
  }
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.rect(0, 0, W, H);
  if (inset) ctx.rect(inset[0] + inset[2], inset[1], -inset[2], inset[3]); // hole (opposite winding)
  ctx.fill("nonzero");
  if (inset) {
    const el = sunElevation(now, -15.6, 28.3);
    ctx.fillStyle = `rgba(4,8,22,${darkness(el, lens).toFixed(3)})`;
    ctx.fillRect(...inset);
  }
  ctx.restore();
}

// --- glyph helpers -------------------------------------------------------------------------------------------
function hexPlate(ctx, x, y, r) {
  ctx.beginPath();
  for (let k = 0; k < 6; k++) {
    const a = ((60 * k - 30) * Math.PI) / 180;
    const px = x + r * Math.cos(a), py = y + r * Math.sin(a);
    k ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.closePath();
}

function glow(ctx, x, y, r, color, alpha) {
  if (alpha <= 0.01) return;
  const g = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
  g.addColorStop(0, hexA(color, alpha));
  g.addColorStop(1, hexA(color, 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

const hexCache = new Map();
export function hexA(hex, a) {
  let c = hexCache.get(hex);
  if (!c) {
    const s = hex.replace("#", "");
    c = [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
    hexCache.set(hex, c);
  }
  return `rgba(${c[0]},${c[1]},${c[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

function puffs(ctx, x, y, r, t, level, color, speed = 1) {
  // rising puffs; more and denser with higher level
  const n = level > 0.02 ? 3 : 0;
  for (let k = 0; k < n; k++) {
    const ph = (t * 0.35 * speed + k / n) % 1;
    const py = y - ph * r * 1.6;
    const px = x + Math.sin((ph + k) * 5) * r * 0.18 + ph * r * 0.25;
    const pr = r * (0.18 + ph * 0.32);
    ctx.fillStyle = hexA(color, (1 - ph) * 0.75 * Math.min(1, 0.3 + level));
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, TAU);
    ctx.fill();
  }
}

function iconNuclear(ctx, x, y, r, t, level) {
  const h = r * 0.95, top = y - h * 0.5, bot = y + h * 0.5;
  ctx.fillStyle = "#d9d3c4";
  ctx.beginPath();
  ctx.moveTo(x - r * 0.28, top);
  ctx.quadraticCurveTo(x - r * 0.12, y, x - r * 0.42, bot);
  ctx.lineTo(x + r * 0.42, bot);
  ctx.quadraticCurveTo(x + r * 0.12, y, x + r * 0.28, top);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.fillRect(x + r * 0.05, top, r * 0.23, h);
  puffs(ctx, x + r * 0.02, top - r * 0.05, r, t, level, "#f4f1ea", 0.6 + level);
}

function iconGas(ctx, x, y, r, t, level) {
  ctx.fillStyle = "#cfc6b4";
  const bx = x - r * 0.5, by = y - r * 0.05, bw = r * 0.85, bh = r * 0.5;
  ctx.beginPath();
  ctx.moveTo(bx, by + bh);
  ctx.lineTo(bx, by);
  ctx.lineTo(bx + bw * 0.33, by - r * 0.22);
  ctx.lineTo(bx + bw * 0.33, by);
  ctx.lineTo(bx + bw * 0.66, by - r * 0.22);
  ctx.lineTo(bx + bw * 0.66, by);
  ctx.lineTo(bx + bw, by - r * 0.22);
  ctx.lineTo(bx + bw, by + bh);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#a89f8d";
  ctx.fillRect(x + r * 0.38, y - r * 0.62, r * 0.16, r * 1.07);
  puffs(ctx, x + r * 0.46, y - r * 0.66, r * 0.8, t, level, "#bdb6aa", 0.7 + level);
}

function iconHydro(ctx, x, y, r, t, level) {
  ctx.fillStyle = "#cfc6b4";
  ctx.beginPath();
  ctx.moveTo(x - r * 0.6, y - r * 0.35);
  ctx.quadraticCurveTo(x, y - r * 0.15, x + r * 0.6, y - r * 0.35);
  ctx.lineTo(x + r * 0.42, y + r * 0.2);
  ctx.quadraticCurveTo(x, y + r * 0.32, x - r * 0.42, y + r * 0.2);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = hexA("#7cc4f5", 0.5 + 0.5 * level);
  ctx.lineWidth = Math.max(1, r * 0.1);
  ctx.setLineDash([r * 0.18, r * 0.14]);
  ctx.lineDashOffset = -t * r * (0.4 + 1.6 * level);
  ctx.beginPath();
  for (const dx of [-0.2, 0.05, 0.3]) {
    ctx.moveTo(x + dx * r, y + r * 0.25);
    ctx.lineTo(x + dx * r - r * 0.08, y + r * 0.62);
  }
  ctx.stroke();
  ctx.setLineDash([]);
}

function iconSolar(ctx, x, y, r, t, level, day) {
  const s = 0.3 + 0.7 * level * day;
  ctx.fillStyle = hexA("#f2c14e", 0.35 + 0.65 * s);
  ctx.beginPath();
  ctx.arc(x + r * 0.3, y - r * 0.35, r * 0.22, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "#2a4f7a";
  ctx.strokeStyle = "#c9d6e6";
  ctx.lineWidth = Math.max(0.8, r * 0.06);
  ctx.beginPath();
  ctx.moveTo(x - r * 0.62, y + r * 0.4);
  ctx.lineTo(x - r * 0.35, y - r * 0.12);
  ctx.lineTo(x + r * 0.45, y - r * 0.12);
  ctx.lineTo(x + r * 0.2, y + r * 0.4);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(x - r * 0.07, y + r * 0.4);
  ctx.lineTo(x + r * 0.05, y - r * 0.12);
  ctx.moveTo(x - r * 0.5, y + r * 0.14);
  ctx.lineTo(x + r * 0.32, y + r * 0.14);
  ctx.stroke();
}

function turbine(ctx, x, y, s, angle, alpha = 1) {
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = "#cfe9e2";
  ctx.lineCap = "round";
  ctx.lineWidth = Math.max(1, s * 0.09);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x, y - s);
  ctx.stroke();
  ctx.lineWidth = Math.max(1, s * 0.08);
  ctx.beginPath();
  for (let k = 0; k < 3; k++) {
    const a = angle + (k * TAU) / 3;
    ctx.moveTo(x, y - s);
    ctx.lineTo(x + Math.cos(a) * s * 0.62, y - s + Math.sin(a) * s * 0.62);
  }
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(x, y - s, Math.max(1, s * 0.09), 0, TAU);
  ctx.fill();
  ctx.globalAlpha = 1;
}

function panelField(ctx, x, y, s, shine) {
  // a parallelogram array (3 x 2 cells) seen at an angle, with a frame and a glint
  const w = s * 1.2, hgt = s * 0.62, sk = s * 0.32;
  const x0 = x - w / 2, y0 = y - hgt / 2;
  const P = (u, v) => [x0 + sk * (1 - v) + u * w, y0 + v * hgt]; // u,v in [0,1]
  ctx.beginPath();
  const c = [P(0, 0), P(1, 0), P(1, 1), P(0, 1)];
  ctx.moveTo(...c[0]);
  for (const p of c.slice(1)) ctx.lineTo(...p);
  ctx.closePath();
  ctx.fillStyle = "#24497a";
  ctx.fill();
  ctx.lineWidth = Math.max(0.8, s * 0.07);
  ctx.strokeStyle = "#c9d6e6";
  ctx.stroke();
  ctx.beginPath();
  for (const u of [1 / 3, 2 / 3]) { ctx.moveTo(...P(u, 0)); ctx.lineTo(...P(u, 1)); }
  ctx.moveTo(...P(0, 0.5)); ctx.lineTo(...P(1, 0.5));
  ctx.lineWidth = Math.max(0.6, s * 0.05);
  ctx.strokeStyle = "rgba(201,214,230,0.75)";
  ctx.stroke();
  if (shine > 0.02) {
    ctx.fillStyle = hexA("#ffe9a8", 0.25 + 0.6 * shine);
    ctx.beginPath();
    ctx.moveTo(...P(0.05, 0.08)); ctx.lineTo(...P(0.3, 0.08)); ctx.lineTo(...P(0.22, 0.45)); ctx.lineTo(...P(0.02, 0.45));
    ctx.closePath();
    ctx.fill();
  }
  // legs
  ctx.strokeStyle = "rgba(20,24,30,0.9)";
  ctx.lineWidth = Math.max(0.8, s * 0.07);
  ctx.beginPath();
  ctx.moveTo(...P(0.2, 1)); ctx.lineTo(P(0.2, 1)[0], P(0.2, 1)[1] + s * 0.22);
  ctx.moveTo(...P(0.8, 1)); ctx.lineTo(P(0.8, 1)[0], P(0.8, 1)[1] + s * 0.22);
  ctx.stroke();
}

let glyphScale = 1; // smaller buildings on phones, where the whole country is ~380 px wide
export const setGlyphScale = (v) => { glyphScale = v; };
export const zoomFactor = (s) => Math.max(0.5, Math.min(1.7, Math.sqrt(s / 0.11))) * glyphScale;

// --- symbolic wind & solar fields --------------------------------------------------------------------------
export function drawFields(ctx, cam, dpr, fields, t, L, opts) {
  if (!fields) return [];
  const z = zoomFactor(cam.scale);
  const hits = [];
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const windSpeed = 0.25 + 3.2 * L.wind; // rad/s
  for (const f of fields.items) {
    if (opts.hidden && opts.hidden.has(f.tech)) continue;
    const [x, y] = cam.toScreen(f.x, f.y);
    if (x < -30 || y < -30 || x > cam.vw + 30 || y > cam.vh + 30) continue;
    if (f.tech === "wind") {
      const s = 7.5 * z;
      glow(ctx, x, y - s, s * 1.4, TECH.wind.color, 0.1 + 0.35 * L.wind);
      const ang = opts.still ? f.cell * 0.7 : t * windSpeed + f.cell * 0.7;
      turbine(ctx, x, y, s, ang, 0.8);
      hits.push({ kind: "field", item: f, x, y: y - s / 2, r: s * 0.9 });
    } else {
      const s = 8.5 * z;
      const shine = L.solar * opts.daylight(f);
      glow(ctx, x, y, s * 1.6, TECH.solar.color, 0.08 + 0.45 * shine);
      panelField(ctx, x, y, s, shine);
      hits.push({ kind: "field", item: f, x, y, r: s * 0.8 });
    }
  }
  ctx.restore();
  return hits;
}

// --- power plants as buildings ------------------------------------------------------------------------------
export function plantRadius(p, z) {
  return Math.max(7, Math.min(17, 5 + Math.sqrt(p.mw) * 0.28)) * z;
}

export function drawPlants(ctx, cam, dpr, plants, t, L, opts) {
  const hits = [];
  if (!plants) return hits;
  const z = zoomFactor(cam.scale);
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const order = plants.items.map((p, i) => [p, i]).sort((a, b) => a[0].y - b[0].y);
  for (const [p, idx] of order) {
    if (opts.hidden && opts.hidden.has(p.tech)) continue;
    const [x, y] = cam.toScreen(p.x, p.y);
    if (x < -40 || y < -40 || x > cam.vw + 40 || y > cam.vh + 40) continue;
    const r = plantRadius(p, z);
    const tech = TECH[p.tech];
    const level = L[p.tech] ?? 0;
    const pulse = opts.still ? 1 : 1 + 0.08 * Math.sin(t * 2.2 + idx);
    glow(ctx, x, y, r * (1.5 + 1.6 * level) * pulse, tech.color, 0.12 + 0.55 * level);
    hexPlate(ctx, x, y, r);
    ctx.fillStyle = "rgba(14,18,26,0.92)";
    ctx.fill();
    const sel = opts.selected === idx || opts.hover === idx;
    ctx.lineWidth = sel ? 2.4 : 1.6;
    ctx.strokeStyle = sel ? "#f2d16b" : tech.color;
    ctx.stroke();
    const tt = opts.still ? 0.3 : t;
    if (p.tech === "nuclear") iconNuclear(ctx, x, y + r * 0.08, r, tt, level);
    else if (p.tech === "gas") iconGas(ctx, x, y + r * 0.05, r, tt, level);
    else if (p.tech === "hydro") iconHydro(ctx, x, y, r, tt, level);
    else if (p.tech === "solar") iconSolar(ctx, x, y, r, tt, level, opts.daylight(p));
    // production bar ("output" of the technology, see About)
    const bw = r * 1.7, bh = Math.max(3, r * 0.22), bx = x - bw / 2, by = y + r + 2;
    roundRect(ctx, bx, by, bw, bh, bh / 2);
    ctx.fillStyle = "rgba(8,10,14,0.85)";
    ctx.fill();
    if (level > 0.005) {
      roundRect(ctx, bx, by, Math.max(bh, bw * Math.min(1, level)), bh, bh / 2);
      ctx.fillStyle = tech.color;
      ctx.fill();
    }
    if (cam.scale > 0.5 || sel) {
      ctx.font = `600 ${Math.round(11 * Math.min(1.2, z))}px "Palatino Linotype", Palatino, Georgia, serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(8,10,14,0.85)";
      const name = shortName(p.name);
      ctx.strokeText(name, x, by + bh + 2);
      ctx.fillStyle = "#f5efe0";
      ctx.fillText(name, x, by + bh + 2);
    }
    hits.push({ kind: "plant", idx, item: p, x, y, r: r + 3 });
  }
  ctx.restore();
  return hits;
}

export function shortName(n) {
  return n.replace(/^(Central (nuclear|térmica|hidroeléctrica|Hidroelèctrica|de ciclo combinado|Fotovoltaica) (de |del |de la )?|Presa de )/i, "").replace(/ hydro power plant$/i, "");
}

// --- interconnectors as trade routes ------------------------------------------------------------------------
const EXPORT = "#f2d16b";
const IMPORT = "#6fd3ff";

function quad(a, c, b, t) {
  const u = 1 - t;
  return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
}

// flows: { border: avgMW (negative = from Spain) }
export function drawLinks(ctx, cam, dpr, data, flows, t, opts) {
  const hits = [];
  if (!data) return hits;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const z = zoomFactor(cam.scale);
  const perBorder = {};
  for (const l of data.links) (perBorder[l.border] ||= []).push(l);
  for (const l of data.links) {
    const f = flows[l.border];
    const hub = data.borders[l.border].hub;
    const A = cam.toScreen(...l.a), B = cam.toScreen(...l.b), H = cam.toScreen(...hub);
    const C = [B[0] * 2 - (A[0] + H[0]) / 2, B[1] * 2 - (A[1] + H[1]) / 2]; // control so the curve passes through B
    const share = f == null ? null : f / perBorder[l.border].length;
    const mag = share == null ? 0 : Math.abs(share);
    const active = mag >= 5;
    const col = !active ? "rgba(170,170,170,0.6)" : share < 0 ? EXPORT : IMPORT;
    const w = (active ? 1.6 + Math.min(5, Math.sqrt(mag) / 7) : 1.2) * Math.min(1.3, z);
    const sel = opts.selected === l.border || opts.hover === l.border;
    // casing + line
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(A[0], A[1]);
    ctx.quadraticCurveTo(C[0], C[1], H[0], H[1]);
    ctx.strokeStyle = sel ? "rgba(242,209,107,0.45)" : "rgba(6,8,12,0.7)";
    ctx.lineWidth = w + (sel ? 6 : 3);
    ctx.stroke();
    ctx.strokeStyle = active ? hexA(col, 0.55) : col;
    ctx.lineWidth = w;
    ctx.stroke();
    // moving cargo: dots travel from seller to buyer
    if (active) {
      const n = Math.max(2, Math.min(10, Math.round(mag / 120)));
      const speed = 0.08 + Math.min(0.25, mag / 6000);
      for (let k = 0; k < n; k++) {
        let ph = ((opts.still ? 0.5 : t * speed) + k / n) % 1;
        if (share > 0) ph = 1 - ph; // import: from the hub towards Spain
        const [px, py] = quad(A, C, H, ph);
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.8, w * 0.75), 0, TAU);
        ctx.fill();
      }
    }
    // the border crossing: a small gate
    ctx.save();
    ctx.translate(B[0], B[1]);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = "#121a24";
    ctx.strokeStyle = active ? col : "#8a8a8a";
    ctx.lineWidth = 1.5;
    const g = 3.5 * Math.min(1.3, z);
    ctx.fillRect(-g, -g, 2 * g, 2 * g);
    ctx.strokeRect(-g, -g, 2 * g, 2 * g);
    ctx.restore();
    hits.push({ kind: "route", border: l.border, link: l, path: [A, C, H], w: w + 6 });
  }
  // banners at the hubs
  ctx.textBaseline = "middle";
  for (const [key, b] of Object.entries(data.borders)) {
    const f = flows[key];
    const [x, y] = cam.toScreen(...b.hub);
    if (x < -160 || y < -40 || x > cam.vw + 160 || y > cam.vh + 40) continue;
    const name = b.name;
    const dir = key === "baleares" ? (f < 0 ? "▶ to islands" : "◀ to peninsula") : f < 0 ? "▲ export" : "▼ import";
    const val = f == null ? "no data" : Math.abs(f) < 5 ? "idle" : `${dir} ${fmtPower(Math.abs(f))}`;
    const fs = Math.round(Math.max(10, 12 * Math.min(1, z * 1.1)));
    ctx.font = `700 ${fs}px "Palatino Linotype", Palatino, Georgia, serif`;
    const nw = ctx.measureText(name).width;
    ctx.font = `700 ${fs - 1}px ui-sans-serif, system-ui, sans-serif`;
    const vw = ctx.measureText(val).width;
    const h = fs + (fs < 12 ? 7 : 10), w = nw + vw + 26;
    const bx = x - w / 2, by = y - h / 2;
    const sel = opts.selected === key || opts.hover === key;
    roundRect(ctx, bx, by, w, h, 5);
    ctx.fillStyle = sel ? "rgba(36,32,26,0.97)" : "rgba(16,20,26,0.9)";
    ctx.fill();
    ctx.lineWidth = sel ? 2 : 1.2;
    ctx.strokeStyle = sel ? "#f2d16b" : b.color;
    ctx.stroke();
    ctx.fillStyle = b.color;
    ctx.fillRect(bx + 5, by + 5, 4, h - 10);
    ctx.textAlign = "left";
    ctx.font = `700 ${fs}px "Palatino Linotype", Palatino, Georgia, serif`;
    ctx.fillStyle = "#f5efe0";
    ctx.fillText(name, bx + 14, y + 0.5);
    ctx.font = `700 ${fs - 1}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillStyle = f == null || Math.abs(f) < 5 ? "#a69f8f" : f < 0 ? EXPORT : IMPORT;
    ctx.fillText(val, bx + 14 + nw + 8, y + 0.5);
    hits.push({ kind: "border", border: key, x0: bx, y0: by, x1: bx + w, y1: by + h });
  }
  ctx.restore();
  return hits;
}

export function fmtPower(mw) {
  return Math.abs(mw) >= 1000 ? (mw / 1000).toFixed(2) + " GW" : Math.round(mw) + " MW";
}

// distance from point to a quadratic curve (sampled)
export function nearCurve(px, py, [A, C, B], tol) {
  for (let k = 0; k <= 24; k++) {
    const [x, y] = quad(A, C, B, k / 24);
    if ((x - px) ** 2 + (y - py) ** 2 <= tol * tol) return true;
  }
  return false;
}
