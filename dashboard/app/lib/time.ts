import type { SwimEvent } from '../page'

export const ONTARIO_TIME_ZONE = 'America/Toronto'
export const STARTING_SOON_WINDOW_MINUTES = 90

const TORONTO_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: ONTARIO_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const TORONTO_TIME_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: ONTARIO_TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

const TAB_DATE_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'UTC',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})

const UPDATED_AT_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: ONTARIO_TIME_ZONE,
})

// ── Time formatting and conversion ────────────────────────────────────────────

export function formatTime(t: string): string {
  const [h, m] = t.split(':').map(Number)
  const period = h >= 12 ? 'PM' : 'AM'
  const hour = h % 12 || 12
  return `${hour}:${m.toString().padStart(2, '0')} ${period}`
}

export function toMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number)
  return h * 60 + m
}

export function formatUpdatedAt(isoTimestamp: string): string {
  return UPDATED_AT_FORMATTER.format(new Date(isoTimestamp))
}

// ── America/Toronto clock and date helpers ────────────────────────────────────

export function getTorontoDateString(date: Date = new Date()): string {
  const parts = TORONTO_DATE_FORMATTER.formatToParts(date)
  const year = parts.find((p) => p.type === 'year')?.value ?? ''
  const month = parts.find((p) => p.type === 'month')?.value ?? ''
  const day = parts.find((p) => p.type === 'day')?.value ?? ''
  return `${year}-${month}-${day}`
}

export function getTorontoMinutes(date: Date = new Date()): number {
  const parts = TORONTO_TIME_FORMATTER.formatToParts(date)
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '0')
  const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '0')
  // Guard against engines returning "24" for midnight
  const hour = rawHour % 24
  return hour * 60 + minute
}

export function addDaysToDateString(dateStr: string, offsetDays: number): string {
  const [year, month, day] = dateStr.split('-').map(Number)
  const utc = new Date(Date.UTC(year, month - 1, day + offsetDays))
  const y = utc.getUTCFullYear()
  const m = String(utc.getUTCMonth() + 1).padStart(2, '0')
  const d = String(utc.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function getNextTorontoDays(n: number, baseDate: Date | string = new Date()): string[] {
  const startDateStr = typeof baseDate === 'string' ? baseDate : getTorontoDateString(baseDate)
  return Array.from({ length: n }, (_, i) => addDaysToDateString(startDateStr, i))
}

export function formatDateTab(dateStr: string, todayStr: string): string {
  if (dateStr === todayStr) return 'Today'
  if (dateStr === addDaysToDateString(todayStr, 1)) return 'Tomorrow'

  const [year, month, day] = dateStr.split('-').map(Number)
  const noonUtc = new Date(Date.UTC(year, month - 1, day, 12, 0, 0))
  return TAB_DATE_FORMATTER.format(noonUtc)
}

// ── Live clock snapshot helpers for hydration-safe client updates ─────────────

export function getTorontoClockSnapshot(date: Date = new Date()): string {
  return `${getTorontoDateString(date)}|${getTorontoMinutes(date)}`
}

export function parseTorontoClockSnapshot(
  snapshot: string | null,
): { todayStr: string; nowMin: number } | null {
  if (!snapshot) return null
  const [todayStr, minutesStr] = snapshot.split('|')
  const nowMin = Number(minutesStr)
  if (!todayStr || Number.isNaN(nowMin)) return null
  return { todayStr, nowMin }
}

// ── Session status and partitioning ───────────────────────────────────────────

export type TimeBoundedEvent = Pick<SwimEvent, 'date' | 'start_time' | 'end_time'>

export function isActiveNow(
  event: TimeBoundedEvent,
  todayStr: string,
  nowMin: number,
): boolean {
  if (event.date !== todayStr) return false
  const start = toMinutes(event.start_time)
  const end = toMinutes(event.end_time)
  return nowMin >= start && nowMin < end
}

export function isStartingSoon(
  event: Pick<SwimEvent, 'date' | 'start_time'>,
  todayStr: string,
  nowMin: number,
): boolean {
  if (event.date !== todayStr) return false
  const start = toMinutes(event.start_time)
  return start > nowMin && start - nowMin <= STARTING_SOON_WINDOW_MINUTES
}

export function isEndedEarlier(
  event: Pick<SwimEvent, 'date' | 'end_time'>,
  todayStr: string,
  nowMin: number,
): boolean {
  if (event.date !== todayStr) return false
  return toMinutes(event.end_time) <= nowMin
}

export function isUpcomingLater(
  event: Pick<SwimEvent, 'date' | 'start_time'>,
  todayStr: string,
  nowMin: number,
): boolean {
  if (event.date !== todayStr) return false
  return toMinutes(event.start_time) > nowMin + STARTING_SOON_WINDOW_MINUTES
}

export interface PartitionedSessions<T> {
  activeNow: T[]
  startingSoon: T[]
  upcomingLater: T[]
  endedEarlier: T[]
}

export function partitionSessionsForDay<T>(
  items: readonly T[],
  getEvent: (item: T) => TimeBoundedEvent,
  selectedDate: string,
  todayStr: string,
  nowMin: number | null,
): PartitionedSessions<T> {
  if (selectedDate !== todayStr || nowMin === null) {
    return {
      activeNow: [],
      startingSoon: [],
      upcomingLater: [...items],
      endedEarlier: [],
    }
  }

  const activeNow: T[] = []
  const startingSoon: T[] = []
  const upcomingLater: T[] = []
  const endedEarlier: T[] = []

  for (const item of items) {
    const event = getEvent(item)
    if (isActiveNow(event, todayStr, nowMin)) {
      activeNow.push(item)
    } else if (isStartingSoon(event, todayStr, nowMin)) {
      startingSoon.push(item)
    } else if (isEndedEarlier(event, todayStr, nowMin)) {
      endedEarlier.push(item)
    } else if (isUpcomingLater(event, todayStr, nowMin)) {
      upcomingLater.push(item)
    } else {
      endedEarlier.push(item)
    }
  }

  return { activeNow, startingSoon, upcomingLater, endedEarlier }
}

// ── Swiss timetable formatting & grouping helpers ─────────────────────────────

const TILE_WEEKDAY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'UTC',
  weekday: 'short',
})

const TILE_MONTH_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'UTC',
  month: 'short',
})

export interface DateTileParts {
  topLabel: string
  dayNumber: string
  monthLabel: string
  isFirstOfMonth: boolean
  ariaLabel: string
}

export function formatDateTileParts(dateStr: string, todayStr: string): DateTileParts {
  const [year, month, day] = dateStr.split('-').map(Number)
  const noonUtc = new Date(Date.UTC(year, month - 1, day, 12, 0, 0))
  const weekday = TILE_WEEKDAY_FORMATTER.format(noonUtc).replace(/\.$/, '').toUpperCase()
  const monthLabel = TILE_MONTH_FORMATTER.format(noonUtc).replace(/\.$/, '').toUpperCase()
  const isToday = dateStr === todayStr

  return {
    topLabel: isToday ? 'TODAY' : weekday,
    dayNumber: String(day),
    monthLabel,
    isFirstOfMonth: day === 1,
    ariaLabel: formatDateTab(dateStr, todayStr),
  }
}

export function getSessionDurationMinutes(startTime: string, endTime: string): number {
  const diff = toMinutes(endTime) - toMinutes(startTime)
  return diff > 0 ? diff : 0
}

export function getRemainingMinutes(endTime: string, nowMin: number): number {
  const remaining = toMinutes(endTime) - nowMin
  return remaining > 0 ? remaining : 0
}

export function getSessionProgressPercent(
  startTime: string,
  endTime: string,
  nowMin: number,
): number {
  const start = toMinutes(startTime)
  const end = toMinutes(endTime)
  const duration = end - start
  if (duration <= 0) return 0
  const elapsed = Math.min(Math.max(nowMin - start, 0), duration)
  return Math.round((elapsed / duration) * 100)
}

export type TimeOfDayBucket = 'morning' | 'afternoon' | 'evening'

export function getTimeOfDayBucket(startTime: string): TimeOfDayBucket {
  const minutes = toMinutes(startTime)
  if (minutes < 12 * 60) return 'morning'
  if (minutes < 17 * 60) return 'afternoon'
  return 'evening'
}

