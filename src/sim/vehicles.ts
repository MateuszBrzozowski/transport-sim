import { haversineM } from './geo'
import { type QueueEnd, queueEnd } from './job'
import type { Order, Route, Trailer, Vehicle } from './types'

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

/**
 * Podpina naczepę `trailerId` do ciągnika (null = tylko odpina obecną).
 * Odpięta naczepa zostaje tam, gdzie stoi ciągnik. Na razie tylko w bazie.
 */
export function coupleTrailer(
  vehicles: Vehicle[],
  trailers: Trailer[],
  vehicleId: string,
  trailerId: string | null,
): { vehicles: Vehicle[]; trailers: Trailer[] } {
  const v = vehicles.find((x) => x.id === vehicleId)
  if (!v || v.jobs.length > 0 || !v.atBase || vehicleModel(v).cls !== 'tractor') throw new Error('Naczepę można zmienić tylko ciągnikiem stojącym w bazie')
  if (trailerId === v.trailerId) return { vehicles, trailers }
  const next = trailerId ? trailers.find((t) => t.id === trailerId) : null
  if (trailerId && (!next || next.vehicleId || !next.atBase)) throw new Error('Ta naczepa nie jest wolna w bazie')
  return {
    vehicles: vehicles.map((x) => (x.id === vehicleId ? { ...x, trailerId } : x)),
    trailers: trailers.map((t) => {
      if (t.id === v.trailerId) return { ...t, vehicleId: null, pos: v.pos, atBase: v.atBase, locName: v.locName }
      if (t.id === trailerId) return { ...t, vehicleId }
      return t
    }),
  }
}

/** Jedna możliwość obsłużenia zlecenia: pojazd, ewentualnie z naczepą do podpięcia. */
export interface DispatchOption {
  vehicleId: string
  trailerId: string | null
  /** null = pasuje; inaczej powód odmowy. */
  problem: string | null
  /** Skąd i od kiedy pojazd może jechać (koniec jego kolejki zadań). */
  from: QueueEnd
  /** Szacowany przyjazd do A (linia prosta, bez zapytania o trasę). */
  estArrival: number
}

/** Szacunkowa średnia prędkość osobówki po drogach, km/h, do sortowania propozycji. */
const EST_KMH = 70

/**
 * Pojazdy (i zestawy) dla zlecenia, także zajęte: wtedy zlecenie trafi do ich kolejki.
 * Ciągnik bez zadań w bazie może przy okazji podpiąć dowolną wolną naczepę z bazy;
 * w pozostałych przypadkach jedzie z naczepą, którą ma.
 */
export function dispatchOptions(
  order: Pick<Order, 'bodies' | 'weightKg' | 'pallets' | 'from'>,
  vehicles: Vehicle[],
  trailers: Trailer[],
  now: number,
): DispatchOption[] {
  const options: DispatchOption[] = []
  for (const v of vehicles) {
    const from = queueEnd(v, now)
    const km = (haversineM(from.pos, order.from.pos) / 1000) * 1.25
    const estArrival = from.at + (km / EST_KMH) * SPEED_FACTOR[vehicleModel(v).cls] * 3_600_000
    const add = (trailerId: string | null, problem: string | null) =>
      options.push({ vehicleId: v.id, trailerId, problem, from, estArrival })

    if (vehicleModel(v).cls !== 'tractor') {
      add(null, cannotCarry(capacityOf(v, null), order))
      continue
    }
    const own = trailers.find((t) => t.id === v.trailerId) ?? null
    const candidates = own ? [own] : []
    if (v.jobs.length === 0 && v.atBase) candidates.push(...trailers.filter((t) => t.atBase && !t.vehicleId))
    const fitting = candidates.filter((t) => !cannotCarry(trailerModel(t).capacity, order))
    if (fitting.length > 0) for (const t of fitting) add(t.id, null)
    else add(own?.id ?? null, cannotCarry(capacityOf(v, own), order))
  }
  return options
}
