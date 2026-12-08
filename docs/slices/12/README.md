# Slice 12: the HealthKit source and the Sources screen

Health's sleep, workouts and mindful sessions now feed the Summary and Goals beside the
calendar, through slice 11's observations and overlap rules. A Sources screen in Settings says
what each source shares and how to change it. Spec row: [spec/60-slices.md](../../spec/60-slices.md),
alpha2, slice 12.

## What changed

- `modules/lifetime-health/app.plugin.js`: the HealthKit entitlement and
  `NSHealthShareUsageDescription` are in every build now, not only E2E builds (MoOx enabled
  the HealthKit capability on the App ID, 2026-12-08). Only test builds write to Health,
  to seed it, but `NSHealthUpdateUsageDescription` is in every build too: App Store Connect
  refused the first alpha2 upload without it (ITMS-90683), though a shipped build asks to
  share nothing. There it says LifeTime never writes to Health.
- `src/data/health.ts`: the access state (`unavailable`, `notAsked`, `asked`; HealthKit never
  says whether a read was refused, spike 5), the request, the read, change notifications and
  a link to the Health app.
- `src/data/report.ts`: calendar events and Health samples become observations
  (`src/domain/observations.ts`), are split by week, and go through `resolveOverlaps` before
  the totals; Health is read only once asked, and read again when it changes.
  `app/(tabs)/goals/index.tsx` resolves the same overlaps before measuring goals.
- `app/health-access.tsx`: the explanation sheet before iOS's own, in the shape of the
  calendar's (slice 4), with a Health glyph (`src/ui/Card.tsx`).
- `app/(tabs)/settings/sources.tsx`, reached from a new first row in Settings: Calendar and
  Health, each with its state and a footer saying what it shares. Health reads `Off` until
  asked, `On` when something was read, and `No data found` otherwise, with "No sleep or
  workouts found. Check access in the Health app: Sharing, Apps, LifeTime." Tapping it opens
  the sheet, or the Health app once asked.
- The spike screen and its two flows are removed (`app/spike-health.tsx`,
  `.maestro/spike-health*.yaml`); they stay in history at `61f33f2`.
- E2E: `lifetime://e2e?scenario=week&health=week` seeds a fortnight in Health over the
  calendar's `week` (nights with stages, a strength workout at 18:00 when the calendar has
  `CrossFit`, ten minutes of mindfulness each morning) and the rules that file `Sleep` and
  `CrossFit`; `health=none` only deletes what earlier runs wrote (`src/data/e2e.ts`).

## Evidence

`.maestro/health.yaml` on the iOS 27.2 simulator, E2E Release build, fresh install, passes in
light and dark (`light-` and `dark-` of each capture, 2026-12-08):

| Capture | What it shows |
|---|---|
| `s01-sources-off` | Sources before Health is asked: Calendar `On`, Health `Off` |
| `s02-health-explanation` | The explanation sheet, before iOS's |
| `s03-sources-no-data` | Asked and allowed (every topic, past 30 days), Health empty: `No data found` and where to check |
| `s04-summary-chart` | The seeded week: Total Logged Time 1d 16h, the nights in the bars |
| `s05-top-activities` | Sleep 22h 30m first; `Traditional Strength Training` 2h, and no `CrossFit`: the calendar's session and the watch's workout counted once |
| `s06-top-activities-end` | `Mindfulness` 30m, new from Health |
| `s07-sources-on` | Sources afterwards: Health `On` |

Why the numbers: the run was on Tuesday 8 December at 17:49, so the week holds three nights
(7h 30m asleep each, from the stages, in-bed time left out), two workouts (Sunday and Monday;
Tuesday's 18:00 had not happened) and three mornings of mindfulness.

The alpha1 flows (welcome, shell, summary, calendar, activity, goals, settings, sorter) were
run again on the same build, since overlap resolution now applies to calendar and demo data
too: see "Alpha1 flows" below. `npm run check`: [check.txt](./check.txt), 169 tests.

One thing the first run taught: samples an app writes to Health outlive its uninstall, so the
spike's week was still there and `No data found` never showed. The flow now empties Health
(`health=none`) right after allowing access, which deleting needs.

## Alpha1 flows

All eight pass on the slice 12 E2E Release build, light appearance, 2026-12-08:
`welcome`, `shell`, `summary`, `calendar`, `activity`, `goals`, `settings` and `sorter`
(exit 0, no failed step). Their assertions on totals and Top Activities held, so resolving
overlaps changed nothing in the alpha1 scenarios. `sorter` first failed before its first
step (Maestro's iOS driver did not start in time) and passed when run again alone.

## Open

- **Refusal.** It reads exactly like "no data" (`No data found`), by construction: HealthKit
  does not tell an app it was refused (spike 5, `h05`). Not captured again here; the spike's
  denied flow is in history.
- **Weeks beyond Health's window.** Earlier weeks keep their calendar data, since Health
  observations are only added to what the calendar gives. They are not yet labelled "unknown"
  for Health as [spec/20-sources.md](../../spec/20-sources.md) asks
  (`earliestAuthorizedSampleDate`); not captured.
- **A real week on MoOx's iPhone**, which needs a TestFlight build, which needs the App Store
  profile regenerated with HealthKit: `bundle exec fastlane ios certificates force:true`, run
  by MoOx (it needs `SECRETS_PASSPHRASE` and `MATCH_PASSWORD`). Until then no `[testflight]`
  commit: the entitlement is in every build and the current profile lacks it.
