import { router } from 'expo-router'

import { openAppSettings, useCalendarAccess } from '@/data/calendar'
import { openHealthApp } from '@/data/health'
import { useWeekStartsOn } from '@/data/locale'
import { useNow } from '@/data/now'
import { useReport } from '@/data/report'
import { useSettings } from '@/data/settings'
import { FormScreen, Row, Section } from '@/ui/Form'
import { CATEGORY_PALETTE } from '@/ui/theme/colors'

/**
 * Sources (spec/30-screens.md, "Sources", alpha2): one group per source, its status on the
 * right, its own privacy statement as the footnote (spec/20-sources.md). Unbuilt sources are
 * not advertised.
 *
 * Health cannot tell a refusal from an empty store (spike 5), so its statuses are `Off` (iOS
 * has not asked yet), `On` (something was found) and `No data found`, whose footnote points
 * to the Health app rather than claiming anything was refused.
 */
export default function Sources() {
  const { settings } = useSettings()
  const report = useReport(settings, useWeekStartsOn(), useNow())
  const calendar = useCalendarAccess()
  const { access: health, found } = report.health

  const calendarStatus =
    calendar === 'granted' ? 'On' : calendar === 'denied' ? 'Not allowed' : 'Off'
  const healthStatus =
    health === 'unavailable'
      ? 'Unavailable'
      : health === 'notAsked'
        ? 'Off'
        : found > 0
          ? 'On'
          : 'No data found'

  return (
    <FormScreen testID="sources">
      <Section footer="Your calendars stay on this device. LifeTime only reads them.">
        <Row
          title="Calendar"
          icon="calendar"
          iconColor={CATEGORY_PALETTE.orange.light}
          value={calendarStatus}
          chevron
          onPress={() =>
            calendar === 'granted'
              ? router.push('/filters')
              : calendar === 'denied'
                ? openAppSettings()
                : router.push('/calendar-access')
          }
          testID="source-calendar"
        />
      </Section>
      <Section
        footer={
          health === 'asked' && found === 0
            ? 'No sleep or workouts found. Check access in the Health app: Sharing, Apps, LifeTime.'
            : 'Your sleep and workouts stay on this device. When you allow it, iOS lets you share the past 30 days or everything; you can change it in the Health app.'
        }
      >
        <Row
          title="Health"
          icon="heart.fill"
          iconColor={CATEGORY_PALETTE.pink.light}
          value={healthStatus}
          chevron={health !== 'unavailable'}
          onPress={
            health === 'unavailable'
              ? undefined
              : () => (health === 'notAsked' ? router.push('/health-access') : openHealthApp())
          }
          testID="source-health"
        />
      </Section>
    </FormScreen>
  )
}
