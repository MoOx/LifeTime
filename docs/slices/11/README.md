# Slice 11: observations and the two kinds of overlap

Done 2026-12-08 (docs/spec/60-slices.md, slice 11; spec/10-model.md, "v2-alpha2"; INTENT.md
D23). Domain only: nothing on screen changes until slice 12 wires HealthKit in, so there is
no capture; the evidence is the tests.

## What changed

- **`src/domain/measured.ts`**: the three kinds a health store measures (sleep, workout,
  mindful session), each carried through the reports as a `TimeEvent` whose `calendarId`
  names the kind (`health:sleep`...). The aggregation, goals and filters therefore read health
  data unchanged, and the Filters screen will be able to skip a kind as it skips a calendar.
  Workouts take the Health app's name for their activity (`Running`,
  `Traditional Strength Training`...), so a user rule files "Yoga" under Self-care like any
  calendar title.
- **`src/domain/rules.ts`**: a new resolution step, `measured`, after the user's own rules
  (an activity rule, then a calendar rule) and before the keyword guess: sleep is Rest, a
  workout is Exercise, a mindful session is Self-care (spec/10-model.md, "Rules for known
  kinds").
- **`src/domain/observations.ts`**:
  - `Observation`: a `TimeEvent` plus its writer (the calendar, or the app that wrote the
    sample) and a rank: 2 for a measured session, 1 for time in bed alone, 0 for a calendar
    event (spec/10-model.md, "Precedence").
  - `fromCalendarEvent`, `fromHealthSamples`, `sleepObservations`. Sleep counts time asleep
    by stage, awake excluded, joined into blocks; a writer with no stage counts its time in
    bed. One writer per night: the one with the most stage samples, then the most time.
  - `resolveOverlaps(observations, rules)`, D23:
    - same category and heavily overlapping (at least half of the shorter): the same thing
      seen twice, one observation over their union, under the higher-ranked label, with
      `alsoSeenBy` naming the other writers;
    - same category, lightly overlapping: each minute counted once, the overlap going to the
      higher rank (then the longer); the other keeps the rest under its own title;
    - different categories: untouched, each counted in full;
    - `Uncategorized`: never merged.

## Evidence

- [test-output.txt](./test-output.txt): the 16 tests of
  `src/domain/__tests__/observations.test.ts`, one per rule of the spec, including the
  spike's night (450 minutes asleep out of 480 in bed) and a gym event with the watch's
  workout counted once.
- Each rule was broken on purpose and the tests run again (2026-12-08): no overlap rules (5
  failures), no same-thing merge (3), Uncategorized merged (1), in bed instead of stages (2),
  rank ignored (2), sleep writer chosen by time rather than by stage detail (1, after the test
  was made to tell the two apart: at first that mutation passed).
- `npm run check`: 169 tests, all green.

## Differences from v1

- **Overlaps in one category count once.** v1 added every event's minutes, so two meetings
  overlapping by a quarter of an hour made 2h15 of Work out of two hours. Totals are lower
  where events overlap; spec/QUESTIONS.md announced it, D23 settles it.

## Open, for slice 12

- **Wiring.** The Summary, Goals and Activity screens still aggregate calendar events
  directly. Slice 12 reads HealthKit, turns everything into observations, and resolves
  overlaps before aggregating; calendar-only totals will then drop where same-category
  events overlap, as above.
- **`Total Logged Time` when different things run in parallel** (spec/10-model.md leaves it
  to alpha2): the sum of categories can now exceed the hours that passed. To decide with the
  Sources screen, on real data.
- **The merge threshold** (half of the shorter) is a judgement; MoOx's real week in slice 12
  will tell whether it merges too much or too little.
