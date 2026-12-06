import { TOWNS, type Town } from '../data/places'
import { cargoOf } from './cargo'
import { haversineM } from './geo'
import { type LoadTier, offerPrice } from './money'
import { hashSeed, mulberry32, poisson, weightedPick } from './rng'
import type { LngLat, Offer, Reach, Stop } from './types'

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

export const REACH_NAMES: Record<Reach, string> = { local: 'lokalny', regional: 'regionalny', national: 'krajowy' }
/** Granice zasięgu w km w linii prostej. */
const REACH_KM: Record<Reach, [number, number]> = { local: [0, 30], regional: [30, 150], national: [150, 2000] }
/** Drogi są dłuższe niż linia prosta. */
const ROAD_FACTOR = 1.25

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
function pointIn(town: Town, rand: () => number): LngLat {
  const rKm = (1.5 + Math.sqrt(town.pop) / 110) * Math.sqrt(rand())
  const angle = rand() * 2 * Math.PI
  const lat = town.pos[1] + (rKm * Math.sin(angle)) / 111.32
  const lng = town.pos[0] + (rKm * Math.cos(angle)) / (111.32 * Math.cos((town.pos[1] * Math.PI) / 180))
  return [+lng.toFixed(5), +lat.toFixed(5)]
}

const stop = (town: Town, pos: LngLat): Stop => ({ townId: town.id, name: town.name, pos })

/** Pełna godzina nie wcześniej niż `t`. */
function ceilHour(t: number): number {
  const d = new Date(t)
  if (d.getMinutes() || d.getSeconds() || d.getMilliseconds()) d.setHours(d.getHours() + 1, 0, 0, 0)
  return d.getTime()
}

/** Załadunki zaczynają się w godzinach 6–18. */
function intoWorkHours(t: number, rand: () => number): number {
  const d = new Date(t)
  if (d.getHours() < 6) d.setHours(6, 0, 0, 0)
  else if (d.getHours() >= 18) {
    d.setDate(d.getDate() + 1)
    d.setHours(6 + Math.floor(rand() * 4), 0, 0, 0)
  }
  return d.getTime()
}

/** Miejscowość B dla danego zasięgu albo null, gdy w tym zasięgu nic nie ma. */
function pickDestination(a: Town, reach: Reach, towns: Town[], rand: () => number): Town | null {
  const [min, max] = REACH_KM[reach]
  const candidates = towns.filter((t) => {
    if (t.id === a.id) return false
    const km = haversineM(a.pos, t.pos) / 1000
    return km >= min && km < max
  })
  if (reach === 'local' && (candidates.length === 0 || rand() < 0.5)) return a
  if (candidates.length === 0) return null
  return weightedPick(candidates, candidates.map(townWeight), rand)
}

const pick = <T>(xs: T[], rand: () => number) => xs[Math.floor(rand() * xs.length)]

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

export function makeOffer(id: string, no: number, publishedAt: number, rand: () => number, towns: Town[] = TOWNS): Offer {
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

  // Zwykle na dziś lub jutro, czasem 2–3 dni naprzód.
  const r = rand()
  const leadH = r < 0.35 ? 1 + rand() * 4 : r < 0.8 ? 5 + rand() * 23 : 28 + rand() * 44
  const loadFrom = intoWorkHours(ceilHour(publishedAt + leadH * H), rand)
  const loadTo = loadFrom + pick([2, 3, 4, 6, 8], rand) * H
  const driveH = estKm / 55 + (loadS + unloadS) / 3600
  const deliverBy = ceilHour(loadTo + (driveH + pick([1, 2, 4, 6, 12], rand)) * H)

  // Stawka ±15% wokół rynkowej; lepsze oferty szybciej „bierze ktoś inny”.
  const noise = rand() * 2 - 1
  const price = offerPrice({ weightKg, pallets, bodies: cargo.bodies, estKm }, noise)
  const lifeFactor = 1 - noise * 0.4

  // Większość ofert schodzi z rynku szybko, nieliczne wiszą długo. Oferta z odległym
  // załadunkiem może wisieć dłużej (np. wystawiona wieczorem na rano wisi całą noc).
  const lastMoment = Math.min(publishedAt + MAX_LIFE_MS, loadTo - 30 * 60_000)
  const lifeMs = 20 * 60_000 + rand() ** 2 * lifeFactor * Math.max(0, lastMoment - publishedAt - 20 * 60_000)
  const expiresAt = Math.min(publishedAt + lifeMs, lastMoment)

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
  }
}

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

/** Oferta o danym id (także już zdjęta z giełdy). */
export function offerById(seed: number, id: string): Offer | null {
  const slot = Number(id.split('-')[0])
  if (!Number.isFinite(slot)) return null
  return cachedSlot(seed, slot).find((o) => o.id === id) ?? null
}

export const isOnMarket = (o: Offer, now: number) => o.publishedAt <= now && now < o.expiresAt
