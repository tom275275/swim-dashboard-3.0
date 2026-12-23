# 🏊 Swim Dashboard 3.0

> A unified public swim schedule for Oakville, Burlington, Mississauga, and YMCA Oakville — aggregated daily and displayed in a live web dashboard.

**🔗 Live dashboard:** https://dashboard-red-two-63.vercel.app

---

## 🌊 What it does

Fetches swim class data from four sources — three Ontario municipalities (Oakville, Burlington, and Mississauga) via their public REST APIs plus YMCA Oakville's static weekly schedule — normalises it into a common format, and serves it through a Next.js dashboard. The schedule refreshes automatically every morning at **7 AM ET** via GitHub Actions.

---

## 🛠️ Tech stack

| Layer | Tech |
|---|---|
| Data fetching | Python 3 + `requests` |
| Frontend | Next.js 16, TypeScript, Tailwind CSS |
| Testing | `pytest` (Python) + Vitest & Testing Library (Next.js) |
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

Four fetchers pull swim schedules → `aggregator.py` combines them with pool addresses from `centres.json` → the result is committed to `dashboard/public/schedule.json` so Vercel can serve it statically.

| Fetcher | Source & Badge Colour | Data Source |
|---|---|---|
| `oakville_fetcher.py` | 🔵 Oakville (blue) | PerfectMind REST API (tenant 24974) |
| `burlington_fetcher.py` | 🟢 Burlington (emerald) | PerfectMind REST API (tenant 22818) |
| `mississauga_fetcher.py` | 🩷 Mississauga (rose) | Active Communities REST API |
| `ymca_fetcher.py` | 🟡 YMCA Oakville (amber) | Static weekly schedule |

All fetchers return a normalised list of events with keys: `city`, `center`, `facility`, `activity`, `date`, `start_time`, `end_time`, `source`.

### GitHub Actions workflows

- **`.github/workflows/ci.yml`** — Runs `pytest -v` and dashboard checks (`typecheck`, `lint`, `test`, `build`) on pull requests and pushes to `main`.
- **`.github/workflows/refresh-schedule.yml`** — Runs daily at 7 AM ET (and on manual dispatch) to regenerate and commit `dashboard/public/schedule.json`, triggering a Vercel redeploy.
- **`.github/workflows/live-verify.yml`** — Runs `pytest -m live -v` after schedule refreshes, on a daily schedule, or via manual dispatch to verify live municipal APIs and the deployed Vercel site.

---

## ✨ Dashboard features

- 👨‍👩‍👧 **Family / Adult mode** — Family shows leisure and fun swim sessions; Adult shows fitness and lane sessions
- 📅 **Date tabs** — 7 days (Today, Tomorrow, and the next 5 days)
- 🏙️ **City filter** — All / Oakville (blue) / Burlington (emerald) / Mississauga (rose) / YMCA (amber)
- ⏱️ **Open Now / Starting Soon** — highlights sessions active or starting within 90 minutes (Today only)
- ⭐ **Sensory Swim badge** — highlights all sensory swim sessions
- 📍 **Google Maps links** — clickable centre names powered by `centres.json`
