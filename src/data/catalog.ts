import type { TrailerModelId, VehicleModelId } from '../sim/vehicles'

/**
 * Sklep: konkretne marki i modele. Typ (`type`) decyduje o rozgrywce (zabudowa, ładowność, prawo jazdy, mnożnik jazdy);
 * marka zmienia cenę i spalanie (później także awaryjność).
 *
 * Ceny w zł netto, nowe egzemplarze. Źródła (2025–2026, ogłoszenia dealerów i portali, nie cenniki producentów):
 * - ciągniki: nowe Volvo FH 540 ok. 550 tys. zł, Scania 500S ok. 547 tys. zł, Volvo FH 420 ok. 477 tys. zł (mobile.de, otomoto);
 * - wywrotki 8x4: Volvo FMX 460 ok. 596 tys. zł, Scania P420 ok. 142 tys. EUR (truck1, otomoto);
 * - busy: Ford Transit 350 L4 i Renault Master L3H2 ok. 117 tys. zł, Mercedes Sprinter 317 ok. 161 tys. zł (autocentrum);
 * - naczepy: Schmitz Varios (firanka) od 30,9 tys. EUR, Schmitz SKO Cool (chłodnia) 60–67 tys. EUR, Krone Cool Liner ok. 295 tys. zł,
 *   Faymonville (laweta) ok. 209 tys. zł (otomoto, mobile.de).
 * Pozostałe kwoty (oznaczone `est`) to szacunki: brak jawnych cen nowych egzemplarzy, wyliczone z podobnych modeli i ceny zabudowy.
 * Spalanie: różnice między markami to szacunek (±5%), do strojenia.
 *
 * Nazwy i znaki towarowe należą do ich właścicieli; gra nie jest powiązana z producentami (docs/pojazdy.md, „Sklep”).
 */

export interface CatalogVehicle {
  id: string
  make: string
  model: string
  type: VehicleModelId
  /** Cena netto, zł. */
  price: number
  /** Mnożnik spalania względem typu. */
  fuel: number
  /** Cena to szacunek, nie z ogłoszenia. */
  est?: boolean
}

export interface CatalogTrailer {
  id: string
  make: string
  model: string
  type: TrailerModelId
  price: number
  est?: boolean
}

export const CATALOG_VEHICLES: CatalogVehicle[] = [
  // Busy do 3,5 t: furgon
  { id: 'ford-transit', make: 'Ford', model: 'Transit 350 L3H2', type: 'van', price: 117_000, fuel: 1.0 },
  { id: 'renault-master', make: 'Renault', model: 'Master L3H2', type: 'van', price: 117_000, fuel: 1.02 },
  { id: 'mb-sprinter', make: 'Mercedes-Benz', model: 'Sprinter 317 CDI', type: 'van', price: 161_000, fuel: 0.97 },
  { id: 'vw-crafter', make: 'Volkswagen', model: 'Crafter 35 L4H3', type: 'van', price: 145_000, fuel: 0.98, est: true },
  { id: 'iveco-daily', make: 'Iveco', model: 'Daily 35S16 furgon', type: 'van', price: 130_000, fuel: 1.03, est: true },
  { id: 'fiat-ducato', make: 'Fiat', model: 'Ducato Maxi L4H2', type: 'van', price: 115_000, fuel: 1.02, est: true },
  // Busy do 3,5 t: plandeka na 10 palet
  { id: 'iveco-daily-tarp', make: 'Iveco', model: 'Daily 35S18 plandeka 10 EP', type: 'van_tarp', price: 175_000, fuel: 1.0, est: true },
  { id: 'renault-master-tarp', make: 'Renault', model: 'Master plandeka 10 EP', type: 'van_tarp', price: 165_000, fuel: 1.02, est: true },
  { id: 'mb-sprinter-tarp', make: 'Mercedes-Benz', model: 'Sprinter 317 plandeka 10 EP', type: 'van_tarp', price: 200_000, fuel: 0.97, est: true },
  // Solówki 18 t: firanka
  { id: 'man-tgm-tarp', make: 'MAN', model: 'TGM 18.290 firanka', type: 'rigid_tarp', price: 380_000, fuel: 1.0, est: true },
  { id: 'daf-xd-tarp', make: 'DAF', model: 'XD 370 firanka', type: 'rigid_tarp', price: 390_000, fuel: 0.98, est: true },
  { id: 'mb-atego-tarp', make: 'Mercedes-Benz', model: 'Atego 1630 firanka', type: 'rigid_tarp', price: 385_000, fuel: 1.0, est: true },
  { id: 'volvo-fl-tarp', make: 'Volvo', model: 'FL 280 firanka', type: 'rigid_tarp', price: 400_000, fuel: 0.99, est: true },
  { id: 'renault-d-tarp', make: 'Renault Trucks', model: 'D Wide 18 t firanka', type: 'rigid_tarp', price: 370_000, fuel: 1.03, est: true },
  // Solówki 18 t: chłodnia
  { id: 'man-tgm-reefer', make: 'MAN', model: 'TGM 18.290 chłodnia', type: 'rigid_reefer', price: 470_000, fuel: 1.0, est: true },
  { id: 'daf-xd-reefer', make: 'DAF', model: 'XD 370 chłodnia', type: 'rigid_reefer', price: 480_000, fuel: 0.98, est: true },
  { id: 'mb-atego-reefer', make: 'Mercedes-Benz', model: 'Atego 1630 chłodnia', type: 'rigid_reefer', price: 475_000, fuel: 1.0, est: true },
  // Wywrotki 8x4
  { id: 'volvo-fmx-tipper', make: 'Volvo', model: 'FMX 460 8x4 wywrotka', type: 'rigid_tipper', price: 596_000, fuel: 1.0 },
  { id: 'scania-p-tipper', make: 'Scania', model: 'P 420 8x4 wywrotka', type: 'rigid_tipper', price: 605_000, fuel: 0.97 },
  { id: 'man-tgs-tipper', make: 'MAN', model: 'TGS 41.440 8x4 wywrotka', type: 'rigid_tipper', price: 560_000, fuel: 1.01, est: true },
  // Skrzynia z HDS
  { id: 'scania-p-hds', make: 'Scania', model: 'P 410 6x4 + HDS Hiab', type: 'rigid_hds', price: 650_000, fuel: 0.97, est: true },
  { id: 'man-tgs-hds', make: 'MAN', model: 'TGS 26.440 6x4 + HDS Palfinger', type: 'rigid_hds', price: 630_000, fuel: 1.0, est: true },
  { id: 'volvo-fm-hds', make: 'Volvo', model: 'FM 460 6x4 + HDS Hiab', type: 'rigid_hds', price: 640_000, fuel: 0.99, est: true },
  // Ciągniki siodłowe 4x2
  { id: 'volvo-fh', make: 'Volvo', model: 'FH 500 4x2', type: 'tractor', price: 550_000, fuel: 1.0 },
  { id: 'scania-r', make: 'Scania', model: 'R 450 4x2', type: 'tractor', price: 545_000, fuel: 0.97 },
  { id: 'daf-xg', make: 'DAF', model: 'XG 480 FT', type: 'tractor', price: 520_000, fuel: 0.98, est: true },
  { id: 'mb-actros', make: 'Mercedes-Benz', model: 'Actros L 1848', type: 'tractor', price: 535_000, fuel: 0.99, est: true },
  { id: 'man-tgx', make: 'MAN', model: 'TGX 18.470', type: 'tractor', price: 515_000, fuel: 1.0, est: true },
  { id: 'renault-t', make: 'Renault Trucks', model: 'T 480', type: 'tractor', price: 490_000, fuel: 1.02, est: true },
  { id: 'iveco-sway', make: 'Iveco', model: 'S-Way 490', type: 'tractor', price: 475_000, fuel: 1.04, est: true },
]

export const CATALOG_TRAILERS: CatalogTrailer[] = [
  { id: 'schmitz-varios', make: 'Schmitz Cargobull', model: 'S.CS Varios firanka', type: 'semi_tarp', price: 132_000 },
  { id: 'krone-profi', make: 'Krone', model: 'Profi Liner', type: 'semi_tarp', price: 135_000, est: true },
  { id: 'wielton-curtain', make: 'Wielton', model: 'Curtain Master', type: 'semi_tarp', price: 120_000, est: true },
  { id: 'koegel-cargo', make: 'Kögel', model: 'Cargo', type: 'semi_tarp', price: 128_000, est: true },
  { id: 'schmitz-sko', make: 'Schmitz Cargobull', model: 'S.KO Cool', type: 'semi_reefer', price: 265_000 },
  { id: 'krone-cool', make: 'Krone', model: 'Cool Liner', type: 'semi_reefer', price: 295_000 },
  { id: 'schmitz-ski', make: 'Schmitz Cargobull', model: 'S.KI 24 wywrotka', type: 'semi_tipper', price: 190_000, est: true },
  { id: 'wielton-nw', make: 'Wielton', model: 'NW3 wywrotka', type: 'semi_tipper', price: 165_000, est: true },
  { id: 'kassbohrer-tank', make: 'Kässbohrer', model: 'K.SSL cysterna', type: 'semi_tank', price: 260_000, est: true },
  { id: 'feldbinder-tank', make: 'Feldbinder', model: 'TSA 30.3 cysterna', type: 'semi_tank', price: 280_000, est: true },
  { id: 'feldbinder-silo', make: 'Feldbinder', model: 'EUT 35.3 silos', type: 'semi_silo', price: 270_000, est: true },
  { id: 'spitzer-silo', make: 'Spitzer', model: 'SF 2735 silos', type: 'semi_silo', price: 265_000, est: true },
  { id: 'faymonville-lowbed', make: 'Faymonville', model: 'MultiMAX laweta', type: 'semi_lowbed', price: 210_000 },
  { id: 'goldhofer-lowbed', make: 'Goldhofer', model: 'STZ-VP 3 laweta', type: 'semi_lowbed', price: 260_000, est: true },
]

const vehicleById = new Map(CATALOG_VEHICLES.map((c) => [c.id, c]))
const trailerById = new Map(CATALOG_TRAILERS.map((c) => [c.id, c]))

export function catalogVehicle(id: string): CatalogVehicle {
  const c = vehicleById.get(id)
  if (!c) throw new Error(`Nieznany model pojazdu: ${id}`)
  return c
}

export function catalogTrailer(id: string): CatalogTrailer {
  const c = trailerById.get(id)
  if (!c) throw new Error(`Nieznany model naczepy: ${id}`)
  return c
}

/** Np. „Volvo FH 500 4x2”. */
export const makeModel = (c: { make: string; model: string }) => `${c.make} ${c.model}`

export const BRAND_DISCLAIMER = 'Nazwy i znaki towarowe należą do ich właścicieli. Gra nie jest powiązana z producentami.'
