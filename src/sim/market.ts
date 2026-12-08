import { TOWNS, type Town } from '../data/places'
import { adById } from './ads'
import { cargoOf } from './cargo'
import { haversineM } from './geo'
import { type LoadTier, offerPrice } from './money'
import { ROAD_FACTOR, ceilHour, intoWorkHours, pick, pickDestination, pointIn, rushBonus, rushHourFactor, rushTerms, stop, townWeight } from './offerGen'
import { hashSeed, mulberry32, poisson, weightedPick } from './rng'
import type { Offer, Reach } from './types'

export { HUB_FACTOR, REACH_NAMES, townWeight } from './offerGen'

/**
 * Giełda zleceń. Oferty z każdego 5-minutowego odcinka czasu wynikają z ziarna gry
 * i numeru odcinka, więc giełdę w dowolnej chwili da się odtworzyć bez zapisywania jej.
 */

export const SLOT_MS = 5 * 60_000
const H = 3_600_000
/** Najdłuższy czas życia oferty; starszych odcinków nie trzeba liczyć. */
export const MAX_LIFE_MS = 24 * H
const MAX_PER_SLOT = 128

/** Średnio tyle ofert na odcinek w szczycie (dzień roboczy, przedpołudnie): ok. 6,5 tys. na dobę. */
const PEAK_PER_SLOT = 48
/** Natężenie wg godziny (0–23), 1 = szczyt. */
const HOUR_FACTOR = [
  0.08, 0.05, 0.05, 0.05, 0.1, 0.25, 0.55, 0.85, 1, 1, 1, 0.95, 0.9, 0.85, 0.8, 0.7, 0.6, 0.45, 0.35, 0.25, 0.2, 0.15,
  0.12, 0.1,
]
/** Natężenie wg dnia tygodnia (0 = niedziela). */
const DAY_FACTOR = [0.25, 1, 1, 1, 1, 0.95, 0.45]

/** Średnia liczba nowych ofert w odcinku zaczynającym się o `t`. */
export function marketRate(t: number): number {
  const d = new Date(t)
  return PEAK_PER_SLOT * HOUR_FACTOR[d.getHours()] * DAY_FACTOR[d.getDay()]
}

/**
 * Segmenty giełdy: każdy ma własny udział, więc flota jednego rodzaju (same busy,
 * same firanki) ma z czego wybierać. Busy wożą głównie blisko, zestawy dalej.
 */
const SEGMENT_SHARE: Record<LoadTier, number> = { van: 0.25, rigid: 0.27, full: 0.48 }
const SEGMENT_REACH: Record<LoadTier, [number, number, number]> = {
  van: [0.5, 0.35, 0.15],
  rigid: [0.4, 0.4, 0.2],
  full: [0.25, 0.35, 0.4],
}
/** Czas załadunku i rozładunku w minutach. */
const SEGMENT_HANDLING_MIN: Record<LoadTier, number[]> = { van: [15, 20, 30], rigid: [20, 30, 45], full: [30, 45, 60] }
const SEGMENTS = Object.keys(SEGMENT_SHARE) as LoadTier[]

export function makeOffer(id: string, no: number, publishedAt: number, rand: () => number, towns: Town[] = TOWNS, rush = false): Offer {
  const segment = weightedPick(SEGMENTS, SEGMENTS.map((s) => SEGMENT_SHARE[s]), rand)
  let reach = weightedPick<Reach>(['local', 'regional', 'national'], SEGMENT_REACH[segment], rand)
  const a = weightedPick(towns, towns.map(townWeight), rand)
  let b = pickDestination(a, reach, towns, rand)
  if (!b) {
    reach = 'national'
    b = pickDestination(a, reach, towns, rand) ?? a
  }
  const from = pointIn(a, rand)
  let to = pointIn(b, rand)
  // Kurs po mieście: punkty co najmniej 2 km od siebie.
  for (let i = 0; i < 10 && a.id === b.id && haversineM(from, to) < 2000; i++) to = pointIn(b, rand)
  const estKm = Math.max(2, Math.round((haversineM(from, to) / 1000) * ROAD_FACTOR))

  const types = cargoOf(segment)
  const cargo = weightedPick(types, types.map((c) => c.w), rand)
  const weightKg = Math.round((cargo.minKg + rand() * (cargo.maxKg - cargo.minKg)) / 100) * 100
  const pallets = cargo.kgPerPallet ? Math.min(33, Math.ceil(weightKg / cargo.kgPerPallet)) : 0
  const loadS = pick(SEGMENT_HANDLING_MIN[segment], rand) * 60
  const unloadS = pick(SEGMENT_HANDLING_MIN[segment], rand) * 60

  const driveH = estKm / 55 + (loadS + unloadS) / 3600
  let loadFrom: number, loadTo: number, deliverBy: number, price: number, expiresAt: number
  let bonus = 0
  if (rush) {
    // Ładunek od ręki: załadunek za chwilę, krótki termin, dopłata za pilność.
    const t = rushTerms(publishedAt, rand)
    ;({ loadFrom, loadTo, expiresAt } = t)
    deliverBy = ceilHour(loadTo + (driveH + pick([1, 2, 4], rand)) * H)
    const base = offerPrice({ weightKg, pallets, bodies: cargo.bodies, estKm }, rand() * 2 - 1)
    bonus = rushBonus(base, t.share)
    price = base + bonus
  } else {
    // Zwykle na dziś lub jutro, czasem 2–3 dni naprzód.
    const r = rand()
    const leadH = r < 0.35 ? 1 + rand() * 4 : r < 0.8 ? 5 + rand() * 23 : 28 + rand() * 44
    loadFrom = intoWorkHours(ceilHour(publishedAt + leadH * H), rand)
    loadTo = loadFrom + pick([2, 3, 4, 6, 8], rand) * H
    deliverBy = ceilHour(loadTo + (driveH + pick([1, 2, 4, 6, 12], rand)) * H)

    // Stawka ±15% wokół rynkowej; lepsze oferty szybciej „bierze ktoś inny”.
    const noise = rand() * 2 - 1
    price = offerPrice({ weightKg, pallets, bodies: cargo.bodies, estKm }, noise)
    const lifeFactor = 1 - noise * 0.4

    // Większość ofert schodzi z rynku szybko, nieliczne wiszą długo. Oferta z odległym
    // załadunkiem może wisieć dłużej (np. wystawiona wieczorem na rano wisi całą noc).
    const lastMoment = Math.min(publishedAt + MAX_LIFE_MS, loadTo - 30 * 60_000)
    const lifeMs = 20 * 60_000 + rand() ** 2 * lifeFactor * Math.max(0, lastMoment - publishedAt - 20 * 60_000)
    expiresAt = Math.min(publishedAt + lifeMs, lastMoment)
  }

  return {
    id,
    no,
    from: stop(a, from),
    to: stop(b, to),
    reach,
    estKm,
    cargo: cargo.name,
    bodies: cargo.bodies,
    weightKg,
    pallets,
    price,
    loadS,
    unloadS,
    loadFrom,
    loadTo,
    deliverBy,
    publishedAt,
    expiresAt,
    ...(bonus ? { rush: bonus } : {}),
  }
}

/** Pilne oferty (ładunek od ręki) w szczycie: ok. 4% giełdy, ok. 350 na dobę w całym kraju (w nocy też). */
const RUSH_PER_SLOT = 2

/** Oferty opublikowane w odcinku `slot` (czas od `slot * SLOT_MS`). */
export function slotOffers(seed: number, slot: number, towns: Town[] = TOWNS): Offer[] {
  const rand = mulberry32(hashSeed(seed, slot))
  const start = slot * SLOT_MS
  const n = Math.min(MAX_PER_SLOT, poisson(marketRate(start), rand))
  const offers: Offer[] = []
  for (let i = 0; i < n; i++) {
    const publishedAt = start + Math.floor(rand() * SLOT_MS)
    offers.push(makeOffer(`${slot}-${i}`, (slot * MAX_PER_SLOT + i) % 100_000, publishedAt, rand, towns))
  }
  // Pilne: o każdej porze, osobny strumień losowań, żeby nie ruszać zwykłych ofert. Numery jak zwykłe (zakres giełdy).
  const d = new Date(start)
  const rr = mulberry32(hashSeed(seed ^ 0x7a5c, slot))
  const m = Math.min(16, poisson(RUSH_PER_SLOT * rushHourFactor(HOUR_FACTOR[d.getHours()]) * DAY_FACTOR[d.getDay()], rr))
  for (let i = 0; i < m; i++) {
    const publishedAt = start + Math.floor(rr() * SLOT_MS)
    offers.push(makeOffer(`${slot}-r${i}`, (slot * MAX_PER_SLOT + n + i) % 100_000, publishedAt, rr, towns, true))
  }
  return offers
}

const cache = new Map<string, Offer[]>()
function cachedSlot(seed: number, slot: number): Offer[] {
  const key = `${seed}:${slot}`
  let offers = cache.get(key)
  if (!offers) {
    offers = slotOffers(seed, slot)
    cache.set(key, offers)
    if (cache.size > 600) cache.delete(cache.keys().next().value!)
  }
  return offers
}

/** Oferty widoczne na giełdzie w chwili `now`, bez tych, które gracz już wziął. */
export function activeOffers(seed: number, now: number, taken: ReadonlySet<string> = new Set()): Offer[] {
  const first = Math.floor((now - MAX_LIFE_MS) / SLOT_MS)
  const last = Math.floor(now / SLOT_MS)
  const out: Offer[] = []
  for (let s = first; s <= last; s++) {
    for (const o of cachedSlot(seed, s)) {
      if (o.publishedAt <= now && now < o.expiresAt && !taken.has(o.id)) out.push(o)
    }
  }
  return out
}

/** Oferta o danym id (także już zdjęta z giełdy); ogłoszenia (id „a…”) też. */
export function offerById(seed: number, id: string): Offer | null {
  if (id.startsWith('a')) return adById(seed, id)
  const slot = Number(id.split('-')[0])
  if (!Number.isFinite(slot)) return null
  return cachedSlot(seed, slot).find((o) => o.id === id) ?? null
}

export const isOnMarket = (o: Offer, now: number) => o.publishedAt <= now && now < o.expiresAt
