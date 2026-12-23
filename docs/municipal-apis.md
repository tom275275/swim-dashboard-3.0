# Municipal APIs, Data Schema & Workflows Reference

Deep reference for the Python fetchers, aggregator, and GitHub Actions automation. Loaded on-demand when modifying fetchers, API integrations, or workflows.

## 1. PerfectMind (Oakville & Burlington)

Shared client: `perfectmind_fetcher.py` (thin wrappers in `oakville_fetcher.py` and `burlington_fetcher.py`).

| City | Endpoint | `calendarId` | `widgetId` |
| :--- | :--- | :--- | :--- |
| **Oakville** | `https://townofoakville.perfectmind.com/24974/Clients/BookMe4BookingPagesV2/ClassesV2` | `be3ea5f4-ef36-101d-d685-729ff55fe6b0` | `9defe1d4-77c5-443d-9302-4960d6d2ee7b` |
| **Burlington** | `https://cityofburlington.perfectmind.com/22818/Clients/BookMe4BookingPagesV2/ClassesV2` | `598fc12b-1445-4708-8de3-4a997690a6a3` | `9fa0aeb1-bf02-4386-8a83-3a6749a37571` |

### Pagination & API Quirks (Confirmed Against Live APIs)
- `POST` with `Content-Type: application/x-www-form-urlencoded`; public, no auth required.
- Returns up to ~60 classes in `classes` plus an optional cursor `nextKey`.
- **`after` (`nextKey`) overrides `dateString`**, while **`page` is an additional offset on top of `after`**. Sending `page=1` with `after` silently skips results — **always send `page=0`**.
- Only advance `dateString` (to the day after the last `OccurrenceDate`) when `nextKey` is absent.
- Stop when `last_date_dt > end_date` (or `== end_date` without `nextKey`), when `classes` is empty, or at the 50-iteration safety cap.
- `OccurrenceDate` format is `%Y%m%d`; `FormattedStartTime` / `FormattedEndTime` format is `%I:%M %p`.
- **Mid-day behaviour:** PerfectMind omits sessions that have already started/ended on the current day. `aggregator.py` preserves already-started earlier-today Oakville/Burlington sessions from the existing `dashboard/public/schedule.json` when refreshed mid-day.
- **Metadata extracted:**
  - `center`: `Location` (Oakville strips appended street addresses on `-`, e.g., `Oakville Trafalgar Community Centre-325 Reynolds` → `Oakville Trafalgar Community Centre`)
  - `facility`: `Facility` (`Leisure Pool`, `Lap Pool`, `Pool`, etc.; falls back to `center`)
  - `spots` / `is_full`: parsed from `Spots` (`Full` or `0 spots` sets `is_full: true`)
  - `booking_url`: municipal PerfectMind booking widget URL

---

## 2. Active Communities (Mississauga)

Fetcher: `mississauga_fetcher.py`.

- **Endpoint:** `POST https://anc.ca.apm.activecommunities.com/activemississauga/rest/onlinecalendar/multicenter/events?locale=en-US`
- **Headers:** `Content-Type: application/json` (public, unauthenticated; no pagination needed).
- **Body:** `calendar_id: 1` (`Drop In Programs`), `center_ids: ALL_CENTER_IDS`, `search_start_time`, `search_end_time`.
- **All 21 centre IDs:** `[290, 248, 261, 240, 403, 267, 250, 243, 252, 253, 125, 65, 100, 119, 401, 82, 396, 91, 128, 106, 110]`
- **11 centres with pools:** Burnhamthorpe (`290`), Carmen Corbasson (`248`), Churchill Meadows (`261`), Clarkson (`240`), Erin Meadows (`267`), Frank McKechnie (`243`), Huron Park (`252`), Malton (`125`), Meadowvale (`119`), Mississauga Valley (`82`), River Grove (`110`).
- **Filtering & metadata:**
  - Keep only events where `"Pool"` appears in at least one facility's `facility_name`.
  - Apply client-side date filtering against `[start_date, end_date]` in `America/Toronto` (the API returns events outside the requested range).
  - Captures `activity_detail_url` as optional `booking_url` when starting with `https://`.

---

## 3. YMCA of Oakville (WordPress Ninja Tables + Holiday REST API)

Fetcher: `ymca_fetcher.py`.

- **Weekly schedule endpoint:** `GET https://ymcaofoakville.org/wp-admin/admin-ajax.php?action=wp_ajax_ninja_tables_public_action&table_id=37819&target_action=get-all-data&default_sorting=manual_sort`
- **Holiday/tentative hours endpoint:** `GET https://ymcaofoakville.org/wp-json/wp/v2/pages/41470` (`https://ymcaofoakville.org/schedules/tentative/`)
- **Headers:** Requires a standard browser `User-Agent` header (bare `python-requests` returns HTTP 403).
- **Filtering & holiday adjustments:**
  - Keeps only open, drop-in pool sessions matching `Family Swim` (`Leisure Pool`) and `Lane Swim` (`Main Pool`), excluding member-only reserved fitness classes (`AquaFit`, `Aqua Zumba`) and registered lessons.
  - Expands weekly `Monday`–`Sunday` rows across the next `days` dates in `America/Toronto` (`source: "ninja_tables"`).
  - Parses holiday closures (`Closed` → drop all sessions) and shortened facility open windows (`Open H:MM AM to H:MM PM` → clip overlapping sessions and drop out-of-hours sessions), resolving year-end rollovers automatically.
  - Sets `booking_url` to `https://ymcaofoakville.org/schedules/online/?table_filter=Aquatics` on regular days and `https://ymcaofoakville.org/schedules/tentative/` on holiday-modified dates.

---

## 4. Unified Event Schema & Aggregator Resilience

Every event in `schedule.json` has 8 required keys and 3 optional keys:

```json
{
  "city": "Oakville",
  "center": "Sixteen Mile Sports Complex",
  "facility": "Leisure Pool",
  "activity": "Leisure Swim - Leisure Pool Only",
  "date": "2026-12-23",
  "start_time": "12:30",
  "end_time": "14:00",
  "source": "perfectmind",
  "spots": "Full",
  "is_full": true,
  "booking_url": "https://..."
}
```

- **Retries:** `perfectmind_fetcher.py`, `mississauga_fetcher.py`, and `ymca_fetcher.py` retry up to 3 times with exponential backoff on network errors, HTTP 429, and HTTP 5xx (fail-fast on other 4xx), raising on persistent failure.
- **Fallback:** On a single-city fetch error, `aggregator.py` preserves that city's upcoming events (`date >= today` in `America/Toronto`) from `dashboard/public/schedule.json` and logs a warning to stderr. If no upcoming fallback exists or all live fetchers fail, it exits non-zero without overwriting `schedule.json`.
- **Sorting:** Events are sorted chronologically by `(date, start_time)`.

---

## 5. GitHub Actions Workflows (`.github/workflows/`)

| Workflow | Trigger | What it does |
| :--- | :--- | :--- |
| `ci.yml` | PRs & pushes to `main` | Runs `pytest -v` (offline) and `dashboard` checks (`typecheck`, `lint`, `test`, `build`). |
| `refresh-schedule.yml` | Daily `17 10 * * *` UTC (~5:17 AM EST / 6:17 AM EDT) + `workflow_dispatch` | Runs `python aggregator.py`, copies to `dashboard/public/schedule.json`, gates on `pytest tests/test_schedule_schema.py -v`, then commits & pushes (triggering Vercel redeploy). |
| `live-verify.yml` | After `Refresh Schedule Data` (90s Vercel wait), daily `37 15 * * *` UTC, + `workflow_dispatch` | Runs `pytest -m live -v --tb=short` verifying live site freshness, `/` HTML vs `/schedule.json` sync, live schema, and live API parity for Oakville, Burlington, Mississauga, and YMCA Oakville. |
