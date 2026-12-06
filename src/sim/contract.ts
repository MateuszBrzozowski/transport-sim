import { isLoaded, jobDepartsAt, jobEndsAt, loadPhase, phaseIndexAt, unloadPhase } from './job'
import type { Job, Offer, Order, Vehicle } from './types'

const MIN = 60_000
/** Po przyjęciu zawsze jest chwila na darmowe oddanie pomyłki. */
export const FREE_CANCEL_GRACE_MS = 15 * MIN
/** Poza tym darmowo można zrezygnować najpóźniej tyle przed początkiem okna załadunku. */
export const FREE_CANCEL_BEFORE_LOAD_MS = 2 * 60 * MIN

export function acceptOffer(offer: Offer, now: number): Order {
  return {
    ...offer,
    status: 'accepted',
    acceptedAt: now,
    freeCancelUntil: Math.max(now + FREE_CANCEL_GRACE_MS, offer.loadFrom - FREE_CANCEL_BEFORE_LOAD_MS),
    vehicleId: null,
    lateNotified: false,
  }
}

/** Pojazd i pozycja w jego kolejce dla przydzielonego zlecenia. */
export function findJob(order: Order, vehicles: Vehicle[]): { vehicle: Vehicle; jobIndex: number; job: Job } | null {
  const vehicle = vehicles.find((v) => v.id === order.vehicleId)
  const jobIndex = vehicle?.jobs.findIndex((j) => j.orderId === order.id) ?? -1
  if (!vehicle || jobIndex < 0) return null
  return { vehicle, jobIndex, job: vehicle.jobs[jobIndex] }
}

export type CancelTerms = { allowed: false; reason: string } | { allowed: true; free: boolean }

/** Czy i na jakich warunkach można zrezygnować ze zlecenia. */
export function cancelTerms(order: Order, vehicles: Vehicle[], now: number): CancelTerms {
  if (order.status === 'done' || order.status === 'cancelled') return { allowed: false, reason: 'zlecenie zamknięte' }
  const found = order.status === 'assigned' ? findJob(order, vehicles) : null
  if (found && isLoaded(found.job, now)) return { allowed: false, reason: 'towar jest już załadowany' }
  return { allowed: true, free: now <= order.freeCancelUntil }
}

export type Stage =
  | 'accepted'
  | 'scheduled'
  | 'to-pickup'
  | 'waiting'
  | 'loading'
  | 'transit'
  | 'unloading'
  | 'done'
  | 'cancelled'

export const STAGE_NAMES: Record<Stage, string> = {
  accepted: 'przyjęte, bez pojazdu',
  scheduled: 'zaplanowane, czeka na wyjazd',
  'to-pickup': 'dojazd do załadunku',
  waiting: 'czeka na załadunek',
  loading: 'załadunek',
  transit: 'w drodze do rozładunku',
  unloading: 'rozładunek',
  done: 'dostarczone',
  cancelled: 'anulowane',
}

export function orderStage(order: Order, vehicles: Vehicle[], now: number): Stage {
  if (order.status === 'done' || order.status === 'cancelled' || order.status === 'accepted') return order.status
  const found = findJob(order, vehicles)
  if (!found) return 'accepted'
  const { job } = found
  if (now < jobDepartsAt(job)) return 'scheduled'
  if (now >= jobEndsAt(job)) return 'done'
  const kind = job.phases[phaseIndexAt(job, now)].kind
  if (kind === 'wait') return 'waiting'
  if (kind === 'load') return 'loading'
  if (kind === 'unload') return 'unloading'
  return isLoaded(job, now) ? 'transit' : 'to-pickup'
}

/** Ostrzeżenia o terminach: faktyczne (minęło okno) albo wynikające z planu przydziału. */
export interface Lateness {
  /** Załadunek po oknie (już się spóźniliśmy albo plan to przewiduje). */
  load: boolean
  /** Rozładunek po terminie. */
  delivery: boolean
}

export function lateness(order: Order, vehicles: Vehicle[], now: number): Lateness {
  if (order.status === 'done') return { load: !!order.lateLoad, delivery: !!order.lateDelivery }
  if (order.status === 'cancelled') return { load: false, delivery: false }
  const found = order.status === 'assigned' ? findJob(order, vehicles) : null
  if (!found) return { load: now > order.loadTo, delivery: now > order.deliverBy }
  return planLateness(order, found.job)
}

/** Spóźnienia wynikające z etapów zadania. */
export function planLateness(order: Pick<Order, 'loadTo' | 'deliverBy'>, job: Job): Lateness {
  const load = loadPhase(job)
  const unload = unloadPhase(job)
  return {
    load: !!load && load.startAt > order.loadTo,
    delivery: !!unload && unload.startAt > order.deliverBy,
  }
}
