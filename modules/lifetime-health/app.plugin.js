// HealthKit's entitlement and read purpose string (spec/20-sources.md, "HealthKit"). The App ID
// has the HealthKit capability since 2026-12-08; a TestFlight build also needs the App Store
// profile regenerated with it (`fastlane ios certificates force:true`, docs/NEXT.md).
const { withEntitlementsPlist, withInfoPlist } = require('expo/config-plugins')

const READ =
  'LifeTime reads your sleep, workouts and mindful minutes to show how your week was spent. They stay on this device.'

module.exports = function withLifeTimeHealth(config) {
  config = withEntitlementsPlist(config, (c) => {
    c.modResults['com.apple.developer.healthkit'] = true
    c.modResults['com.apple.developer.healthkit.access'] = []
    return c
  })
  return withInfoPlist(config, (c) => {
    c.modResults.NSHealthShareUsageDescription = READ
    // Only E2E builds write (a seeded week, for Maestro); a shipped build asks to read only.
    // App Store Connect still requires the update string from any HealthKit app that calls
    // requestAuthorization(toShare:read:), even with nothing to share: build 2.0.0 of 17c3646
    // was refused at upload, ITMS-90683. So shipped builds say they write nothing.
    c.modResults.NSHealthUpdateUsageDescription =
      process.env.EXPO_PUBLIC_E2E === '1'
        ? 'Test builds only: LifeTime writes a sample week to Health so its flows can be checked.'
        : 'LifeTime never writes to Health. It only reads your sleep, workouts and mindful minutes.'
    return c
  })
}
