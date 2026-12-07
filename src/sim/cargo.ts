import type { LoadTier } from './money'
import type { Body } from './vehicles'

/** Rodzaj towaru: czym go wozić i w jakich ilościach się trafia. */
export interface CargoType {
  name: string
  /** Segment giełdy: dla busa, solówki albo pełnego zestawu. */
  segment: LoadTier
  bodies: Body[]
  minKg: number
  maxKg: number
  /** Średnia masa palety; null = towar nie na paletach. */
  kgPerPallet: number | null
  /** Waga przy losowaniu towaru w obrębie segmentu. */
  w: number
}

/**
 * Ten sam towar może wystąpić w kilku segmentach, z innym zakresem masy
 * (meble na busa i meble na solówkę). Masa w segmencie busowym mieści się w busie.
 */
export const CARGO_TYPES: CargoType[] = [
  // Busy: do 1 t, do 10 palet (lekki towar na 6–10 palet tylko dla busa z plandeką).
  { name: 'Paczki kurierskie', segment: 'van', bodies: ['box', 'tarp'], minKg: 100, maxKg: 1000, kgPerPallet: null, w: 3 },
  { name: 'Drobnica paletowa', segment: 'van', bodies: ['tarp', 'box'], minKg: 200, maxKg: 1000, kgPerPallet: 300, w: 3 },
  { name: 'Meble', segment: 'van', bodies: ['box', 'tarp'], minKg: 100, maxKg: 800, kgPerPallet: 200, w: 2 },
  { name: 'Sprzęt AGD', segment: 'van', bodies: ['box', 'tarp'], minKg: 150, maxKg: 1000, kgPerPallet: 250, w: 2 },
  { name: 'Części samochodowe', segment: 'van', bodies: ['tarp', 'box'], minKg: 100, maxKg: 1000, kgPerPallet: 300, w: 2 },
  { name: 'Lekka drobnica paletowa', segment: 'van', bodies: ['tarp', 'box'], minKg: 400, maxKg: 1000, kgPerPallet: 100, w: 2 },

  // Solówki: 1–8 t, do 18 palet (wywrotka do 18 t).
  { name: 'Meble', segment: 'rigid', bodies: ['box', 'tarp'], minKg: 1000, maxKg: 4000, kgPerPallet: 250, w: 2 },
  { name: 'Elektronika', segment: 'rigid', bodies: ['box', 'tarp'], minKg: 1000, maxKg: 6000, kgPerPallet: 350, w: 2 },
  { name: 'Drobnica paletowa', segment: 'rigid', bodies: ['tarp', 'box'], minKg: 1000, maxKg: 8000, kgPerPallet: 450, w: 3 },
  { name: 'Części samochodowe', segment: 'rigid', bodies: ['tarp', 'box'], minKg: 1000, maxKg: 8000, kgPerPallet: 500, w: 2 },
  { name: 'Żywność chłodzona', segment: 'rigid', bodies: ['reefer'], minKg: 1000, maxKg: 7000, kgPerPallet: 400, w: 2 },
  { name: 'Leki', segment: 'rigid', bodies: ['reefer'], minKg: 300, maxKg: 3000, kgPerPallet: 200, w: 1.5 },
  { name: 'Bloczki budowlane', segment: 'rigid', bodies: ['hds', 'tarp'], minKg: 2000, maxKg: 8000, kgPerPallet: 1000, w: 1.5 },
  { name: 'Stal zbrojeniowa', segment: 'rigid', bodies: ['hds', 'tarp'], minKg: 2000, maxKg: 8000, kgPerPallet: null, w: 1 },
  { name: 'Kruszywo', segment: 'rigid', bodies: ['tipper'], minKg: 8000, maxKg: 18000, kgPerPallet: null, w: 1.75 },
  { name: 'Ziemia z wykopów', segment: 'rigid', bodies: ['tipper'], minKg: 8000, maxKg: 18000, kgPerPallet: null, w: 1.75 },

  // Pełne zestawy: ciągnik z naczepą.
  { name: 'Palety z napojami', segment: 'full', bodies: ['tarp', 'box'], minKg: 8000, maxKg: 24000, kgPerPallet: 800, w: 3 },
  { name: 'Artykuły spożywcze', segment: 'full', bodies: ['tarp', 'box'], minKg: 8000, maxKg: 20000, kgPerPallet: 600, w: 3 },
  { name: 'Części samochodowe', segment: 'full', bodies: ['tarp', 'box'], minKg: 8000, maxKg: 20000, kgPerPallet: 600, w: 1.5 },
  { name: 'Stal w kręgach', segment: 'full', bodies: ['tarp'], minKg: 10000, maxKg: 24000, kgPerPallet: null, w: 1.5 },
  { name: 'Żywność chłodzona', segment: 'full', bodies: ['reefer'], minKg: 7000, maxKg: 22000, kgPerPallet: 700, w: 1.2 },
  { name: 'Mrożonki', segment: 'full', bodies: ['reefer'], minKg: 8000, maxKg: 22000, kgPerPallet: 700, w: 1 },
  { name: 'Kruszywo', segment: 'full', bodies: ['tipper'], minKg: 18000, maxKg: 25000, kgPerPallet: null, w: 0.8 },
  { name: 'Piasek', segment: 'full', bodies: ['tipper'], minKg: 18000, maxKg: 25000, kgPerPallet: null, w: 0.8 },
  { name: 'Zboże', segment: 'full', bodies: ['tipper'], minKg: 15000, maxKg: 25000, kgPerPallet: null, w: 0.8 },
  { name: 'Olej napędowy', segment: 'full', bodies: ['tank'], minKg: 18000, maxKg: 25000, kgPerPallet: null, w: 1.4 },
  { name: 'Mleko', segment: 'full', bodies: ['tank'], minKg: 12000, maxKg: 25000, kgPerPallet: null, w: 1.4 },
  { name: 'Cement luzem', segment: 'full', bodies: ['silo'], minKg: 18000, maxKg: 25000, kgPerPallet: null, w: 1.3 },
  { name: 'Mąka', segment: 'full', bodies: ['silo'], minKg: 12000, maxKg: 25000, kgPerPallet: null, w: 0.9 },
  { name: 'Granulat tworzyw', segment: 'full', bodies: ['silo'], minKg: 12000, maxKg: 24000, kgPerPallet: null, w: 0.6 },
  { name: 'Maszyna budowlana', segment: 'full', bodies: ['lowbed'], minKg: 8000, maxKg: 25000, kgPerPallet: null, w: 1 },
  { name: 'Maszyna rolnicza', segment: 'full', bodies: ['lowbed'], minKg: 6000, maxKg: 20000, kgPerPallet: null, w: 0.4 },
]

export const cargoOf = (segment: LoadTier) => CARGO_TYPES.filter((c) => c.segment === segment)
