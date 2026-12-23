import type { SwimEvent } from '../page'

// ── Activity classification ────────────────────────────────────────────────────
// Confirmed family/combo/leisure swim activities alongside resilient fallback
// normalization rules. Adult-restricted activities (such as "Adult Leisure Swim"
// and "Lane & Leisure Swim") are explicitly excluded from Family mode.

export const FAMILY_ACTIVITIES: ReadonlySet<string> = new Set([
  'Combo Swim',
  'Combo Swim (lap pool only)',
  'Combo Swim (slide closed)',
  'Combo Swim - Lap Pool Only',
  "Combo Swim - Women's Only",
  'Drop In Snoezelen Pool Program',
  'Family Swim',
  'Female-Only Leisure Swim',
  'Free Fun Swim: Caribbean Vibes',
  'Fun & Lane Swim For Women & Girls',
  'Fun Swim',
  'Fun Swim For Women and Girls',
  'Fun Swim For Women and Girls - Therapeutic Pool',
  'Fun Swim with Lane For Men and Boys',
  'Fun Swim with Lane For Women and Girls',
  'Lane & Fun Swim',
  'Leisure Swim',
  'Leisure Swim (leisure pool only)',
  'Leisure Swim - Leisure Pool Only',
  "Men's only Combo Swim",
  'Parent & Tot Swim',
  'Sensory Friendly Swim',
  'Sensory Swim',
])

export const SENSORY_ACTIVITIES: ReadonlySet<string> = new Set([
  'Sensory Swim',
  'Sensory Friendly Swim',
  'Drop In Snoezelen Pool Program',
])

export function normalizeActivityName(activity: string): string {
  return activity.trim().replace(/\s+/g, ' ')
}

function toLookupKey(activity: string): string {
  return normalizeActivityName(activity).toLowerCase()
}

const NORMALIZED_FAMILY_ACTIVITIES: ReadonlySet<string> = new Set(
  Array.from(FAMILY_ACTIVITIES, toLookupKey),
)

const NORMALIZED_SENSORY_ACTIVITIES: ReadonlySet<string> = new Set(
  Array.from(SENSORY_ACTIVITIES, toLookupKey),
)

// Explicit adult-only exclusions that must never match family fallback rules.
const ADULT_EXCLUSION_PATTERNS: readonly RegExp[] = [
  /\badult\b/,
  /\blane\s*(?:&|and)\s*leisure\b/,
  /\bsenior\b/,
  /\b\d+\+/,
]

// Resilient fallback patterns for future municipal naming variants.
const FAMILY_FALLBACK_PATTERNS: readonly RegExp[] = [
  /\bfun\s*(?:&\s*lane\s*)?swim\b/,
  /\bfamily\s+swim\b/,
  /\bparent\s*(?:&|and)\s*tot\b/,
  /\bsensory\b/,
  /\bsnoezelen\b/,
  /\bcombo\s+swim\b/,
  /\bleisure\s+swim\b/,
]

export function isFamilyActivity(activity: string): boolean {
  const key = toLookupKey(activity)
  if (!key) return false

  if (ADULT_EXCLUSION_PATTERNS.some((pattern) => pattern.test(key))) {
    return false
  }

  if (NORMALIZED_FAMILY_ACTIVITIES.has(key)) {
    return true
  }

  return FAMILY_FALLBACK_PATTERNS.some((pattern) => pattern.test(key))
}

export function isSensoryActivity(activity: string): boolean {
  const key = toLookupKey(activity)
  if (!key) return false

  if (NORMALIZED_SENSORY_ACTIVITIES.has(key)) {
    return true
  }

  return /\bsensory\b/.test(key) || /\bsnoezelen\b/.test(key)
}

export function classifySwimMode(activity: string): 'family' | 'adult' {
  return isFamilyActivity(activity) ? 'family' : 'adult'
}

// ── Composite React keys for concurrent sessions ──────────────────────────────

export type EventKeyFields = Pick<
  SwimEvent,
  'date' | 'city' | 'center' | 'facility' | 'activity' | 'start_time' | 'end_time'
>

export interface KeyedSwimEvent<T extends EventKeyFields = SwimEvent> {
  key: string
  event: T
}

export function getEventBaseKey(event: EventKeyFields): string {
  return [
    event.date,
    event.city,
    event.center,
    event.facility,
    normalizeActivityName(event.activity),
    event.start_time,
    event.end_time,
  ].join('|')
}

export function withUniqueEventKeys<T extends EventKeyFields>(
  events: readonly T[],
): KeyedSwimEvent<T>[] {
  const seenCounts = new Map<string, number>()

  return events.map((event) => {
    const baseKey = getEventBaseKey(event)
    const count = seenCounts.get(baseKey) ?? 0
    seenCounts.set(baseKey, count + 1)

    return {
      key: count === 0 ? baseKey : `${baseKey}#${count}`,
      event,
    }
  })
}
