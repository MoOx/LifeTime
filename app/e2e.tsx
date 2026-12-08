import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'

import {
  clearHealth,
  E2E_CALENDAR,
  E2E_ENABLED,
  seed,
  seedHealth,
  WEEK_RULES,
  WEEK_TITLES,
  type Scenario,
} from '@/data/e2e'
import { refreshNotificationAccess, scheduleE2EReminder } from '@/data/notifications'
import { useSettings } from '@/data/settings'

/**
 * `lifetime://e2e?scenario=...&skip=calendar|activities&health=week`: seeds the simulator's calendar
 * (and, with `health=week`, its Health)
 * (or, with `notify=soon`, schedules one reminder a minute ahead; with `health=none`, empties
 * Health of what earlier runs wrote, and seeds nothing)
 * for a Maestro flow, then shows the Summary. Does nothing outside E2E builds
 * (`src/data/e2e.ts`).
 */
export default function E2E() {
  const { scenario, skip, notify, title, health } = useLocalSearchParams<{
    scenario?: Scenario
    skip?: string
    notify?: string
    /** The late event's title (slice 8: a new "Gym arms" a rule should claim). */
    title?: string
    /**
     * `week`: also a fortnight in Health, and the rules that file `Sleep` and `CrossFit`;
     * `none`: only empties Health of earlier runs' samples (slice 12).
     */
    health?: string
  }>()
  const { update } = useSettings()
  const [done, setDone] = useState(!E2E_ENABLED)

  useEffect(() => {
    if (!E2E_ENABLED) return
    // `notify=soon`: one reminder a minute from now, nothing else (slice 7).
    if (notify === 'soon') {
      refreshNotificationAccess()
        .then(() => scheduleE2EReminder(60))
        .finally(() => setDone(true))
      return
    }
    // `health=none`: Health emptied of earlier runs' samples, nothing else (slice 12).
    if (health === 'none') {
      clearHealth().finally(() => setDone(true))
      return
    }
    seed(scenario ?? 'week', Date.now(), title)
      .then(async (calendarId) => {
        if (health === 'week') await seedHealth()
        return calendarId
      })
      .then((calendarId) => {
        update((settings) => ({
          ...settings,
          activities: health === 'week' ? WEEK_RULES : settings.activities,
          onboarded: true,
          skippedCalendars:
            skip === 'calendar' && calendarId
              ? [{ id: calendarId, title: E2E_CALENDAR, source: '', color: '#5856D6' }]
              : [],
          skippedActivityTitles: skip === 'activities' ? WEEK_TITLES : [],
          hideSkippedActivities: true,
        }))
      })
      .finally(() => setDone(true))
  }, [scenario, skip, notify, title, health, update])

  // Back to the Summary already in the stack. A `<Redirect>` replaced this screen with a
  // second set of tabs, so every link stacked one more: two Goals screens then each opened
  // the reminders sheet (slice 9).
  useEffect(() => {
    if (done) router.dismissTo('/summary')
  }, [done])

  return null
}
