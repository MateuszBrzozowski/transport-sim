import { bearingBetween, poseAt } from './movement'
import type { Job, LngLat, Phase, Route, Vehicle } from './types'

export type Leg =
  | { kind: 'drive'; label: string; route: Route }
  | { kind: 'load' | 'unload'; label: string; durationS: number }
  /** Czekanie do chwili `until`; pomijane, gdy pojazd jest na miejscu później. */
  | { kind: 'wait'; label: string; until: number }

/** Układa etapy jeden po drugim, zaczynając od `startAt`. */
export function buildPhases(startAt: number, start: LngLat, legs: Leg[]): Phase[] {
  let t = startAt
  let pos = start
  const phases: Phase[] = []
  for (const leg of legs) {
    if (leg.kind === 'drive') {
      const phase: Phase = { ...leg, startAt: t, endAt: t + leg.route.durationS * 1000 }
      t = phase.endAt
      pos = leg.route.coords[leg.route.coords.length - 1]
      phases.push(phase)
    } else if (leg.kind === 'wait') {
      if (leg.until <= t) continue
      phases.push({ kind: 'wait', label: leg.label, pos, startAt: t, endAt: leg.until })
      t = leg.until
    } else {
      phases.push({ kind: leg.kind, label: leg.label, pos, startAt: t, endAt: t + leg.durationS * 1000 })
      t += leg.durationS * 1000
    }
  }
  return phases
}

export const jobStartsAt = (job: Job) => job.phases[0].startAt
export const jobEndsAt = (job: Job) => job.phases[job.phases.length - 1].endAt

/** Indeks trwającego etapu; po zakończeniu zadania — ostatni. */
export function phaseIndexAt(job: Job, now: number): number {
  const i = job.phases.findIndex((p) => now < p.endAt)
  return i === -1 ? job.phases.length - 1 : i
}

export function phaseEndPos(phase: Phase): LngLat {
  return phase.kind === 'drive' ? phase.route.coords[phase.route.coords.length - 1] : phase.pos
}

/** Etap załadunku zadania (jeśli to zlecenie). */
export const loadPhase = (job: Job) => job.phases.find((p) => p.kind === 'load') ?? null
export const unloadPhase = (job: Job) => job.phases.find((p) => p.kind === 'unload') ?? null

/** Czy towar jest już na pojeździe (załadunek się zaczął). */
export function isLoaded(job: Job, now: number): boolean {
  const load = loadPhase(job)
  return !!load && now >= load.startAt
}

/** Czy pojazd po zadaniu stoi w bazie. */
export const jobEndsAtBase = (job: Job) => job.kind === 'return' || !!job.endAtBase

/** Gdzie i kiedy pojazd skończy wszystkie zadania z kolejki: stąd liczymy kolejne. */
export interface QueueEnd {
  at: number
  pos: LngLat
  atBase: boolean
  locName: string
  /** Naczepa ciągnika po całej kolejce (zadanie `trailer` ją zmienia). */
  trailerId: string | null
}

export function queueEnd(v: Vehicle, now: number): QueueEnd {
  const last = v.jobs[v.jobs.length - 1]
  const trailerId = v.jobs.findLast((j) => j.kind === 'trailer')?.trailerId ?? v.trailerId
  if (!last) return { at: now, pos: v.pos, atBase: v.atBase, locName: v.locName, trailerId }
  return {
    at: Math.max(now, jobEndsAt(last)),
    pos: phaseEndPos(last.phases[last.phases.length - 1]),
    atBase: jobEndsAtBase(last),
    locName: last.endPlaceName,
    trailerId,
  }
}

/** Zadanie, które trwa w chwili `now` (albo ostatnie, gdy wszystkie minęły, a nie zostały rozliczone). */
export function currentJob(v: Vehicle, now: number): Job | null {
  if (v.jobs.length === 0) return null
  return v.jobs.find((j) => now < jobEndsAt(j)) ?? v.jobs[v.jobs.length - 1]
}

export type VehicleMode = 'base' | 'free' | 'drive' | 'work' | 'wait'

export interface VehicleView {
  pos: LngLat
  bearing: number
  mode: VehicleMode
  label: string
  job: Job | null
  phaseIndex: number
  /** Postęp bieżącego etapu, 0..1 */
  phaseProgress: number
  /** Postęp całego zadania w czasie, 0..1 */
  jobProgress: number
}

export function vehicleView(v: Vehicle, now: number): VehicleView {
  const job = currentJob(v, now)
  if (!job) {
    return {
      pos: v.pos,
      bearing: 0,
      mode: v.atBase ? 'base' : 'free',
      label: v.atBase ? 'W bazie' : `Wolny, czeka (okolice: ${v.locName})`,
      job: null,
      phaseIndex: -1,
      phaseProgress: 0,
      jobProgress: 0,
    }
  }
  const phaseIndex = phaseIndexAt(job, now)
  const phase = job.phases[phaseIndex]
  const span = phase.endAt - phase.startAt
  const phaseProgress = span > 0 ? clamp01((now - phase.startAt) / span) : 1
  const total = jobEndsAt(job) - jobStartsAt(job)
  const jobProgress = total > 0 ? clamp01((now - jobStartsAt(job)) / total) : 1
  const base = { job, phaseIndex, phaseProgress, jobProgress, label: phase.label }

  if (phase.kind === 'drive') {
    const pose = poseAt(phase.route, (now - phase.startAt) / 1000)
    return { ...base, pos: pose.pos, bearing: pose.bearing, mode: 'drive' }
  }
  const prev = job.phases.slice(0, phaseIndex).findLast((p) => p.kind === 'drive')
  const bearing =
    prev?.kind === 'drive' && prev.route.coords.length > 1
      ? bearingBetween(prev.route.coords[prev.route.coords.length - 2], prev.route.coords[prev.route.coords.length - 1])
      : 0
  return { ...base, pos: phase.pos, bearing, mode: phase.kind === 'wait' ? 'wait' : 'work' }
}

/**
 * Zdejmuje z kolejki pojazdu zadanie `jobIndex` i wszystkie po nim (bo liczyły się od jego końca).
 * Gdy zdejmujemy bieżące zadanie, pojazd zatrzymuje się tam, gdzie jest.
 * Zwraca nowy pojazd i id zleceń, które straciły przydział.
 */
export function cutQueue(
  v: Vehicle,
  jobIndex: number,
  now: number,
  placeName: (pos: LngLat) => string,
): { vehicle: Vehicle; releasedOrderIds: string[] } {
  const removed = v.jobs.slice(jobIndex)
  const releasedOrderIds = removed.flatMap((j) => (j.orderId ? [j.orderId] : []))
  const kept = v.jobs.slice(0, jobIndex)
  const startedJob = removed[0] && now >= jobStartsAt(removed[0]) ? removed[0] : null
  if (!startedJob) return { vehicle: { ...v, jobs: kept }, releasedOrderIds }
  const pos = vehicleView({ ...v, jobs: [startedJob] }, now).pos
  return {
    vehicle: { ...v, jobs: kept, pos, atBase: false, locName: placeName(pos), loggedPhase: 0 },
    releasedOrderIds,
  }
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
