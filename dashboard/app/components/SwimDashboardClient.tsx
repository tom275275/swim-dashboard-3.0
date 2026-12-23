'use client'

import { Fragment, useMemo, useState, useSyncExternalStore } from 'react'
import {
  CalendarX2,
  ChevronDown,
  ChevronRight,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import type { Schedule } from '../page'
import {
  isFamilyActivity,
  normalizeActivityName,
  withUniqueEventKeys,
} from '../lib/activities'
import {
  formatDateTileParts,
  formatUpdatedAt,
  getNextTorontoDays,
  getTimeOfDayBucket,
  getTorontoClockSnapshot,
  getTorontoDateString,
  parseTorontoClockSnapshot,
  partitionSessionsForDay,
  type TimeOfDayBucket,
} from '../lib/time'
import EventCard, { CITY_STYLES, DEFAULT_STYLE } from './EventCard'

// ── Live Ontario clock store (hydration-safe) ─────────────────────────────────

const CLOCK_TICK_INTERVAL_MS = 60_000
const DEFAULT_SCHEDULE_DAYS = 14
const MAX_SCHEDULE_DAYS = 14

function subscribeToMinuteClock(onStoreChange: () => void): () => void {
  const id = setInterval(onStoreChange, CLOCK_TICK_INTERVAL_MS)
  return () => clearInterval(id)
}

function getClientClockSnapshot(): string {
  return getTorontoClockSnapshot()
}

function getServerClockSnapshot(): null {
  return null
}

function getFallbackTorontoDate(schedule: Schedule): string {
  const generatedDate = new Date(schedule.generated_at)
  if (!Number.isNaN(generatedDate.getTime())) {
    return getTorontoDateString(generatedDate)
  }
  return schedule.events[0]?.date ?? '1970-01-01'
}

function getScheduleDayCount(daysFetched?: number): number {
  if (typeof daysFetched !== 'number' || !Number.isFinite(daysFetched)) {
    return DEFAULT_SCHEDULE_DAYS
  }
  const normalized = Math.floor(daysFetched)
  if (normalized < 1) {
    return DEFAULT_SCHEDULE_DAYS
  }
  return Math.min(normalized, MAX_SCHEDULE_DAYS)
}

function getUniqueCentresForCity(events: Schedule['events'], city: string): string[] {
  const centres = new Set<string>()
  for (const event of events) {
    if (city !== 'All' && event.city !== city) continue
    if (event.center) {
      centres.add(event.center)
    }
  }
  return Array.from(centres).sort((a, b) => a.localeCompare(b))
}

const CITIES = ['All', 'Oakville', 'Burlington', 'Mississauga', 'YMCA']

const TIME_BUCKET_LABELS: Record<TimeOfDayBucket, string> = {
  morning: 'Morning',
  afternoon: 'Afternoon',
  evening: 'Evening',
}

const TIME_BUCKET_ORDER: readonly TimeOfDayBucket[] = ['morning', 'afternoon', 'evening']

function PoolWaveMark() {
  return (
    <svg
      width="22"
      height="16"
      viewBox="0 0 22 16"
      fill="none"
      aria-hidden="true"
      className="shrink-0 text-ink"
    >
      <path
        d="M1 3.5C3.2 1.8 5.4 1.8 7.6 3.5C9.8 5.2 12 5.2 14.2 3.5C16.4 1.8 18.6 1.8 21 3.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M1 8.5C3.2 6.8 5.4 6.8 7.6 8.5C9.8 10.2 12 10.2 14.2 8.5C16.4 6.8 18.6 6.8 21 8.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path
        d="M1 13.5C3.2 11.8 5.4 11.8 7.6 13.5C9.8 15.2 12 15.2 14.2 13.5C16.4 11.8 18.6 11.8 21 13.5"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
    </svg>
  )
}

// ── Main client component ─────────────────────────────────────────────────────

export default function SwimDashboardClient({ schedule }: { schedule: Schedule }) {
  const clockSnapshot = useSyncExternalStore(
    subscribeToMinuteClock,
    getClientClockSnapshot,
    getServerClockSnapshot,
  )
  const liveClock = parseTorontoClockSnapshot(clockSnapshot)
  const todayStr = liveClock?.todayStr ?? getFallbackTorontoDate(schedule)
  const nowMin = liveClock?.nowMin ?? null
  const dayCount = getScheduleDayCount(schedule.days_fetched)
  const dates = getNextTorontoDays(dayCount, todayStr)

  const [mode, setMode] = useState<'family' | 'adult'>('family')
  const [userSelectedDate, setUserSelectedDate] = useState<string | null>(null)
  const [selectedCity, setSelectedCity] = useState<string>('All')
  const [selectedCentre, setSelectedCentre] = useState<string>('')
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [showEarlier, setShowEarlier] = useState(false)
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false)

  const selectedDate =
    userSelectedDate && dates.includes(userSelectedDate) ? userSelectedDate : todayStr

  const availableCentres = useMemo(
    () => getUniqueCentresForCity(schedule.events, selectedCity),
    [schedule.events, selectedCity],
  )

  const activeCentre =
    selectedCentre && availableCentres.includes(selectedCentre) ? selectedCentre : ''

  const normalizedQuery = searchQuery.trim().toLowerCase()
  const hasSearchOrCentreFilter = Boolean(normalizedQuery || activeCentre)
  const hasAnyFilter = selectedCity !== 'All' || hasSearchOrCentreFilter
  const activeMobileFilterCount = (normalizedQuery ? 1 : 0) + (activeCentre ? 1 : 0)

  function scrollTimetableToTop() {
    if (
      typeof window !== 'undefined' &&
      window.scrollY > 0 &&
      typeof window.scrollTo === 'function'
    ) {
      window.scrollTo({ top: 0 })
    }
  }

  function handleModeSelect(nextMode: 'family' | 'adult') {
    setMode(nextMode)
    setShowEarlier(false)
    scrollTimetableToTop()
  }

  function handleDateSelect(date: string) {
    setUserSelectedDate(date === todayStr ? null : date)
    setShowEarlier(false)
    scrollTimetableToTop()
  }

  function handleCitySelect(city: string) {
    setSelectedCity(city)
    if (selectedCentre) {
      const nextCentres = getUniqueCentresForCity(schedule.events, city)
      if (!nextCentres.includes(selectedCentre)) {
        setSelectedCentre('')
      }
    }
  }

  function handleClearFilters() {
    setSelectedCity('All')
    setSelectedCentre('')
    setSearchQuery('')
  }

  // Events for the selected day and mode (baseline for result count)
  const dayModeEvents = schedule.events.filter((e) => {
    if (e.date !== selectedDate) return false
    return mode === 'family' ? isFamilyActivity(e.activity) : !isFamilyActivity(e.activity)
  })

  // Apply city, centre, and search filters
  const filteredEvents = dayModeEvents
    .filter((e) => {
      if (selectedCity !== 'All' && e.city !== selectedCity) return false
      if (activeCentre && e.center !== activeCentre) return false
      if (normalizedQuery) {
        const matchesActivity = normalizeActivityName(e.activity)
          .toLowerCase()
          .includes(normalizedQuery)
        const matchesCenter = e.center.toLowerCase().includes(normalizedQuery)
        const matchesFacility = (e.facility || '').toLowerCase().includes(normalizedQuery)
        if (!matchesActivity && !matchesCenter && !matchesFacility) return false
      }
      return true
    })
    .sort((a, b) => a.start_time.localeCompare(b.start_time))

  const keyedEvents = withUniqueEventKeys(filteredEvents)

  // Partition into active/soon, upcoming later, and ended earlier (only on Today once client clock is active)
  const isToday = selectedDate === todayStr
  const { activeNow, startingSoon, upcomingLater, endedEarlier } = partitionSessionsForDay(
    keyedEvents,
    (item) => item.event,
    selectedDate,
    todayStr,
    nowMin,
  )

  const hasHighlighted = activeNow.length > 0 || startingSoon.length > 0
  const hasUpcoming = hasHighlighted || upcomingLater.length > 0

  // Group upcoming sessions chronologically into Morning / Afternoon / Evening
  const groupedUpcoming = TIME_BUCKET_ORDER.map((bucket) => ({
    bucket,
    label: TIME_BUCKET_LABELS[bucket],
    items: upcomingLater.filter((item) => getTimeOfDayBucket(item.event.start_time) === bucket),
  })).filter((group) => group.items.length > 0)

  return (
    <div className="min-h-screen bg-paper text-ink">
      {/* Top sticky header & controls shell */}
      <header className="sticky top-0 z-20 bg-paper/95 backdrop-blur-sm border-b border-hairline">
        <div className="max-w-6xl mx-auto px-4 sm:px-6">
          {/* Masthead row */}
          <div className="flex items-center justify-between gap-3 py-3 sm:py-4">
            <div className="flex items-center gap-3 min-w-0">
              <PoolWaveMark />
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-semibold tracking-[-0.02em] text-ink leading-tight truncate">
                  <span className="hidden sm:inline">Halton &amp; Peel</span>{' '}Swim Times
                </h1>
                <p className="font-mono text-[11px] text-ink-muted leading-tight mt-0.5 truncate">
                  <span className="hidden sm:inline">Updated </span>
                  {formatUpdatedAt(schedule.generated_at)} ET
                </p>
              </div>
            </div>

            {/* Mode segmented toggle */}
            <div
              role="group"
              aria-label="Swim mode"
              className="inline-flex items-center rounded-md border border-hairline-strong bg-subtle p-0.5 shrink-0"
            >
              <button
                type="button"
                aria-pressed={mode === 'family'}
                onClick={() => handleModeSelect('family')}
                className={`px-3 sm:px-3.5 py-1.5 sm:py-1 text-xs sm:text-sm font-medium rounded-[4px] transition-colors cursor-pointer ${
                  mode === 'family'
                    ? 'bg-ink text-paper'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                Family
              </button>
              <button
                type="button"
                aria-pressed={mode === 'adult'}
                onClick={() => handleModeSelect('adult')}
                className={`px-3 sm:px-3.5 py-1.5 sm:py-1 text-xs sm:text-sm font-medium rounded-[4px] transition-colors cursor-pointer ${
                  mode === 'adult'
                    ? 'bg-ink text-paper'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                Adult
              </button>
            </div>
          </div>

          {/* 14-day architectural calendar strip */}
          <nav
            aria-label="Schedule dates"
            className="flex items-stretch overflow-x-auto no-scrollbar border-t border-hairline -mx-4 px-4 sm:mx-0 sm:px-0"
          >
            {dates.map((date, index) => {
              const tile = formatDateTileParts(date, todayStr)
              const isSelected = selectedDate === date
              return (
                <Fragment key={date}>
                  {index === 7 && (
                    <span
                      aria-hidden="true"
                      className="w-px bg-hairline-strong self-stretch my-1.5 shrink-0"
                    />
                  )}
                  <button
                    type="button"
                    aria-label={tile.ariaLabel}
                    aria-pressed={isSelected}
                    onClick={() => handleDateSelect(date)}
                    className={`relative shrink-0 min-w-[56px] sm:min-w-0 sm:flex-1 flex flex-col items-center justify-center py-2 sm:py-2.5 px-2 transition-colors cursor-pointer border-r border-hairline last:border-r-0 ${
                      isSelected
                        ? 'bg-ink text-paper sm:bg-elevated sm:text-ink'
                        : 'text-ink-secondary hover:bg-subtle/70 hover:text-ink'
                    }`}
                  >
                    {isSelected && (
                      <span
                        aria-hidden="true"
                        className="hidden sm:block absolute bottom-0 left-0 right-0 h-[2px] bg-ink"
                      />
                    )}
                    <span
                      className={`font-mono text-[10px] tracking-wider uppercase leading-none ${
                        isSelected
                          ? 'text-paper/80 sm:text-ink font-semibold'
                          : 'text-ink-muted'
                      }`}
                    >
                      {tile.isFirstOfMonth && index > 0
                        ? `${tile.monthLabel}`
                        : tile.topLabel}
                    </span>
                    <span
                      className={`font-mono tabular-nums text-base sm:text-lg font-semibold leading-none mt-1 ${
                        isSelected ? 'text-paper sm:text-ink' : 'text-ink'
                      }`}
                    >
                      {tile.dayNumber}
                    </span>
                  </button>
                </Fragment>
              )
            })}
          </nav>

          {/* Unified filter bar: city tabs + desktop inline search/centre + mobile collapsible Filter button */}
          <div className="border-t border-hairline py-2 sm:py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar">
                {CITIES.map((city) => {
                  const isActive = selectedCity === city
                  const style = city !== 'All' ? (CITY_STYLES[city] ?? DEFAULT_STYLE) : null
                  return (
                    <button
                      key={city}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => handleCitySelect(city)}
                      className={`relative shrink-0 inline-flex items-center gap-1.5 px-2.5 py-2 sm:py-1.5 text-xs sm:text-[13px] font-medium transition-colors cursor-pointer rounded-[4px] ${
                        isActive
                          ? 'bg-subtle text-ink font-semibold'
                          : 'text-ink-secondary hover:text-ink hover:bg-subtle/50'
                      }`}
                    >
                      {style && (
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${style.dot}`}
                          aria-hidden="true"
                        />
                      )}
                      <span>{city}</span>
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute bottom-0 left-2 right-2 h-[2px] bg-ink rounded-full"
                        />
                      )}
                    </button>
                  )
                })}
              </div>

              {/* Mobile collapsible filter drawer toggle */}
              <button
                type="button"
                aria-expanded={mobileFiltersOpen}
                aria-controls="timetable-search-filters"
                onClick={() => setMobileFiltersOpen((prev) => !prev)}
                className={`sm:hidden shrink-0 inline-flex items-center gap-1.5 px-2.5 py-2 rounded-[4px] border text-xs font-medium transition-colors cursor-pointer ${
                  mobileFiltersOpen || activeMobileFilterCount > 0
                    ? 'border-ink bg-ink text-paper'
                    : 'border-hairline-strong bg-elevated text-ink-secondary hover:text-ink'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Filter</span>
                {activeMobileFilterCount > 0 && (
                  <span className="font-mono text-[10px] px-1 rounded bg-paper/20">
                    {activeMobileFilterCount}
                  </span>
                )}
              </button>
            </div>

            {/* Search & centre filter controls (always visible on desktop, collapsible on mobile) */}
            <div
              id="timetable-search-filters"
              className={`${
                mobileFiltersOpen ? 'flex' : 'hidden sm:flex'
              } flex-col sm:flex-row items-stretch sm:items-center gap-2`}
            >
              <div className="relative flex-1 sm:w-52 md:w-60">
                <Search
                  className="w-3.5 h-3.5 text-ink-muted pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search pool or activity..."
                  aria-label="Search activity, pool, or centre"
                  className="w-full rounded-[4px] bg-elevated pl-8 pr-7 py-2 sm:py-1.5 text-sm sm:text-[13px] text-ink placeholder:text-ink-muted border border-hairline-strong focus:outline-none focus:border-ink transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded text-ink-muted hover:text-ink transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="relative sm:w-48 md:w-56 shrink-0">
                <select
                  aria-label="Filter by community centre"
                  value={activeCentre}
                  onChange={(e) => setSelectedCentre(e.target.value)}
                  className="w-full appearance-none rounded-[4px] bg-elevated pl-3 pr-7 py-2 sm:py-1.5 text-sm sm:text-[13px] text-ink border border-hairline-strong focus:outline-none focus:border-ink transition-colors cursor-pointer"
                >
                  <option value="">All centres</option>
                  {availableCentres.map((centre) => (
                    <option key={centre} value={centre}>
                      {centre}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className="w-3.5 h-3.5 text-ink-muted pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Main Timetable Body */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 pb-16">
        {/* Session count & Clear filters bar */}
        <div className="flex items-center justify-between gap-2 py-2.5 border-b border-hairline font-mono text-[11px] text-ink-muted">
          <span>
            {hasAnyFilter
              ? `Showing ${filteredEvents.length} of ${dayModeEvents.length} ${dayModeEvents.length === 1 ? 'session' : 'sessions'}`
              : `${filteredEvents.length} ${filteredEvents.length === 1 ? 'session' : 'sessions'}`}
          </span>
          {hasAnyFilter && filteredEvents.length > 0 && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="font-sans text-xs font-medium text-ink underline decoration-hairline-strong underline-offset-[3px] hover:decoration-ink transition-colors cursor-pointer"
            >
              Clear filters
            </button>
          )}
        </div>

        {/* Empty state */}
        {filteredEvents.length === 0 ? (
          <div className="text-center py-20 text-ink-muted">
            <CalendarX2 className="w-10 h-10 text-hairline-strong mx-auto mb-3 stroke-[1.5]" />
            <p className="font-medium text-ink text-base">
              {hasSearchOrCentreFilter
                ? `No matching ${mode} swims`
                : `No ${mode} swims on this day`}
            </p>
            <p className="text-sm text-ink-secondary mt-1">
              {hasSearchOrCentreFilter
                ? 'Try adjusting your search or filter selections.'
                : 'Try a different date or city.'}
            </p>
            {hasAnyFilter && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="mt-4 inline-flex items-center gap-1.5 rounded-[4px] bg-ink px-4 py-2 text-xs font-medium text-paper hover:opacity-90 transition-opacity cursor-pointer"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Open Now & Starting Soon (Today only) */}
            {isToday && hasHighlighted && (
              <section aria-labelledby="heading-now-and-next">
                <div className="flex items-center gap-2 py-2.5 border-b border-hairline bg-subtle/40 px-2 sm:px-3">
                  <span
                    className="w-2 h-2 rounded-[1px] bg-[#147a5b] shrink-0"
                    aria-hidden="true"
                  />
                  <h2
                    id="heading-now-and-next"
                    className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-ink"
                  >
                    Open Now &amp; Starting Soon
                  </h2>
                </div>
                <div>
                  {activeNow.map(({ key, event }) => (
                    <EventCard
                      key={key}
                      event={event}
                      highlight="now"
                      nowMin={nowMin}
                      address={schedule.centres?.[event.center]?.address}
                    />
                  ))}
                  {startingSoon.map(({ key, event }) => (
                    <EventCard
                      key={key}
                      event={event}
                      highlight="soon"
                      nowMin={nowMin}
                      address={schedule.centres?.[event.center]?.address}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* Upcoming sessions grouped chronologically by Morning / Afternoon / Evening */}
            {groupedUpcoming.map((group, groupIndex) => (
              <section key={group.bucket} aria-labelledby={`heading-${group.bucket}`}>
                <div className="flex items-center justify-between py-2.5 border-b border-hairline bg-subtle/40 px-2 sm:px-3">
                  <h2
                    id={`heading-${group.bucket}`}
                    className="font-mono text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-secondary"
                  >
                    {isToday && hasHighlighted && groupIndex === 0
                      ? `Later today · ${group.label}`
                      : group.label}
                  </h2>
                  <span className="font-mono text-[10px] text-ink-muted tabular-nums">
                    {group.items.length}
                  </span>
                </div>
                <div>
                  {group.items.map(({ key, event }) => (
                    <EventCard
                      key={key}
                      event={event}
                      address={schedule.centres?.[event.center]?.address}
                    />
                  ))}
                </div>
              </section>
            ))}

            {/* All sessions for today have ended */}
            {isToday && !hasUpcoming && endedEarlier.length > 0 && (
              <div className="text-center py-12 border-b border-hairline text-ink-muted">
                <p className="font-medium text-ink">No remaining {mode} swims today</p>
                <p className="text-sm text-ink-secondary mt-1">
                  All sessions for today have ended. Try another date or expand Earlier today below.
                </p>
              </div>
            )}

            {/* Ended earlier today (collapsed by default) */}
            {isToday && endedEarlier.length > 0 && (
              <section className="mt-4">
                <button
                  type="button"
                  aria-expanded={showEarlier}
                  onClick={() => setShowEarlier((prev) => !prev)}
                  className="w-full flex items-center gap-1.5 py-2.5 px-2 sm:px-3 border-b border-hairline font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-ink-muted hover:text-ink transition-colors cursor-pointer text-left"
                >
                  {showEarlier ? (
                    <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  Earlier today ({endedEarlier.length})
                </button>
                {showEarlier && (
                  <div className="opacity-75">
                    {endedEarlier.map(({ key, event }) => (
                      <EventCard
                        key={key}
                        event={event}
                        muted
                        address={schedule.centres?.[event.center]?.address}
                      />
                    ))}
                  </div>
                )}
              </section>
            )}
          </>
        )}
      </main>
    </div>
  )
}
