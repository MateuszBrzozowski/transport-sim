import { freshHos, withTacho } from './hos'
import { hashSeed, mulberry32, poisson, weightedPick } from './rng'
import type { Driver, License, Vehicle } from './types'
import { type VehicleClass, hasTacho, vehicleModel } from './vehicles'

/**
 * Kierowcy: prawo jazdy, pensje, diety i rynek kandydatów (docs/kierowcy.md).
 * Kandydaci wynikają z ziarna gry i czasu (jak giełda), więc nie są zapisywani.
 */

export const LICENSE_NAMES: Record<License, string> = { B: 'B', C: 'C', CE: 'C+E' }

/** Jakie prawo jazdy jest potrzebne do pojazdu danej klasy. */
export const LICENSE_FOR: Record<VehicleClass, License> = { van: 'B', rigid: 'C', tractor: 'CE' }

const RANK: Record<License, number> = { B: 0, C: 1, CE: 2 }

/**
 * Wszystkie kategorie kierowcy, np. „B, C, C+E”. W praktyce kat. C wymaga B, a C+E wymaga C,
 * więc `license` to najwyższa kategoria, a niższe ma się z nią w pakiecie.
 */
export const licenseText = (l: License) => (Object.keys(RANK) as License[]).filter((x) => RANK[x] <= RANK[l]).map((x) => LICENSE_NAMES[x]).join(', ')

/** Czy kierowca z prawem jazdy `has` może prowadzić pojazd (wyższa kategoria obejmuje niższe). */
export const canDrive = (has: License, v: Vehicle) => RANK[has] >= RANK[LICENSE_FOR[vehicleModel(v).cls]]

/**
 * Koszt pracodawcy za dobę (zł): pensja brutto × ok. 1,2 (składki pracodawcy) / 30,4 dnia.
 * Pensje brutto (szacunek z ogłoszeń i wynagrodzenia.pl, 2026): bus kat. B ok. 6,5 tys.,
 * solówka kat. C ok. 8,5 tys., zestaw C+E w kraju ok. 9,5 tys. zł miesięcznie.
 */
export const WAGE_DAY: Record<License, number> = { B: 255, C: 335, CE: 375 }

/** Dieta krajowa za dobę podróży (45 zł) i ryczałt za nocleg (150% diety), za każdą noc poza bazą. */
export const PER_DIEM = 45
export const NIGHT_LUMP = 67.5
export const NIGHT_AWAY = PER_DIEM + NIGHT_LUMP

/** Kierowca przypisany do pojazdu. */
export const driverOf = (drivers: Driver[], vehicleId: string) => drivers.find((d) => d.vehicleId === vehicleId) ?? null

// ── Imiona i nazwiska ──────────────────────────────────────────────────

const MEN = ['Adam', 'Andrzej', 'Bartosz', 'Daniel', 'Dariusz', 'Grzegorz', 'Jacek', 'Jakub', 'Jan', 'Janusz', 'Kamil', 'Krzysztof', 'Łukasz', 'Marcin', 'Marek', 'Mariusz', 'Michał', 'Mirosław', 'Paweł', 'Piotr', 'Rafał', 'Robert', 'Sebastian', 'Sławomir', 'Tomasz', 'Wojciech', 'Zbigniew']
const WOMEN = ['Agnieszka', 'Anna', 'Beata', 'Ewa', 'Joanna', 'Justyna', 'Karolina', 'Katarzyna', 'Magdalena', 'Monika']
/** Nazwiska w formie męskiej; przymiotnikowe (`-ski`, `-cki`, `-dzki`, `-y`) mają formę żeńską na `-a`. */
const SURNAMES = ['Nowak', 'Kowalski', 'Wiśniewski', 'Wójcik', 'Kowalczyk', 'Kamiński', 'Lewandowski', 'Zieliński', 'Szymański', 'Woźniak', 'Dąbrowski', 'Kozłowski', 'Jankowski', 'Mazur', 'Kwiatkowski', 'Krawczyk', 'Piotrowski', 'Grabowski', 'Nowakowski', 'Pawłowski', 'Michalski', 'Król', 'Wieczorek', 'Jabłoński', 'Wróbel', 'Majewski', 'Olszewski', 'Stępień', 'Malinowski', 'Jaworski', 'Adamczyk', 'Dudek', 'Nowicki', 'Pawlak', 'Górski', 'Witkowski', 'Walczak', 'Sikora', 'Baran', 'Rutkowski', 'Michalak', 'Szewczyk', 'Ostrowski', 'Tomaszewski', 'Pietrzak', 'Zalewski', 'Wróblewski', 'Marciniak', 'Jasiński', 'Zawadzki', 'Bąk', 'Jakubowski', 'Sadowski', 'Duda', 'Włodarczyk', 'Wilk', 'Chmielewski', 'Borkowski', 'Sokołowski', 'Szczepański', 'Sawicki', 'Lis', 'Kucharski', 'Kalinowski', 'Wysocki', 'Mazurek', 'Kubiak', 'Kołodziej', 'Czarnecki', 'Sobczak', 'Konieczny', 'Urbański', 'Głowacki', 'Zakrzewski', 'Krajewski', 'Wasilewski', 'Kaczmarek', 'Kaczmarczyk', 'Zając', 'Pietrzyk', 'Sikorski']

const feminine = (s: string) => (/(ski|cki|dzki|y)$/.test(s) ? `${s.slice(0, -1)}a` : s)

function randomName(rand: () => number): string {
  const woman = rand() < 0.12
  const first = woman ? WOMEN[Math.floor(rand() * WOMEN.length)] : MEN[Math.floor(rand() * MEN.length)]
  const last = SURNAMES[Math.floor(rand() * SURNAMES.length)]
  return `${first} ${woman ? feminine(last) : last}`
}

// ── Rynek kandydatów ───────────────────────────────────────────────────

export const CANDIDATE_SLOT_MS = 6 * 3_600_000
/** Kandydat czeka na odpowiedź tyle czasu. */
export const CANDIDATE_LIFE_MS = 48 * 3_600_000
/** Średnio tylu nowych kandydatów na odcinek (ok. 3 na dobę, więc naraz kilku): kierowców na rynku brakuje. */
const CANDIDATES_PER_SLOT = 0.75
/**
 * Udział kategorii wśród kandydatów wg poziomu firmy (banku): mała firma z busami ma na ogłoszenie
 * odpowiedzi głównie od kierowców kat. B, większa przyciąga zawodowych kierowców C i C+E.
 */
const LICENSE_SHARE: Record<1 | 2 | 3, [License, number][]> = {
  1: [
    ['B', 7],
    ['C', 2],
    ['CE', 1],
  ],
  2: [
    ['B', 4],
    ['C', 4],
    ['CE', 2],
  ],
  3: [
    ['B', 3],
    ['C', 3],
    ['CE', 4],
  ],
}

/** Kandydaci kat. B od pierwszej chwili nowej firmy (żeby było z kogo wybrać na start), ważni tyle godzin. */
export const START_POOL_LIFE_MS = 72 * 3_600_000

export interface Candidate {
  id: string
  name: string
  license: License
  wageDay: number
  since: number
  until: number
}

function slotCandidates(seed: number, slot: number, level: 1 | 2 | 3): Candidate[] {
  const rand = mulberry32(hashSeed(seed ^ 0x5eed, slot))
  const n = poisson(CANDIDATES_PER_SLOT, rand)
  const since = slot * CANDIDATE_SLOT_MS + Math.floor(rand() * CANDIDATE_SLOT_MS)
  return Array.from({ length: n }, (_, i) => {
    const license = weightedPick(
      LICENSE_SHARE[level].map(([l]) => l),
      LICENSE_SHARE[level].map(([, w]) => w),
      rand,
    )
    // Oczekiwania płacowe ±15% wokół średniej dla kategorii.
    const wageDay = Math.round((WAGE_DAY[license] * (0.85 + rand() * 0.3)) / 5) * 5
    const at = since + i * 17 * 60_000
    return { id: `k${slot}-${i}`, name: randomName(rand), license, wageDay, since: at, until: at + CANDIDATE_LIFE_MS }
  })
}

/** Pula startowa: `n` kandydatów kat. B od chwili założenia firmy. */
export function startPool(seed: number, foundedAt: number, n: number): Candidate[] {
  const rand = mulberry32(hashSeed(seed ^ 0x57a7, 0))
  return Array.from({ length: n }, (_, i) => {
    const wageDay = Math.round((WAGE_DAY.B * (0.85 + rand() * 0.3)) / 5) * 5
    return { id: `s-${i}`, name: randomName(rand), license: 'B', wageDay, since: foundedAt, until: foundedAt + START_POOL_LIFE_MS }
  })
}

export interface CandidateMarket {
  /** Poziom firmy (banku): od niego zależy, jakich kierowców jest najwięcej. */
  level: 1 | 2 | 3
  foundedAt: number
  /** Ilu kandydatów kat. B czeka od startu firmy (0 = bez puli). */
  startPool: number
}

/** Kandydaci do zatrudnienia w chwili `now` (bez tych, których już zatrudniono albo odrzucono: `taken`). */
export function activeCandidates(seed: number, now: number, taken: ReadonlySet<string>, market: CandidateMarket = { level: 3, foundedAt: 0, startPool: 0 }): Candidate[] {
  const last = Math.floor(now / CANDIDATE_SLOT_MS)
  const first = Math.floor((now - CANDIDATE_LIFE_MS) / CANDIDATE_SLOT_MS)
  const list: Candidate[] = []
  const add = (c: Candidate) => c.since <= now && now < c.until && !taken.has(c.id) && list.push(c)
  for (let s = first; s <= last; s++) for (const c of slotCandidates(seed, s, market.level)) add(c)
  if (market.startPool) for (const c of startPool(seed, market.foundedAt, market.startPool)) add(c)
  return list.sort((a, b) => b.since - a.since)
}

export function hireCandidate(c: Candidate, now: number): Driver {
  return { id: c.id, name: c.name, license: c.license, wageDay: c.wageDay, vehicleId: null, hiredAt: now, paidUntil: now, hos: freshHos(now) }
}

/** Kierowcy na start: po jednym na pojazd, z prawem jazdy, jakiego ten wymaga. */
export function startingDrivers(seed: number, vehicles: Vehicle[], now: number): Driver[] {
  const rand = mulberry32(hashSeed(seed ^ 0xd21, 1))
  return vehicles.map((v, i) => {
    const license = LICENSE_FOR[vehicleModel(v).cls]
    return {
      id: `d${i + 1}`,
      name: randomName(rand),
      license,
      wageDay: WAGE_DAY[license],
      vehicleId: v.id,
      hiredAt: now,
      paidUntil: now,
      hos: withTacho(freshHos(now), hasTacho(v)),
    }
  })
}
