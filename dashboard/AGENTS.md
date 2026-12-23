# dashboard/AGENTS.md

Scoped guidance for working inside `dashboard/` (Next.js 16, React 19, TypeScript, Tailwind CSS v4, Vitest + React Testing Library).

## Commands

Run from `dashboard/`:

```bash
npm run dev        # local dev server (localhost:3000)
npm run typecheck  # tsc --noEmit
npm run lint       # eslint
npm test           # vitest run
npm run build      # next build (must succeed cleanly)
```

## Key Modules

- `app/page.tsx` — Server Component reading `public/schedule.json` with `'use cache'` (`cacheLife('days')`) and `cacheComponents: true` in `next.config.ts`
- `app/lib/activities.ts` — Family/Adult classification (`isFamilyActivity`, `isSensoryActivity`, `normalizeActivityName`) and unique React key generation (`withUniqueEventKeys`)
- `app/lib/time.ts` — `America/Toronto` date/time formatting (`Intl.DateTimeFormat`) and Today session partitioning (`activeNow`, `startingSoon`, `upcomingLater`, `endedEarlier`)
- `app/components/EventCard.tsx` — individual session card (sub-facility, `"FULL"`/spots, booking link, sensory badge, Google Maps link)
- `app/components/SwimDashboardClient.tsx` — interactive dashboard (mode toggle, 14-day date tabs, city/centre/search filters, live clock)

## Frontend Invariants

- **SSR hydration safety:** Vercel renders in UTC while users are in `America/Toronto` (or other timezones). Keep the live clock behind `useSyncExternalStore` with a deterministic `null` server snapshot; never branch initial render on `new Date()` in local timezone. Verify tests pass under non-Eastern timezones (`TZ=UTC npm test`).
- **Past sessions on Today:** Never list already-ended sessions under `"Later today"` — they belong in the collapsed `"Earlier today (N)"` disclosure.
- **Activity classification:** Always trim/normalize activity names before matching. Keep `Adult Leisure Swim`, `Lane & Leisure Swim`, `Senior`, and `\d+\+` sessions strictly out of Family mode.
- **Unique React keys:** Concurrent sessions frequently share `(date, center, start_time)`. Always use `withUniqueEventKeys` (never `${date}-${center}-${start_time}`).
- **Optional event fields:** `spots`, `is_full`, `booking_url`, and `days_fetched` are optional — components must render cleanly when omitted (e.g., static YMCA events or older `schedule.json` snapshots).
