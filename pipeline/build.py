"""Build the static data the live site needs (everything live comes from REData in the browser).

Inputs
  data/world.json              hex basemap copied from the sibling project (slimmed in place)
  raw/sibling_resources.json   power plants (Wikidata, CC0) copied from the sibling project
  raw/regions/*.json           monthly REData by autonomous community (pipeline/fetch_regions.py)

Outputs
  data/world.json      without the municipality layer (not needed here)
  data/plants.json     nuclear, hydro, solar and combined-cycle plants as map buildings
  data/links.json      interconnector corridors (lon/lat projected to world units)
  data/regions.json    per community: monthly generation by technology group + demand
  data/fields.json     symbolic wind and solar fields placed in each community, count ~ its output

Run: /tmp/esciv_venv/bin/python -I pipeline/build.py
"""
import glob
import json
import math
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
RAW = os.path.join(ROOT, "raw")

# --- projection (same maths as the sibling's pipeline/build.py LCC + MapProj) -----------------------------------
class Proj:
    def __init__(self, p):
        lat1, lat2, lat0, lon0, R = (math.radians(p["lat1"]), math.radians(p["lat2"]), math.radians(p["lat0"]),
                                     math.radians(p["lon0"]), p["R"])
        self.n = math.log(math.cos(lat1) / math.cos(lat2)) / math.log(
            math.tan(math.pi / 4 + lat2 / 2) / math.tan(math.pi / 4 + lat1 / 2))
        self.F = math.cos(lat1) * math.tan(math.pi / 4 + lat1 / 2) ** self.n / self.n
        self.R = R
        self.rho0 = R * self.F / math.tan(math.pi / 4 + lat0 / 2) ** self.n
        self.lon0 = lon0
        self.xmin, self.ymax, self.S = p["xmin_km"], p["ymax_km"], p["units_per_km"]
        self.shift = p["canary_shift_km"]

    def world(self, lon, lat):
        rho = self.R * self.F / math.tan(math.pi / 4 + math.radians(lat) / 2) ** self.n
        th = self.n * (math.radians(lon) - self.lon0)
        x, y = rho * math.sin(th), self.rho0 - rho * math.cos(th)
        if lon < -12.5 and lat < 30.5:
            x, y = x + self.shift[0], y + self.shift[1]
        return round((x - self.xmin) * self.S, 1), round((self.ymax - y) * self.S, 1)


# --- technology groups (must match js/model.js) ----------------------------------------------------------------
GROUPS = {
    "Carbón": "coal", "Motores diésel": "coal", "Turbina de gas": "coal", "Turbina de vapor": "coal", "Fuel + Gas": "coal",
    "Nuclear": "nuclear", "Ciclo combinado": "gas", "Eólica": "wind", "Solar fotovoltaica": "solar",
    "Solar térmica": "solar", "Cogeneración": "cogen", "Residuos no renovables": "cogen", "Hidráulica": "hydro",
    "Hidroeólica": "otherren", "Otras renovables": "otherren", "Residuos renovables": "otherren",
}
RENEWABLE = {"wind", "solar", "hydro", "otherren"}

# REData geo id -> INE community code (world.json communities[].id)
GEO = {
    "4": "01", "5": "02", "11": "03", "8743": "04", "8742": "05", "6": "06", "8": "07", "7": "08", "9": "09",
    "15": "10", "16": "11", "17": "12", "13": "13", "21": "14", "14": "15", "10": "16", "20": "17",
    "8744": "18", "8745": "19",
}

# Interconnector corridors: (id, border, name, Spanish end lon/lat, foreign end lon/lat). Approximate substation
# positions of the main cross-border lines (REE / ENTSO-E maps). REData publishes flows per border, not per line.
LINKS = [
    ("fr-w", "francia", "Hernani – Argia (Gipuzkoa)", (-1.98, 43.25), (-1.30, 43.45)),
    ("fr-c", "francia", "Biescas – Pragnères (Aragón)", (-0.30, 42.62), (-0.05, 42.95)),
    ("fr-e", "francia", "Santa Llogaia – Baixàs (HVDC, Girona)", (2.93, 42.22), (2.80, 42.78)),
    ("pt-n", "portugal", "Cartelle – Lindoso (Galicia)", (-7.98, 42.18), (-8.35, 41.80)),
    ("pt-d", "portugal", "Aldeadávila – Lagoaça (Duero)", (-6.68, 41.22), (-7.10, 41.12)),
    ("pt-t", "portugal", "Cedillo – Falagueira (Tajo)", (-7.50, 39.66), (-7.90, 39.45)),
    ("pt-s", "portugal", "Puebla de Guzmán – Tavira (Andalucía)", (-7.25, 37.60), (-7.70, 37.20)),
    ("ma", "marruecos", "Tarifa – Fardioua (submarine)", (-5.62, 36.03), (-5.55, 35.62)),
    ("ad", "andorra", "Adrall – Andorra", (1.38, 42.32), (1.53, 42.52)),
    ("bal", "baleares", "Morvedre – Santa Ponsa (submarine HVDC)", (-0.25, 39.66), (2.42, 39.52)),
]
BORDERS = {
    "francia": {"name": "France", "hub": (0.00, 43.85), "color": "#4f7fd6"},
    "portugal": {"name": "Portugal", "hub": (-8.45, 40.55), "color": "#3fae6a"},
    "marruecos": {"name": "Morocco", "hub": (-5.30, 35.25), "color": "#d65a4f"},
    "andorra": {"name": "Andorra", "hub": (1.75, 42.80), "color": "#b27ad6"},
    "baleares": {"name": "Balearic link", "hub": (1.25, 39.05), "color": "#d6b04f"},
}


def hash01(i, salt=0):
    h = (i * 374761393 + salt * 668265263) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    h ^= h >> 16
    return h / 4294967296


def slim_world():
    path = os.path.join(DATA, "world.json")
    w = json.load(open(path))
    for k in ("muni", "munis"):
        w.pop(k, None)
    with open(path, "w") as f:
        json.dump(w, f, separators=(",", ":"))
    return w


def build_plants():
    res = json.load(open(os.path.join(RAW, "sibling_resources.json")))
    keep = {"nuclear": "nuclear", "hydro": "hydro", "solar": "solar", "thermal": "gas"}
    items = []
    for it in res["items"]:
        if it["type"] not in keep:
            continue
        items.append({"tech": keep[it["type"]], "name": it["name"], "x": it["x"], "y": it["y"], "cell": it["cell"],
                      "mw": it["value"], "detail": it.get("detail"), "wikidata": it.get("wikidata"),
                      "province": it.get("province")})
    items.sort(key=lambda p: -p["mw"])
    types = {t["id"]: t["description"] for t in res["types"] if t["id"] in keep}
    out = {"source": "Wikidata (CC0), via the sibling project's pipeline", "notes": {keep[k]: v for k, v in types.items()},
           "items": items}
    with open(os.path.join(DATA, "plants.json"), "w") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    return out


def build_links(proj):
    links = []
    for lid, border, name, a, b in LINKS:
        ax, ay = proj.world(*a)
        bx, by = proj.world(*b)
        links.append({"id": lid, "border": border, "name": name, "a": [ax, ay], "b": [bx, by]})
    borders = {}
    for k, v in BORDERS.items():
        hx, hy = proj.world(*v["hub"])
        borders[k] = {"name": v["name"], "hub": [hx, hy], "color": v["color"]}
    with open(os.path.join(DATA, "links.json"), "w") as f:
        json.dump({"links": links, "borders": borders}, f, ensure_ascii=False, indent=1)


def parse_series(d):
    """REData response -> {title: {month: value}} (keyed by datetime, never by position)."""
    out = {}
    for inc in d.get("included", []):
        a = inc.get("attributes", {})
        vals = {}
        for v in a.get("values", []):
            vals[v["datetime"][:7]] = v["value"]
        out[a.get("title")] = vals
    return out


def build_regions():
    files = glob.glob(os.path.join(RAW, "regions", "gen_*.json"))
    meta = {}
    qpath = os.path.join(RAW, "regions", "_query.json")
    if os.path.exists(qpath):
        meta = json.load(open(qpath))
    regions = {}
    months_all = set()
    for path in files:
        geo = os.path.basename(path)[4:-5]
        if geo not in GEO:
            continue
        gen = parse_series(json.load(open(path)))
        dem_path = os.path.join(RAW, "regions", f"dem_{geo}.json")
        dem = parse_series(json.load(open(dem_path))) if os.path.exists(dem_path) else {}
        months = sorted({m for s in gen.values() for m in s})
        per_month = {}
        for m in months:
            g = {}
            for title, s in gen.items():
                if title in ("Generación total",) or m not in s:
                    continue
                grp = GROUPS.get(title)
                if grp is None:
                    print("unknown technology", title, file=sys.stderr)
                    continue
                g[grp] = round(g.get(grp, 0) + s[m], 1)
            total = gen.get("Generación total", {}).get(m)
            demand = dem.get("Demanda", {}).get(m)
            per_month[m] = {"gen": g, "total": round(total, 1) if total is not None else round(sum(g.values()), 1),
                            "demand": round(demand, 1) if demand is not None else None}
        months_all.update(months)
        regions[GEO[geo]] = {"geo": geo, "months": per_month}
    with open(os.path.join(DATA, "regions.json"), "w") as f:
        json.dump({"source": "Red Eléctrica, REData API (generacion/estructura-generacion and demanda/evolucion, "
                             "time_trunc=month, geo_limit=ccaa)", "unit": "MWh", "fetched": meta.get("fetched"),
                   "months": sorted(months_all), "regions": regions}, f, ensure_ascii=False, separators=(",", ":"))
    return regions


def place_fields(world, regions):
    """Symbolic wind / solar fields: per community, N glyphs with N ~ its trailing-12-month output."""
    cols = world["grid"]["cols"]
    R = world["grid"]["radius"]
    W = math.sqrt(3) * R
    n = len(world["water"])
    ccaa_ids = [c["id"] for c in world["communities"]]
    cells_by = {k: [] for k in range(len(ccaa_ids))}
    for i in range(n):
        if world["water"][i] == 0 and world["country"][i] == 0 and world["ccaa"][i] >= 0:
            cells_by[world["ccaa"][i]].append(i)
    cover_key = {c["id"]: c["key"] for c in world["tables"]["cover"]}

    def centre(i):
        r, c = divmod(i, cols)
        return (c + 0.5 * (r & 1)) * W + W / 2, r * 1.5 * R + R

    taken = set()
    fields = []
    per_twh = 1.1
    for k, cid in enumerate(ccaa_ids):
        reg = regions.get(cid)
        if not reg:
            continue
        months = sorted(reg["months"])[-12:]
        for tech in ("wind", "solar"):
            twh = sum(reg["months"][m]["gen"].get(tech, 0) for m in months) / 1e6
            count = int(round(twh * per_twh))
            if count == 0 and twh > 0.15:
                count = 1
            if count == 0:
                continue
            cand = []
            for i in cells_by[k]:
                rel = world["relief"][i]
                cov = cover_key.get(world["cover"][i], "none")
                if cov in ("urban", "wetland", "snow"):
                    continue
                if tech == "wind":
                    score = {0: 0.0, 1: 1.2, 2: 1.6, 3: -5}[rel] + min(world["elev"][i], 1600) / 1600 + hash01(i, 41) * 0.9
                else:
                    if rel >= 2:
                        continue
                    score = (1.0 if rel == 0 else 0.2) + (0.8 if cov in ("cropland", "sparse", "grassland", "scrub") else 0) + hash01(i, 43) * 1.2
                cand.append((score, i))
            cand.sort(reverse=True)
            chosen = []
            spacing = 3.2 * W if len(cells_by[k]) > 300 else 2.1 * W
            for _, i in cand:
                if i in taken:
                    continue
                x, y = centre(i)
                if any((x - a) ** 2 + (y - b) ** 2 < spacing ** 2 for a, b in chosen):
                    continue
                chosen.append((x, y))
                taken.add(i)
                fields.append({"tech": tech, "ccaa": cid, "cell": i, "x": round(x, 1), "y": round(y, 1)})
                if len(chosen) >= count:
                    break
    with open(os.path.join(DATA, "fields.json"), "w") as f:
        json.dump({"rule": f"One glyph per ~{1 / per_twh:.1f} TWh of the community's wind or solar output over the last 12 "
                           "months available (REData, by community); placed on windy ridges / flat open land of that "
                           "community. Symbolic: these are not individual wind farms or solar parks.",
                   "twh_per_glyph": round(1 / per_twh, 2), "items": fields}, f, separators=(",", ":"))
    return fields


def main():
    world = slim_world()
    proj = Proj(world["projection"])
    # sanity check against two Wikidata points placed by the sibling pipeline
    for lon, lat, ex in ((-5.69694444, 39.80805556, (3359.3, 2562.7)), (-3.060277777, 37.223055555, (4490.8, 4009.6))):
        got = proj.world(lon, lat)
        assert abs(got[0] - ex[0]) < 1 and abs(got[1] - ex[1]) < 1, (got, ex)
    plants = build_plants()
    build_links(proj)
    regions = build_regions()
    fields = place_fields(world, regions)
    print(f"plants {len(plants['items'])}, regions {len(regions)}, fields {len(fields)}")


if __name__ == "__main__":
    main()
