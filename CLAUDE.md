# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Purpose

A swim schedule aggregator that fetches and normalizes swimming class data from four sources across Halton/Peel: Oakville, Burlington, Mississauga, and YMCA Oakville. The goal is a unified dashboard of public swim schedules across these centres.

## Tech Stack

- **Python 3** — all fetchers and the aggregator are standalone scripts (`requirements.txt` for runtime, `requirements-dev.txt` for `pytest`)
- **`requests`** — REST API calls for all municipal sources (no browser automation needed)
- **Next.js 16 + TypeScript + Tailwind CSS** — frontend dashboard in `dashboard/`
- **Vitest + Testing Library** — frontend unit & component tests in `dashboard/`

## Running the Fetchers

```bash
# Check that required runtime libraries are installed (only requests is needed)
python check_dependencies.py

# Run individual fetchers (each prints a summary; municipal fetchers save a JSON file)
python oakville_fetcher.py
python burlington_fetcher.py
python mississauga_fetcher.py    # saves to mississauga_schedule.json
python ymca_fetcher.py           # prints generated static weekly events

# Run the full aggregator (combines all four sources + centres.json into schedule.json)
python aggregator.py
python aggregator.py --days 28   # optional: fetch more than the default 14 days
```

## Running Tests & CI Checks

```bash
# Install dev/test dependencies (includes requests + pytest)
pip install -r requirements-dev.txt

# Python unit & schema tests (offline by default via pytest.ini: -m "not live")
pytest -v

# Live end-to-end verification against municipal APIs and the deployed Vercel site
pytest -m live -v

# Frontend checks (typecheck, lint, Vitest suite, Next.js production build)
cd dashboard && npm run typecheck && npm run lint && npm test && npm run build
```

## Architecture

**Shared PerfectMind client + four fetchers + resilient aggregator + centre metadata:**

| File | Method | API |
|------|--------|-----|
| `perfectmind_fetcher.py` | Shared PerfectMind pagination, retries, normalization & dedup | PerfectMind (`perfectmind.com`) |
| `oakville_fetcher.py` | Thin wrapper around `perfectmind_fetcher.py` | PerfectMind (tenant 24974) |
| `burlington_fetcher.py` | Thin wrapper around `perfectmind_fetcher.py` | PerfectMind (tenant 22818) |
| `mississauga_fetcher.py` | REST POST with retries, no pagination | Active Communities (`apm.activecommunities.com`) |
| `ymca_fetcher.py` | Static weekly schedule generation (`America/Toronto`) | None (no API) |
| `aggregator.py` | Calls all four with error fallback + mid-day preservation, embeds `centres.json`, sorts output | — |
| `centres.json` | Pool centre directory (`city` + `address` for Google Maps links) | — |

**Oakville/Burlington pattern** (shared in `perfectmind_fetcher.py`):
1. Compute `[start_date, end_date]` in `ZoneInfo("America/Toronto")`
2. POST to PerfectMind endpoint with exponential-backoff retries (3 attempts on transient network errors, HTTP 429, or HTTP 5xx; fail-fast on other 4xx; raises on persistent failure)
3. Extract classes from `json_data['classes']`
4. Paginate via `json_data.get('nextKey')` — pass as `after` in the next request with **`page=0`**
5. When `nextKey` is absent, advance `dateString` to the day after the last class's `OccurrenceDate`
6. Stop when `last_date_dt > end_date` (or `== end_date` with no `nextKey`) or when `classes` is empty (safety break at 50 iterations)
7. `normalize_classes()` enforces strict `[start_date, end_date]` bounds, strips whitespace on `activity`/`center`/`facility`, populates `facility` from `cls.get("Facility")`, extracts optional `spots`/`is_full`/`booking_url`, and deduplicates across pagination boundaries

**Critical PerfectMind pagination behaviour** (confirmed by live API testing):
- `after` (nextKey) is a global cursor — it overrides `dateString` and returns the next batch of classes regardless of what `dateString` is set to
- `page` is an **additional offset on top of `after`** — sending `page=1` with an `after` cursor skips the first page of results after that cursor, silently dropping data
- **Always send `page=0`** on every request. The `after` cursor alone is sufficient for full pagination; incrementing `page` causes data loss
- `dateString` alone (no `after`) always returns from the first available date on or after today — it does not let you seek to a specific date mid-schedule

**Mississauga pattern** — Active Communities REST API (`mississauga_fetcher.py`):
1. POST to `/rest/onlinecalendar/multicenter/events` with all 21 centre IDs and an `America/Toronto` date range (with 3x retry on transient errors / 429 / 5xx; raises on persistent failure)
2. API is public and unauthenticated — confirmed to work with only `Content-Type: application/json`
3. Filter pool-only events by checking `"Pool" in facility_name`
4. Additional client-side date filtering, whitespace `.strip()`, and optional `booking_url` from `activity_detail_url`
5. `calendar_id: 1` = "Drop In Programs" (the calendar that includes swim events)

**YMCA Oakville pattern** — static weekly schedule (`ymca_fetcher.py`):
- Generates daily `Family Swim` sessions for `YMCA Oakville` (`Leisure Pool`) for the next `days` days in `America/Toronto` from `WEEKLY_SCHEDULE` (`source: "static"`). *(Holiday overrides tracked in Issue #15.)*

**Unified data model** — all four fetchers' `fetch_schedule()` functions return lists of dicts with required keys:
```
city, center, facility, activity, date (YYYY-MM-DD), start_time (HH:MM), end_time (HH:MM), source
```
Optional metadata keys (omitted when blank/absent): `spots` (str), `is_full` (bool), `booking_url` (https URL).

`aggregator.py` combines these lists, preserves already-started earlier-today Oakville/Burlington sessions from `dashboard/public/schedule.json` on mid-day runs, falls back to cached upcoming events for a failed city (or exits non-zero if no fallback exists / all live cities fail), sorts by `(date, start_time)`, embeds `centres.json`, and writes `schedule.json`. `tests/test_schedule_schema.py` validates both `centres.json` and `dashboard/public/schedule.json`, ensuring every centre appearing in `schedule.json` exists in `centres.json` with a non-empty address.

## Key Conventions

- All fetchers are self-contained with `if __name__ == "__main__"` entry points
- Each fetcher exposes `fetch_schedule(days=14)` returning a normalized `list[dict]` — this is what `aggregator.py` imports
- The `fetch_all_*_schedule()` functions in the PerfectMind fetchers remain for standalone diagnostic use
- Date format in PerfectMind API: `'%Y%m%d'` for `OccurrenceDate`, `'%I:%M %p'` for times
- All schedule date/time calculations use `America/Toronto` (`ZoneInfo` in Python, `Intl.DateTimeFormat` in TypeScript)
- Console output uses `flush=True` to ensure visibility during long runs
- Generated schedule JSON files in the repo root (`schedule.json`, `mississauga_schedule.json`, etc.) are outputs — safe to overwrite when re-running

## Mississauga Active Communities API Reference

**Events endpoint:**
```
POST https://anc.ca.apm.activecommunities.com/activemississauga/rest/onlinecalendar/multicenter/events?locale=en-US
Content-Type: application/json
```
Key body fields: `calendar_id` (1 = Drop In Programs), `center_ids` (array of ints), `search_start_time`, `search_end_time`.

**All 21 centre IDs:** `[290, 248, 261, 240, 403, 267, 250, 243, 252, 253, 125, 65, 100, 119, 401, 82, 396, 91, 128, 106, 110]`

**Centres with pools (11):** Burnhamthorpe (290), Carmen Corbasson (248), Churchill Meadows (261), Clarkson (240), Erin Meadows (267), Frank McKechnie (243), Huron Park (252), Malton (125), Meadowvale (119), Mississauga Valley (82), River Grove (110).

## Frontend Dashboard

**Location:** `dashboard/` — Next.js 16 app (TypeScript + Tailwind CSS)

**Deployed at:** https://dashboard-red-two-63.vercel.app (Vercel, auto-deploys on push to `main`)

### Running locally
```bash
cd dashboard
npm install
npm run dev   # opens localhost:3000
```

### Dashboard structure & features
- `dashboard/app/page.tsx` — Server Component that reads `dashboard/public/schedule.json` with `'use cache'` (`cacheLife('days')`) and renders `<SwimDashboardClient />`
- `dashboard/app/lib/activities.ts` — whitespace/case-normalized Family vs Adult classification (`isFamilyActivity`, `isSensoryActivity`) + collision-free composite event keys (`withUniqueEventKeys`)
- `dashboard/app/lib/time.ts` — `America/Toronto` date/clock helpers (`Intl.DateTimeFormat`) and Today session partitioning (`activeNow`, `startingSoon`, `upcomingLater`, `endedEarlier`)
- `dashboard/app/components/EventCard.tsx` — session card rendering sub-facility labels, `"FULL"` / spots badges, external booking/details links, Sensory Swim badge, Open Now / Starting Soon badges, and Google Maps links
- `dashboard/app/components/SwimDashboardClient.tsx` — interactive client view with:
  - **Family / Adult mode toggle**
  - **14-day date tabs** — dynamic via `schedule.days_fetched ?? 14` (clamped `1..14`) with week 1 / week 2 divider
  - **City filter chips** — All / Oakville (blue) / Burlington (emerald/green) / Mississauga (rose) / YMCA (amber)
  - **Search & centre filter** — case-insensitive substring search across activity/centre/facility + dynamic centre dropdown with one-click `Clear filters`
  - **Hydration-safe live Ontario clock** — `useSyncExternalStore` ticking every 60s client-side (zero SSR hydration mismatch), separating already-ended sessions into a collapsed `"Earlier today (N)"` section

### CI & Data Refresh Workflows (`.github/workflows/`)
- **`ci.yml`** — runs on PRs and pushes to `main`: Python unit/schema tests (`pytest -v`) and dashboard checks (`npm run typecheck`, `npm run lint`, `npm test`, `npm run build`).
- **`refresh-schedule.yml`** — runs daily at `17 10 * * *` UTC (~5:17 AM EST / 6:17 AM EDT, and via `workflow_dispatch`): runs `python aggregator.py`, copies output to `dashboard/public/schedule.json`, validates with `pytest tests/test_schedule_schema.py -v` before committing + pushing, and Vercel auto-redeploys (~1 min). `dashboard/public/schedule.json` is committed to the repo (NOT gitignored) so Vercel can serve it statically.
- **`live-verify.yml`** — runs after `Refresh Schedule Data` completes (90s wait for Vercel deploy), on a daily cron (`37 15 * * *`), or via `workflow_dispatch`: runs `pytest -m live -v --tb=short` to verify live municipal APIs and the deployed Vercel site.
