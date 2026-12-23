# 🏊 Swim Dashboard 3.0

> A unified public swim schedule for Oakville, Burlington, Mississauga, and YMCA Oakville — aggregated daily and displayed in a live web dashboard.

**🔗 Live dashboard:** https://dashboard-red-two-63.vercel.app

---

## 🌊 What it does

Fetches swim class data from four sources — Oakville, Burlington, Mississauga, and YMCA Oakville — via their public JSON endpoints, normalises it into a common format in `America/Toronto` time, and serves it through a Next.js dashboard. The schedule refreshes automatically every morning via GitHub Actions (`17 10 * * *` UTC — ~5:17 AM EST / 6:17 AM EDT).

---

## 🛠️ Tech stack

| Layer | Tech |
|---|---|
| Data fetching | Python 3 + `requests` (with retries, fallback protection, and `America/Toronto` timezone handling) |
| Frontend | Next.js 16, TypeScript, Tailwind CSS |
| Testing | `pytest` (49 offline + 6 live tests) + Vitest & Testing Library (45 tests) |
| Hosting | Vercel (auto-deploys on push to `main`) |
| CI & Refresh | GitHub Actions (`ci.yml`, `live-verify.yml`, `refresh-schedule.yml`) |

---

## 🚀 Getting started

### Run the fetchers

```bash
# Check dependencies (only `requests` is needed for fetchers)
python check_dependencies.py

# Run individual fetchers
python oakville_fetcher.py
python burlington_fetcher.py
python mississauga_fetcher.py
python ymca_fetcher.py

# Run the full aggregator (combines all four sources + centres.json into schedule.json)
python aggregator.py
python aggregator.py --days 28  # optional: fetch beyond the default 14 days
```

### Run the dashboard locally

```bash
cd dashboard
npm install
npm run dev  # opens localhost:3000
```

### Run tests & checks

```bash
# Python unit & schema tests (offline by default)
pip install -r requirements-dev.txt
pytest -v

# Live municipal API & Vercel deployment verification tests
pytest -m live -v

# Dashboard typecheck, lint, unit/component tests, and production build
cd dashboard && npm run typecheck && npm run lint && npm test && npm run build
```

---

## 🏗️ Architecture

Four fetchers pull swim schedules (with Oakville and Burlington sharing `perfectmind_fetcher.py`) → `aggregator.py` combines them with pool addresses from `centres.json`, preserves earlier-today PerfectMind sessions on mid-day runs, and falls back safely if a source API errors → the validated result is committed to `dashboard/public/schedule.json` so Vercel can serve it statically.

| Fetcher | Source & Badge Colour | Data Source |
|---|---|---|
| `oakville_fetcher.py` | 🔵 Oakville (blue) | PerfectMind REST API (tenant 24974, via `perfectmind_fetcher.py`) |
| `burlington_fetcher.py` | 🟢 Burlington (emerald) | PerfectMind REST API (tenant 22818, via `perfectmind_fetcher.py`) |
| `mississauga_fetcher.py` | 🩷 Mississauga (rose) | Active Communities REST API |
| `ymca_fetcher.py` | 🟡 YMCA Oakville (amber) | WordPress Ninja Tables JSON + Holiday REST API (`Family Swim` & `Lane Swim`) |

All fetchers return a normalised list of events with required keys `city`, `center`, `facility`, `activity`, `date`, `start_time`, `end_time`, `source`, plus optional `spots`, `is_full`, and `booking_url`.

### GitHub Actions workflows

- **`.github/workflows/ci.yml`** — Runs `pytest -v` and dashboard checks (`typecheck`, `lint`, `test`, `build`) on pull requests and pushes to `main`.
- **`.github/workflows/refresh-schedule.yml`** — Runs daily at `17 10 * * *` UTC (~5:17 AM EST / 6:17 AM EDT, and on manual dispatch) to regenerate `dashboard/public/schedule.json`, validates it with `pytest tests/test_schedule_schema.py` before committing, and triggers a Vercel redeploy.
- **`.github/workflows/live-verify.yml`** — Runs `pytest -m live -v` after schedule refreshes, on a daily schedule, or via manual dispatch to verify live municipal APIs and the deployed Vercel site.

---

## ✨ Dashboard features

- 👨‍👩‍👧 **Family / Adult mode** — resilient activity classification (`dashboard/app/lib/activities.ts`) separating family/leisure/combo swims from adult fitness and lane sessions
- 📅 **14-day date tabs** — browse Today, Tomorrow, and the full fetched 2-week window (`America/Toronto` timezone)
- 🔍 **City, centre & search filters** — filter by All / Oakville (blue) / Burlington (emerald) / Mississauga (rose) / YMCA (amber), narrow by community centre dropdown, or search by activity, pool, or centre with one-click reset
- ⏱️ **Live Ontario clock** — highlights **Open Now** and **Starting Soon** (within 90 minutes, updating every 60s on Today), and moves already-ended sessions into a collapsed **Earlier today** section
- 🏊 **Pool details & availability** — displays sub-facility (`Leisure Pool`, `Lap Pool`, `Therapeutic Pool`, etc.), `"FULL"` / remaining spots badges, external booking/details links, ⭐ **Sensory Swim** badges, and 📍 **Google Maps** links powered by `centres.json`

---

## 📚 Further documentation

- **Municipal API specs, data schema & workflow details:** [`docs/municipal-apis.md`](docs/municipal-apis.md)
- **Coding agent guidelines:** [`AGENTS.md`](AGENTS.md) and [`dashboard/AGENTS.md`](dashboard/AGENTS.md)
