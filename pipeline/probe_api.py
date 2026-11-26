"""Probe REData widgets politely and summarise what each returns.

Usage: python -I pipeline/probe_api.py OUTDIR spec [spec ...]
spec = name|category/widget|query   (query without leading ?)
Saves each response to OUTDIR/name.json and prints a summary. One request per ~1.5 s.
"""
import json
import sys
import time
import urllib.error
import urllib.request

BASE = "https://apidatos.ree.es/es/datos/"


def summarise(d):
    out = []
    if "errors" in d:
        return "ERRORS " + json.dumps(d["errors"])[:300]
    top = d.get("data", {})
    out.append(f"data.type={top.get('type')!r} last-update={top.get('attributes', {}).get('last-update')}")
    for inc in d.get("included", []):
        a = inc.get("attributes", {})
        if "content" in a:  # grouped (e.g. balance)
            out.append(f"  GROUP {inc.get('type')} id={inc.get('id')} title={a.get('title')!r}")
            for c in a["content"]:
                ca = c.get("attributes", {})
                v = ca.get("values", [])
                out.append(f"    - {c.get('type')!r} id={c.get('id')} title={ca.get('title')!r} comp={ca.get('composite')} n={len(v)} first={v[:1]} last={v[-1:]}")
        else:
            v = a.get("values", [])
            out.append(f"  {inc.get('type')!r} id={inc.get('id')} title={a.get('title')!r} color={a.get('color')} n={len(v)} first={v[:1]} last={v[-1:]}")
    return "\n".join(out)


def main():
    outdir = sys.argv[1]
    for spec in sys.argv[2:]:
        name, path, q = spec.split("|", 2)
        url = BASE + path + "?" + q
        t0 = time.time()
        try:
            req = urllib.request.Request(url, headers={"Accept": "application/json", "User-Agent": "spain-grid-live-probe/0.1"})
            with urllib.request.urlopen(req, timeout=40) as r:
                body = r.read()
                code = r.status
        except urllib.error.HTTPError as e:
            body = e.read()
            code = e.code
        except Exception as e:  # noqa
            print(f"### {name}: EXC {e}")
            time.sleep(1.5)
            continue
        with open(f"{outdir}/{name}.json", "wb") as f:
            f.write(body)
        try:
            d = json.loads(body)
            s = summarise(d)
        except Exception:
            s = body[:300]
        print(f"### {name}: HTTP {code} {len(body)}B {time.time()-t0:.1f}s  {path}?{q}\n{s}")
        time.sleep(1.5)


main()
