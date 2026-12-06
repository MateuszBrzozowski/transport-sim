import type { QueueEnd } from './job'
import { type Fuel, fuelFor, latePenalty } from './money'
import type { LngLat, Offer, Trailer, Vehicle } from './types'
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
  arriveA: number
  loadStart: number
  unloadStart: number
  unloadEnd: number
  lateLoad: boolean
  lateDelivery: boolean
  /** Ile czasu pojazd czeka na okno załadunku (ms). */
  waitMs: number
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

export function planChain(v: Vehicle, trailer: Trailer | null, start: QueueEnd, offers: Offer[]): Chain {
  const cap = capacityOf(v, trailer)
  const withTrailer = !!trailer
  let t = start.at
  let pos = start.pos
  let place = start.locName
  const steps: ChainStep[] = []
  const totals = { price: 0, fuel: 0, penalty: 0, profit: 0, emptyKm: 0, loadedKm: 0, late: 0 }

  for (const offer of offers) {
    const problem = cannotCarry(cap, offer)
    const emptyM = estRoadM(pos, offer.from.pos)
    const arriveA = t + estDriveMsFor(v, emptyM)
    const loadStart = Math.max(arriveA, offer.loadFrom)
    const unloadStart = loadStart + offer.loadS * 1000 + estDriveMsFor(v, offer.estKm * 1000)
    const unloadEnd = unloadStart + offer.unloadS * 1000
    const fuel = fuelFor(v, withTrailer, emptyM + offer.estKm * 1000)
    const penalty = latePenalty(offer.price, offer.deliverBy, unloadStart)
    const step: ChainStep = {
      offer,
      problem,
      emptyM,
      arriveA,
      loadStart,
      unloadStart,
      unloadEnd,
      lateLoad: loadStart > offer.loadTo,
      lateDelivery: unloadStart > offer.deliverBy,
      waitMs: loadStart - arriveA,
      fuel,
      penalty,
      profit: offer.price - fuel.cost - penalty,
    }
    steps.push(step)
    if (problem) continue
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
