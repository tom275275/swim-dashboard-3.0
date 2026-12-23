'use client'

import { MapPin, Clock, Sparkles, AlertCircle, ExternalLink } from 'lucide-react'
import type { SwimEvent } from '../page'
import { isSensoryActivity, normalizeActivityName } from '../lib/activities'
import { formatTime } from '../lib/time'

// ── City styling ──────────────────────────────────────────────────────────────

export const CITY_STYLES: Record<string, { badge: string; border: string }> = {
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

export const DEFAULT_STYLE = {
  badge: 'bg-slate-50 text-slate-700 ring-1 ring-inset ring-slate-700/10',
  border: 'border-l-slate-400',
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

// ── EventCard component ───────────────────────────────────────────────────────

export interface EventCardProps {
  event: SwimEvent
  highlight?: 'now' | 'soon'
  muted?: boolean
  address?: string
}

export default function EventCard({ event, highlight, muted, address }: EventCardProps) {
  const style = CITY_STYLES[event.city] ?? DEFAULT_STYLE
  const sensory = isSensoryActivity(event.activity)
  const displayActivity = normalizeActivityName(event.activity)
  const subFacility = formatSubFacility(event.facility, event.center)
  const full = isEventFull(event)
  const spotsText = !full && event.spots?.trim() ? event.spots.trim() : null
  const bookingUrl = getSafeBookingUrl(event.booking_url)
  const hasFooterRow = Boolean(highlight || spotsText || bookingUrl)

  return (
    <div
      className={[
        'flex flex-col rounded-xl border border-l-[6px] p-4 shadow-sm hover:shadow-md transition-shadow',
        muted || full ? 'bg-slate-50/80' : 'bg-white',
        style.border,
        sensory ? 'ring-2 ring-amber-300 bg-amber-50/50' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {/* Top badges: Sensory Swim / Full */}
      {(sensory || full) && (
        <div className="mb-3 flex items-center gap-2 flex-wrap">
          {sensory && (
            <div className="inline-flex items-center gap-1.5 rounded-md bg-amber-100 px-2 py-1 text-[10px] font-semibold tracking-wide uppercase text-amber-800 border border-amber-200">
              <Sparkles className="w-3 h-3" />
              SENSORY SWIM
            </div>
          )}
          {full && (
            <div className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-2 py-1 text-[10px] font-semibold tracking-wide uppercase text-rose-800 border border-rose-200">
              FULL
            </div>
          )}
        </div>
      )}

      {/* Activity name */}
      <div
        className={`font-semibold text-base leading-tight mb-2 ${
          full ? 'text-slate-600' : 'text-slate-900'
        }`}
      >
        {displayActivity}
      </div>

      {/* Center name & optional sub-facility */}
      <div className="mb-4">
        <div className="flex items-start gap-1.5 text-slate-600 text-sm">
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
        {subFacility && (
          <div className="pl-[22px] mt-0.5 text-xs text-slate-500 leading-snug">
            {subFacility}
          </div>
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

      {/* Status, remaining spots, and booking/details link */}
      {hasFooterRow && (
        <div className="mt-3 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 flex-wrap">
            {highlight === 'now' && (
              <div className="text-xs font-semibold text-emerald-800 bg-emerald-100 rounded-full px-2.5 py-1 inline-flex items-center gap-1.5">
                <div className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
                OPEN NOW
              </div>
            )}
            {highlight === 'soon' && (
              <div className="text-xs font-semibold text-amber-800 bg-amber-100 rounded-full px-2.5 py-1 inline-flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5" />
                STARTING SOON
              </div>
            )}
            {spotsText && <span className="text-xs text-slate-500">{spotsText}</span>}
          </div>
          {bookingUrl && (
            <a
              href={bookingUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Details for ${displayActivity} at ${event.center}`}
              className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800 hover:underline"
            >
              Details
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      )}
    </div>
  )
}
