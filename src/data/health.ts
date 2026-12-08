/**
 * The only file that talks to HealthKit, through LifeTime's own module
 * (`modules/lifetime-health`, spike 5: docs/spikes/05-healthkit.md). Above it everything works
 * on observations (`src/domain/observations.ts`).
 *
 * Read-only: the module has no write function outside E2E builds. HealthKit never says
 * whether reading was refused (spike 5, "A refusal is silent"), so the only states are
 * whether iOS still has something to ask, and whether anything was found.
 */

import { useSyncExternalStore } from 'react'
import { Linking } from 'react-native'

import LifeTimeHealth from '../../modules/lifetime-health'

import type { HealthSample } from '@/domain/observations'

/**
 * `unavailable`: no Health on this device (some iPads). `notAsked`: iOS's sheet has not been
 * answered. `asked`: it has, whatever the answer.
 */
export type HealthAccess = 'unavailable' | 'notAsked' | 'asked'

const available = LifeTimeHealth.isAvailable()
let access: HealthAccess = available ? 'notAsked' : 'unavailable'
const listeners = new Set<() => void>()
const setAccess = (next: HealthAccess) => {
  if (next === access) return
  access = next
  for (const listener of listeners) listener()
}

export const useHealthAccess = (): HealthAccess =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => access,
  )

/** Asks HealthKit whether its sheet still has something to ask. Shows nothing. */
export const refreshHealthAccess = async (): Promise<HealthAccess> => {
  if (!available) return access
  const status = await LifeTimeHealth.getRequestStatus().catch(() => 'unknown' as const)
  if (status === 'unnecessary') setAccess('asked')
  else if (status === 'shouldRequest') setAccess('notAsked')
  return access
}

/** Shows iOS's Health sheet once. */
export const requestHealthAccess = async (): Promise<void> => {
  if (!available) return
  await LifeTimeHealth.requestAccess().catch(() => false)
  await refreshHealthAccess()
}

export const listHealthSamples = async (start: number, end: number): Promise<HealthSample[]> =>
  access === 'asked' ? LifeTimeHealth.listSamples(start, end) : []

/** HealthKit's change signal, in the foreground. */
export const onHealthChange = (listener: () => void) => {
  const subscription = LifeTimeHealth.addListener('onChange', listener)
  return () => subscription.remove()
}

/** The Health app, where sharing is changed (Sharing, Apps). */
export const openHealthApp = () => Linking.openURL('x-apple-health://').catch(() => {})

refreshHealthAccess()
