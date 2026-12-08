import { TOWNS, type Town, townById } from '../data/places'
import { offerPrice } from './money'
import { ROAD_FACTOR, ceilHour, intoWorkHours, pick, pickDestination, pointIn, rushBonus, rushHourFactor, rushTerms, stop } from './offerGen'
import { hashSeed, mulberry32, poisson, weightedPick } from './rng'
import type { Offer, Reach } from './types'
import type { Body } from './vehicles'
import { haversineM } from './geo'

/**
 * Ogłoszenia: „symulacja” lokalnych portali z ogłoszeniami transportowymi (docs/rozwoj.md).
 * Druga giełda dla małych firm: głównie busy i solówki, przewaga kursów lokalnych i regionalnych,
 * dają je osoby prywatne i małe firmy. Ogłoszenia wiszą dłużej niż oferty giełdy, mają szersze okna
 * i często dłuższy załadunek (wnoszenie). Jak giełda: wynikają z ziarna i czasu, nie są zapisywane.
 * Id ogłoszenia zaczyna się od „a” (`offerById` w `market.ts` rozpoznaje je po tym).
 *
 * Trzy warstwy (portale lokalne pokazują to, co blisko):
 * - cały kraj (`a{slot}-{i}`): rzadko, po równo;
 * - okolice bazy (`ab{slot}.{miasto}.{i}`): gęsto, kursy lokalne i regionalne;
 * - okolice pojazdu (`av{slot}.{miasto}.{baza}.{i}`): tam, gdzie pojazd stoi albo skończy kolejkę; część jedzie w stronę bazy (powroty).
 * - pilne (`ar{slot}.{miasto}.{baza}.{klasa}.{k}.{i}`): ładunek od ręki, droższy, wisi krótko (`rushTerms` w `offerGen.ts`).
 *   Każdy pojazd ma własny strumień tam, gdzie będzie wolny (także w bazie), większość pasuje do jego klasy (bus / solówka).
 * - rozruch (`as.{baza}.{klasa}.{pojazd}.{zakup}.{odcinek|b}.{i}`): tylko na start nowej gry, krótkie kursy lokalne przy bazie,
 *   żeby gracz od razu miał co robić u siebie (`AdsFocus.starter`); kończy się po 2 dostarczonych zleceniach na pojazd.
 * Warstwy lokalne liczy się tylko dla miejscowości „w polu widzenia” (`AdsFocus`), ale każde ogłoszenie da się odtworzyć z samego id.
 */

export const ADS_SLOT_MS = 15 * 60_000
const H = 3_600_000
/** Najdłuższy czas wiszenia ogłoszenia; starszych odcinków nie trzeba liczyć. */
export const ADS_MAX_LIFE_MS = 72 * H
const MAX_PER_SLOT = 64

/** Średnio tyle ogłoszeń na odcinek w szczycie: ok. 1 tys. na dobę w całym kraju. */
const PEAK_PER_SLOT = 18
/** Natężenie wg godziny: ogłoszenia pojawiają się też wieczorem (osoby prywatne po pracy). */
const HOUR_FACTOR = [
  0.05, 0.03, 0.03, 0.03, 0.05, 0.15, 0.4, 0.7, 0.9, 1, 1, 0.95, 0.9, 0.9, 0.85, 0.8, 0.8, 0.85, 0.9, 0.85, 0.7, 0.5,
  0.3, 0.12,
]
/** Natężenie wg dnia tygodnia (0 = niedziela): w weekend mniej firm, ale więcej osób prywatnych. */
const DAY_FACTOR = [0.6, 1, 1, 1, 1, 0.95, 0.75]

export function adsRate(t: number): number {
  const d = new Date(t)
  return PEAK_PER_SLOT * HOUR_FACTOR[d.getHours()] * DAY_FACTOR[d.getDay()]
}

/** Rodzaj ogłoszenia: kto daje, co wieźć, czym, ile i ile trwa załadunek (minuty). */
interface AdType {
  name: string
  poster: string
  segment: 'van' | 'rigid'
  bodies: Body[]
  minKg: number
  maxKg: number
  kgPerPallet: number | null
  handlingMin: number[]
  w: number
}

const AD_TYPES: AdType[] = [
  // Bus (kat. B): do 1 t, do 10 palet (ponad 5 tylko bus z plandeką).
  { name: 'Przeprowadzka (kawalerka)', poster: 'Osoba prywatna', segment: 'van', bodies: ['box', 'tarp'], minKg: 300, maxKg: 900, kgPerPallet: null, handlingMin: [45, 60, 90], w: 3 },
  { name: 'Meble ze sklepu', poster: 'Osoba prywatna', segment: 'van', bodies: ['box', 'tarp'], minKg: 100, maxKg: 500, kgPerPallet: null, handlingMin: [20, 30, 45], w: 3 },
  { name: 'Skuter / motocykl', poster: 'Osoba prywatna', segment: 'van', bodies: ['box'], minKg: 100, maxKg: 300, kgPerPallet: null, handlingMin: [15, 20, 30], w: 1 },
  { name: 'Sprzęt AGD', poster: 'Serwis AGD', segment: 'van', bodies: ['box', 'tarp'], minKg: 100, maxKg: 600, kgPerPallet: 250, handlingMin: [15, 20, 30], w: 1.5 },
  { name: 'Paczki zbiorcze', poster: 'Sklep internetowy', segment: 'van', bodies: ['box', 'tarp'], minKg: 100, maxKg: 900, kgPerPallet: null, handlingMin: [15, 20, 30], w: 2.5 },
  { name: 'Palety z towarem', poster: 'Hurtownia', segment: 'van', bodies: ['tarp', 'box'], minKg: 200, maxKg: 1000, kgPerPallet: 300, handlingMin: [15, 20, 30], w: 2.5 },
  { name: 'Materiały budowlane', poster: 'Skład budowlany', segment: 'van', bodies: ['tarp', 'box'], minKg: 300, maxKg: 1000, kgPerPallet: 500, handlingMin: [20, 30, 45], w: 2 },
  { name: 'Sprzęt na imprezę', poster: 'Firma eventowa', segment: 'van', bodies: ['box', 'tarp'], minKg: 200, maxKg: 800, kgPerPallet: null, handlingMin: [30, 45, 60], w: 1 },
  { name: 'Rośliny w donicach', poster: 'Szkółka roślin', segment: 'van', bodies: ['box'], minKg: 200, maxKg: 900, kgPerPallet: 200, handlingMin: [20, 30, 45], w: 1 },
  { name: 'Części samochodowe', poster: 'Warsztat', segment: 'van', bodies: ['tarp', 'box'], minKg: 100, maxKg: 700, kgPerPallet: 300, handlingMin: [15, 20], w: 1.5 },
  // Lekkie, a duże: 4–10 palet, więcej niż zmieści blaszak (5 palet), czyli robota dla busa z plandeką.
  { name: 'Opakowania kartonowe', poster: 'Producent opakowań', segment: 'van', bodies: ['tarp', 'box'], minKg: 400, maxKg: 1000, kgPerPallet: 100, handlingMin: [20, 30], w: 1.5 },
  { name: 'Styropian i izolacja', poster: 'Hurtownia budowlana', segment: 'van', bodies: ['tarp', 'box'], minKg: 300, maxKg: 800, kgPerPallet: 80, handlingMin: [20, 30], w: 1 },
  { name: 'Meble na paletach', poster: 'Producent mebli', segment: 'van', bodies: ['tarp', 'box'], minKg: 500, maxKg: 1000, kgPerPallet: 120, handlingMin: [30, 45], w: 1 },

  // Solówka (kat. C): 1–8 t (wywrotka do 18 t).
  { name: 'Przeprowadzka (dom)', poster: 'Osoba prywatna', segment: 'rigid', bodies: ['box', 'tarp'], minKg: 1500, maxKg: 4000, kgPerPallet: null, handlingMin: [90, 120, 180], w: 2 },
  { name: 'Materiały budowlane', poster: 'Skład budowlany', segment: 'rigid', bodies: ['tarp', 'hds'], minKg: 2000, maxKg: 8000, kgPerPallet: 800, handlingMin: [30, 45, 60], w: 2.5 },
  { name: 'Kostka brukowa', poster: 'Skład budowlany', segment: 'rigid', bodies: ['hds'], minKg: 4000, maxKg: 8000, kgPerPallet: 1200, handlingMin: [30, 45], w: 1.5 },
  { name: 'Płody rolne', poster: 'Gospodarstwo rolne', segment: 'rigid', bodies: ['tarp', 'tipper'], minKg: 3000, maxKg: 8000, kgPerPallet: null, handlingMin: [30, 45, 60], w: 1.5 },
  { name: 'Ziemia / gruz', poster: 'Firma budowlana', segment: 'rigid', bodies: ['tipper'], minKg: 8000, maxKg: 18000, kgPerPallet: null, handlingMin: [20, 30], w: 1.5 },
  { name: 'Towar paletowy', poster: 'Hurtownia', segment: 'rigid', bodies: ['tarp', 'box'], minKg: 1500, maxKg: 8000, kgPerPallet: 500, handlingMin: [30, 45], w: 2 },
  { name: 'Żywność chłodzona', poster: 'Producent żywności', segment: 'rigid', bodies: ['reefer'], minKg: 1000, maxKg: 6000, kgPerPallet: 400, handlingMin: [30, 45], w: 1 },
]

/** Udział busów i solówek wśród ogłoszeń; zasięg wg segmentu (lokalny, regionalny, krajowy). */
const SEGMENT_SHARE = { van: 0.65, rigid: 0.35 }
const SEGMENT_REACH: Record<'van' | 'rigid', [number, number, number]> = { van: [0.55, 0.35, 0.1], rigid: [0.55, 0.35, 0.1] }
/**
 * Stawki z ogłoszeń: osoby prywatne i małe firmy płacą trochę mniej niż spedycje na giełdzie (szacunek, do strojenia).
 */
export const ADS_PRICE_FACTOR = 0.9

/** Ogłoszenia są bardziej „równo” po kraju niż giełda: mniejsze miejscowości też dają ogłoszenia. */
const adWeight = (t: Town) => t.pop ** 0.5

/** Ogłoszenie z okolic miejscowości (warstwy lokalne): skąd brać A, z jakim zasięgiem i czy B w stronę bazy. */
interface Near {
  around: Town
  reach: [number, number, number]
  /** Z takim prawdopodobieństwem B leży w okolicach tej miejscowości (powrót do bazy). */
  homeward?: { town: Town; chance: number }
  /** Udział busów (zamiast `SEGMENT_SHARE.van`), np. pilne pod klasę pojazdu. */
  vanShare?: number
  /** Promień okolicy w km (domyślnie `NEAR_KM`). */
  radiusKm?: number
}

/** Rodzaj ogłoszenia: zwykłe, pilne (ładunek od ręki) albo z rozruchu firmy (krótki kurs lokalny od zaraz). */
type AdKind = 'normal' | 'rush' | 'starter'
/** Rozruch: najdłuższy załadunek i rozładunek (min), żeby kursy były krótkie. */
const STARTER_HANDLING_MIN = 30

/** Miejscowości w promieniu `km` od `t` (z nią samą). */
const nearby = (t: Town, km: number, towns: Town[] = TOWNS) => towns.filter((x) => haversineM(x.pos, t.pos) <= km * 1000)
const NEAR_KM = 35

export function makeAd(
  id: string,
  no: number,
  publishedAt: number,
  rand: () => number,
  towns: Town[] = TOWNS,
  near: Near | null = null,
  kind: AdKind = 'normal',
): Offer {
  const segment = rand() < (near?.vanShare ?? SEGMENT_SHARE.van) ? 'van' : 'rigid'
  const quick = kind === 'starter'
  const types = AD_TYPES.filter((t) => t.segment === segment && (!quick || t.handlingMin[0] <= STARTER_HANDLING_MIN))
  const type = weightedPick(types, types.map((t) => t.w), rand)
  let reach = weightedPick<Reach>(['local', 'regional', 'national'], near ? near.reach : SEGMENT_REACH[segment], rand)
  const around = near ? nearby(near.around, near.radiusKm ?? NEAR_KM, towns) : towns
  // W okolicy: sama miejscowość częściej niż sąsiednie.
  const a = weightedPick(around, around.map((t) => adWeight(t) * (near && t.id === near.around.id ? 3 : 1)), rand)
  const home = near?.homeward && rand() < near.homeward.chance ? near.homeward.town : null
  if (home) {
    const d = haversineM(a.pos, home.pos) / 1000
    reach = d < 30 ? 'local' : d < 150 ? 'regional' : 'national'
  }
  let b = home ? weightedPick(nearby(home, 25, towns), nearby(home, 25, towns).map(adWeight), rand) : pickDestination(a, reach, towns, rand, adWeight)
  if (!b) {
    reach = 'national'
    b = pickDestination(a, reach, towns, rand, adWeight) ?? a
  }
  const from = pointIn(a, rand)
  let to = pointIn(b, rand)
  for (let i = 0; i < 10 && a.id === b.id && haversineM(from, to) < 2000; i++) to = pointIn(b, rand)
  const estKm = Math.max(2, Math.round((haversineM(from, to) / 1000) * ROAD_FACTOR))

  const weightKg = Math.round((type.minKg + rand() * (type.maxKg - type.minKg)) / 50) * 50
  const pallets = type.kgPerPallet ? Math.min(segment === 'van' ? 10 : 18, Math.ceil(weightKg / type.kgPerPallet)) : 0
  const handling = quick ? type.handlingMin.filter((m) => m <= STARTER_HANDLING_MIN) : type.handlingMin
  const loadS = pick(handling, rand) * 60
  const unloadS = pick(handling, rand) * 60

  const driveH = estKm / 55 + (loadS + unloadS) / 3600
  const bodies = type.bodies
  const basePrice = (noise: number) => Math.round((offerPrice({ weightKg, pallets, bodies, estKm }, noise) * ADS_PRICE_FACTOR) / 10) * 10
  let loadFrom: number, loadTo: number, deliverBy: number, price: number, expiresAt: number
  let bonus = 0
  if (kind === 'starter') {
    // Rozruch: okno załadunku już otwarte (od kwadransa przed ogłoszeniem), żeby od razu wysłać pojazd; wisi 1–2 h, stawka zwykła.
    loadFrom = Math.floor(publishedAt / (15 * 60_000)) * 15 * 60_000
    loadTo = loadFrom + pick([2, 3, 4], rand) * H
    deliverBy = ceilHour(loadTo + (driveH + pick([2, 4], rand)) * H)
    price = basePrice(rand() * 2 - 1)
    expiresAt = Math.min(publishedAt + (1 + rand()) * H, loadTo - 30 * 60_000)
  } else if (kind === 'rush') {
    // Ładunek od ręki: załadunek za chwilę, krótki termin, dopłata za pilność.
    const t = rushTerms(publishedAt, rand)
    ;({ loadFrom, loadTo, expiresAt } = t)
    deliverBy = ceilHour(loadTo + (driveH + pick([1, 2, 4], rand)) * H)
    const base = basePrice(rand() * 2 - 1)
    bonus = rushBonus(base, t.share)
    price = base + bonus
  } else {
    // Zwykle „jutro” albo „w ciągu kilku dni”, rzadziej na dziś; okna szerokie (pół dnia, cały dzień).
    const r = rand()
    const leadH = r < 0.2 ? 2 + rand() * 4 : r < 0.6 ? 8 + rand() * 24 : 32 + rand() * 48
    loadFrom = intoWorkHours(ceilHour(publishedAt + leadH * H), rand)
    // Osoby prywatne i małe firmy ładują w dzień: okno kończy się najpóźniej o 20:00 (co najmniej 2 h).
    const evening = new Date(loadFrom).setHours(20, 0, 0, 0)
    loadTo = Math.max(loadFrom + 2 * H, Math.min(loadFrom + pick([4, 6, 8, 10], rand) * H, evening))
    deliverBy = ceilHour(loadTo + (driveH + pick([2, 4, 8, 24], rand)) * H)

    const noise = rand() * 2 - 1
    price = basePrice(noise)

    // Ogłoszenie wisi, aż ktoś je weźmie: od kilku godzin do 3 dni, najdłużej do pół godziny przed końcem okna.
    const lastMoment = Math.min(publishedAt + ADS_MAX_LIFE_MS, loadTo - 30 * 60_000)
    const lifeMs = 3 * H + rand() * (1 - noise * 0.3) * Math.max(0, lastMoment - publishedAt - 3 * H)
    expiresAt = Math.min(publishedAt + lifeMs, lastMoment)
  }

  return {
    id,
    no,
    from: stop(a, from),
    to: stop(b, to),
    reach,
    estKm,
    cargo: type.name,
    bodies,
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
    source: 'ads',
    poster: type.poster,
    ...(bonus ? { rush: bonus } : {}),
  }
}

/** Ogłoszenia z odcinka `slot` (czas od `slot * ADS_SLOT_MS`). */
export function slotAds(seed: number, slot: number, towns: Town[] = TOWNS): Offer[] {
  const rand = mulberry32(hashSeed(seed ^ 0xad5, slot))
  const start = slot * ADS_SLOT_MS
  const n = Math.min(MAX_PER_SLOT, poisson(adsRate(start), rand))
  const ads: Offer[] = []
  for (let i = 0; i < n; i++) {
    const publishedAt = start + Math.floor(rand() * ADS_SLOT_MS)
    // Numery ogłoszeń 100000+, żeby nie myliły się z numerami giełdy.
    ads.push(makeAd(`a${slot}-${i}`, 100_000 + ((slot * MAX_PER_SLOT + i) % 100_000), publishedAt, rand, towns))
  }
  return ads
}

/** Okolice bazy: średnio tyle ogłoszeń na odcinek w szczycie (ok. 85 na dobę). */
const BASE_PEAK_PER_SLOT = 2
/** Okolice pojazdu: ok. 30 na dobę na miejscowość, 40% z nich w stronę bazy. */
const VEHICLE_PEAK_PER_SLOT = 0.7
const HOMEWARD_CHANCE = 0.4
const BASE_REACH: [number, number, number] = [0.5, 0.45, 0.05]
const VEHICLE_REACH: [number, number, number] = [0.45, 0.45, 0.1]

/** Klasa pojazdu dla pilnych ogłoszeń: bus, solówka albo inna (ciągnik: losowo). */
export type RushClass = 'van' | 'rigid' | 'any'
const RUSH_VAN_SHARE: Record<RushClass, number> = { van: 0.8, rigid: 0.2, any: SEGMENT_SHARE.van }
/** Pilne ogłoszenia na pojazd: w szczycie średnio tyle na odcinek, ok. 13 na dobę (w nocy rzadziej). */
const RUSH_PER_VEHICLE_SLOT = 0.2

/** Miejscowości, z których portal lokalny pokazuje ogłoszenia: baza i miejsca pojazdów. */
export interface AdsFocus {
  base: string
  vehicles: string[]
  /** Pilne: jeden wpis na pojazd, w miejscowości, w której będzie wolny (koniec kolejki), z klasą pojazdu. */
  rush?: { town: string; cls: RushClass }[]
  /** Rozruch firmy (tylko nowa gra): pojazdy z chwilą zakupu; `until` = koniec rozruchu (null: trwa). */
  starter?: { until: number | null; vehicles: StarterVehicle[] }
}

export interface StarterVehicle {
  id: string
  cls: RushClass
  /** Chwila zakupu (`finance.since`): od niej pojazd dokłada ogłoszenia rozruchu. */
  since: number
}

/** Rozruch kończy się, gdy firma dostarczyła tyle zleceń na każdy pojazd floty. */
export const STARTER_ORDERS_PER_VEHICLE = 2
export const starterOver = (delivered: number, fleet: number) => fleet > 0 && delivered >= STARTER_ORDERS_PER_VEHICLE * fleet

/** Rozruch: tyle ogłoszeń od razu po zakupie pojazdu (3–4), potem średnio tyle na odcinek (ok. 1,4 na godzinę). */
const STARTER_BURST = 3
const STARTER_PER_SLOT = 0.35
const STARTER_RADIUS_KM = 20
/** Rozruch: ogłoszenia wiszą najwyżej 2 h. */
const STARTER_LIFE_MS = 2 * H

/**
 * Ogłoszenia rozruchu pojazdu `v`: `slot` = null to te od razu po zakupie, inaczej z odcinka `slot`.
 * Krótkie kursy lokalne w okolicy bazy (do 20 km), z krótkim załadunkiem, 80% pod klasę pojazdu.
 */
export function slotStarterAds(seed: number, baseTown: string, v: StarterVehicle, slot: number | null): Offer[] {
  const salt = [...`s${v.id}.${v.since}`].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 13)
  const rand = mulberry32(hashSeed(seed ^ salt, slot ?? -1))
  const n = slot === null ? STARTER_BURST + (rand() < 0.5 ? 1 : 0) : Math.min(6, poisson(STARTER_PER_SLOT, rand))
  const near: Near = { around: townById(baseTown), reach: [1, 0, 0], vanShare: RUSH_VAN_SHARE[v.cls], radiusKm: STARTER_RADIUS_KM }
  const ads: Offer[] = []
  for (let i = 0; i < n; i++) {
    const publishedAt = slot === null ? v.since : slot * ADS_SLOT_MS + Math.floor(rand() * ADS_SLOT_MS)
    const id = `as.${baseTown}.${v.cls}.${v.id}.${v.since}.${slot ?? 'b'}.${i}`
    const no = 800_000 + (Math.floor(v.since / 1000 + (slot ?? 0) * 17 + i * 7) % 100_000)
    ads.push(makeAd(id, no, publishedAt, rand, TOWNS, near, 'starter'))
  }
  return ads
}

const starterCache = new Map<string, Offer[]>()
function cachedStarter(seed: number, baseTown: string, v: StarterVehicle, slot: number | null): Offer[] {
  const key = `${seed}:${baseTown}:${v.cls}:${v.id}:${v.since}:${slot ?? 'b'}`
  let ads = starterCache.get(key)
  if (!ads) {
    ads = slotStarterAds(seed, baseTown, v, slot)
    starterCache.set(key, ads)
    if (starterCache.size > 4000) starterCache.delete(starterCache.keys().next().value!)
  }
  return ads
}

/** Ogłoszenia rozruchu z odcinków, które mogą jeszcze wisieć w chwili `now` (filtr „wisi” i „wzięte” robi `activeAds`). */
function starterAds(seed: number, baseTown: string, starter: NonNullable<AdsFocus['starter']>, now: number): Offer[] {
  const out: Offer[] = []
  const end = starter.until ?? Infinity
  // Po rozruchu wszystko już zeszło (ogłoszenia z rozruchu wiszą najwyżej 2 h).
  if (now > end + STARTER_LIFE_MS) return out
  for (const v of starter.vehicles) {
    // Pojazd kupiony po rozruchu nic nie dokłada.
    if (v.since >= end) continue
    out.push(...cachedStarter(seed, baseTown, v, null))
    const first = Math.max(Math.floor(v.since / ADS_SLOT_MS) + 1, Math.floor((now - STARTER_LIFE_MS) / ADS_SLOT_MS))
    const last = Math.min(Math.floor(now / ADS_SLOT_MS), Math.floor(end / ADS_SLOT_MS))
    for (let s = first; s <= last; s++) for (const o of cachedStarter(seed, baseTown, v, s)) if (o.publishedAt < end) out.push(o)
  }
  return out
}

/** Pilne ogłoszenia `k`-tego pojazdu klasy `cls` wolnego w `town`, z odcinka `slot`. */
export function slotRushAds(seed: number, slot: number, baseTown: string, townId: string, cls: RushClass, k: number): Offer[] {
  const town = townById(townId)
  const salt = [...`r${town.id}.${cls}.${k}`].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 11)
  const rand = mulberry32(hashSeed(seed ^ salt, slot))
  const start = slot * ADS_SLOT_MS
  const d = new Date(start)
  const n = Math.min(8, poisson(RUSH_PER_VEHICLE_SLOT * rushHourFactor(HOUR_FACTOR[d.getHours()]) * DAY_FACTOR[d.getDay()], rand))
  const home = townId === baseTown ? undefined : { town: townById(baseTown), chance: HOMEWARD_CHANCE }
  const near: Near = { around: town, reach: VEHICLE_REACH, homeward: home, vanShare: RUSH_VAN_SHARE[cls] }
  const ads: Offer[] = []
  for (let i = 0; i < n; i++) {
    const publishedAt = start + Math.floor(rand() * ADS_SLOT_MS)
    const id = `ar${slot}.${town.id}.${baseTown}.${cls}.${k}.${i}`
    const no = 900_000 + ((slot * 53 + k * 331 + i * 7 + town.id.length * 211) % 100_000)
    ads.push(makeAd(id, no, publishedAt, rand, TOWNS, near, 'rush'))
  }
  return ads
}

const rushCache = new Map<string, Offer[]>()
function cachedRush(seed: number, slot: number, baseTown: string, town: string, cls: RushClass, k: number): Offer[] {
  const key = `${seed}:${slot}:${baseTown}:${town}:${cls}:${k}`
  let ads = rushCache.get(key)
  if (!ads) {
    ads = slotRushAds(seed, slot, baseTown, town, cls, k)
    rushCache.set(key, ads)
    if (rushCache.size > 8000) rushCache.delete(rushCache.keys().next().value!)
  }
  return ads
}

/** Ogłoszenia z okolic bazy (`vehicleTown` = null) albo pojazdu w miejscowości `vehicleTown`, z odcinka `slot`. */
export function slotNearAds(seed: number, slot: number, baseTown: string, vehicleTown: string | null): Offer[] {
  const town = townById(vehicleTown ?? baseTown)
  // Osobny strumień losowań dla każdej miejscowości (i dla bazy / pojazdu).
  const salt = [...`${vehicleTown ? 'v' : 'b'}${town.id}`].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7)
  const rand = mulberry32(hashSeed(seed ^ salt, slot))
  const start = slot * ADS_SLOT_MS
  const peak = vehicleTown ? VEHICLE_PEAK_PER_SLOT : BASE_PEAK_PER_SLOT
  const n = Math.min(16, poisson((adsRate(start) / PEAK_PER_SLOT) * peak, rand))
  const near: Near = vehicleTown
    ? { around: town, reach: VEHICLE_REACH, homeward: { town: townById(baseTown), chance: HOMEWARD_CHANCE } }
    : { around: town, reach: BASE_REACH }
  const ads: Offer[] = []
  for (let i = 0; i < n; i++) {
    const publishedAt = start + Math.floor(rand() * ADS_SLOT_MS)
    const id = vehicleTown ? `av${slot}.${town.id}.${baseTown}.${i}` : `ab${slot}.${town.id}.${i}`
    const no = 200_000 + ((slot * 97 + i * 13 + town.id.length * 1009) % 700_000)
    ads.push(makeAd(id, no, publishedAt, rand, TOWNS, near))
  }
  return ads
}

const nearCache = new Map<string, Offer[]>()
function cachedNear(seed: number, slot: number, baseTown: string, vehicleTown: string | null): Offer[] {
  const key = `${seed}:${slot}:${baseTown}:${vehicleTown ?? ''}`
  let ads = nearCache.get(key)
  if (!ads) {
    ads = slotNearAds(seed, slot, baseTown, vehicleTown)
    nearCache.set(key, ads)
    if (nearCache.size > 4000) nearCache.delete(nearCache.keys().next().value!)
  }
  return ads
}

const cache = new Map<string, Offer[]>()
function cachedSlot(seed: number, slot: number): Offer[] {
  const key = `${seed}:${slot}`
  let ads = cache.get(key)
  if (!ads) {
    ads = slotAds(seed, slot)
    cache.set(key, ads)
    if (cache.size > 800) cache.delete(cache.keys().next().value!)
  }
  return ads
}

/** Ogłoszenia widoczne w chwili `now` (cały kraj + okolice z `focus`), bez tych, które gracz już wziął. */
export function activeAds(seed: number, now: number, taken: ReadonlySet<string> = new Set(), focus: AdsFocus | null = null): Offer[] {
  const first = Math.floor((now - ADS_MAX_LIFE_MS) / ADS_SLOT_MS)
  const last = Math.floor(now / ADS_SLOT_MS)
  const out: Offer[] = []
  const add = (o: Offer) => o.publishedAt <= now && now < o.expiresAt && !taken.has(o.id) && out.push(o)
  const vehicleTowns = focus ? [...new Set(focus.vehicles)].filter((t) => t !== focus.base) : []
  // Pilne: k-ty pojazd danej klasy w danej miejscowości ma własny strumień (dojazd kolejnego nie zmienia poprzednich).
  const seen = new Map<string, number>()
  const rush = (focus?.rush ?? []).map((r) => {
    const key = `${r.town}.${r.cls}`
    const k = seen.get(key) ?? 0
    seen.set(key, k + 1)
    return { ...r, k }
  })
  // Pilne wiszą najwyżej godzinę: starszych odcinków nie trzeba liczyć.
  const firstRush = Math.floor((now - 3_600_000) / ADS_SLOT_MS)
  for (let s = first; s <= last; s++) {
    for (const o of cachedSlot(seed, s)) add(o)
    if (!focus) continue
    for (const o of cachedNear(seed, s, focus.base, null)) add(o)
    for (const t of vehicleTowns) for (const o of cachedNear(seed, s, focus.base, t)) add(o)
    if (s >= firstRush) for (const r of rush) for (const o of cachedRush(seed, s, focus.base, r.town, r.cls, r.k)) add(o)
  }
  if (focus?.starter) for (const o of starterAds(seed, focus.base, focus.starter, now)) add(o)
  return out
}

/** Ogłoszenie o danym id (każda warstwa), także już zdjęte. */
export function adById(seed: number, id: string): Offer | null {
  if (id.startsWith('as.')) {
    const [, base, cls, vid, since, slot] = id.split('.')
    if (!['van', 'rigid', 'any'].includes(cls)) return null
    try {
      const v: StarterVehicle = { id: vid, cls: cls as RushClass, since: Number(since) }
      return cachedStarter(seed, base, v, slot === 'b' ? null : Number(slot)).find((o) => o.id === id) ?? null
    } catch {
      return null
    }
  }
  if (id.startsWith('ar')) {
    const [slotPart, town, base, cls, k] = id.slice(2).split('.')
    const slot = Number(slotPart)
    if (!Number.isFinite(slot) || !['van', 'rigid', 'any'].includes(cls)) return null
    try {
      return cachedRush(seed, slot, base, town, cls as RushClass, Number(k)).find((o) => o.id === id) ?? null
    } catch {
      return null
    }
  }
  if (id.startsWith('ab') || id.startsWith('av')) {
    const [slotPart, town, ...rest] = id.slice(2).split('.')
    const slot = Number(slotPart)
    if (!Number.isFinite(slot)) return null
    try {
      const list = id.startsWith('ab') ? cachedNear(seed, slot, town, null) : cachedNear(seed, slot, rest[0], town)
      return list.find((o) => o.id === id) ?? null
    } catch {
      return null
    }
  }
  const slot = Number(id.slice(1).split('-')[0])
  if (!Number.isFinite(slot)) return null
  return cachedSlot(seed, slot).find((o) => o.id === id) ?? null
}
