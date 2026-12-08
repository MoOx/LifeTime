/**
 * Observations, and the two kinds of overlap (INTENT.md D23, spec/10-model.md "v2-alpha2").
 *
 * Every source becomes `Observation`s: a `TimeEvent` (so the whole aggregation layer reads
 * them unchanged) plus where it came from and how much it is trusted. `resolveOverlaps`
 * then turns what several sources saw into what happened:
 *
 * - **The same thing seen twice counts once.** Same category, heavily overlapping (a gym
 *   event in the calendar and the strength workout the watch recorded): one observation,
 *   over the union of both, under the label of the one ranked higher (measured sessions
 *   before calendar events).
 * - **Different things at the same time count in both.** Different categories never touch
 *   each other: reading on the train is Entertainment and Transport, in full.
 * - **Within one category, time is counted once** even when the overlap is light (two
 *   meetings overlapping by a quarter of an hour): the overlapping minutes go to the
 *   observation ranked higher, the other keeps the rest. v1 counted them twice
 *   (spec/QUESTIONS.md: "Double counting ends").
 * - **Uncategorized never merges**: nothing says two unknown events are the same thing.
 *
 * Pure: the caller filters first (skipped calendars, hidden activities), then resolves.
 */

import { CategoryId, UNKNOWN_CATEGORY_ID } from './categories'
import { TimeEvent } from './events'
import {
  MEASURED_CALENDAR,
  MINDFUL_TITLE,
  SLEEP_TITLE,
  MeasuredKind,
  workoutName,
} from './measured'
import { RuleSet, categoryOf } from './rules'

export type Observation = TimeEvent & {
  /** The calendar, or the app that wrote a health sample (a bundle identifier). */
  writer: string
  /**
   * Trust when the same thing is seen twice: 2 for a measured session (a workout, sleep by
   * stage, a mindful session), 1 for time in bed alone, 0 for a calendar event. A user
   * correction is a rule, so it changes the category, not the rank.
   */
  rank: number
  /** Writers of the other observations merged into this one, when it was seen twice. */
  alsoSeenBy?: readonly string[]
}

/** As `modules/lifetime-health` returns them; redeclared so the domain imports no native code. */
export type HealthSample = {
  id: string
  kind: MeasuredKind
  start: number
  end: number
  source: string
  sourceName: string
  sleepValue?: number
  activityType?: number
}

/** HKCategoryValueSleepAnalysis raw values (Apple: HKCategoryValueSleepAnalysis). */
export const SLEEP_VALUE = { inBed: 0, asleep: 1, awake: 2, core: 3, deep: 4, rem: 5 } as const
const ASLEEP: readonly number[] = [
  SLEEP_VALUE.asleep,
  SLEEP_VALUE.core,
  SLEEP_VALUE.deep,
  SLEEP_VALUE.rem,
]
const STAGED: readonly number[] = [SLEEP_VALUE.core, SLEEP_VALUE.deep, SLEEP_VALUE.rem]

const HOUR = 3_600_000

export const RANK = { calendar: 0, inBed: 1, measured: 2 } as const

export const fromCalendarEvent = (event: TimeEvent): Observation => ({
  ...event,
  writer: event.calendarId,
  rank: RANK.calendar,
})

const observation = (
  kind: MeasuredKind,
  sample: Pick<HealthSample, 'id' | 'start' | 'end' | 'source'>,
  title: string,
  rank: number,
): Observation => ({
  id: sample.id,
  calendarId: MEASURED_CALENDAR[kind],
  title,
  start: sample.start,
  end: sample.end,
  allDay: false,
  writer: sample.source,
  rank,
})

/** Contiguous or overlapping intervals joined, the first sample's id kept. */
const joinTouching = <T extends { id: string; start: number; end: number }>(
  intervals: readonly T[],
): { id: string; start: number; end: number }[] => {
  const sorted = [...intervals].sort((a, b) => a.start - b.start)
  const joined: { id: string; start: number; end: number }[] = []
  for (const interval of sorted) {
    const last = joined[joined.length - 1]
    if (last !== undefined && interval.start <= last.end) {
      last.end = Math.max(last.end, interval.end)
    } else {
      joined.push({ id: interval.id, start: interval.start, end: interval.end })
    }
  }
  return joined
}

/**
 * Sleep as Rest, one writer per night (spec/10-model.md: "One sleep source per night, the
 * one with the most stage detail").
 *
 * A night is a run of sleep samples, from any writer, with less than three hours between
 * them. Its writer is the one with the most stage samples (core, deep, REM), then the most
 * time recorded. That writer's time asleep counts, its stages joined into blocks; awake
 * stages are not Rest. A writer with no stage at all (an iPhone alone records only time in
 * bed, DATA-SOURCES.md) counts its time in bed, ranked below a measured sleep.
 */
export const sleepObservations = (samples: readonly HealthSample[]): Observation[] => {
  const sleep = samples.filter((s) => s.kind === 'sleep').sort((a, b) => a.start - b.start)
  const nights: HealthSample[][] = []
  let nightEnd = -Infinity
  for (const sample of sleep) {
    if (sample.start - nightEnd < 3 * HOUR && nights.length > 0) {
      nights[nights.length - 1].push(sample)
    } else {
      nights.push([sample])
    }
    nightEnd = Math.max(nightEnd, sample.end)
  }

  return nights.flatMap((night) => {
    const byWriter = new Map<string, HealthSample[]>()
    for (const sample of night) {
      byWriter.set(sample.source, [...(byWriter.get(sample.source) ?? []), sample])
    }
    const score = (own: HealthSample[]) => ({
      staged: own.filter((s) => STAGED.includes(s.sleepValue ?? -1)).length,
      recorded: own.reduce((sum, s) => sum + (s.end - s.start), 0),
    })
    const [writer, own] = [...byWriter].sort(([wa, a], [wb, b]) => {
      const [sa, sb] = [score(a), score(b)]
      return sb.staged - sa.staged || sb.recorded - sa.recorded || wa.localeCompare(wb)
    })[0]

    const asleep = own.filter((s) => ASLEEP.includes(s.sleepValue ?? -1))
    const counted =
      asleep.length > 0 ? asleep : own.filter((s) => s.sleepValue === SLEEP_VALUE.inBed)
    const rank = asleep.length > 0 ? RANK.measured : RANK.inBed
    return joinTouching(counted).map((block) =>
      observation('sleep', { ...block, source: writer }, SLEEP_TITLE, rank),
    )
  })
}

/** Every health sample LifeTime reads, as observations. */
export const fromHealthSamples = (samples: readonly HealthSample[]): Observation[] => [
  ...sleepObservations(samples),
  ...samples
    .filter((s) => s.kind === 'workout')
    .map((s) => observation('workout', s, workoutName(s.activityType), RANK.measured)),
  ...samples
    .filter((s) => s.kind === 'mindful')
    .map((s) => observation('mindful', s, MINDFUL_TITLE, RANK.measured)),
]

// ---------------------------------------------------------------------------
// Overlaps
// ---------------------------------------------------------------------------

/** Two observations are the same thing seen twice when they share at least this much of the shorter. */
export const SAME_THING_OVERLAP = 0.5

const duration = (o: Observation) => o.end - o.start

/** Higher first: rank, then the longer, then the earlier, then the id, so the result is stable. */
const precedes = (a: Observation, b: Observation): number =>
  b.rank - a.rank || duration(b) - duration(a) || a.start - b.start || a.id.localeCompare(b.id)

const heavilyOverlap = (a: Observation, b: Observation): boolean => {
  const shared = Math.min(a.end, b.end) - Math.max(a.start, b.start)
  const shorter = Math.min(duration(a), duration(b))
  return shorter > 0 && shared >= SAME_THING_OVERLAP * shorter
}

/** Same thing seen twice: groups of heavily overlapping observations, each becoming one. */
const mergeSameThing = (observations: readonly Observation[]): Observation[] => {
  const sorted = [...observations].sort((a, b) => a.start - b.start)
  const parent = sorted.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])))
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length && sorted[j].start < sorted[i].end; j++) {
      if (heavilyOverlap(sorted[i], sorted[j])) parent[find(j)] = find(i)
    }
  }
  const groups = new Map<number, Observation[]>()
  sorted.forEach((o, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), o]))

  return [...groups.values()].map((group) => {
    if (group.length === 1) return group[0]
    const [winner, ...others] = [...group].sort(precedes)
    return {
      ...winner,
      start: Math.min(...group.map((o) => o.start)),
      end: Math.max(...group.map((o) => o.end)),
      alsoSeenBy: [...new Set(others.map((o) => o.writer))],
    }
  })
}

/**
 * What is left of one category's observations once each minute is counted once: the
 * overlapping minutes go to the observation ranked higher. A partly covered observation
 * keeps its id and title over the pieces that remain.
 */
const countOnce = (observations: readonly Observation[]): Observation[] => {
  const ranked = [...observations].sort(precedes)
  const claimed: { start: number; end: number }[] = []
  const pieces: Observation[] = []
  for (const o of ranked) {
    let free = [{ start: o.start, end: o.end }]
    for (const taken of claimed) {
      free = free.flatMap((f) =>
        taken.end <= f.start || taken.start >= f.end
          ? [f]
          : [
              { start: f.start, end: taken.start },
              { start: taken.end, end: f.end },
            ].filter((p) => p.end > p.start),
      )
    }
    for (const f of free) pieces.push({ ...o, start: f.start, end: f.end })
    claimed.push({ start: o.start, end: o.end })
  }
  return pieces.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id))
}

/**
 * D23 over a set of observations, or plain events taken as calendar observations. The result
 * reads like the input (ordered by start) and feeds `aggregate.ts` and `goals.ts` as events.
 */
export const resolveOverlaps = (
  observations: readonly (Observation | TimeEvent)[],
  rules: RuleSet,
): Observation[] => {
  const byCategory = new Map<CategoryId, Observation[]>()
  for (const item of observations) {
    // A plain event (the demo, the calendar) is a calendar observation.
    const o = 'rank' in item ? item : fromCalendarEvent(item)
    if (o.end <= o.start) continue
    const category = categoryOf(o, rules)
    byCategory.set(category, [...(byCategory.get(category) ?? []), o])
  }
  const resolved: Observation[] = []
  for (const [category, own] of byCategory) {
    if (category === UNKNOWN_CATEGORY_ID) resolved.push(...own)
    else resolved.push(...countOnce(mergeSameThing(own)))
  }
  return resolved.sort((a, b) => a.start - b.start || a.id.localeCompare(b.id))
}
