# AGENTS.md

Swim Dashboard 3.0 aggregates public drop-in swim schedules from Oakville, Burlington, Mississauga, and YMCA Oakville into a static JSON feed served by a Next.js 16 dashboard on Vercel (`https://dashboard-red-two-63.vercel.app`).

## Repo Layout

- `perfectmind_fetcher.py` — shared PerfectMind client (pagination, retries, normalization, dedup)
- `oakville_fetcher.py`, `burlington_fetcher.py`, `mississauga_fetcher.py`, `ymca_fetcher.py` — per-source fetchers exposing `fetch_schedule(days=14)`
- `aggregator.py` — combines all four sources with error fallback & mid-day preservation, embeds `centres.json`, writes `schedule.json`
- `centres.json` — centre-to-address directory (must cover every `center` in `dashboard/public/schedule.json`)
- `tests/` — Python `pytest` offline unit/schema tests + `live`-marked end-to-end tests
- `dashboard/` — Next.js 16 + TypeScript + Tailwind CSS frontend (see [`dashboard/AGENTS.md`](dashboard/AGENTS.md))
- `.github/workflows/` — `ci.yml` (PR checks), `refresh-schedule.yml` (daily fetch + schema gate), `live-verify.yml` (post-refresh & daily live API/site checks)

## Golden Commands

```bash
# Python offline unit & schema tests (live tests excluded by pytest.ini)
pip install -r requirements-dev.txt
pytest -v

# Live municipal API & Vercel deployment verification (run on-demand, not in PR CI)
pytest -m live -v

# Run aggregator locally (writes root schedule.json; gitignored)
python aggregator.py

# Frontend full check suite (required before opening a PR touching dashboard/)
cd dashboard && npm run typecheck && npm run lint && npm test && npm run build
```

## Non-Obvious Invariants

- **Timezone is always `America/Toronto`:** Never use naive `datetime.now()` in Python (GitHub Actions runs in UTC) or browser/server local time in the dashboard.
- **PerfectMind `page=0` rule:** Always send `page=0` on every PerfectMind request. The `after` (`nextKey`) cursor handles pagination; incrementing `page` silently skips results.
- **Never deploy empty city data:** Fetchers must retry transient HTTP/network errors and raise on persistent failure — never swallow errors and return `[]`. `aggregator.py` falls back to cached upcoming events or exits non-zero.
- **`dashboard/public/schedule.json` is committed:** It is intentionally NOT gitignored (root `schedule.json` is). Keep all 8 core event keys (`city`, `center`, `facility`, `activity`, `date`, `start_time`, `end_time`, `source`) backwards-compatible; extra fields (`spots`, `is_full`, `booking_url`) are optional.
- **Keep `centres.json` complete:** `tests/test_schedule_schema.py` fails if any `center` in `dashboard/public/schedule.json` lacks an address in `centres.json`.
- **PR workflow:** Branch off `main`, add regression tests for bug fixes/features, verify offline Python and dashboard checks pass locally, and open a PR targeting `main`.

## Further Reference (Load On-Demand)

- **Frontend guidelines & SSR/classification rules:** [`dashboard/AGENTS.md`](dashboard/AGENTS.md)
- **Municipal API specs, centre IDs, schema details & workflows:** [`docs/municipal-apis.md`](docs/municipal-apis.md)
