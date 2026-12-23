'use client'

import { Fragment, useMemo, useState, useSyncExternalStore } from 'react'
import {
  Droplets,
  CalendarX2,
  ChevronDown,
  ChevronRight,
  Search,
  X,
  Building2,
} from 'lucide-react'
import type { Schedule } from '../page'
import {
  isFamilyActivity,
  normalizeActivityName,
  withUniqueEventKeys,
} from '../lib/activities'
import {
  formatDateTab,
  formatUpdatedAt,
  getNextTorontoDays,
  getTorontoClockSnapshot,
  getTorontoDateString,
  parseTorontoClockSnapshot,
  partitionSessionsForDay,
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

// ── Cities ────────────────────────────────────────────────────────────────────

const CITIES = ['All', 'Oakville', 'Burlington', 'Mississauga', 'YMCA']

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

  return (
    <div className="max-w-7xl mx-auto px-4 py-6">
      {/* Header */}
      <div className="flex items-center justify-between mb-5">
        <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
          <Droplets className="w-6 h-6 text-blue-500" />
          Swim Dashboard
        </h1>

        {/* Mode toggle */}
        <div className="bg-slate-100/80 p-1 rounded-xl flex items-center">
          <button
            type="button"
            onClick={() => {
              setMode('family')
              setShowEarlier(false)
            }}
            className={`px-4 py-1.5 text-sm font-medium rounded-lg transition-all ${
              mode === 'family'
                ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-900/5'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Family
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('adult')
              setShowEarlier(false)
            }}
            className={`px-4 py-1.5 text-sm font-medium rounded-lg transition-all ${
              mode === 'adult'
                ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-900/5'
                : 'text-slate-500 hover:text-slate-700'
            }`}
          >
            Adult
          </button>
        </div>
      </div>

      {/* Date tabs */}
      <nav
        aria-label="Schedule dates"
        className="flex items-center gap-2 mb-4 overflow-x-auto pb-1"
      >
        {dates.map((date, index) => (
          <Fragment key={date}>
            {index === 7 && (
              <span
                aria-hidden="true"
                className="h-5 w-px bg-slate-200 shrink-0 mx-0.5"
              />
            )}
            <button
              type="button"
              aria-pressed={selectedDate === date}
              onClick={() => {
                setUserSelectedDate(date === todayStr ? null : date)
                setShowEarlier(false)
              }}
              className={`shrink-0 px-4 py-2 rounded-full text-sm font-medium transition-colors ${
                selectedDate === date
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'bg-slate-50 text-slate-600 hover:bg-slate-100 ring-1 ring-inset ring-slate-200'
              }`}
            >
              {formatDateTab(date, todayStr)}
            </button>
          </Fragment>
        ))}
      </nav>

      {/* City filter chips */}
      <div className="flex gap-2 mb-4 flex-wrap">
        {CITIES.map((city) => {
          const isActive = selectedCity === city
          const style = city !== 'All' ? (CITY_STYLES[city] ?? DEFAULT_STYLE) : null
          return (
            <button
              key={city}
              type="button"
              aria-pressed={isActive}
              onClick={() => handleCitySelect(city)}
              className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${
                isActive
                  ? city === 'All'
                    ? 'bg-slate-900 text-white'
                    : `${style?.badge} ring-2 ring-offset-1`
                  : 'bg-white text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-slate-50'
              }`}
            >
              {city}
            </button>
          )
        })}
      </div>

      {/* Search & centre filter row */}
      <div className="flex flex-col sm:flex-row gap-2.5 mb-4">
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search activity, pool, or centre..."
            aria-label="Search activity, pool, or centre"
            className="w-full rounded-xl bg-white pl-10 pr-9 py-2 text-sm text-slate-900 placeholder:text-slate-400 ring-1 ring-inset ring-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-shadow"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="relative sm:w-64 md:w-72 shrink-0">
          <Building2
            className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <select
            aria-label="Filter by community centre"
            value={activeCentre}
            onChange={(e) => setSelectedCentre(e.target.value)}
            className="w-full appearance-none rounded-xl bg-white pl-10 pr-9 py-2 text-sm text-slate-700 ring-1 ring-inset ring-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 transition-shadow cursor-pointer"
          >
            <option value="">All centres</option>
            {availableCentres.map((centre) => (
              <option key={centre} value={centre}>
                {centre}
              </option>
            ))}
          </select>
          <ChevronDown
            className="w-4 h-4 text-slate-400 pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
        </div>
      </div>

      {/* Data freshness & session count */}
      <div className="flex items-center justify-between gap-2 flex-wrap text-xs mb-5">
        <p className="text-gray-400">
          Updated {formatUpdatedAt(schedule.generated_at)}
        </p>
        <div className="flex items-center gap-3 text-slate-500">
          <span>
            {hasAnyFilter
              ? `Showing ${filteredEvents.length} of ${dayModeEvents.length} ${dayModeEvents.length === 1 ? 'session' : 'sessions'}`
              : `${filteredEvents.length} ${filteredEvents.length === 1 ? 'session' : 'sessions'}`}
          </span>
          {hasAnyFilter && filteredEvents.length > 0 && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="font-medium text-blue-600 hover:text-blue-800 hover:underline"
            >
              Clear filters
            </button>
          )}
        </div>
      </div>

      {/* Content */}
      {filteredEvents.length === 0 ? (
        <div className="text-center py-16 text-slate-400">
          <CalendarX2 className="w-12 h-12 text-slate-300 mx-auto mb-4" />
          <p className="font-medium text-slate-500">
            {hasSearchOrCentreFilter
              ? `No matching ${mode} swims`
              : `No ${mode} swims on this day`}
          </p>
          <p className="text-sm mt-1">
            {hasSearchOrCentreFilter
              ? 'Try adjusting your search or filter selections.'
              : 'Try a different date or city.'}
          </p>
          {hasAnyFilter && (
            <button
              type="button"
              onClick={handleClearFilters}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-slate-800 transition-colors"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Open now / Starting soon section */}
          {isToday && hasHighlighted && (
            <section className="mb-6">
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-3">
                🟡 Open Now / Starting Soon
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {activeNow.map(({ key, event }) => (
                  <EventCard
                    key={key}
                    event={event}
                    highlight="now"
                    address={schedule.centres?.[event.center]?.address}
                  />
                ))}
                {startingSoon.map(({ key, event }) => (
                  <EventCard
                    key={key}
                    event={event}
                    highlight="soon"
                    address={schedule.centres?.[event.center]?.address}
                  />
                ))}
              </div>
            </section>
          )}

          {/* Upcoming / all sessions */}
          {upcomingLater.length > 0 && (
            <section>
              <h2 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-3">
                {isToday && hasHighlighted ? 'Later today' : 'Sessions'}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {upcomingLater.map(({ key, event }) => (
                  <EventCard
                    key={key}
                    event={event}
                    address={schedule.centres?.[event.center]?.address}
                  />
                ))}
              </div>
            </section>
          )}

          {/* All sessions for today have ended */}
          {isToday && !hasUpcoming && endedEarlier.length > 0 && (
            <div className="text-center py-8 text-slate-400">
              <p className="font-medium text-slate-500">No remaining {mode} swims today</p>
              <p className="text-sm mt-1">
                All sessions for today have ended. Try another date or expand Earlier today below.
              </p>
            </div>
          )}

          {/* Ended earlier today (collapsed by default) */}
          {isToday && endedEarlier.length > 0 && (
            <section className="mt-6">
              <button
                type="button"
                aria-expanded={showEarlier}
                onClick={() => setShowEarlier((prev) => !prev)}
                className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-400 hover:text-slate-600 transition-colors mb-3"
              >
                {showEarlier ? (
                  <ChevronDown className="w-4 h-4" />
                ) : (
                  <ChevronRight className="w-4 h-4" />
                )}
                Earlier today ({endedEarlier.length})
              </button>
              {showEarlier && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 opacity-75">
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
    </div>
  )
}
