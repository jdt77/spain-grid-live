// Lambert conformal conic used by world.json (same maths as pipeline/build.py) and a small solar-position model.
const D2R = Math.PI / 180;

export function makeProjection(p) {
  const lat1 = p.lat1 * D2R, lat2 = p.lat2 * D2R, lat0 = p.lat0 * D2R, lon0 = p.lon0 * D2R, R = p.R;
  const n = Math.log(Math.cos(lat1) / Math.cos(lat2)) / Math.log(Math.tan(Math.PI / 4 + lat2 / 2) / Math.tan(Math.PI / 4 + lat1 / 2));
  const F = (Math.cos(lat1) * Math.pow(Math.tan(Math.PI / 4 + lat1 / 2), n)) / n;
  const rho0 = (R * F) / Math.pow(Math.tan(Math.PI / 4 + lat0 / 2), n);
  const S = p.units_per_km;
  return {
    toWorld(lon, lat) {
      const rho = (R * F) / Math.pow(Math.tan(Math.PI / 4 + (lat * D2R) / 2), n);
      const th = n * (lon * D2R - lon0);
      let x = rho * Math.sin(th), y = rho0 - rho * Math.cos(th);
      if (lon < -12.5 && lat < 30.5) { x += p.canary_shift_km[0]; y += p.canary_shift_km[1]; }
      return [(x - p.xmin_km) * S, (p.ymax_km - y) * S];
    },
    // inverse for the main (non-inset) map
    toLonLat(X, Y) {
      const x = X / S + p.xmin_km;
      const dy = rho0 - (p.ymax_km - Y / S);
      const rho = Math.sign(n) * Math.hypot(x, dy);
      const th = Math.atan2(x, dy);
      const lat = 2 * Math.atan(Math.pow((R * F) / rho, 1 / n)) - Math.PI / 2;
      return [(lon0 + th / n) / D2R, lat / D2R];
    },
  };
}

// Solar elevation in degrees (NOAA-style low-precision formulae, good to a fraction of a degree).
export function sunElevation(date, lon, lat) {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const d = jd - 2451545.0;
  const g = (357.529 + 0.98560028 * d) * D2R;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * D2R;
  const e = (23.439 - 0.00000036 * d) * D2R;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L));
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  const lst = (gmst * 15 + lon) * D2R;
  const ha = lst - ra;
  const la = lat * D2R;
  const el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha));
  return el / D2R;
}

// Next sunrise / sunset (elevation crossing -0.83°) after `from`, scanning in 2-minute steps (cheap enough, once a minute).
export function nextSunEvent(from, lon, lat) {
  const h0 = -0.83;
  let prev = sunElevation(from, lon, lat);
  for (let m = 2; m <= 26 * 60; m += 2) {
    const t = new Date(from.getTime() + m * 60000);
    const el = sunElevation(t, lon, lat);
    if (prev < h0 && el >= h0) return { kind: "sunrise", at: t };
    if (prev >= h0 && el < h0) return { kind: "sunset", at: t };
    prev = el;
  }
  return null;
}
