import { type Hos, advance, idleUntil, planDrive, readyAt, restBeforeWork } from './hos'
import type { QueueEnd } from './job'
import { type Fuel, fuelFor, latePenalty } from './money'
import type { LngLat, Offer, Route, Trailer, Vehicle } from './types'
import { ARRIVE_EARLY_MS } from './queue'
import { capacityOf, cannotCarry, estDriveMsFor, estRoadM, routeFor } from './vehicles'

/**
 * Szacunkowy plan dnia jednego pojazdu dla listy ofert (koszyk na giełdzie).
 * Bez pytania serwera tras: odległości z linii prostej × współczynnik, km kursu z oferty.
 * Z `routes` (przycisk „Sprawdź dokładnie”) odcinki, dla których jest trasa, liczą się z niej.
 */

/** Trasa z serwera między punktami (surowa, jak z OSRM), jeśli już ją mamy. */
export type RouteLookup = (a: LngLat, b: LngLat) => Route | null

/** Klucz odcinka do pamięci tras. */
export const legKey = (a: LngLat, b: LngLat) => `${a[0]},${a[1]};${b[0]},${b[1]}`

/** Odcinki, które trzeba policzyć dokładnie: dojazdy i kursy w kolejności planu (bez stania w miejscu). */
export function chainLegs(start: LngLat, chain: Chain): [LngLat, LngLat][] {
  const legs: [LngLat, LngLat][] = []
  let pos = start
  for (const s of chain.steps) {
    if (s.problem) continue
    if (s.emptyM >= 500) legs.push([pos, s.offer.from.pos])
    legs.push([s.offer.from.pos, s.offer.to.pos])
    pos = s.offer.to.pos
  }
  return legs
}

export interface ChainStep {
  offer: Offer
  /** Pojazd tego nie przewiezie (wtedy krok jest pomijany w planie). */
  problem: string | null
  /** Pusty dojazd do A (m). */
  emptyM: number
  /** Wyjazd do A (przy „tak, żeby zdążyć” później niż koniec poprzedniego kursu). */
  departAt: number
  /** Postój przed wyjazdem (ms): ile pojazd stoi po poprzednim kursie, zanim ruszy. */
  holdMs: number
  arriveA: number
  loadStart: number
  unloadStart: number
  unloadEnd: number
  lateLoad: boolean
  lateDelivery: boolean
  /** Ile czasu pojazd czeka na okno załadunku (ms). */
  waitMs: number
  /** Ile czasu zajmą przerwy i odpoczynki kierowcy w tym kursie (ms). */
  restMs: number
  fuel: Fuel
  penalty: number
  /** Stawka − koszty jazdy (paliwo, drogi i serwis, z dojazdem) − kara. */
  profit: number
  /** Oba odcinki (dojazd i kurs) policzone z prawdziwych tras. */
  exact: boolean
}

export interface Chain {
  steps: ChainStep[]
  /** Gdzie i kiedy pojazd skończy ostatni wykonalny kurs; `hos`: czas pracy kierowcy w tej chwili. */
  end: { at: number; pos: LngLat; place: string; hos: Hos | null }
  /** `fuel`: koszty jazdy razem (paliwo, drogi i serwis). */
  totals: { price: number; fuel: number; penalty: number; profit: number; emptyKm: number; loadedKm: number; late: number }
}

/** Jazda z przerwami kierowcy: kiedy się skończy i ile trwały postoje. */
function drive(h: Hos | null, t: number, ms: number): { h: Hos | null; end: number; restMs: number; leadMs: number } {
  if (!h) return { h, end: t + ms, restMs: 0, leadMs: 0 }
  const plan = planDrive(idleUntil(h, t), ms)
  const restMs = plan.rests.reduce((sum, r) => sum + r.ms, 0)
  // Odpoczynek przed ruszeniem (kierowca jeszcze śpi): wyjazd wcześniej niż po nim nic nie da.
  const leadMs = plan.rests[0]?.atMs === 0 ? plan.rests[0].ms : 0
  return { h: plan.end, end: t + ms + restMs, restMs, leadMs }
}

/** Praca (załadunek, rozładunek) po ewentualnym odpoczynku: kiedy się zacznie. */
function work(h: Hos | null, t: number, ms: number): { h: Hos | null; start: number; restMs: number } {
  if (!h) return { h, start: t, restMs: 0 }
  let cur = idleUntil(h, t)
  const need = restBeforeWork(cur, ms)
  const restMs = need ? readyAt(cur, ms) - cur.at : 0
  cur = advance(cur, restMs, 'idle')
  return { h: advance(cur, ms, 'work'), start: t + restMs, restMs }
}

/**
 * Dojazd do A. Z `onTime` pojazd stoi i rusza tak, żeby być na miejscu `ARRIVE_EARLY_MS` przed oknem
 * (jak `orderPhases`); postój przed wyjazdem jest odpoczynkiem kierowcy.
 */
function approach(h: Hos | null, t: number, ms: number, loadFrom: number, onTime: boolean) {
  const direct = { depart: t, ...drive(h, t, ms) }
  const target = loadFrom - ARRIVE_EARLY_MS
  const early = target - direct.end
  if (!onTime || early <= 0) return direct
  let depart = t + direct.leadMs + early
  let best = direct
  for (let i = 0; i < 5; i++) {
    best = { depart, ...drive(h, depart, ms) }
    const over = best.end - target
    if (over <= 0 || depart <= t) break
    depart = Math.max(t, depart - over)
  }
  return best
}

/**
 * `hos`: czas pracy kierowcy na początku planu (null = bez przerw i odpoczynków).
 * `onTime`: wyjazd „tak, żeby zdążyć” zamiast „od razu” (jak przy przydziale).
 */
export function planChain(
  v: Vehicle,
  trailer: Trailer | null,
  start: QueueEnd,
  offers: Offer[],
  hos: Hos | null = null,
  onTime = false,
  routes: RouteLookup | null = null,
): Chain {
  const leg = (a: LngLat, b: LngLat, estM: number) => {
    const r = estM >= 500 ? routes?.(a, b) : null
    if (r) return { m: r.distanceM, ms: routeFor(v, r).durationS * 1000, exact: true }
    return { m: estM, ms: estDriveMsFor(v, estM), exact: estM < 500 }
  }
  const cap = capacityOf(v, trailer)
  const withTrailer = !!trailer
  let t = start.at
  let pos = start.pos
  let place = start.locName
  const steps: ChainStep[] = []
  const totals = { price: 0, fuel: 0, penalty: 0, profit: 0, emptyKm: 0, loadedKm: 0, late: 0 }

  let h = hos
  for (const offer of offers) {
    const problem = cannotCarry(cap, offer)
    const empty = leg(pos, offer.from.pos, estRoadM(pos, offer.from.pos))
    const loaded = leg(offer.from.pos, offer.to.pos, offer.estKm * 1000)
    const emptyM = empty.m
    const toA = approach(h, t, empty.ms, offer.loadFrom, onTime)
    const arriveA = toA.end
    const load = work(toA.h, Math.max(arriveA, offer.loadFrom), offer.loadS * 1000)
    const loadStart = load.start
    const toB = drive(load.h, loadStart + offer.loadS * 1000, loaded.ms)
    const unload = work(toB.h, toB.end, offer.unloadS * 1000)
    const unloadStart = unload.start
    const unloadEnd = unloadStart + offer.unloadS * 1000
    const fuel = fuelFor(v, withTrailer, emptyM + loaded.m)
    const penalty = latePenalty(offer.price, offer.deliverBy, unloadStart)
    const step: ChainStep = {
      offer,
      problem,
      emptyM,
      departAt: toA.depart,
      holdMs: toA.depart - t,
      arriveA,
      loadStart,
      unloadStart,
      unloadEnd,
      lateLoad: loadStart > offer.loadTo,
      lateDelivery: unloadStart > offer.deliverBy,
      waitMs: Math.max(0, offer.loadFrom - arriveA),
      restMs: toA.restMs + load.restMs + toB.restMs + unload.restMs,
      fuel,
      penalty,
      profit: offer.price - fuel.total - penalty,
      exact: empty.exact && loaded.exact,
    }
    steps.push(step)
    if (problem) continue
    h = unload.h
    t = unloadEnd
    pos = offer.to.pos
    place = offer.to.name
    totals.price += offer.price
    totals.fuel += fuel.total
    totals.penalty += penalty
    totals.profit += step.profit
    totals.emptyKm += emptyM / 1000
    totals.loadedKm += loaded.m / 1000
    if (step.lateLoad || step.lateDelivery) totals.late++
  }
  return { steps, end: { at: t, pos, place, hos: h }, totals }
}

/** Zapas poniżej tego to „na styk”: szacunek z linii prostej może się mylić o kilkanaście procent. */
export const TIGHT_MS = 45 * 60_000
export const isTight = (margin: number) => margin >= 0 && margin < TIGHT_MS

/** Czy pojazd zdąży z kursem: `cannot` (nie przewiezie), `late` (po oknie albo terminie), `tight` (na styk), `ok`. */
export type StepFit = 'ok' | 'tight' | 'late' | 'cannot'

export function stepFit(s: ChainStep): StepFit {
  if (s.problem) return 'cannot'
  if (s.lateLoad || s.lateDelivery) return 'late'
  if (isTight(s.offer.loadTo - s.loadStart) || isTight(s.offer.deliverBy - s.unloadStart)) return 'tight'
  return 'ok'
}

/** Punkt startu kolejnego kursu: koniec kolejki pojazdu, a po nim kursy `before` (koszyk). */
export interface NextStart {
  start: QueueEnd
  hos: Hos | null
  /** Ile kursów z `before` pojazd przewiezie przed nim. */
  after: number
}

export function nextStart(v: Vehicle, trailer: Trailer | null, start: QueueEnd, hos: Hos | null, before: Offer[], onTime = false): NextStart {
  if (!before.length) return { start, hos, after: 0 }
  const chain = planChain(v, trailer, start, before, hos, onTime)
  const after = chain.steps.filter((s) => !s.problem).length
  const end = chain.end
  return { start: { ...start, at: end.at, pos: end.pos, locName: end.place, atBase: after ? false : start.atBase }, hos: end.hos, after }
}

/** Szacunek jednego kursu od punktu startu (kolumna „dla pojazdu” na giełdzie). */
export const stepFrom = (v: Vehicle, trailer: Trailer | null, from: NextStart, offer: Offer, onTime = false): ChainStep =>
  planChain(v, trailer, from.start, [offer], from.hos, onTime).steps[0]
