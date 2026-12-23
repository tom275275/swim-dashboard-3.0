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
- **Shared PerfectMind client (`perfectmind_fetcher.py`):** Deduplicated Oakville and Burlington pagination (`page=0` + `nextKey`), `America/Toronto` date bounds, exponential-backoff retries, whitespace normalization, deduplication, sub-facility extraction (`Facility`), and optional `spots` / `is_full` / `booking_url` metadata.
- **Unified data model:** All four `fetch_schedule()` functions return required keys (`city, center, facility, activity, date, start_time, end_time, source`) plus optional `spots`, `is_full`, and `booking_url`.
- **Centre directory (`centres.json`):** Stores city and street address metadata for all 22 pool centres across Oakville, Burlington, Mississauga, and YMCA Oakville (including Sixteen Mile Sports Complex) for clickable Google Maps links.
- **Resilient aggregator (`aggregator.py`):** Combines all four sources, preserves already-started earlier-today PerfectMind sessions on mid-day refreshes, falls back to cached upcoming events on single-city API failures (exiting non-zero if no fallback exists or all live cities fail), embeds `centres.json`, sorts by `(date, start_time)`, and writes `schedule.json`.

### Artifacts
- `perfectmind_fetcher.py`: Shared PerfectMind API client and normalizer.
- `aggregator.py`: Main aggregation script. Run with `python aggregator.py`.
- `centres.json`: Pool centre directory with addresses.
- `schedule.json`: Combined output (generated, safe to overwrite).

---

## Frontend Dashboard
**Status:** Live — https://dashboard-red-two-63.vercel.app

### Achievements
- **Next.js 16 app** in `dashboard/` with TypeScript + Tailwind CSS, deployed to Vercel
- **Modular client architecture:**
  - `dashboard/app/lib/activities.ts` — whitespace/case-normalized Family vs Adult classification (with explicit adult exclusions) and collision-free composite event keys (`withUniqueEventKeys`)
  - `dashboard/app/lib/time.ts` — `America/Toronto` clock/date helpers and 4-way Today session partitioning (`activeNow`, `startingSoon`, `upcomingLater`, `endedEarlier`)
  - `dashboard/app/components/EventCard.tsx` — renders sub-facility labels, `"FULL"` / remaining spots badges, external booking/details links, Sensory Swim badge, Open Now / Starting Soon badges, and Google Maps links
  - `dashboard/app/components/SwimDashboardClient.tsx` — interactive dashboard with hydration-safe 60s live Ontario clock (`useSyncExternalStore`) and collapsed `"Earlier today"` disclosure for ended sessions
- **14-day date tabs** — dynamic via `schedule.days_fetched` (up to 14 days, with week 1 / week 2 divider)
- **City, centre & search filtering** — city filter chips (Oakville blue, Burlington emerald, Mississauga rose, YMCA amber), dynamic community-centre dropdown, quick search input, live session count, and one-click `Clear filters`
- **Static data serving** — `dashboard/public/schedule.json` committed to repo and refreshed daily by GitHub Actions

### Artifacts
- `dashboard/` — Next.js app (`node_modules` excluded from git)
- `dashboard/public/schedule.json` — static data file, committed and refreshed daily by Actions
- Vercel project: `toms-projects-6a9e29da/dashboard`, root directory set to `dashboard/`

---

## Testing & CI/CD
**Status:** Active

### Test Commands
- **Python offline unit & schema tests:** `pytest -v` (41 tests covering `perfectmind_fetcher.py`, all four fetchers, `aggregator.py`, `centres.json`, and `dashboard/public/schedule.json` contract + missing-centre validation)
- **Live municipal API & Vercel deployment tests:** `pytest -m live -v` (5 live checks)
- **Dashboard checks:** `cd dashboard && npm run typecheck && npm run lint && npm test && npm run build` (45 Vitest tests across `activities.test.ts`, `time.test.ts`, `EventCard.test.tsx`, `SwimDashboardClient.test.tsx`)

### GitHub Actions Workflows
- `.github/workflows/ci.yml` — runs Python (`pytest -v`) and dashboard (`typecheck`, `lint`, `test`, `build`) checks on PRs and pushes to `main` (Node 24-compatible `v7` actions)
- `.github/workflows/refresh-schedule.yml` — runs daily at `17 10 * * *` UTC (~5:17 AM EST / 6:17 AM EDT), validates `dashboard/public/schedule.json` with `pytest tests/test_schedule_schema.py -v` before committing
- `.github/workflows/live-verify.yml` — post-refresh (`workflow_run`, after 90s Vercel deploy wait) and daily live verification against municipal APIs and the deployed Vercel site

### Open Items
- **Issue #15:** YMCA Oakville holiday closures & static schedule overrides (requires manual verification against YMCA Oakville's published schedule/PDF).
