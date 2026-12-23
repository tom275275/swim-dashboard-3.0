import { readFileSync } from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import type { Schedule, SwimEvent } from '../../page'
import {
  FAMILY_ACTIVITIES,
  classifySwimMode,
  getEventBaseKey,
  isFamilyActivity,
  isSensoryActivity,
  normalizeActivityName,
  withUniqueEventKeys,
} from '../activities'

describe('normalizeActivityName', () => {
  it('trims leading/trailing whitespace and collapses internal spaces', () => {
    expect(normalizeActivityName('Combo Swim ')).toBe('Combo Swim')
    expect(normalizeActivityName('  Leisure   Swim\t ')).toBe('Leisure Swim')
    expect(normalizeActivityName('Fun Swim')).toBe('Fun Swim')
  })
})

describe('isFamilyActivity & classifySwimMode', () => {
  it('classifies every confirmed FAMILY_ACTIVITIES entry as family', () => {
    for (const activity of FAMILY_ACTIVITIES) {
      expect(isFamilyActivity(activity)).toBe(true)
      expect(classifySwimMode(activity)).toBe('family')
    }
  })

  it('normalizes trailing spaces, internal whitespace, and case', () => {
    expect(isFamilyActivity('Combo Swim ')).toBe(true)
    expect(isFamilyActivity('  combo   swim  ')).toBe(true)
    expect(isFamilyActivity('FUN SWIM')).toBe(true)
    expect(isFamilyActivity('leisure swim (leisure pool only)')).toBe(true)
  })

  it('classifies previously misclassified family/combo/leisure variants as family', () => {
    const confirmedFamilyVariants = [
      'Combo Swim ',
      'Combo Swim (lap pool only)',
      'Combo Swim - Lap Pool Only',
      'Female-Only Leisure Swim',
      "Combo Swim - Women's Only",
      "Men's only Combo Swim",
    ]

    for (const activity of confirmedFamilyVariants) {
      expect(isFamilyActivity(activity), `Expected "${activity}" to be family`).toBe(true)
    }
  })

  it('keeps Adult Leisure Swim, Lane & Leisure Swim, and other adult activities in Adult mode', () => {
    const adultActivities = [
      'Adult Leisure Swim',
      '  Adult   Leisure Swim ',
      'adult leisure swim',
      'Lane & Leisure Swim',
      'Lane and Leisure Swim',
      '55+ Leisure Swim',
      'Adult Combo Swim',
      'Senior Leisure Swim',
      'Length Swim',
      'Length Swim (18+)',
      'Lap Swim',
      'Lap Swim 55+',
      'Youth Length Swim',
      'Female-Only Length Swim (1-Lane Only)',
      'Deep Aquafit 19+',
      'Waterfit',
      'Drop In Aquafitness',
      '',
      '   ',
    ]

    for (const activity of adultActivities) {
      expect(isFamilyActivity(activity), `Expected "${activity}" to be adult`).toBe(false)
      expect(classifySwimMode(activity)).toBe('adult')
    }
  })

  it('supports resilient fallback matching for future family variants', () => {
    const futureFamilyVariants = [
      'Weekend Fun Swim',
      'Holiday Family Swim',
      'Parent and Tot Drop-In',
      'Sensory Quiet Swim',
      'Drop In Snoezelen Evening',
      'Evening Combo Swim (Warm Pool)',
      'Warm Pool Leisure Swim',
    ]

    for (const activity of futureFamilyVariants) {
      expect(isFamilyActivity(activity), `Expected "${activity}" to match family fallback`).toBe(
        true,
      )
    }
  })
})

describe('isSensoryActivity', () => {
  it('matches sensory and snoezelen swims case- and whitespace-insensitively', () => {
    expect(isSensoryActivity('Sensory Swim')).toBe(true)
    expect(isSensoryActivity('Sensory Friendly Swim')).toBe(true)
    expect(isSensoryActivity('Drop In Snoezelen Pool Program')).toBe(true)
    expect(isSensoryActivity('  sensory   swim ')).toBe(true)
    expect(isSensoryActivity('Sensory Quiet Time')).toBe(true)
    expect(isSensoryActivity('Fun Swim')).toBe(false)
    expect(isSensoryActivity('Length Swim')).toBe(false)
  })
})

describe('event composite keys', () => {
  const baseEvent: SwimEvent = {
    city: 'Burlington',
    center: 'Angela Coughlan Pool',
    facility: 'Main Pool',
    activity: 'Combo Swim',
    date: '2026-12-23',
    start_time: '09:00',
    end_time: '10:30',
    source: 'perfectmind',
  }

  it('produces unique keys for concurrent sessions at the same centre and start time', () => {
    const concurrentEvents: SwimEvent[] = [
      baseEvent,
      { ...baseEvent, activity: 'Leisure Swim', facility: 'Warm Pool' },
      { ...baseEvent, facility: 'Lap Pool', end_time: '10:00' },
    ]

    const keyed = withUniqueEventKeys(concurrentEvents)
    const keys = keyed.map((k) => k.key)
    expect(new Set(keys).size).toBe(concurrentEvents.length)
  })

  it('disambiguates completely identical duplicate rows safely', () => {
    const duplicatedEvents: SwimEvent[] = [baseEvent, { ...baseEvent }, { ...baseEvent }]

    const keyed = withUniqueEventKeys(duplicatedEvents)
    const keys = keyed.map((k) => k.key)

    expect(new Set(keys).size).toBe(3)
    expect(keys[0]).toBe(getEventBaseKey(baseEvent))
    expect(keys[1]).toBe(`${getEventBaseKey(baseEvent)}#1`)
    expect(keys[2]).toBe(`${getEventBaseKey(baseEvent)}#2`)
  })

  it('has zero key collisions across all events in public/schedule.json', () => {
    const schedulePath = path.resolve(import.meta.dirname, '../../../public/schedule.json')
    const schedule = JSON.parse(readFileSync(schedulePath, 'utf-8')) as Schedule

    expect(schedule.events.length).toBeGreaterThan(0)

    const baseKeys = schedule.events.map((e) => getEventBaseKey(e))
    expect(new Set(baseKeys).size).toBe(schedule.events.length)

    const uniqueKeys = withUniqueEventKeys(schedule.events).map((item) => item.key)
    expect(new Set(uniqueKeys).size).toBe(schedule.events.length)
  })
})
