'use client'

import { ArrowUpRight } from 'lucide-react'
import type { SwimEvent } from '../page'
import { isSensoryActivity, normalizeActivityName } from '../lib/activities'
import {
  formatTime,
  getRemainingMinutes,
  getSessionDurationMinutes,
  getSessionProgressPercent,
} from '../lib/time'

// ── City styling (Swiss architectural dots & codes) ───────────────────────────

export const CITY_STYLES: Record<
  string,
  { dot: string; text: string; code: string; badge: string; border: string }
> = {
  Oakville: {
    dot: 'bg-[#2553a6]',
    text: 'text-[#1e4388]',
    code: 'OAK',
    badge: 'bg-[#edf2fa] text-[#1e4388] ring-1 ring-inset ring-[#2553a6]/20',
    border: 'border-l-[#2553a6]',
  },
  Burlington: {
    dot: 'bg-[#1b7352]',
    text: 'text-[#155b40]',
    code: 'BUR',
    badge: 'bg-[#ebf5f0] text-[#155b40] ring-1 ring-inset ring-[#1b7352]/20',
    border: 'border-l-[#1b7352]',
  },
  Mississauga: {
    dot: 'bg-[#8b3d64]',
    text: 'text-[#732f51]',
    code: 'MIS',
    badge: 'bg-[#f7edf2] text-[#732f51] ring-1 ring-inset ring-[#8b3d64]/20',
    border: 'border-l-[#8b3d64]',
  },
  YMCA: {
    dot: 'bg-[#b87818]',
    text: 'text-[#8c5a0d]',
    code: 'YMC',
    badge: 'bg-[#fbf4e4] text-[#8c5a0d] ring-1 ring-inset ring-[#b87818]/25',
    border: 'border-l-[#b87818]',
  },
}

export const DEFAULT_STYLE = {
  dot: 'bg-[#6e7b87]',
  text: 'text-[#4a5968]',
  code: 'SWM',
  badge: 'bg-[#efede6] text-[#4a5968] ring-1 ring-inset ring-[#6e7b87]/20',
  border: 'border-l-[#6e7b87]',
}

// ── Formatting & status helpers ───────────────────────────────────────────────

const ADDRESS_SUFFIX_RE = /^-\s*\d/
const ABBREV_CENTER_PREFIX_RE = /^(.+?)\s+(?:CC|RC)\s+(.+)$/i
const ZERO_SPOTS_RE = /\b0\s+spot(?:\(s\)|s)?\b/i

export function formatSubFacility(facility: string, center: string): string | null {
  const trimmedFacility = facility.trim()
  const trimmedCenter = center.trim()
  if (!trimmedFacility) return null

  const lowerFacility = trimmedFacility.toLowerCase()
  const lowerCenter = trimmedCenter.toLowerCase()

  if (lowerFacility === lowerCenter) return null

  // Legacy PerfectMind Location strings sometimes include a street address suffix
  // (e.g. "Oakville Trafalgar Community Centre-325 Reynolds"). Omit those, while
  // stripping a redundant centre prefix if followed by a real sub-facility name.
  if (trimmedCenter && lowerFacility.startsWith(lowerCenter)) {
    const remainder = trimmedFacility.slice(trimmedCenter.length).trim()
    if (!remainder || ADDRESS_SUFFIX_RE.test(remainder)) {
      return null
    }
    const stripped = remainder.replace(/^[-–—]\s*/, '').trim()
    return stripped || null
  }

  // Mississauga Active Communities facilities prefix abbreviated centre names
  // (e.g. "Clarkson CC Warm Water Pool", "Miss Valley CC Therapeutic Pool",
  // "Huron Park RC Main Pool"). Strip the redundant centre prefix cleanly.
  const abbrevMatch = trimmedFacility.match(ABBREV_CENTER_PREFIX_RE)
  if (abbrevMatch && trimmedCenter) {
    const [, prefix, subPool] = abbrevMatch
    const firstPrefixWord = prefix.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
    const firstCenterWord = trimmedCenter.split(/\s+/)[0]?.toLowerCase() ?? ''
    if (
      firstPrefixWord.length >= 3 &&
      firstCenterWord &&
      (firstCenterWord.startsWith(firstPrefixWord) || firstPrefixWord.startsWith(firstCenterWord))
    ) {
      return subPool.trim() || null
    }
  }

  return trimmedFacility
}

export function isEventFull(event: Pick<SwimEvent, 'is_full' | 'spots'>): boolean {
  if (event.is_full) return true
  const spots = event.spots?.trim()
  if (!spots) return false
  return spots.toLowerCase() === 'full' || ZERO_SPOTS_RE.test(spots)
}

function getSafeBookingUrl(url?: string): string | null {
  const trimmed = url?.trim()
  if (!trimmed || !trimmed.startsWith('https://')) return null
  return trimmed
}

function splitSpotsText(spotsText: string): { primary: string; desktopSuffix: string | null } {
  const match = spotsText.match(/^(\d+\s+spot(?:\(s\)|s)?)(\s+left)$/i)
  if (!match) return { primary: spotsText, desktopSuffix: null }
  return { primary: match[1], desktopSuffix: match[2] }
}

// ── EventCard (Swiss Timetable Row) ───────────────────────────────────────────

export interface EventCardProps {
  event: SwimEvent
  highlight?: 'now' | 'soon'
  nowMin?: number | null
  muted?: boolean
  address?: string
}

export default function EventCard({
  event,
  highlight,
  nowMin,
  muted,
  address,
}: EventCardProps) {
  const style = CITY_STYLES[event.city] ?? DEFAULT_STYLE
  const sensory = isSensoryActivity(event.activity)
  const displayActivity = normalizeActivityName(event.activity)
  const subFacility = formatSubFacility(event.facility, event.center)
  const full = isEventFull(event)
  const spotsText = !full && event.spots?.trim() ? event.spots.trim() : null
  const spotsParts = spotsText ? splitSpotsText(spotsText) : null
  const bookingUrl = getSafeBookingUrl(event.booking_url)
  const hasBadges = Boolean(sensory || full || highlight === 'now' || highlight === 'soon')

  const startFormatted = formatTime(event.start_time)
  const endFormatted = formatTime(event.end_time)
  const durationMin = getSessionDurationMinutes(event.start_time, event.end_time)
  const remainingMin =
    highlight === 'now' && typeof nowMin === 'number'
      ? getRemainingMinutes(event.end_time, nowMin)
      : null
  const progressPct =
    highlight === 'now' && typeof nowMin === 'number'
      ? getSessionProgressPercent(event.start_time, event.end_time, nowMin)
      : null

  const mapsUrl = address
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${event.center}, ${address}`)}`
    : null

  return (
    <article
      className={[
        'group grid grid-cols-[92px_minmax(0,1fr)] sm:grid-cols-[136px_minmax(0,1fr)_auto] gap-x-3 sm:gap-x-6 gap-y-1.5 items-start sm:items-center py-3.5 px-2 sm:px-3 border-b border-hairline transition-colors',
        muted || full ? 'bg-subtle/60' : 'hover:bg-subtle/50',
        sensory ? 'bg-[#faf4e4]/70 hover:bg-[#f7edd2]/70' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {/* Left rail: Tabular monospace start/end time & duration */}
      <div className="font-mono tabular-nums leading-tight pt-0.5 sm:pt-0">
        <div
          className={`text-sm sm:text-[15px] font-semibold tracking-tight ${
            muted || full ? 'text-ink-secondary' : 'text-ink'
          }`}
        >
          {startFormatted}
        </div>
        <div className="text-[11px] sm:text-xs text-ink-muted mt-0.5">
          <span className="sr-only">to </span>– {endFormatted}
          {durationMin > 0 && <span className="hidden sm:inline"> · {durationMin}m</span>}
        </div>
        {durationMin > 0 && (
          <div className="text-[10px] text-ink-muted/80 mt-0.5 sm:hidden">{durationMin}m</div>
        )}
      </div>

      {/* Middle column: Activity title, centre, and sub-facility */}
      <div className="min-w-0">
        <h3
          className={`text-[15px] sm:text-base font-semibold tracking-[-0.01em] leading-snug ${
            muted || full ? 'text-ink-secondary' : 'text-ink'
          }`}
        >
          {displayActivity}
        </h3>

        <div className="mt-0.5 text-[13px] sm:text-sm text-ink-secondary leading-snug sm:flex sm:items-baseline sm:gap-x-1.5 sm:flex-wrap">
          {mapsUrl ? (
            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="underline decoration-hairline-strong decoration-1 underline-offset-[3px] hover:text-ink hover:decoration-ink transition-colors"
            >
              {event.center}
            </a>
          ) : (
            <span>{event.center}</span>
          )}
          {subFacility && (
            <>
              <span aria-hidden="true" className="hidden sm:inline text-hairline-strong">
                ·
              </span>
              <span className="block sm:inline text-xs sm:text-[13px] text-ink-muted mt-0.5 sm:mt-0">
                {subFacility}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Metadata & actions: stacked cleanly on mobile, fixed vertical rails on desktop */}
      <div className="col-start-2 sm:col-start-3 sm:row-start-1 mt-1.5 sm:mt-0 flex flex-col sm:flex-row sm:items-center sm:justify-end gap-y-1.5 sm:gap-x-4 shrink-0">
        {hasBadges && (
          <div className="flex items-center gap-1.5 flex-wrap sm:justify-end">
            {sensory && (
              <span className="inline-flex items-center rounded border border-[#d6b868] bg-[#fbf3dc] px-1.5 sm:px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#7a4e0c]">
                SENSORY SWIM
              </span>
            )}

            {full && (
              <span className="inline-flex items-center rounded border border-[#d9b2ab] bg-[#f5e9e6] px-1.5 sm:px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#8c3224]">
                FULL
              </span>
            )}

            {highlight === 'now' && (
              <span className="relative overflow-hidden inline-flex items-center gap-1.5 rounded border border-[#147a5b]/30 bg-[#e9f5f0] px-1.5 sm:px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#0f5c45]">
                <span className="w-1.5 h-1.5 rounded-full bg-[#147a5b]" aria-hidden="true" />
                <span>OPEN NOW</span>
                {remainingMin !== null && remainingMin > 0 && (
                  <span className="text-[#147a5b]/90">· {remainingMin}m left</span>
                )}
                {progressPct !== null && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-0 h-[2px] bg-[#147a5b]"
                    style={{ width: `${progressPct}%` }}
                  />
                )}
              </span>
            )}

            {highlight === 'soon' && (
              <span className="inline-flex items-center rounded border border-[#0f2537]/20 bg-elevated px-1.5 sm:px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-ink">
                STARTING SOON
              </span>
            )}
          </div>
        )}

        <div className="flex items-center justify-between sm:justify-end gap-x-2 sm:gap-x-4">
          <span className="inline-flex items-center gap-1.5 font-mono text-xs text-ink-secondary sm:w-[104px] shrink-0">
            <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${style.dot}`} aria-hidden="true" />
            <span>{event.city}</span>
          </span>

          {spotsParts || bookingUrl ? (
            <div className="flex sm:flex-col items-center sm:items-end justify-end gap-2.5 sm:gap-0.5 sm:w-[116px] shrink-0 text-right">
              {spotsParts && (
                <span className="font-mono text-[11px] sm:text-xs text-ink-muted sm:text-ink tabular-nums whitespace-nowrap">
                  {spotsParts.primary}
                  {spotsParts.desktopSuffix && (
                    <span className="hidden sm:inline">{spotsParts.desktopSuffix}</span>
                  )}
                </span>
              )}
              {bookingUrl && (
                <a
                  href={bookingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Details for ${displayActivity} at ${event.center}`}
                  className="inline-flex items-center gap-0.5 text-xs font-medium text-ink-secondary hover:text-ink underline decoration-hairline-strong underline-offset-[3px] hover:decoration-ink transition-colors whitespace-nowrap"
                >
                  Details
                  <ArrowUpRight className="w-3 h-3" aria-hidden="true" />
                </a>
              )}
            </div>
          ) : (
            <div aria-hidden="true" className="hidden sm:block sm:w-[116px] shrink-0" />
          )}
        </div>
      </div>
    </article>
  )
}
