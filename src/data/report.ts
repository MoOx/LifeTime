/**
 * Everything the Summary needs for six weeks, from whichever source applies:
 *
 *   - `demo` until calendar access is granted (spec/20-sources.md, "Demo"),
 *   - `calendar` once it is: the device's calendars, read-only,
 *   - `denied` when access was refused: no data, the Summary shows the permission card.
 *
 * Health (sleep, workouts, mindful sessions) joins the calendar once its sheet has been
 * answered, never the demo. Everything read becomes observations, and each week's are
 * resolved for overlaps (D23, `src/domain/observations.ts`) before the reports see them.
 *
 * Always up to date with no refresh action (D13): the calendar is re-read on launch, when
 * the app returns to the foreground, when the Summary regains focus, and on the event
 * store's change signal (spec/20-sources.md, "When").
 */

import { useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AppState } from 'react-native'

import { DEMO_CALENDARS, demoEvents, DEMO_RULES } from '@/domain/demo'
import { filterEvents, type EventFilter, type TimeEvent } from '@/domain/events'
import {
  fromCalendarEvent,
  fromHealthSamples,
  resolveOverlaps,
  type HealthSample,
  type Observation,
} from '@/domain/observations'
import type { RuleSet } from '@/domain/rules'
import type { CalendarRef, Settings } from '@/domain/settings'
import { lastWeeks, type Range, type WeekStartsOn } from '@/domain/week'

import {
  listCalendars,
  listEvents,
  onCalendarChange,
  refreshCalendarAccess,
  useCalendarAccess,
} from './calendar'
import {
  listHealthSamples,
  onHealthChange,
  refreshHealthAccess,
  useHealthAccess,
  type HealthAccess,
} from './health'

/** v1 showed six weeks (`Home.res`, `last5Weeks` holds six ranges). */
export const WEEKS_SHOWN = 6

export type SourceState = 'demo' | 'calendar' | 'denied'

export type Report = {
  source: SourceState
  weeks: Range[]
  /** Every event and health observation read, per week: what the empty states reason about. */
  rawByWeek: Observation[][]
  /**
   * Visible observations per week, filters applied and overlaps resolved (D23): what the chart
   * and the list show.
   */
  eventsByWeek: Observation[][]
  calendars: CalendarRef[]
  filter: EventFilter
  rules: RuleSet
  loading: boolean
  updatedAt: number
  health: {
    access: HealthAccess
    /** Health observations over the weeks shown: none reads "No data found" (spec/30-screens.md). */
    found: number
  }
}

export const rulesOf = (settings: Settings, demo: boolean): RuleSet => ({
  activities: demo ? [...settings.activities, ...DEMO_RULES.activities] : settings.activities,
  calendars: settings.calendarCategories,
})

const splitByWeek = <T extends TimeEvent>(events: T[], weeks: Range[]): T[][] =>
  weeks.map((week) => events.filter((e) => e.end > week.start && e.start <= week.end))

export const useReport = (settings: Settings, weekStartsOn: WeekStartsOn, now: number): Report => {
  const access = useCalendarAccess()
  const healthAccess = useHealthAccess()
  // `Show Demo Data` (Reset) brings the generated week back whatever the access.
  const source: SourceState = settings.showDemo
    ? 'demo'
    : access === 'granted'
      ? 'calendar'
      : access === 'denied'
        ? 'denied'
        : 'demo'

  // Access may change in Settings while the app is away: re-read it with the calendar.
  const getPermission = useCallback(() => {
    refreshCalendarAccess()
    refreshHealthAccess()
  }, [])

  const weeks = useMemo(() => lastWeeks(now, weekStartsOn, WEEKS_SHOWN), [now, weekStartsOn])

  // A revision to re-read the calendar: launch, foreground, focus.
  const [revision, setRevision] = useState(0)
  const reread = useCallback(() => setRevision((r) => r + 1), [])
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        // Access may have been granted in Settings meanwhile.
        getPermission()
        reread()
      }
    })
    return () => subscription.remove()
  }, [getPermission, reread])
  useFocusEffect(
    useCallback(() => {
      getPermission()
      reread()
    }, [getPermission, reread]),
  )
  // The event store's own change signal, for changes synced while LifeTime is in front.
  useEffect(() => (source === 'calendar' ? onCalendarChange(reread) : undefined), [source, reread])
  const readsHealth = source !== 'demo' && healthAccess === 'asked'
  useEffect(() => (readsHealth ? onHealthChange(reread) : undefined), [readsHealth, reread])

  const [read, setRead] = useState<{
    calendars: CalendarRef[]
    events: TimeEvent[]
    at: number
  } | null>(null)
  const [loading, setLoading] = useState(false)

  const [samples, setSamples] = useState<HealthSample[]>([])
  useEffect(() => {
    if (!readsHealth) {
      setSamples([])
      return
    }
    let cancelled = false
    listHealthSamples(weeks[0].start, weeks[weeks.length - 1].end)
      .then((read) => {
        if (!cancelled) setSamples(read)
      })
      .catch(() => {
        if (!cancelled) setSamples([])
      })
    return () => {
      cancelled = true
    }
  }, [readsHealth, weeks, revision])

  useEffect(() => {
    if (source !== 'calendar') return
    let cancelled = false
    setLoading(true)
    ;(async () => {
      const calendars = await listCalendars()
      const events = await listEvents(
        calendars.map((c) => c.id),
        new Date(weeks[0].start),
        new Date(weeks[weeks.length - 1].end),
      )
      if (!cancelled) setRead({ calendars, events, at: Date.now() })
    })()
      .catch(() => {
        if (!cancelled) setRead({ calendars: [], events: [], at: Date.now() })
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [source, weeks, revision])

  const healthObservations = useMemo(() => fromHealthSamples(samples), [samples])
  const rawByWeek = useMemo<Observation[][]>(() => {
    if (source === 'demo') return weeks.map((week) => demoEvents(week, now).map(fromCalendarEvent))
    const events = source === 'denied' ? [] : (read?.events ?? []).map(fromCalendarEvent)
    return splitByWeek([...events, ...healthObservations], weeks)
  }, [source, weeks, now, read, healthObservations])

  const filter = useMemo<EventFilter>(
    () => ({
      skippedCalendarIds: settings.skippedCalendars.map((c) => c.id),
      skippedActivityTitles: settings.skippedActivityTitles,
      hideSkippedActivities: settings.hideSkippedActivities,
    }),
    [settings.skippedCalendars, settings.skippedActivityTitles, settings.hideSkippedActivities],
  )
  const rules = useMemo(() => rulesOf(settings, source === 'demo'), [settings, source])
  const eventsByWeek = useMemo(
    () => rawByWeek.map((events) => resolveOverlaps(filterEvents(events, filter), rules)),
    [rawByWeek, filter, rules],
  )

  return {
    source,
    weeks,
    rawByWeek,
    eventsByWeek,
    calendars:
      source === 'calendar' ? (read?.calendars ?? []) : source === 'demo' ? DEMO_CALENDARS : [],
    filter,
    rules,
    loading,
    updatedAt: source === 'calendar' ? (read?.at ?? now) : now,
    health: { access: healthAccess, found: healthObservations.length },
  }
}
