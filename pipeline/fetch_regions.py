"""Download monthly generation-by-technology and demand per autonomous community from REData.

REData only serves regional (geo_limit=ccaa) data at month/year resolution, with a lag of a few
months, so this is fetched once into raw/regions/ and turned into data/regions.json by build.py.

Usage: python -I pipeline/fetch_regions.py [START YYYY-MM] [END YYYY-MM]
Polite: one request at a time, 2.5 s apart, retries with back-off, skips files that already exist.
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "raw", "regions")
BASE = "https://apidatos.ree.es/es/datos/"

# REData geo ids (from the API documentation page) -> INE community code used by world.json
GEO = {
    "4": "01", "5": "02", "11": "03", "8743": "04", "8742": "05", "6": "06", "8": "07", "7": "08", "9": "09",
    "15": "10", "16": "11", "17": "12", "13": "13", "21": "14", "14": "15", "10": "16", "20": "17",
    "8744": "18", "8745": "19",
}
WIDGETS = {"gen": "generacion/estructura-generacion", "dem": "demanda/evolucion"}
# The island systems and Ceuta/Melilla answer 502 with geo_limit=ccaa; their electric-system ids work instead.
SYSTEM_LIMIT = {"8742": "canarias", "8743": "baleares", "8744": "ceuta", "8745": "melilla"}


def get(url):
    req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "spain-grid-live/0.1 (static site build)"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def main():
    start = sys.argv[1] if len(sys.argv) > 1 else "2025-09"
    end = sys.argv[2] if len(sys.argv) > 2 else "2026-10"
    y, m = map(int, end.split("-"))
    last_day = [31, 29 if y % 4 == 0 else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]
    q = f"start_date={start}-01T00:00&end_date={end}-{last_day:02d}T23:59&time_trunc=month&geo_trunc=electric_system&geo_limit=ccaa"
    os.makedirs(OUT, exist_ok=True)
    for geo in GEO:
        for key, widget in WIDGETS.items():
            path = os.path.join(OUT, f"{key}_{geo}.json")
            if os.path.exists(path):
                continue
            urls = [f"{BASE}{widget}?{q}&geo_ids={geo}"]
            if geo in SYSTEM_LIMIT:
                urls.insert(0, f"{BASE}{widget}?{q.replace('geo_limit=ccaa', 'geo_limit=' + SYSTEM_LIMIT[geo])}&geo_ids={geo}")
            for attempt in range(4):
                url = urls[attempt % len(urls)]
                try:
                    body = get(url)
                    json.loads(body)
                    with open(path, "wb") as f:
                        f.write(body)
                    print(f"ok   {key} {geo} {len(body)}B", flush=True)
                    break
                except (urllib.error.URLError, ValueError, TimeoutError) as e:
                    wait = 5 * (2 ** attempt)
                    print(f"fail {key} {geo} attempt {attempt + 1}: {e}; waiting {wait}s", flush=True)
                    time.sleep(wait)
            time.sleep(2.5)
    with open(os.path.join(OUT, "_query.json"), "w") as f:
        json.dump({"query": q, "fetched": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}, f)


if __name__ == "__main__":
    main()
