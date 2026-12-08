/**
 * Kinds a health store measures, and what each one means to LifeTime.
 *
 * Health observations travel through the reports as `TimeEvent`s whose `calendarId` names
 * their kind (`health:sleep`...). That keeps the whole aggregation layer unchanged, lets the
 * Filters screen skip a kind as it skips a calendar, and gives the rules one place to say
 * what a kind means (spec/10-model.md, "Rules for known kinds": sleep is Rest, a workout is
 * Exercise, a mindful session is Self-care, each overridable by a user rule).
 */

import { CategoryId } from './categories'

export type MeasuredKind = 'sleep' | 'workout' | 'mindful'

export const MEASURED_CALENDAR: Record<MeasuredKind, string> = {
  sleep: 'health:sleep',
  workout: 'health:workout',
  mindful: 'health:mindful',
}

/** Keyed by the kind's `calendarId`. */
export const MEASURED_CATEGORIES: Readonly<Record<string, CategoryId>> = {
  [MEASURED_CALENDAR.sleep]: 'rest',
  [MEASURED_CALENDAR.workout]: 'exercise',
  [MEASURED_CALENDAR.mindful]: 'self',
}

export const isMeasured = (calendarId: string): boolean => calendarId in MEASURED_CATEGORIES

export const SLEEP_TITLE = 'Sleep'
export const MINDFUL_TITLE = 'Mindfulness'
export const WORKOUT_TITLE = 'Workout'

/**
 * Names for the commonest `HKWorkoutActivityType` raw values, as the Health app words them
 * (Apple: HKWorkoutActivityType; the raw values are the enum's order, 1 to 84, and 3000 for
 * "other"). A workout's name is its activity title, so a user rule can file "Yoga" under
 * Self-care like any calendar title. Anything not listed reads "Workout".
 */
const WORKOUT_NAMES: Readonly<Record<number, string>> = {
  6: 'Basketball',
  8: 'Boxing',
  9: 'Climbing',
  11: 'Cross Training',
  13: 'Cycling',
  14: 'Dance',
  16: 'Elliptical',
  20: 'Functional Strength Training',
  21: 'Golf',
  24: 'Hiking',
  28: 'Martial Arts',
  35: 'Rowing',
  37: 'Running',
  41: 'Soccer',
  43: 'Squash',
  46: 'Swimming',
  48: 'Tennis',
  50: 'Traditional Strength Training',
  52: 'Walking',
  57: 'Yoga',
  59: 'Core Training',
  62: 'Flexibility',
  63: 'High Intensity Interval Training',
  65: 'Kickboxing',
  66: 'Pilates',
  73: 'Mixed Cardio',
  77: 'Cardio Dance',
  79: 'Pickleball',
  80: 'Cooldown',
}

export const workoutName = (activityType: number | undefined): string =>
  (activityType !== undefined && WORKOUT_NAMES[activityType]) || WORKOUT_TITLE
