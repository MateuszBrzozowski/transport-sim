import { haversineM } from './geo'
import { planDrive } from './hos'
import { type QueueEnd, hosAt, queueEnd } from './job'
import type { Driver, LngLat, Order, Route, Trailer, Vehicle } from './types'
import { type Dispatcher, queueRefusal } from './dispatcher'

/** Rodzaj zabudowy: decyduje, jaki towar da się przewieźć. Opis w docs/pojazdy.md. */
export type Body = 'box' | 'tarp' | 'reefer' | 'tipper' | 'hds' | 'tank' | 'silo' | 'lowbed'

export const BODY_NAMES: Record<Body, string> = {
  box: 'kontener',
  tarp: 'plandeka',
  reefer: 'chłodnia',
  tipper: 'wywrotka',
  hds: 'skrzynia z HDS',
  tank: 'cysterna',
  silo: 'silos',
  lowbed: 'laweta',
}

/** Klasa pojazdu: prawo jazdy i mnożnik czasu jazdy względem auta osobowego. */
export type VehicleClass = 'van' | 'rigid' | 'tractor'

export const CLASS_NAMES: Record<VehicleClass, string> = {
  van: 'do 3,5 t',
  rigid: 'solówka',
  tractor: 'ciągnik siodłowy',
}

/** OSRM liczy czas dla osobówki; ciężkie auta jadą wolniej. */
export const SPEED_FACTOR: Record<VehicleClass, number> = { van: 1.0, rigid: 1.15, tractor: 1.25 }

/** Ładowność i zabudowa: to, co pojazd (albo zestaw) może zabrać. */
export interface Capacity {
  body: Body
  capacityKg: number
  /** Palety EUR; 0 = zabudowa nie na palety (sypkie, ciecze, maszyny). */
  pallets: number
}

export interface VehicleModel {
  id: string
  name: string
  cls: VehicleClass
  /** Ciągnik nie ma własnej zabudowy: wozi naczepę. */
  capacity: Capacity | null
  /** Spalanie l/100 km (ciągnik: solo). */
  fuelL100: number
}

export interface TrailerModel {
  id: string
  name: string
  capacity: Capacity
}

export const VEHICLE_MODELS = {
  van: { id: 'van', name: 'Bus blaszak', cls: 'van', capacity: { body: 'box', capacityKg: 1200, pallets: 5 }, fuelL100: 10 },
  van_tarp: { id: 'van_tarp', name: 'Bus plandeka 10 palet', cls: 'van', capacity: { body: 'tarp', capacityKg: 1000, pallets: 10 }, fuelL100: 12 },
  rigid_tarp: { id: 'rigid_tarp', name: 'Solówka plandeka 18 t', cls: 'rigid', capacity: { body: 'tarp', capacityKg: 8000, pallets: 18 }, fuelL100: 22 },
  rigid_reefer: { id: 'rigid_reefer', name: 'Solówka chłodnia 18 t', cls: 'rigid', capacity: { body: 'reefer', capacityKg: 7000, pallets: 18 }, fuelL100: 25 },
  rigid_tipper: { id: 'rigid_tipper', name: 'Wywrotka 4-osiowa', cls: 'rigid', capacity: { body: 'tipper', capacityKg: 18000, pallets: 0 }, fuelL100: 35 },
  rigid_hds: { id: 'rigid_hds', name: 'Skrzynia z HDS', cls: 'rigid', capacity: { body: 'hds', capacityKg: 8000, pallets: 12 }, fuelL100: 25 },
  tractor: { id: 'tractor', name: 'Ciągnik siodłowy', cls: 'tractor', capacity: null, fuelL100: 25 },
} satisfies Record<string, VehicleModel>

export type VehicleModelId = keyof typeof VEHICLE_MODELS

export const TRAILER_MODELS = {
  semi_tarp: { id: 'semi_tarp', name: 'Naczepa firanka', capacity: { body: 'tarp', capacityKg: 24000, pallets: 33 } },
  semi_reefer: { id: 'semi_reefer', name: 'Naczepa chłodnia', capacity: { body: 'reefer', capacityKg: 22000, pallets: 33 } },
  semi_tipper: { id: 'semi_tipper', name: 'Naczepa wywrotka', capacity: { body: 'tipper', capacityKg: 25000, pallets: 0 } },
  semi_tank: { id: 'semi_tank', name: 'Naczepa cysterna', capacity: { body: 'tank', capacityKg: 25000, pallets: 0 } },
  semi_silo: { id: 'semi_silo', name: 'Naczepa silos', capacity: { body: 'silo', capacityKg: 25000, pallets: 0 } },
  semi_lowbed: { id: 'semi_lowbed', name: 'Laweta niskopodwoziowa', capacity: { body: 'lowbed', capacityKg: 25000, pallets: 0 } },
} satisfies Record<string, TrailerModel>

export type TrailerModelId = keyof typeof TRAILER_MODELS

export const vehicleModel = (v: Vehicle): VehicleModel => VEHICLE_MODELS[v.model]
export const trailerModel = (t: Trailer): TrailerModel => TRAILER_MODELS[t.model]
/** Tachograf (i czas pracy wg 561/2006) mają pojazdy na kat. C; bus do 3,5 t jeździ na luźniejszych zasadach. */
export const hasTacho = (v: Vehicle) => vehicleModel(v).cls !== 'van'

/** Co zestaw może zabrać; ciągnik bez naczepy nie zabierze nic. */
export function capacityOf(v: Vehicle, trailer: Trailer | null): Capacity | null {
  const m = vehicleModel(v)
  if (m.cls === 'tractor') return trailer ? trailerModel(trailer).capacity : null
  return m.capacity
}

/** Powód, dla którego zestaw nie weźmie zlecenia, albo null, gdy może. */
export function cannotCarry(cap: Capacity | null, order: Pick<Order, 'bodies' | 'weightKg' | 'pallets'>): string | null {
  if (!cap) return 'brak naczepy'
  if (!order.bodies.includes(cap.body)) return `potrzebna zabudowa: ${order.bodies.map((b) => BODY_NAMES[b]).join(' lub ')}`
  if (order.weightKg > cap.capacityKg) return `za ciężkie (ładowność ${fmtT(cap.capacityKg)})`
  if (order.pallets > cap.pallets) return `za dużo palet (mieści ${cap.pallets})`
  return null
}

const TONS = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 1 })
export const fmtT = (kg: number) => `${TONS.format(kg / 1000)} t`

/** Czas jazdy z OSRM przeliczony dla klasy pojazdu. */
export function scaleRoute(route: Route, factor: number): Route {
  if (factor === 1) return route
  return {
    ...route,
    cumTime: route.cumTime.map((t) => t * factor),
    durationS: route.durationS * factor,
  }
}

export const routeFor = (v: Vehicle, route: Route) => scaleRoute(route, SPEED_FACTOR[vehicleModel(v).cls])

/** Naczepy zarezerwowane przez zadania `trailer` (ciągnik jedzie po nie): id naczepy → id ciągnika. */
export function reservedTrailers(vehicles: Vehicle[]): Map<string, string> {
  const map = new Map<string, string>()
  for (const v of vehicles) for (const j of v.jobs) if (j.kind === 'trailer' && j.trailerId) map.set(j.trailerId, v.id)
  return map
}

/** Naczepa nie jest podpięta i nikt po nią nie jedzie. */
export const isTrailerFree = (t: Trailer, vehicles: Vehicle[]) => !t.vehicleId && !reservedTrailers(vehicles).has(t.id)

/** Ciągnik bez zadań w kolejce: tylko taki może zmieniać naczepę. */
export const isIdleTractor = (v: Vehicle) => vehicleModel(v).cls === 'tractor' && v.jobs.length === 0

/** Ciągnik i naczepa stoją w tym samym miejscu (do 300 m). */
export const samePlace = (a: LngLat, b: LngLat) => haversineM(a, b) < 300

export interface Spot {
  pos: LngLat
  atBase: boolean
  locName: string
}

/**
 * Ciągnik `vehicleId` podpina naczepę `trailerId` w miejscu `at`; jego dotychczasowa naczepa zostaje tam odpięta.
 * Sprawdzenia (czy wolno) robi wywołujący.
 */
export function swapTrailer(
  vehicles: Vehicle[],
  trailers: Trailer[],
  vehicleId: string,
  trailerId: string | null,
  at: Spot,
): { vehicles: Vehicle[]; trailers: Trailer[] } {
  const v = vehicles.find((x) => x.id === vehicleId)!
  return {
    vehicles: vehicles.map((x) => (x.id === vehicleId ? { ...x, trailerId } : x)),
    trailers: trailers.map((t) => {
      if (t.id === v.trailerId && t.id !== trailerId) return { ...t, vehicleId: null, ...at }
      if (t.id === trailerId) return { ...t, vehicleId, ...at }
      return t
    }),
  }
}

/**
 * Przepięcie od ręki: ciągnik bez zadań stoi przy naczepie `trailerId` (null = tylko odpina obecną).
 * Odpinanie bez podpinania innej na razie tylko w bazie (zostawianie naczep w świecie: później).
 */
export function coupleTrailer(
  vehicles: Vehicle[],
  trailers: Trailer[],
  vehicleId: string,
  trailerId: string | null,
): { vehicles: Vehicle[]; trailers: Trailer[] } {
  const v = vehicles.find((x) => x.id === vehicleId)
  if (!v || !isIdleTractor(v)) throw new Error('Naczepę zmienia tylko ciągnik bez zadań w kolejce')
  if (trailerId === v.trailerId) return { vehicles, trailers }
  const at: Spot = { pos: v.pos, atBase: v.atBase, locName: v.locName }
  if (!trailerId) {
    if (!v.atBase) throw new Error('Odpiąć naczepę można na razie tylko w bazie')
    return swapTrailer(vehicles, trailers, vehicleId, null, at)
  }
  const next = trailers.find((t) => t.id === trailerId)
  if (!next || !isTrailerFree(next, vehicles)) throw new Error('Ta naczepa nie jest wolna')
  if (!samePlace(v.pos, next.pos)) throw new Error('Ciągnik nie stoi przy tej naczepie')
  return swapTrailer(vehicles, trailers, vehicleId, trailerId, at)
}

/** Pojazd w takim stanie, w jakim będzie po swojej kolejce zadań: czy weźmie zlecenie i kiedy dojedzie. */
export interface DispatchOption {
  vehicleId: string
  /** Naczepa ciągnika po kolejce (bez zmian: gra niczego sama nie przepina). */
  trailerId: string | null
  /** null = pasuje; inaczej powód odmowy. */
  problem: string | null
  /** Skąd i od kiedy pojazd może jechać (koniec jego kolejki zadań). */
  from: QueueEnd
  /** Szacowany przyjazd do A (linia prosta, bez zapytania o trasę). */
  estArrival: number
}

/**
 * Szacunek czasu jazdy osobówki (profil OSRM) bez pytania serwera: stały narzut na dojazd przez miasta
 * plus średnia prędkość po drodze. Dopasowane 07.12.2026 do 18 tras OSRM między miejscowościami z gry
 * (11–145 km w linii prostej): 12 min + 1 min na km linii prostej, czyli 72 km/h po drodze (×1,2).
 * Wychodzi średnio ok. 6% dłużej niż OSRM (lepiej, żeby koszyk ostrzegał na wyrost); wcześniejsze 90 km/h
 * bez narzutu zaniżało czas średnio o 30%, na krótkich trasach o połowę.
 */
const EST_KMH = 72
const EST_FIXED_MS = 12 * 60_000
/** Drogi są dłuższe niż linia prosta. */
const ROAD_FACTOR = 1.2

/** Szacowana długość drogi między punktami (m): linia prosta × współczynnik, bez pytania serwera. */
export const estRoadM = (a: LngLat, b: LngLat) => haversineM(a, b) * ROAD_FACTOR

/** Szacowany czas jazdy pojazdu między punktami (ms), bez pytania serwera o trasę. */
export const estDriveMs = (v: Vehicle, a: LngLat, b: LngLat) => estDriveMsFor(v, estRoadM(a, b))

/** Szacowany czas jazdy pojazdu po drodze długości `meters` (ms). */
export const estDriveMsFor = (v: Vehicle, meters: number) =>
  meters < 500 ? 0 : (EST_FIXED_MS + (meters / 1000 / EST_KMH) * 3_600_000) * SPEED_FACTOR[vehicleModel(v).cls]

/** Szacowany czas od startu do końca jazdy `driveMs` z przerwami i odpoczynkami kierowcy. */
export function estWithRests(v: Vehicle, driver: Driver | null, at: number, driveMs: number): number {
  if (!driver) return driveMs
  const { rests } = planDrive(hosAt(driver.hos, v.jobs, at), driveMs)
  return driveMs + rests.reduce((sum, r) => sum + r.ms, 0)
}

/**
 * Wszystkie pojazdy dla zlecenia, także zajęte (zlecenie trafi wtedy do ich kolejki).
 * Z listą kierowców: pojazd bez kierowcy nie pasuje, a przyjazd uwzględnia przerwy i odpoczynki.
 */
export function dispatchOptions(
  order: Pick<Order, 'bodies' | 'weightKg' | 'pallets' | 'from'>,
  vehicles: Vehicle[],
  trailers: Trailer[],
  now: number,
  drivers: Driver[] | null = null,
  /** Dyspozytor firmy (null = brak); `undefined` = bez sprawdzania limitu kolejki. */
  dispatcher?: Pick<Dispatcher, 'level'> | null,
): DispatchOption[] {
  return vehicles.map((v) => {
    const from = queueEnd(v, now)
    const trailer = trailers.find((t) => t.id === from.trailerId) ?? null
    const driver = drivers?.find((d) => d.vehicleId === v.id) ?? null
    const noDriver = drivers && !driver ? 'brak kierowcy' : null
    const full = dispatcher === undefined ? null : queueRefusal(v, dispatcher, now)
    return {
      vehicleId: v.id,
      trailerId: from.trailerId,
      problem: noDriver ?? cannotCarry(capacityOf(v, trailer), order) ?? full,
      from,
      estArrival: from.at + estWithRests(v, driver, from.at, estDriveMs(v, from.pos, order.from.pos)),
    }
  })
}

/** Ciągnik, który pasowałby do zlecenia po przepięciu na naczepę `trailerId`. */
export interface SwapOption {
  vehicleId: string
  trailerId: string
  /** Ciągnik stoi przy naczepie: przepięcie od ręki; inaczej najpierw dojazd po nią. */
  here: boolean
  /** Szacowany dojazd do naczepy, ms (0, gdy stoi przy niej). */
  estMs: number
}

/** Ciągniki bez zadań (i z kierowcą, gdy podano kierowców), których obecny zestaw nie pasuje, z wolnymi naczepami, które pasują. */
export function swapOptions(
  order: Pick<Order, 'bodies' | 'weightKg' | 'pallets'>,
  vehicles: Vehicle[],
  trailers: Trailer[],
  drivers: Driver[] | null = null,
): SwapOption[] {
  const fitting = trailers.filter((t) => isTrailerFree(t, vehicles) && !cannotCarry(trailerModel(t).capacity, order))
  const options: SwapOption[] = []
  for (const v of vehicles) {
    if (!isIdleTractor(v)) continue
    if (drivers && !drivers.some((d) => d.vehicleId === v.id)) continue
    const own = trailers.find((t) => t.id === v.trailerId) ?? null
    if (!cannotCarry(capacityOf(v, own), order)) continue
    for (const t of fitting) {
      const here = samePlace(v.pos, t.pos)
      options.push({ vehicleId: v.id, trailerId: t.id, here, estMs: here ? 0 : estDriveMs(v, v.pos, t.pos) })
    }
  }
  return options.sort((a, b) => a.estMs - b.estMs)
}
