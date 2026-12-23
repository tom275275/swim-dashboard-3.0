'use client'

import { useState, useSyncExternalStore } from 'react'
import {
  Droplets,
  CalendarX2,
  ChevronDown,
  ChevronRight,
} from 'lucide-react'
import type { Schedule } from '../page'
import { isFamilyActivity, withUniqueEventKeys } from '../lib/activities'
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
  const dates = getNextTorontoDays(7, todayStr)

  const [mode, setMode] = useState<'family' | 'adult'>('family')
  const [userSelectedDate, setUserSelectedDate] = useState<string | null>(null)
  const [selectedCity, setSelectedCity] = useState<string>('All')
  const [showEarlier, setShowEarlier] = useState(false)

  const selectedDate =
    userSelectedDate && dates.includes(userSelectedDate) ? userSelectedDate : todayStr

  // Filter events by date, city, and mode
  const filteredEvents = schedule.events
    .filter((e) => {
      if (e.date !== selectedDate) return false
      if (selectedCity !== 'All' && e.city !== selectedCity) return false
      return mode === 'family' ? isFamilyActivity(e.activity) : !isFamilyActivity(e.activity)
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
      <div className="flex gap-2 mb-4 overflow-x-auto pb-1">
        {dates.map((date) => (
          <button
            key={date}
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
        ))}
      </div>

      {/* City filter chips */}
      <div className="flex gap-2 mb-4 flex-wrap">
        {CITIES.map((city) => {
          const isActive = selectedCity === city
          const style = city !== 'All' ? (CITY_STYLES[city] ?? DEFAULT_STYLE) : null
          return (
            <button
              key={city}
              onClick={() => setSelectedCity(city)}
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

      {/* Data freshness */}
      <p className="text-xs text-gray-400 mb-5">
        Updated {formatUpdatedAt(schedule.generated_at)}
      </p>

      {/* Content */}
      {filteredEvents.length === 0 ? (
        <div className="text-center py-16 text-slate-400">
          <CalendarX2 className="w-12 h-12 text-slate-300 mx-auto mb-4" />
          <p className="font-medium text-slate-500">No {mode} swims on this day</p>
          <p className="text-sm mt-1">Try a different date or city.</p>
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
