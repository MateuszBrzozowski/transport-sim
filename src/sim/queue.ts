import { type Hos, TACHO_RULES, rulesOf } from './hos'
import { type Leg, buildPhases, firstDrive, hosAt, isLoaded, jobDepartsAt, phaseEndPos, queueEnd } from './job'
import { haversineM } from './geo'
import type { Job, LngLat, Order, Phase, Route, Vehicle } from './types'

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

/** Wyjazd „na czas”: pojazd chce być na załadunku tyle przed początkiem okna. */
export const ARRIVE_EARLY_MS = 30 * 60_000

/**
 * Etapy zlecenia od chwili `startAt`. Z `onTime` pojazd najpierw stoi, a rusza tak,
 * żeby być na załadunku `ARRIVE_EARLY_MS` przed oknem (z przerwami kierowcy w drodze).
 * Gdy i tak by nie zdążył, rusza od razu.
 */
export function orderPhases(
  startAt: number,
  start: LngLat,
  o: OrderTimes,
  toA: Route,
  aToB: Route,
  hos: Hos | null,
  onTime: boolean,
): Phase[] {
  const legs = orderLegs(o, toA, aToB)
  const direct = buildPhases(startAt, start, legs, hos)
  if (!onTime) return direct
  const target = o.loadFrom - ARRIVE_EARLY_MS
  // Chwilę wyjazdu liczymy z jazdy od razu bez wydłużonego odpoczynku: ile kierowca musi odpocząć, kiedy by dojechał.
  const plain = buildPhases(startAt, start, legs, hos, false)
  const directDrive = firstDrive({ phases: plain })
  const departAt = (depart: number) =>
    buildPhases(startAt, start, [{ kind: 'wait', label: `Postój przed wyjazdem do: ${o.from.name}`, until: depart, depart: true }, ...legs], hos)
  const arrival = (phases: Phase[]) => firstDrive({ phases }).endAt
  // Kierowca jeszcze odpoczywa (np. śpi od kilku godzin): ruszy dopiero po tym czasie, wcześniejszy wyjazd nic nie da.
  const lead = directDrive.rests?.[0]?.atS === 0 ? directDrive.rests[0].ms : 0
  // 1. Wyjazd tak, żeby być pół godziny przed oknem. Przerwy kierowcy zależą od chwili wyjazdu, więc poprawiamy ją kilka razy.
  let depart = startAt + lead + (target - directDrive.endAt)
  for (let i = 0; i < 5 && depart > startAt + lead; i++) {
    const phases = departAt(depart)
    const over = arrival(phases) - target
    if (over <= 0) return phases
    depart -= over
  }
  // 2. Nie wyszło, bo postój przed wyjazdem byłby za krótki na odpoczynek kierowcy (np. powrót wieczorem, załadunek o świcie):
  // kierowca odpoczywa na miejscu startu i rusza zaraz po odpoczynku, jeśli i tak zdąży na okno albo zacznie załadunek
  // nie później niż przy wyjeździe od razu (wtedy dosypiałby pod załadunkiem, a lepiej w bazie).
  const loadAt = (phases: Phase[]) => phases.find((p) => p.kind === 'load')?.startAt ?? Infinity
  const directLoad = loadAt(plain)
  const r = hos ? rulesOf(hos) : TACHO_RULES
  const rests = [...new Set([r.dailyRest, r.reducedRest, lead])].filter((ms) => ms > 0).sort((a, b) => b - a)
  for (const ms of rests) {
    const phases = departAt(startAt + ms)
    const drive = firstDrive({ phases })
    if (drive.rests?.[0]?.atS === 0) continue
    if (drive.endAt <= Math.max(o.loadFrom, directDrive.endAt) || loadAt(phases) <= directLoad) return phases
  }
  return direct
}

/**
 * Indeks pierwszego zadania, które można przestawiać i zdejmować bez zatrzymywania pojazdu:
 * od niego do końca kolejki są tylko niezaczęte zlecenia i powroty do bazy.
 */
export function firstMovable(v: Vehicle, now: number): number {
  let i = v.jobs.length
  for (let k = v.jobs.length - 1; k >= 0; k--) {
    const j = v.jobs[k]
    if (j.kind === 'trailer' || now >= jobDepartsAt(j)) break
    i = k
  }
  return i
}

/**
 * Czy zlecenie `jobIndex` można zrobić od razu, przerywając bieżące zadanie (przekierowanie): bieżące zadanie już trwa,
 * ale pojazd nic jeszcze nie załadował (jedzie pod załadunek albo czeka na okno) albo wraca do bazy.
 * Przerwane zadanie wraca do kolejki zaraz za wybranym zleceniem (`redirectTail`), z nowym dojazdem.
 */
export function canRedirect(v: Vehicle, jobIndex: number, now: number): boolean {
  const cur = v.jobs[0]
  const job = v.jobs[jobIndex]
  if (!cur || !job || job.kind !== 'order' || firstMovable(v, now) !== 1 || jobIndex < 1) return false
  return cur.kind === 'return' || (cur.kind === 'order' && !isLoaded(cur, now))
}

/** Kolejka po przekierowaniu: wybrane zlecenie, potem przerwane zadanie i reszta w dotychczasowej kolejności. */
export const redirectTail = (jobs: Job[], jobIndex: number): Job[] => [jobs[jobIndex], ...jobs.filter((_, i) => i !== jobIndex)]

/** Dokąd prowadzi dojazd zadania (pierwsza jazda). */
export function approachTarget(job: Job): LngLat {
  return phaseEndPos(firstDrive(job))
}

/** Dotychczasowy dojazd zadania, już przeliczony dla pojazdu. */
function approachRoute(job: Job): Route | null {
  return firstDrive(job).route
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

/** Zadanie ułożone od nowa od chwili `startAt`, z dojazdem `approach` (już dla pojazdu) i czasem pracy kierowcy `hos`. */
export function retimeJob(job: Job, startAt: number, approach: Route, order: OrderTimes | null, hos: Hos | null = null): Job {
  const start = approach.coords[0]
  if (job.kind === 'order') {
    if (!order) throw new Error('Brak zlecenia dla zadania')
    return { ...job, phases: orderPhases(startAt, start, order, approach, transportRoute(job), hos, !!job.departOnTime) }
  }
  const legs: Leg[] = [{ kind: 'drive', label: firstDrive(job).label, route: approach }]
  if (job.kind === 'return' && job.restAtEnd) legs.push(BASE_REST)
  return { ...job, phases: buildPhases(startAt, start, legs, hos) }
}

/** Odpoczynek w bazie na końcu powrotu (`Job.restAtEnd`). */
export const BASE_REST: Leg = { kind: 'rest', label: 'w bazie' }

/**
 * Kolejka pojazdu: pierwsze `keep` zadań bez zmian, potem `tail` ułożone od nowa jedno po drugim.
 * `approaches[i]` to dojazd zadania `tail[i]` (już dla pojazdu), zgodny z `approachNeeds`.
 * `hos` to zapisany czas pracy kierowcy pojazdu (null = bez przerw i odpoczynków).
 */
export function rebuildQueue(
  v: Vehicle,
  keep: number,
  tail: Job[],
  approaches: Route[],
  orderOf: (id: string) => OrderTimes | null,
  now: number,
  hos: Hos | null = null,
): Job[] {
  const jobs = v.jobs.slice(0, keep)
  for (let i = 0; i < tail.length; i++) {
    const at = queueEnd({ ...v, jobs }, now).at
    const job = tail[i]
    const h = hos && hosAt(hos, jobs, at)
    jobs.push(retimeJob(job, at, approaches[i], job.orderId ? orderOf(job.orderId) : null, h))
  }
  return jobs
}
