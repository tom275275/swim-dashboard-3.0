import { describe, expect, it } from 'vitest'
import {
  addDaysToDateString,
  formatDateTab,
  formatDateTileParts,
  formatTime,
  formatUpdatedAt,
  getNextTorontoDays,
  getRemainingMinutes,
  getSessionDurationMinutes,
  getSessionProgressPercent,
  getTimeOfDayBucket,
  getTorontoClockSnapshot,
  getTorontoDateString,
  getTorontoMinutes,
  isActiveNow,
  isEndedEarlier,
  isStartingSoon,
  isUpcomingLater,
  parseTorontoClockSnapshot,
  partitionSessionsForDay,
  toMinutes,
  type TimeBoundedEvent,
} from '../time'

describe('formatTime & toMinutes', () => {
  it('formats 24-hour times into 12-hour AM/PM labels', () => {
    expect(formatTime('00:15')).toBe('12:15 AM')
    expect(formatTime('09:05')).toBe('9:05 AM')
    expect(formatTime('12:00')).toBe('12:00 PM')
    expect(formatTime('15:30')).toBe('3:30 PM')
    expect(formatTime('23:59')).toBe('11:59 PM')
  })

  it('converts HH:MM strings to minutes since midnight', () => {
    expect(toMinutes('00:00')).toBe(0)
    expect(toMinutes('10:30')).toBe(630)
    expect(toMinutes('23:59')).toBe(1439)
  })

  it('formats updated-at timestamps concisely in America/Toronto', () => {
    expect(formatUpdatedAt('2026-12-23T20:10:00Z')).toBe('Dec 23, 3:10 PM')
  })
})

describe('America/Toronto timezone date & clock helpers', () => {
  it('uses America/Toronto during EST even when UTC has rolled to the next day', () => {
    // 2026-12-24 01:30 UTC is 2026-12-23 20:30 EST in Toronto
    const lateEveningEst = new Date('2026-12-24T01:30:00Z')
    expect(getTorontoDateString(lateEveningEst)).toBe('2026-12-23')
    expect(getTorontoMinutes(lateEveningEst)).toBe(20 * 60 + 30)

    // 2026-12-24 04:59 UTC is 2026-12-23 23:59 EST in Toronto
    const justBeforeMidnightEst = new Date('2026-12-24T04:59:00Z')
    expect(getTorontoDateString(justBeforeMidnightEst)).toBe('2026-12-23')
    expect(getTorontoMinutes(justBeforeMidnightEst)).toBe(23 * 60 + 59)

    // 2026-12-24 05:00 UTC is 2026-12-24 00:00 EST in Toronto
    const midnightEst = new Date('2026-12-24T05:00:00Z')
    expect(getTorontoDateString(midnightEst)).toBe('2026-12-24')
    expect(getTorontoMinutes(midnightEst)).toBe(0)
  })

  it('uses America/Toronto during EDT (summer daylight saving time)', () => {
    // 2026-07-15 02:30 UTC is 2026-07-14 22:30 EDT in Toronto
    const lateEveningEdt = new Date('2026-07-15T02:30:00Z')
    expect(getTorontoDateString(lateEveningEdt)).toBe('2026-07-14')
    expect(getTorontoMinutes(lateEveningEdt)).toBe(22 * 60 + 30)

    // 2026-07-15 04:00 UTC is 2026-07-15 00:00 EDT in Toronto
    const midnightEdt = new Date('2026-07-15T04:00:00Z')
    expect(getTorontoDateString(midnightEdt)).toBe('2026-07-15')
    expect(getTorontoMinutes(midnightEdt)).toBe(0)
  })

  it('generates consecutive calendar days cleanly across year, leap-year, and DST boundaries', () => {
    expect(getNextTorontoDays(4, '2026-12-30')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
    ])

    // DST spring forward (2026-03-08) and fall back (2026-11-01)
    expect(getNextTorontoDays(3, '2026-03-07')).toEqual([
      '2026-03-07',
      '2026-03-08',
      '2026-03-09',
    ])
    expect(getNextTorontoDays(3, '2026-10-31')).toEqual([
      '2026-10-31',
      '2026-11-01',
      '2026-11-02',
    ])

    // Leap year
    expect(addDaysToDateString('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDaysToDateString('2028-02-28', 2)).toBe('2028-03-01')
  })

  it('formats date tabs deterministically as Today, Tomorrow, or weekday/month/day', () => {
    expect(formatDateTab('2026-12-23', '2026-12-23')).toBe('Today')
    expect(formatDateTab('2026-12-24', '2026-12-23')).toBe('Tomorrow')
    expect(formatDateTab('2026-12-25', '2026-12-23')).toMatch(/Fri.*Dec.*25/)
  })

  it('round-trips Toronto clock snapshots cleanly', () => {
    const snapshot = getTorontoClockSnapshot(new Date('2026-12-23T15:45:00Z'))
    expect(snapshot).toBe('2026-12-23|645')
    expect(parseTorontoClockSnapshot(snapshot)).toEqual({
      todayStr: '2026-12-23',
      nowMin: 645,
    })
    expect(parseTorontoClockSnapshot(null)).toBeNull()
  })
})

describe('session status predicates and partitioning', () => {
  const today = '2026-12-23'
  const nowMin = 10 * 60 + 30 // 10:30 AM

  const endedMorning: TimeBoundedEvent = { date: today, start_time: '08:00', end_time: '09:30' }
  const endedAtExactNow: TimeBoundedEvent = { date: today, start_time: '09:00', end_time: '10:30' }
  const activeNow: TimeBoundedEvent = { date: today, start_time: '10:00', end_time: '11:30' }
  const activeStartingExactNow: TimeBoundedEvent = {
    date: today,
    start_time: '10:30',
    end_time: '11:30',
  }
  const soonBoundary: TimeBoundedEvent = { date: today, start_time: '12:00', end_time: '13:00' }
  const laterJustPastSoon: TimeBoundedEvent = {
    date: today,
    start_time: '12:01',
    end_time: '13:00',
  }
  const tomorrowEvent: TimeBoundedEvent = {
    date: '2026-12-24',
    start_time: '10:00',
    end_time: '11:30',
  }

  it('evaluates isActiveNow, isStartingSoon, isEndedEarlier, and isUpcomingLater at boundaries', () => {
    expect(isEndedEarlier(endedMorning, today, nowMin)).toBe(true)
    expect(isActiveNow(endedMorning, today, nowMin)).toBe(false)

    // Session ending right at nowMin is ended, not active
    expect(isEndedEarlier(endedAtExactNow, today, nowMin)).toBe(true)
    expect(isActiveNow(endedAtExactNow, today, nowMin)).toBe(false)

    // Active sessions include start === nowMin and start < nowMin < end
    expect(isActiveNow(activeNow, today, nowMin)).toBe(true)
    expect(isActiveNow(activeStartingExactNow, today, nowMin)).toBe(true)

    // Starting soon is (nowMin, nowMin + 90]
    expect(isStartingSoon(soonBoundary, today, nowMin)).toBe(true)
    expect(isUpcomingLater(soonBoundary, today, nowMin)).toBe(false)

    // 91 minutes away is upcomingLater, not startingSoon
    expect(isStartingSoon(laterJustPastSoon, today, nowMin)).toBe(false)
    expect(isUpcomingLater(laterJustPastSoon, today, nowMin)).toBe(true)

    // Tomorrow events are never live/ended
    expect(isActiveNow(tomorrowEvent, today, nowMin)).toBe(false)
    expect(isStartingSoon(tomorrowEvent, today, nowMin)).toBe(false)
    expect(isEndedEarlier(tomorrowEvent, today, nowMin)).toBe(false)
  })

  it('partitions Today events into four mutually exclusive buckets without putting ended sessions in upcomingLater', () => {
    const events = [
      endedMorning,
      endedAtExactNow,
      activeNow,
      activeStartingExactNow,
      soonBoundary,
      laterJustPastSoon,
    ]

    const result = partitionSessionsForDay(events, (e) => e, today, today, nowMin)

    expect(result.endedEarlier).toEqual([endedMorning, endedAtExactNow])
    expect(result.activeNow).toEqual([activeNow, activeStartingExactNow])
    expect(result.startingSoon).toEqual([soonBoundary])
    expect(result.upcomingLater).toEqual([laterJustPastSoon])
  })

  it('keeps all sessions in upcomingLater for non-today dates or SSR (nowMin === null)', () => {
    const events = [endedMorning, activeNow, laterJustPastSoon]

    const nonToday = partitionSessionsForDay(events, (e) => e, '2026-12-24', today, nowMin)
    expect(nonToday.activeNow).toEqual([])
    expect(nonToday.startingSoon).toEqual([])
    expect(nonToday.endedEarlier).toEqual([])
    expect(nonToday.upcomingLater).toEqual(events)

    const ssrRender = partitionSessionsForDay(events, (e) => e, today, today, null)
    expect(ssrRender.activeNow).toEqual([])
    expect(ssrRender.startingSoon).toEqual([])
    expect(ssrRender.endedEarlier).toEqual([])
    expect(ssrRender.upcomingLater).toEqual(events)
  })
})

describe('Swiss timetable helpers', () => {
  it('formats stacked date tile parts including TODAY and first-of-month flag', () => {
    const todayTile = formatDateTileParts('2026-12-23', '2026-12-23')
    expect(todayTile).toEqual({
      topLabel: 'TODAY',
      dayNumber: '23',
      monthLabel: 'DEC',
      isFirstOfMonth: false,
      ariaLabel: 'Today',
    })

    const jan1Tile = formatDateTileParts('2027-01-01', '2026-12-23')
    expect(jan1Tile).toEqual({
      topLabel: 'FRI',
      dayNumber: '1',
      monthLabel: 'JAN',
      isFirstOfMonth: true,
      ariaLabel: 'Fri, Jan 1',
    })
  })

  it('computes duration, remaining minutes, progress percent, and time-of-day buckets', () => {
    expect(getSessionDurationMinutes('12:30', '14:00')).toBe(90)
    expect(getRemainingMinutes('14:00', 13 * 60 + 18)).toBe(42)
    expect(getRemainingMinutes('14:00', 14 * 60 + 5)).toBe(0)

    expect(getSessionProgressPercent('12:00', '14:00', 12 * 60)).toBe(0)
    expect(getSessionProgressPercent('12:00', '14:00', 13 * 60)).toBe(50)
    expect(getSessionProgressPercent('12:00', '14:00', 15 * 60)).toBe(100)

    expect(getTimeOfDayBucket('06:30')).toBe('morning')
    expect(getTimeOfDayBucket('11:59')).toBe('morning')
    expect(getTimeOfDayBucket('12:00')).toBe('afternoon')
    expect(getTimeOfDayBucket('16:59')).toBe('afternoon')
    expect(getTimeOfDayBucket('17:00')).toBe('evening')
  })
})
