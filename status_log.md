# Project Status Log

## Oakville Swim Schedule
**Status:** Complete (Data Extraction Verified)

### Achievements
- **API Discovery:** Identified the hidden API endpoint used by the PerfectMind widget: `https://townofoakville.perfectmind.com/24974/Clients/BookMe4BookingPagesV2/ClassesV2`.
- **Authentication/Authorization:** Confirmed that the API is public and requires specific `calendarId` and `widgetId` parameters, but no complex auth tokens.
- **Pagination Logic:** Reverse-engineered the pagination mechanism. The API returns a `nextKey` (field: `after`) which must be passed to subsequent requests with `page=0` to retrieve the next batch of results.
- **Data Coverage:** Verified that the fetcher retrieves all swim types (Length, Leisure, Combo, etc.) across all 6 Oakville pool locations (Glen Abbey, Iroquois Ridge, Oakville Trafalgar, Queen Elizabeth Park, Sixteen Mile Sports Complex, White Oaks Pool).
- **Fetcher Script:** `oakville_fetcher.py` fetches the schedule for any specified duration (default 14 days).
- **Normalized Output:** Exposes `fetch_schedule(days)` returning the unified event format shared by all four sources.

### Artifacts
- `oakville_fetcher.py`: Python script to fetch and parse the schedule.
- *(Stale reverse-engineering dumps `oakville_api_response.json`, `oakville_curl.html`, `oakville_controller.js`, and `burlington_classes.html` were removed from the repo root during cleanup.)*

---

## Burlington Swim Schedule
**Status:** Complete (Data Extraction Verified)

### Achievements
- **API Re-use:** Successfully adapted the Oakville fetcher logic for Burlington, as both use the PerfectMind platform.
- **Data Verification:** Confirmed that the Burlington API (`https://cityofburlington.perfectmind.com/22818/...`) returns the same JSON structure.
- **Coverage:** Verified fetching of all swim types (Lap Swim, Fun Swim, Combo Swim, etc.) across all 4 indoor pools (Aldershot, Angela Coughlan, Centennial, Tansley Woods).
- **Normalized Output:** Exposes `fetch_schedule(days)` returning the unified event format.

### Artifacts
- `burlington_fetcher.py`: Python script to fetch and parse the schedule.

---

## Mississauga Swim Schedule
**Status:** Complete (REST API — browser automation no longer used)

### Achievements
- **API Discovery (session 2026-02-18):** Using the Chrome DevTools MCP to inspect live network traffic, discovered that the Active Communities platform exposes a full REST API at `/rest/onlinecalendar/multicenter/events`. This was previously unknown — earlier attempts used brittle Playwright browser automation.
- **Session-free access confirmed:** Tested the API via server-side HTTP requests with no cookies or session tokens. Returns HTTP 200 with clean JSON — no browser required.
- **Centre discovery:** Identified all 21 Mississauga centres via the `/rest/onlinecalendar/filters` endpoint. 11 of these have pools; the rest are arenas, gyms, and libraries. All 21 are passed to the API and pool events are filtered client-side by `"Pool" in facility_name`.
- **Swim centres with pools (11):** Burnhamthorpe, Carmen Corbasson, Churchill Meadows, Clarkson, Erin Meadows, Frank McKechnie, Huron Park, Malton, Meadowvale, Mississauga Valley, River Grove.
- **Fetcher rewrite:** `mississauga_fetcher.py` replaced entirely — ~160 lines of async Playwright code reduced to standard `requests.post()`.

### Key API Details
- **Endpoint:** `POST https://anc.ca.apm.activecommunities.com/activemississauga/rest/onlinecalendar/multicenter/events?locale=en-US`
- **calendar_id:** `1` = Drop In Programs (includes all swim events)
- **Authentication:** None — public API, no session required
- **Date filtering:** API does not strictly honour `search_start_time`/`search_end_time`; additional client-side filtering applied

### Artifacts
- `mississauga_fetcher.py`: Rewritten REST-based fetcher.
- `mississauga_schedule.json`: Output file (generated, safe to overwrite).

---

## YMCA Oakville Swim Schedule
**Status:** Complete (Static Weekly Schedule)

### Achievements
- **Static schedule generator:** Added `ymca_fetcher.py` to generate YMCA Oakville Leisure Pool `Family Swim` sessions from its fixed weekly schedule (no API required).
- **Unified schema:** Exposes `fetch_schedule(days=14)` returning the same normalized event format (`city: "YMCA"`, `center: "YMCA Oakville"`, `source: "static"`).

### Artifacts
- `ymca_fetcher.py`: Static weekly schedule generator.

---

## Aggregation Layer & Centre Directory
**Status:** Complete

### Achievements
- **Unified data model:** All four `fetch_schedule()` functions return the same dict schema: `city, center, facility, activity, date, start_time, end_time, source`.
- **Centre directory (`centres.json`):** Stores city and street address metadata for all 22 pool centres across Oakville, Burlington, Mississauga, and YMCA Oakville (including Sixteen Mile Sports Complex) for clickable Google Maps links.
- **Aggregator script:** `aggregator.py` imports all four fetchers, embeds `centres.json`, combines and sorts results by `(date, start_time)`, and writes `schedule.json` with metadata.

### Artifacts
- `aggregator.py`: Main aggregation script. Run with `python aggregator.py`.
- `centres.json`: Pool centre directory with addresses.
- `schedule.json`: Combined output (generated, safe to overwrite).

---

## Frontend Dashboard
**Status:** Live — https://dashboard-red-two-63.vercel.app

### Achievements
- **Next.js 16 app** in `dashboard/` with TypeScript + Tailwind CSS, deployed to Vercel
- **Server + Client split** — `dashboard/app/page.tsx` loads `dashboard/public/schedule.json` with `'use cache'` and passes data to `dashboard/app/components/SwimDashboardClient.tsx`
- **Family / Adult mode toggle** — uses explicit `FAMILY_ACTIVITIES` and `SENSORY_ACTIVITIES` allowlists (replaced earlier keyword matching)
- **Date tabs** — 7 days (Today, Tomorrow, and the next 5 days)
- **City filter chips** — All / Oakville (blue) / Burlington (emerald/green) / Mississauga (rose) / YMCA (amber)
- **Open Now / Starting Soon section** — highlights sessions active or starting within 90 minutes (Today only)
- **Sensory Swim badge** — amber card highlight for sensory swim sessions
- **Google Maps links** — clickable centre names backed by `centres.json`
- **Static data serving** — `dashboard/public/schedule.json` committed to repo and refreshed daily by GitHub Actions

### Artifacts
- `dashboard/` — Next.js app (source + `node_modules` excluded from git)
- `dashboard/public/schedule.json` — static data file, committed and refreshed daily by Actions
- Vercel project: `toms-projects-6a9e29da/dashboard`, root directory set to `dashboard/`

---

## Testing & CI/CD
**Status:** Active

### Test Commands
- **Python offline unit & schema tests:** `pytest -v` (validates fetchers, aggregator, `centres.json`, and ensures every centre in `dashboard/public/schedule.json` exists in `centres.json` with a non-empty address)
- **Live municipal API & Vercel deployment tests:** `pytest -m live -v`
- **Dashboard checks:** `cd dashboard && npm run typecheck && npm run lint && npm test && npm run build`

### GitHub Actions Workflows
- `.github/workflows/ci.yml` — runs Python (`pytest -v`) and dashboard (`typecheck`, `lint`, `test`, `build`) checks on PRs and pushes to `main`
- `.github/workflows/refresh-schedule.yml` — daily 7 AM ET schedule refresh committing `dashboard/public/schedule.json`
- `.github/workflows/live-verify.yml` — post-refresh and daily live verification against municipal APIs and the deployed Vercel site
