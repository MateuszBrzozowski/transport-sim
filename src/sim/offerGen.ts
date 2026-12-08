import type { Town } from '../data/places'
import { haversineM } from './geo'
import { weightedPick } from './rng'
import type { LngLat, Reach, Stop } from './types'

/** Wspólne kawałki generatorów ofert: giełdy (`market.ts`) i ogłoszeń (`ads.ts`). */

export const REACH_NAMES: Record<Reach, string> = { local: 'lokalny', regional: 'regionalny', national: 'krajowy' }
/** Granice zasięgu w km w linii prostej. */
export const REACH_KM: Record<Reach, [number, number]> = { local: [0, 30], regional: [30, 150], national: [150, 2000] }
/** Drogi są dłuższe niż linia prosta. */
export const ROAD_FACTOR = 1.25

/**
 * Węzły logistyczne (centra dystrybucyjne, porty, skrzyżowania autostrad) generują
 * więcej ładunków, niż wynikałoby z liczby mieszkańców.
 */
export const HUB_FACTOR: Record<string, number> = {
  strykow: 12,
  blonie: 4,
  lodz: 2,
  warszawa: 1.5,
  pruszkow: 2.5,
  poznan: 1.8,
  wroclaw: 1.8,
  katowice: 1.5,
  gliwice: 2,
  sosnowiec: 1.3,
  gdansk: 1.5,
  gdynia: 2,
  szczecin: 1.3,
}

export const townWeight = (t: Town) => t.pop ** 0.7 * (HUB_FACTOR[t.id] ?? 1)

/** Losowy punkt w obrębie miejscowości; promień rośnie z liczbą mieszkańców. */
export function pointIn(town: Town, rand: () => number): LngLat {
  const rKm = (1.5 + Math.sqrt(town.pop) / 110) * Math.sqrt(rand())
  const angle = rand() * 2 * Math.PI
  const lat = town.pos[1] + (rKm * Math.sin(angle)) / 111.32
  const lng = town.pos[0] + (rKm * Math.cos(angle)) / (111.32 * Math.cos((town.pos[1] * Math.PI) / 180))
  return [+lng.toFixed(5), +lat.toFixed(5)]
}

export const stop = (town: Town, pos: LngLat): Stop => ({ townId: town.id, name: town.name, pos })

/** Pełna godzina nie wcześniej niż `t`. */
export function ceilHour(t: number): number {
  const d = new Date(t)
  if (d.getMinutes() || d.getSeconds() || d.getMilliseconds()) d.setHours(d.getHours() + 1, 0, 0, 0)
  return d.getTime()
}

/** Załadunki zaczynają się w godzinach 6–18. */
export function intoWorkHours(t: number, rand: () => number): number {
  const d = new Date(t)
  if (d.getHours() < 6) d.setHours(6, 0, 0, 0)
  else if (d.getHours() >= 18) {
    d.setDate(d.getDate() + 1)
    d.setHours(6 + Math.floor(rand() * 4), 0, 0, 0)
  }
  return d.getTime()
}

/** Miejscowość B dla danego zasięgu albo null, gdy w tym zasięgu nic nie ma. `weight` waży miejscowości. */
export function pickDestination(a: Town, reach: Reach, towns: Town[], rand: () => number, weight: (t: Town) => number = townWeight): Town | null {
  const [min, max] = REACH_KM[reach]
  const candidates = towns.filter((t) => {
    if (t.id === a.id) return false
    const km = haversineM(a.pos, t.pos) / 1000
    return km >= min && km < max
  })
  if (reach === 'local' && (candidates.length === 0 || rand() < 0.5)) return a
  if (candidates.length === 0) return null
  return weightedPick(candidates, candidates.map(weight), rand)
}

export const pick = <T>(xs: T[], rand: () => number) => xs[Math.floor(rand() * xs.length)]

/**
 * Pilne zlecenia (ładunek od ręki): załadunek za 0,5–2,5 h, ogłoszenie wisi 20–60 min, stawka wyższa o 10–40%
 * (`Offer.rush` = dopłata w zł, już w `price`). Pojawiają się tylko na bieżąco, więc nie da się ich zaplanować
 * z wyprzedzeniem: nagradzają gracza, który zagląda do gry na bieżąco. Pojawiają się o każdej porze (w nocy rzadziej),
 * bo gracz może zacząć grać o dowolnej godzinie. Im wyższa dopłata, tym szybciej ktoś je bierze.
 */
/** Natężenie pilnych zleceń wg godziny: jak zwykłych, ale w nocy nie mniej niż 40% szczytu. */
export const rushHourFactor = (hourFactor: number) => Math.max(0.4, hourFactor)
export const RUSH_SHARE: [number, number] = [0.1, 0.4]
const RUSH_H = 3_600_000

/** Kwadrans nie wcześniej niż `t`. */
const ceilQuarter = (t: number) => Math.ceil(t / (15 * 60_000)) * 15 * 60_000

/** Terminy pilnego zlecenia: okno załadunku, udział dopłaty w stawce i koniec wiszenia. */
export function rushTerms(publishedAt: number, rand: () => number): { loadFrom: number; loadTo: number; share: number; expiresAt: number } {
  const loadFrom = ceilQuarter(publishedAt + (0.5 + rand() * 2) * RUSH_H)
  const loadTo = loadFrom + pick([1, 2, 3], rand) * RUSH_H
  const span = RUSH_SHARE[1] - RUSH_SHARE[0]
  const share = RUSH_SHARE[0] + rand() * span
  const k = (share - RUSH_SHARE[0]) / span
  const lifeMs = (60 - 30 * k - 10 * rand()) * 60_000
  return { loadFrom, loadTo, share, expiresAt: Math.min(publishedAt + lifeMs, loadTo - 30 * 60_000) }
}

/** Dopłata za pilność w zł (zaokrąglona do 10 zł, co najmniej 50 zł). */
export const rushBonus = (price: number, share: number) => Math.max(50, Math.round((price * share) / 10) * 10)
