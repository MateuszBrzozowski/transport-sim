import { type Leg, buildPhases, jobStartsAt, phaseEndPos, queueEnd } from './job'
import { haversineM } from './geo'
import type { Job, LngLat, Order, Route, Vehicle } from './types'

/**
 * Kolejka zadań pojazdu: zmiana kolejności i zdejmowanie pojedynczych zadań.
 * Z etapów zadania tylko dojazd (pierwsza jazda) zależy od tego, skąd pojazd startuje.
 * Resztę (okno załadunku, załadunek, trasę A→B, rozładunek) da się ułożyć od nowa bez serwera tras.
 */

export type OrderTimes = Pick<Order, 'from' | 'to' | 'loadFrom' | 'loadS' | 'unloadS'>

/** Etapy zlecenia. Trasy są już przeliczone dla pojazdu (`routeFor`). */
export function orderLegs(o: OrderTimes, toA: Route, aToB: Route): Leg[] {
  const a = o.from.name
  const b = o.to.name
  return [
    { kind: 'drive', label: `Dojazd do: ${a}`, route: toA },
    { kind: 'wait', label: `Czeka na okno załadunku: ${a}`, until: o.loadFrom },
    { kind: 'load', label: `Załadunek: ${a}`, durationS: o.loadS },
    { kind: 'drive', label: `Transport do: ${b}`, route: aToB },
    { kind: 'unload', label: `Rozładunek: ${b}`, durationS: o.unloadS },
  ]
}

/**
 * Indeks pierwszego zadania, które można przestawiać i zdejmować bez zatrzymywania pojazdu:
 * od niego do końca kolejki są tylko niezaczęte zlecenia i powroty do bazy.
 */
export function firstMovable(v: Vehicle, now: number): number {
  let i = v.jobs.length
  for (let k = v.jobs.length - 1; k >= 0; k--) {
    const j = v.jobs[k]
    if (j.kind === 'trailer' || now >= jobStartsAt(j)) break
    i = k
  }
  return i
}

/** Dokąd prowadzi dojazd zadania (pierwsza jazda). */
export function approachTarget(job: Job): LngLat {
  return phaseEndPos(job.phases[0])
}

/** Dotychczasowy dojazd zadania, już przeliczony dla pojazdu. */
function approachRoute(job: Job): Route | null {
  const p = job.phases[0]
  return p.kind === 'drive' ? p.route : null
}

/** Trasa A→B zlecenia (druga jazda), już przeliczona dla pojazdu. */
function transportRoute(job: Job): Route {
  const drives = job.phases.filter((p) => p.kind === 'drive')
  const r = drives[1]
  if (r?.kind !== 'drive') throw new Error('Zadanie zlecenia bez trasy A→B')
  return r.route
}

/** Pojazd już stoi u celu: dojazd bez jazdy. */
export const stayRoute = (p: LngLat): Route => ({ coords: [p, p], cumTime: [0, 0], distanceM: 0, durationS: 0 })

/** Ten sam punkt (z dokładnością do zaokrągleń współrzędnych). */
const samePoint = (a: LngLat, b: LngLat) => haversineM(a, b) < 50

/** Dojazd, który trzeba wyznaczyć: skąd, dokąd, albo gotowa trasa, jeśli da się ją użyć. */
export interface ApproachNeed {
  from: LngLat
  to: LngLat
  /** Trasa gotowa bez pytania serwera (dotychczasowa albo „stoi na miejscu”). */
  ready: Route | null
}

/**
 * Dojazdy dla zadań `tail` ustawionych jedno po drugim za pierwszymi `keep` zadaniami pojazdu.
 * Miejsca startu nie zależą od czasów: zadanie kończy się zawsze w tym samym miejscu.
 */
export function approachNeeds(v: Vehicle, keep: number, tail: Job[], now: number): ApproachNeed[] {
  let pos = queueEnd({ ...v, jobs: v.jobs.slice(0, keep) }, now).pos
  return tail.map((job) => {
    const to = approachTarget(job)
    const old = approachRoute(job)
    const ready = old && samePoint(old.coords[0], pos) ? old : samePoint(pos, to) ? stayRoute(to) : null
    const need = { from: pos, to, ready }
    pos = phaseEndPos(job.phases[job.phases.length - 1])
    return need
  })
}

/** Zadanie ułożone od nowa od chwili `startAt`, z dojazdem `approach` (już dla pojazdu). */
export function retimeJob(job: Job, startAt: number, approach: Route, order: OrderTimes | null): Job {
  const start = approach.coords[0]
  if (job.kind === 'order') {
    if (!order) throw new Error('Brak zlecenia dla zadania')
    return { ...job, phases: buildPhases(startAt, start, orderLegs(order, approach, transportRoute(job))) }
  }
  return { ...job, phases: buildPhases(startAt, start, [{ kind: 'drive', label: job.phases[0].label, route: approach }]) }
}

/**
 * Kolejka pojazdu: pierwsze `keep` zadań bez zmian, potem `tail` ułożone od nowa jedno po drugim.
 * `approaches[i]` to dojazd zadania `tail[i]` (już dla pojazdu), zgodny z `approachNeeds`.
 */
export function rebuildQueue(
  v: Vehicle,
  keep: number,
  tail: Job[],
  approaches: Route[],
  orderOf: (id: string) => OrderTimes | null,
  now: number,
): Job[] {
  const jobs = v.jobs.slice(0, keep)
  for (let i = 0; i < tail.length; i++) {
    const at = queueEnd({ ...v, jobs }, now).at
    const job = tail[i]
    jobs.push(retimeJob(job, at, approaches[i], job.orderId ? orderOf(job.orderId) : null))
  }
  return jobs
}
