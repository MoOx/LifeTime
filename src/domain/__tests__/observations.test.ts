import { Activity } from '../activities'
import { minutesByCategory, minutesByTitle } from '../aggregate'
import { TimeEvent } from '../events'
import { MEASURED_CALENDAR, workoutName } from '../measured'
import {
  HealthSample,
  Observation,
  RANK,
  SLEEP_VALUE,
  fromCalendarEvent,
  fromHealthSamples,
  resolveOverlaps,
  sleepObservations,
} from '../observations'
import { RuleSet, resolve } from '../rules'

const MIN = 60_000
const H = 60 * MIN
const at = (hours: number) => Date.UTC(2026, 10, 9) + hours * H
const RANGE = { start: at(-24), end: at(48) }

const calendar = (
  title: string,
  start: number,
  end: number,
  calendarId = 'personal',
): Observation =>
  fromCalendarEvent({
    id: `${title}@${start}`,
    calendarId,
    title,
    start,
    end,
    allDay: false,
  } as TimeEvent)

const health = (
  sample: Partial<HealthSample> & Pick<HealthSample, 'kind' | 'start' | 'end'>,
): HealthSample => ({
  id: `${sample.kind}-${sample.start}-${sample.source ?? 'com.apple.health'}-${sample.sleepValue ?? ''}`,
  source: 'com.apple.health',
  sourceName: 'Apple Watch',
  ...sample,
})

const activity = (title: string, categoryId: string): Activity => ({
  id: title,
  title,
  match: 'exact',
  categoryId,
  createdAt: 0,
})

const RULES: RuleSet = {
  activities: [
    activity('Gym', 'exercise'),
    activity('Standup', 'work'),
    activity('Planning', 'work'),
  ],
  calendars: { reading: 'fun' },
}

const minutes = (observations: Observation[]) =>
  Object.fromEntries(minutesByCategory(observations, RULES, RANGE).map((b) => [b.key, b.minutes]))

describe('known kinds', () => {
  it('files sleep under Rest, a workout under Exercise, a mindful session under Self-care', () => {
    expect(resolve({ title: 'Sleep', calendarId: MEASURED_CALENDAR.sleep }, RULES)).toEqual({
      categoryId: 'rest',
      source: 'measured',
    })
    expect(
      resolve({ title: 'Running', calendarId: MEASURED_CALENDAR.workout }, RULES).categoryId,
    ).toBe('exercise')
    expect(
      resolve({ title: 'Mindfulness', calendarId: MEASURED_CALENDAR.mindful }, RULES).categoryId,
    ).toBe('self')
  })

  it("lets a user rule win over a kind's meaning", () => {
    const rules = { ...RULES, activities: [activity('Yoga', 'self')] }
    expect(resolve({ title: 'Yoga', calendarId: MEASURED_CALENDAR.workout }, rules)).toMatchObject({
      categoryId: 'self',
      source: 'activity',
    })
  })

  it('names workouts as the Health app does, and anything unlisted "Workout"', () => {
    expect(workoutName(37)).toBe('Running')
    expect(workoutName(50)).toBe('Traditional Strength Training')
    expect(workoutName(3000)).toBe('Workout')
    expect(workoutName(undefined)).toBe('Workout')
  })
})

describe('sleep', () => {
  // The spike's night (docs/spikes/05-healthkit.md): 8 hours in bed, 30 minutes awake.
  const night = (source: string, start = at(23)): HealthSample[] => {
    const stages: [number, number][] = [
      [SLEEP_VALUE.awake, 15],
      [SLEEP_VALUE.core, 90],
      [SLEEP_VALUE.deep, 60],
      [SLEEP_VALUE.core, 90],
      [SLEEP_VALUE.rem, 45],
      [SLEEP_VALUE.core, 120],
      [SLEEP_VALUE.rem, 45],
      [SLEEP_VALUE.awake, 15],
    ]
    let t = start
    const samples = [
      health({ kind: 'sleep', source, start, end: start + 8 * H, sleepValue: SLEEP_VALUE.inBed }),
    ]
    for (const [sleepValue, length] of stages) {
      samples.push(health({ kind: 'sleep', source, start: t, end: t + length * MIN, sleepValue }))
      t += length * MIN
    }
    return samples
  }

  it('counts time asleep by stage, awake excluded, as one block', () => {
    const sleep = sleepObservations(night('watch'))
    expect(sleep).toHaveLength(1)
    expect(sleep[0]).toMatchObject({ title: 'Sleep', rank: RANK.measured, writer: 'watch' })
    expect((sleep[0].end - sleep[0].start) / MIN).toBe(450)
  })

  it('falls back to time in bed when a writer has no stage', () => {
    const phone = [
      health({
        kind: 'sleep',
        source: 'phone',
        start: at(22.5),
        end: at(31),
        sleepValue: SLEEP_VALUE.inBed,
      }),
    ]
    const sleep = sleepObservations(phone)
    expect(sleep).toMatchObject([{ rank: RANK.inBed, start: at(22.5), end: at(31) }])
  })

  it('keeps one writer per night, the one with the most stage detail, not the most time', () => {
    // An app without stages records more time (in bed, then asleep) than the watch.
    const app = [
      health({
        kind: 'sleep',
        source: 'app',
        start: at(22),
        end: at(32),
        sleepValue: SLEEP_VALUE.inBed,
      }),
      health({
        kind: 'sleep',
        source: 'app',
        start: at(22.5),
        end: at(31.5),
        sleepValue: SLEEP_VALUE.asleep,
      }),
    ]
    const sleep = sleepObservations([...app, ...night('watch')])
    expect(sleep.map((o) => o.writer)).toEqual(['watch'])
  })

  it('treats separate nights separately', () => {
    const sleep = sleepObservations([...night('watch', at(-1)), ...night('watch', at(23))])
    expect(sleep).toHaveLength(2)
  })
})

describe('the same thing seen twice counts once (D23)', () => {
  it('merges a gym event and the workout the watch recorded, under the workout', () => {
    const gym = calendar('Gym', at(18), at(19.25))
    const [workout] = fromHealthSamples([
      health({ kind: 'workout', start: at(18.1), end: at(19), activityType: 50 }),
    ])
    const resolved = resolveOverlaps([gym, workout], RULES)
    expect(resolved).toHaveLength(1)
    expect(resolved[0]).toMatchObject({
      title: 'Traditional Strength Training',
      start: at(18),
      end: at(19.25),
      alsoSeenBy: ['personal'],
    })
    expect(minutes(resolved)).toEqual({ exercise: 75 })
  })

  it('counts one workout written by two apps once', () => {
    const [watch, strava] = fromHealthSamples([
      health({
        kind: 'workout',
        source: 'com.apple.health',
        start: at(7),
        end: at(8),
        activityType: 37,
      }),
      health({
        kind: 'workout',
        source: 'com.strava',
        start: at(7.02),
        end: at(8.02),
        activityType: 37,
      }),
    ])
    const resolved = resolveOverlaps([watch, strava], RULES)
    expect(resolved).toHaveLength(1)
    expect(minutes(resolved)).toEqual({ exercise: 61.2 })
  })

  it('keeps a planned session with no matching workout', () => {
    const resolved = resolveOverlaps([calendar('Gym', at(18), at(19))], RULES)
    expect(minutes(resolved)).toEqual({ exercise: 60 })
  })
})

describe('different things at the same time count in both (D23)', () => {
  it('counts reading on the train in Entertainment and in its own category', () => {
    const train = calendar('Train', at(8), at(9))
    const reading = calendar('Book', at(8), at(9), 'reading')
    const resolved = resolveOverlaps([train, reading], RULES)
    expect(minutes(resolved)).toEqual({ fun: 60, unknown: 60 })
  })

  it('counts a mindful session during a meeting in both', () => {
    const [mindful] = fromHealthSamples([
      health({ kind: 'mindful', start: at(10), end: at(10.25) }),
    ])
    const resolved = resolveOverlaps([calendar('Planning', at(10), at(11)), mindful], RULES)
    expect(minutes(resolved)).toEqual({ work: 60, self: 15 })
  })
})

describe('within one category, time is counted once', () => {
  it('gives overlapping minutes to one of two meetings, and keeps the rest of the other', () => {
    const standup = calendar('Standup', at(9), at(10))
    const planning = calendar('Planning', at(9.75), at(11))
    const resolved = resolveOverlaps([standup, planning], RULES)
    expect(minutes(resolved)).toEqual({ work: 120 })
    const byTitle = Object.fromEntries(
      minutesByTitle(resolved, RANGE).map((b) => [b.key, b.minutes]),
    )
    expect(byTitle).toEqual({ Planning: 75, Standup: 45 })
  })

  it('never merges uncategorised events: nothing says they are the same thing', () => {
    const resolved = resolveOverlaps(
      [calendar('Call A', at(14), at(15)), calendar('Call B', at(14), at(15))],
      RULES,
    )
    expect(resolved).toHaveLength(2)
    expect(minutes(resolved)).toEqual({ unknown: 120 })
  })

  it('counts a calendar "Sleep" once with the watch night, which it extends', () => {
    const rules = { ...RULES, activities: [...RULES.activities, activity('Sleep', 'rest')] }
    const planned = calendar('Sleep', at(23), at(31))
    const [night] = sleepObservations([
      health({ kind: 'sleep', start: at(23.25), end: at(30.75), sleepValue: SLEEP_VALUE.core }),
    ])
    const resolved = resolveOverlaps([planned, night], rules)
    expect(resolved).toHaveLength(1)
    expect(resolved[0]).toMatchObject({
      calendarId: MEASURED_CALENDAR.sleep,
      start: at(23),
      end: at(31),
    })
  })
})

describe('a week from the spike', () => {
  it('reads as Health showed it, with the gym sessions counted once', () => {
    const samples: HealthSample[] = [
      health({ kind: 'workout', start: at(18), end: at(19), activityType: 50 }),
      health({ kind: 'mindful', start: at(7.25), end: at(7.25 + 10 / 60) }),
    ]
    const resolved = resolveOverlaps(
      [
        ...fromHealthSamples(samples),
        calendar('Gym', at(17.95), at(19)),
        calendar('Standup', at(9), at(9.25)),
      ],
      RULES,
    )
    expect(minutes(resolved)).toEqual({ exercise: 63, self: 10, work: 15 })
  })
})
