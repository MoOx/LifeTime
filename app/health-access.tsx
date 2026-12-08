import { Button, Text, VStack } from '@expo/ui/swift-ui'
import {
  accessibilityAddTraits,
  accessibilityIdentifier,
  buttonStyle,
  font,
  foregroundStyle,
  multilineTextAlignment,
  padding,
} from '@expo/ui/swift-ui/modifiers'
import { router } from 'expo-router'

import { requestHealthAccess } from '@/data/health'
import { PrivacyLink, ProminentButton } from '@/features/summary/CalendarAccess'
import { HealthGlyph } from '@/ui/Card'
import { CardSheet } from '@/ui/Sheet'

export const HEALTH_TITLE = 'Add Sleep and Workouts'

/**
 * The health purpose, said plainly before iOS asks (spec/20-sources.md, "Policy": Guideline
 * 2.5.1 and DPLA 3.3.3(H) want it visible in the interface).
 */
export const HEALTH_BODY = [
  'LifeTime can read your sleep, workouts and mindful minutes from Health to show the balance of your sleep and exercise in your week.',
  'They stay on this device. LifeTime only reads them, and a workout also in your calendar is counted once.',
]

/**
 * The explanation before iOS's Health sheet (spec/30-screens.md, "Sources": "Explanation sheet,
 * then system prompt"), as the calendar's permission card is: a centred card with its glyph,
 * sized to its content (D28). `Continue` shows iOS's sheet; `Not Now` closes.
 */
export default function HealthAccess() {
  const onContinue = async () => {
    await requestHealthAccess()
    router.back()
  }
  return (
    <CardSheet>
      <VStack spacing={16} modifiers={[padding({ horizontal: 24, top: 32, bottom: 8 })]}>
        <HealthGlyph />
        <Text
          modifiers={[
            font({ textStyle: 'title2', weight: 'bold' }),
            multilineTextAlignment('center'),
            accessibilityAddTraits(['isHeader']),
            accessibilityIdentifier('health-access'),
          ]}
        >
          {HEALTH_TITLE}
        </Text>
        {HEALTH_BODY.map((paragraph) => (
          <Text
            key={paragraph}
            modifiers={[
              multilineTextAlignment('center'),
              foregroundStyle({ type: 'hierarchical', style: 'secondary' }),
            ]}
          >
            {paragraph}
          </Text>
        ))}
        <PrivacyLink />
        <VStack spacing={4}>
          <ProminentButton label="Continue" onPress={onContinue} testID="health-continue" />
          <Button
            label="Not Now"
            onPress={() => router.back()}
            modifiers={[
              buttonStyle('borderless'),
              padding({ vertical: 8 }),
              accessibilityIdentifier('health-not-now'),
            ]}
          />
        </VStack>
      </VStack>
    </CardSheet>
  )
}
