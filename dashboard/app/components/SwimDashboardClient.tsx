'use client'

import { useState, useSyncExternalStore } from 'react'
import {
  MapPin,
  Clock,
  Droplets,
  Sparkles,
  AlertCircle,
  CalendarX2,
  ChevronDown,
  ChevronRight,
} from 'lucide-react'
import type { Schedule, SwimEvent } from '../page'
import {
  isFamilyActivity,
  isSensoryActivity,
  normalizeActivityName,
  withUniqueEventKeys,
} from '../lib/activities'
import {
  formatDateTab,
  formatTime,
  formatUpdatedAt,
  getNextTorontoDays,
  getTorontoClockSnapshot,
  getTorontoDateString,
  parseTorontoClockSnapshot,
  partitionSessionsForDay,
} from '../lib/time'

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

// ── City styling ──────────────────────────────────────────────────────────────

const CITY_STYLES: Record<string, { badge: string; border: string }> = {
  Oakville: {
    badge: 'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-700/10',
    border: 'border-l-blue-500',
  },
  Burlington: {
    badge: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/10',
    border: 'border-l-emerald-500',
  },
  Mississauga: {
    badge: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-700/10',
    border: 'border-l-rose-500',
  },
  YMCA: {
    badge: 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/10',
    border: 'border-l-amber-500',
  },
}

const DEFAULT_STYLE = {
  badge: 'bg-slate-50 text-slate-700 ring-1 ring-inset ring-slate-700/10',
  border: 'border-l-slate-400',
}

// ── Event card ────────────────────────────────────────────────────────────────

function EventCard({
  event,
  highlight,
  muted,
  address,
}: {
  event: SwimEvent
  highlight?: 'now' | 'soon'
  muted?: boolean
  address?: string
}) {
  const style = CITY_STYLES[event.city] ?? DEFAULT_STYLE
  const sensory = isSensoryActivity(event.activity)
  const displayActivity = normalizeActivityName(event.activity)

  return (
    <div
      className={[
        'rounded-xl border border-l-[6px] p-4 shadow-sm hover:shadow-md transition-shadow',
        muted ? 'bg-slate-50/80' : 'bg-white',
        style.border,
        sensory ? 'ring-2 ring-amber-300 bg-amber-50/50' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {/* Sensory badge */}
      {sensory && (
        <div className="mb-3 inline-flex items-center gap-1.5 rounded-md bg-amber-100 px-2 py-1 text-[10px] font-semibold tracking-wide uppercase text-amber-800 border border-amber-200">
          <Sparkles className="w-3 h-3" />
          SENSORY SWIM
        </div>
      )}

      {/* Activity name */}
      <div className="font-semibold text-slate-900 text-base leading-tight mb-2">
        {displayActivity}
      </div>

      {/* Center name */}
      <div className="flex items-start gap-1.5 text-slate-600 text-sm mb-4">
        <MapPin className="w-4 h-4 shrink-0 text-slate-400 mt-0.5" />
        {address ? (
          <a
            href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${event.center}, ${address}`)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="leading-snug underline decoration-dotted decoration-slate-400 hover:text-blue-600 hover:decoration-solid visited:text-slate-400"
          >
            {event.center}
          </a>
        ) : (
          <span className="leading-snug">{event.center}</span>
        )}
      </div>

      {/* Bottom row: city badge + time */}
      <div className="flex items-center justify-between gap-2 flex-wrap mt-auto pt-2 border-t border-slate-100">
        <span className={`text-xs font-medium px-2.5 py-1 rounded-full ${style.badge}`}>
          {event.city}
        </span>
        <div className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
          <Clock className="w-4 h-4 text-slate-400" />
          {formatTime(event.start_time)} – {formatTime(event.end_time)}
        </div>
      </div>

      {/* Status badge */}
      {highlight === 'now' && (
        <div className="mt-3 text-xs font-semibold text-emerald-800 bg-emerald-100 rounded-full px-2.5 py-1 inline-flex items-center gap-1.5">
          <div className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
          OPEN NOW
        </div>
      )}
      {highlight === 'soon' && (
        <div className="mt-3 text-xs font-semibold text-amber-800 bg-amber-100 rounded-full px-2.5 py-1 inline-flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5" />
          STARTING SOON
        </div>
      )}
    </div>
  )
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
