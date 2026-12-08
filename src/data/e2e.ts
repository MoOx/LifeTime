/**
 * Calendar seeding for Maestro, in E2E builds only (`EXPO_PUBLIC_E2E=1` when the app is
 * built and `pod install` runs).
 *
 * The app never writes to a calendar (spec/20-sources.md). The empty states and the
 * "always up to date" check need known calendar contents on the simulator, as v1's Detox
 * flow had with its demo calendar (spec/20-sources.md, "Fake it"), so the `/e2e` route
 * seeds one dedicated calendar through write functions that the native module only
 * compiles into E2E builds (`modules/lifetime-calendar/ios/LifeTimeCalendar.podspec`). In
 * any other build they do not exist and `E2E_ENABLED` is false.
 */

import LifeTimeCalendar from '../../modules/lifetime-calendar'
import LifeTimeHealth from '../../modules/lifetime-health'

import type { Activity } from '@/domain/activities'
import { SLEEP_VALUE } from '@/domain/observations'
import { addDays, startOfDay } from '@/domain/time'

export const E2E_ENABLED = process.env.EXPO_PUBLIC_E2E === '1'

export const E2E_CALENDAR = 'LifeTime E2E'

export type Scenario = 'empty' | 'week' | 'all-day' | 'late-event'

let isolated = false

/**
 * Once a flow has seeded, the app reads the E2E calendar alone. The simulator's own calendars
 * come and go: on 2026-11-13 iOS added "US Holidays", 122 all-day events, and the flow's "no
 * events" became "only all-day events" (docs/slices/4b/README.md). Never true outside E2E
 * builds.
 */
export const e2eIsolated = () => isolated

const minuteMs = 60_000
const at = (day: number, hour: number, minute = 0) => day + (hour * 60 + minute) * minuteMs

const writes = () => {
  const { e2eResetCalendar, e2eCreateCalendar, e2eCreateEvent } = LifeTimeCalendar
  if (!e2eResetCalendar || !e2eCreateCalendar || !e2eCreateEvent) {
    throw new Error('Not an E2E build: the calendar write functions are not compiled in')
  }
  return { reset: e2eResetCalendar, create: e2eCreateCalendar, event: e2eCreateEvent }
}

/** The week's routine: title, start and end (hour, minute). */
const SLOTS: [string, number, number, number, number][] = [
  ['Sleep', 0, 0, 7, 0],
  ['Deep work', 9, 0, 12, 0],
  ['Lunch', 12, 30, 13, 15],
  ['CrossFit', 18, 0, 19, 0],
  // Two titles sharing a start, for the Match row's blast radius (slice 5).
  ['Gym', 7, 15, 8, 0],
  ['Gym legs', 19, 30, 20, 15],
]

/** Every title `week` writes, for the flow that hides them all (`skip=activities`). */
export const WEEK_TITLES = SLOTS.map(([title]) => title)

/** Two weeks of a plausible routine, ending now. */
const seedWeek = async (calendarId: string, now: number) => {
  const { event } = writes()
  for (let back = 13; back >= 0; back--) {
    const day = startOfDay(addDays(now, -back))
    for (const [title, h1, m1, h2, m2] of SLOTS) {
      const end = at(day, h2, m2)
      if (end > now) continue
      await event(calendarId, title, at(day, h1, m1), end, false)
    }
  }
}

const seedAllDay = async (calendarId: string, now: number) => {
  const { event } = writes()
  for (let back = 13; back >= 0; back -= 3) {
    const day = startOfDay(addDays(now, -back))
    await event(calendarId, 'Holiday', day, addDays(day, 1) - 1, true)
  }
}

/** Seeds the scenario and returns the E2E calendar's id, if one remains. */
export const seed = async (
  scenario: Scenario,
  now = Date.now(),
  title = 'Late addition',
): Promise<string | undefined> => {
  if (!E2E_ENABLED) return undefined
  const { reset, create, event } = writes()
  isolated = true
  if (scenario === 'late-event') {
    // One more event, ending five minutes ago, in the existing calendar.
    const calendar = (await LifeTimeCalendar.listCalendars()).find((c) => c.title === E2E_CALENDAR)
    if (calendar === undefined) return undefined
    await event(calendar.id, title, now - 60 * minuteMs, now - 5 * minuteMs, false)
    return calendar.id
  }
  await reset(E2E_CALENDAR)
  if (scenario === 'empty') return undefined
  const calendarId = await create(E2E_CALENDAR)
  if (scenario === 'week') await seedWeek(calendarId, now)
  if (scenario === 'all-day') await seedAllDay(calendarId, now)
  return calendarId
}

// ---------------------------------------------------------------------------
// Health (slice 12), from spike 5's week (docs/spikes/05-healthkit.md)
// ---------------------------------------------------------------------------

/**
 * Removes every sample an E2E run wrote to Health. Uninstalling the app leaves them in Health,
 * so a flow that needs an empty Health clears it once access is granted (deleting needs it).
 */
export const clearHealth = async () => {
  const { e2eDeleteSeeded } = LifeTimeHealth
  if (!e2eDeleteSeeded) {
    throw new Error('Not an E2E build: the Health write functions are not compiled in')
  }
  await e2eDeleteSeeded()
}

/**
 * A fortnight in Health as an Apple Watch records it, laid over the `week` calendar: each
 * night 23:00 to 07:00 in bed, with stages (30 minutes awake); a strength workout at 18:00,
 * when the calendar has `CrossFit`, so the same session is seen twice; ten minutes of
 * mindfulness at 07:00. Samples ending after `now` are left out, as Health would not have
 * them. Writes through the module's E2E-only functions; the flow answers Health's sheet first.
 */
export const seedHealth = async (now = Date.now()) => {
  const { e2eSaveSleep, e2eSaveWorkout, e2eSaveMindful } = LifeTimeHealth
  if (!e2eSaveSleep || !e2eSaveWorkout || !e2eSaveMindful) {
    throw new Error('Not an E2E build: the Health write functions are not compiled in')
  }
  await clearHealth()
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
  for (let back = 13; back >= 0; back--) {
    const day = startOfDay(addDays(now, -back))
    const night = at(day, 23) - 24 * 60 * minuteMs
    if (night + 8 * 60 * minuteMs <= now) {
      await e2eSaveSleep(night, night + 8 * 60 * minuteMs, SLEEP_VALUE.inBed)
      let t = night
      for (const [value, minutes] of stages) {
        await e2eSaveSleep(t, t + minutes * minuteMs, value)
        t += minutes * minuteMs
      }
    }
    if (at(day, 7, 10) <= now) await e2eSaveMindful(at(day, 7), at(day, 7, 10))
    // 50: traditional strength training (HKWorkoutActivityType).
    if (at(day, 19) <= now) await e2eSaveWorkout(50, at(day, 18), at(day, 19))
  }
}

/**
 * The rules someone would have made for the `week` titles, so that the calendar's `Sleep`
 * and `CrossFit` meet Health's sleep and workouts in the same categories.
 */
export const WEEK_RULES: Activity[] = [
  { id: 'e2e-sleep', title: 'Sleep', match: 'exact', categoryId: 'rest', createdAt: 0 },
  { id: 'e2e-crossfit', title: 'CrossFit', match: 'exact', categoryId: 'exercise', createdAt: 0 },
]
