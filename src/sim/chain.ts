import { type Hos, advance, idleUntil, planDrive, restBeforeWork, restLength } from './hos'
import type { QueueEnd } from './job'
import { type Fuel, fuelFor, latePenalty } from './money'
import type { LngLat, Offer, Trailer, Vehicle } from './types'
import { ARRIVE_EARLY_MS } from './queue'
import { capacityOf, cannotCarry, estDriveMsFor, estRoadM } from './vehicles'

/**
 * Szacunkowy plan dnia jednego pojazdu dla listy ofert (koszyk na giełdzie).
 * Bez pytania serwera tras: odległości z linii prostej × współczynnik, km kursu z oferty.
 */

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
  /** Stawka − paliwo (z dojazdem) − kara. */
  profit: number
}

export interface Chain {
  steps: ChainStep[]
  /** Gdzie i kiedy pojazd skończy ostatni wykonalny kurs. */
  end: { at: number; pos: LngLat; place: string }
  totals: { price: number; fuel: number; penalty: number; profit: number; emptyKm: number; loadedKm: number; late: number }
}

/** Jazda z przerwami kierowcy: kiedy się skończy i ile trwały postoje. */
function drive(h: Hos | null, t: number, ms: number): { h: Hos | null; end: number; restMs: number } {
  if (!h) return { h, end: t + ms, restMs: 0 }
  const plan = planDrive(idleUntil(h, t), ms)
  const restMs = plan.rests.reduce((sum, r) => sum + r.ms, 0)
  return { h: plan.end, end: t + ms + restMs, restMs }
}

/** Praca (załadunek, rozładunek) po ewentualnym odpoczynku: kiedy się zacznie. */
function work(h: Hos | null, t: number, ms: number): { h: Hos | null; start: number; restMs: number } {
  if (!h) return { h, start: t, restMs: 0 }
  let cur = idleUntil(h, t)
  const need = restBeforeWork(cur, ms)
  const restMs = need ? restLength(cur, need) : 0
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
  let depart = t + early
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
): Chain {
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
    const emptyM = estRoadM(pos, offer.from.pos)
    const toA = approach(h, t, estDriveMsFor(v, emptyM), offer.loadFrom, onTime)
    const arriveA = toA.end
    const load = work(toA.h, Math.max(arriveA, offer.loadFrom), offer.loadS * 1000)
    const loadStart = load.start
    const toB = drive(load.h, loadStart + offer.loadS * 1000, estDriveMsFor(v, offer.estKm * 1000))
    const unload = work(toB.h, toB.end, offer.unloadS * 1000)
    const unloadStart = unload.start
    const unloadEnd = unloadStart + offer.unloadS * 1000
    const fuel = fuelFor(v, withTrailer, emptyM + offer.estKm * 1000)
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
      profit: offer.price - fuel.cost - penalty,
    }
    steps.push(step)
    if (problem) continue
    h = unload.h
    t = unloadEnd
    pos = offer.to.pos
    place = offer.to.name
    totals.price += offer.price
    totals.fuel += fuel.cost
    totals.penalty += penalty
    totals.profit += step.profit
    totals.emptyKm += emptyM / 1000
    totals.loadedKm += offer.estKm
    if (step.lateLoad || step.lateDelivery) totals.late++
  }
  return { steps, end: { at: t, pos, place }, totals }
}
