import type { Body } from './vehicles'

/** Rodzaj towaru: czym go wozić i w jakich ilościach się trafia. */
export interface CargoType {
  name: string
  bodies: Body[]
  minKg: number
  maxKg: number
  /** Średnia masa palety; null = towar nie na paletach. */
  kgPerPallet: number | null
}

export const CARGO_TYPES: CargoType[] = [
  { name: 'Paczki kurierskie', bodies: ['box', 'tarp'], minKg: 200, maxKg: 1000, kgPerPallet: 200 },
  { name: 'Meble', bodies: ['box', 'tarp'], minKg: 400, maxKg: 4000, kgPerPallet: 150 },
  { name: 'Elektronika', bodies: ['box', 'tarp'], minKg: 300, maxKg: 6000, kgPerPallet: 250 },
  { name: 'Palety z napojami', bodies: ['tarp', 'box'], minKg: 4000, maxKg: 24000, kgPerPallet: 800 },
  { name: 'Części samochodowe', bodies: ['tarp', 'box'], minKg: 1000, maxKg: 20000, kgPerPallet: 600 },
  { name: 'Stal w kręgach', bodies: ['tarp'], minKg: 10000, maxKg: 24000, kgPerPallet: null },
  { name: 'Żywność chłodzona', bodies: ['reefer'], minKg: 1000, maxKg: 22000, kgPerPallet: 700 },
  { name: 'Mrożonki', bodies: ['reefer'], minKg: 2000, maxKg: 22000, kgPerPallet: 700 },
  { name: 'Leki', bodies: ['reefer'], minKg: 300, maxKg: 3000, kgPerPallet: 200 },
  { name: 'Kruszywo', bodies: ['tipper'], minKg: 10000, maxKg: 25000, kgPerPallet: null },
  { name: 'Piasek', bodies: ['tipper'], minKg: 10000, maxKg: 25000, kgPerPallet: null },
  { name: 'Zboże', bodies: ['tipper'], minKg: 15000, maxKg: 25000, kgPerPallet: null },
  { name: 'Bloczki budowlane', bodies: ['hds', 'tarp'], minKg: 2000, maxKg: 8000, kgPerPallet: 1000 },
  { name: 'Olej napędowy', bodies: ['tank'], minKg: 18000, maxKg: 25000, kgPerPallet: null },
  { name: 'Mleko', bodies: ['tank'], minKg: 12000, maxKg: 25000, kgPerPallet: null },
  { name: 'Cement luzem', bodies: ['silo'], minKg: 18000, maxKg: 25000, kgPerPallet: null },
  { name: 'Mąka', bodies: ['silo'], minKg: 12000, maxKg: 25000, kgPerPallet: null },
  { name: 'Maszyna budowlana', bodies: ['lowbed'], minKg: 8000, maxKg: 25000, kgPerPallet: null },
]
