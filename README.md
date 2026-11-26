# La Red — Spain's electricity grid, live, as a strategy game

Spain's power system drawn like the overview screen of a power-plant management game: demand is the population to
supply, power plants are buildings that glow with their technology's output, interconnectors are trade routes, and a
council of advisors reads the numbers out loud. Everything comes from Red Eléctrica's public REData API, fetched by
your browser. When a figure isn't available, the screen says so instead of guessing.

**Live: https://jdt77.github.io/spain-grid-live/**

It is a sibling of the [España strategy map](https://jdt77.github.io/espana-strategy-map/), whose hex basemap,
renderer and look it reuses.

## Run it

It is a static site with no build step and no dependencies. Serve the folder over HTTP, because ES modules and
`fetch` don't work from `file://`:

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

Your browser needs internet access to reach `apidatos.ree.es`, which sends `access-control-allow-origin: *`.

Controls: drag to pan, scroll or pinch to zoom, click a plant, field, trade banner or region. `1`–`4` switch lenses
(grid, top source, renewables, self-supply). `P` / `F` / `T` toggle plants, wind/solar fields and trade routes.
`,` / `.` step through the last 8 days and `N` returns to live. `0` shows the whole country, `I` opens About &
sources, `?` opens help and `Esc` closes panels. The view, lens, day and selection are kept in the URL hash.

## What's on screen

| Element | What it shows | REData widget |
|---|---|---|
| Top bar | Demand now vs forecast, generation (day average), renewable share, CO₂ intensity, spot and PVPC price now, net exchange, Madrid clock with the "turn" (5-minute interval of the day) | see below |
| Grid Council | Today's mix as a segmented bar and per technology, plus advisor messages generated from the numbers by fixed rules | all of the below |
| Ledger | Demand today (real vs forecast, 5-min) with a "now" marker; spot (15-min) and PVPC (hourly) prices; trade and pumped storage; generation by technology for the last 8 days (click a day to replay it). Every chart has a table view. | |
| Map | Hex terrain, muted like a control room and darker where the sun is down (sun position computed locally). Plants are buildings whose glow and bar follow their technology's national output (nuclear: output ÷ the 7.1 GW of nuclear capacity on the map; others: share of generation). Symbolic wind and solar fields per community. Animated trade routes (gold for export, cyan for import). | |
| Lenses | Top source, renewable share and self-supply (generation ÷ demand) per autonomous community | regional, monthly |
| Panels | Plant: capacity, what its technology produces nationally, 8-day history. Community: latest month and 12 months, plus today's balance for the Balearic, Canary, Ceuta and Melilla systems. Border: today's scheduled exchange and 8 days. | |

### REData widgets used (all `https://apidatos.ree.es/es/datos/…`)

| Widget | Granularity | Used for |
|---|---|---|
| `demanda/demanda-tiempo-real` (`time_trunc=hour`) | 5 minutes, today and past days | demand now, forecast, peaks, demand chart |
| `mercados/precios-mercados-tiempo-real` (`time_trunc=hour`) | spot every 15 min, PVPC hourly, today and tomorrow | prices |
| `balance/balance-electrico` (`time_trunc=day`, 8 days) | daily; today is REE's provisional figure | mix, renewable share, pumped storage, net exchange, demand per day |
| `generacion/no-renovables-detalle-emisiones-CO2` (`day`) | daily | CO₂ (sum of tCO₂-eq per technology ÷ generation) |
| `intercambios/todas-fronteras-programados` (`day`) | daily scheduled programmes per border | trade routes and their MW |
| `intercambios/enlace-baleares` (`day`) | daily | Balearic link |
| `balance/balance-electrico` with `geo_limit=baleares/canarias/ceuta/melilla` | daily | island-system panels (loaded when you open them) |
| `generacion/estructura-generacion` (`time_trunc=hour`) | — | tried at most once an hour (then less often), and used if REE starts serving hourly data again; the browser console shows that 400 |
| `generacion/estructura-generacion` + `demanda/evolucion` with `geo_limit=ccaa`, `time_trunc=month` | monthly, a few months behind | lenses and community panels, fetched once by `pipeline/fetch_regions.py` into `data/regions.json` |

What didn't work when this was built (26 Nov 2026):

- Hourly generation (`time_trunc=hour` on `estructura-generacion`, `evolucion-renovable-no-renovable`, `balance-electrico` and the exchange widgets) returns 400 "Los datos solicitados no están disponibles en este momento". So the generation mix is daily, not live.
- `generacion/potencia-instalada` (installed capacity) returns 500. Nuclear capacity is the sum of the five Wikidata sites instead (7,117 MW).
- Physical and per-line exchanges (`francia-frontera`, `frontera-fisicos`, `todas-fronteras-fisicos`, `lineas-*`) return 502. Only the scheduled programmes work.
- Regional data only comes monthly or yearly, never daily. The island systems and Ceuta/Melilla need their electric-system `geo_limit` (with `geo_limit=ccaa` they return 502).
- The `tCO2 eq./MWh` series of the CO₂ widget does not match that widget's own totals, so the site computes intensity itself.

### Being a polite client

Requests go one at a time, about a second apart. Each answer is cached in memory and in localStorage with a
timestamp, and reused until it is older than its refresh time: 5 minutes for demand, 15 for the balance, 30 for the
rest, and 12 hours for past days. The page checks once a minute and never while the tab is hidden. Errors back off
exponentially, starting at 2 minutes (15 for "not available" answers, 60 for the hourly-mix probe) and going up to 2 hours, and the last good value
stays on screen. The page never spoofs headers or works around limits.

## Data sources & attribution

- **Fuente: Red Eléctrica (REData).** Electricity data © Red Eléctrica de España, via the [REData API](https://www.ree.es/es/apidatos).
- Power plants: Wikidata (CC0), as selected by the sibling project. That covers nuclear sites, combined-cycle gas plants of 400 MW or more, hydro of 200 MW or more and the two solar stations of 100 MW or more.
- Basemap (from the sibling project): IGN boundaries via es-atlas, CORINE Land Cover, Terrarium DEM, Natural Earth.
- Interconnector corridors are placed at approximate substation positions, for orientation only.

Independent and unofficial, not affiliated with Red Eléctrica.

## Layout

```
index.html, css/, js/          the app (plain ES modules)
  js/api.js                    REData client: queue, cache, back-off
  js/model.js                  responses -> numbers, technology groups, advisor rules
  js/layers.js                 day/night shading, buildings, fields, trade routes (canvas)
  js/charts.js                 SVG charts (line, stacked columns, segmented bar, diverging bars, tables)
  js/ui.js, js/main.js         panels, modals, input, URL hash
  js/render.js, hex.js, camera.js, format.js   copied from the sibling (tile-cached hex terrain)
data/                          world.json (sibling basemap, slimmed), plants.json, links.json, regions.json, fields.json
pipeline/fetch_regions.py      downloads the monthly regional data into raw/regions (polite, resumable)
pipeline/build.py              builds data/*.json from the sibling files and raw/regions
pipeline/probe_api.py          the probe used to find which widgets work
raw/                           downloads (not needed to run the site)
```

To refresh the regional snapshot:

```sh
rm -r raw/regions
python3 -I pipeline/fetch_regions.py 2025-11 2026-10   # START END months; about 3 minutes
python3 -I pipeline/build.py
```
