import { create } from 'zustand'
import type { Body } from '../sim/vehicles'
import type { Reach } from '../sim/types'

/**
 * Filtry giełdy. Osobno od stanu gry i bez zapisu: mają przetrwać przejście na inną zakładkę
 * (np. do koszyka i z powrotem), ale nie odświeżenie strony.
 */
export interface MarketFilters {
  body: '' | 'fleet' | Body
  reach: '' | Reach
  maxKm: string
  /** Rozładunek (B) najwyżej tyle km od bazy: kursy, po których pojazd kończy blisko domu. */
  maxBKm: string
  distFrom: 'base' | 'fleet'
  text: string
  /** Gdzie szukać wpisanej miejscowości: w załadunku, rozładunku albo w obu. */
  searchIn: 'ab' | 'a' | 'b'
  /** Druga miejscowość przy „Załadunek” (dokąd) albo „Rozładunek” (skąd), z promieniem w km ('' = sama nazwa). */
  otherText: string
  otherKm: string
  minT: string
  maxT: string
  maxPal: string
  /** Termin załadunku: dzień (od dziś) i godziny; '' = kiedykolwiek. */
  loadDay: '' | '0' | '1' | '2'
  loadFromH: string
  loadToH: string
  /** Termin rozładunku: dzień (od dziś) i godziny; '' = kiedykolwiek. */
  unloadDay: '' | '0' | '1' | '2' | '3'
  unloadFromH: string
  unloadToH: string
  /** Tryb „dla pojazdu”: załadunek najwyżej tyle km od miejsca, gdzie pojazd będzie wolny ('' = bez limitu). */
  vehicleKm: string
  /** Liczyć start pojazdu po kursach z koszyka. */
  afterBasket: boolean
  /** Ukryć oferty, z którymi pojazd się nie wyrobi (domyślnie są tylko wyszarzone). */
  hideLate: boolean
}

export const DEFAULT_FILTERS: MarketFilters = {
  body: '',
  reach: '',
  maxKm: '',
  maxBKm: '',
  distFrom: 'base',
  text: '',
  searchIn: 'ab',
  otherText: '',
  otherKm: '30',
  minT: '',
  maxT: '',
  maxPal: '',
  loadDay: '',
  loadFromH: '',
  loadToH: '',
  unloadDay: '',
  unloadFromH: '',
  unloadToH: '',
  vehicleKm: '100',
  afterBasket: true,
  hideLate: false,
}

/** Giełda albo ogłoszenia: każda zakładka ma własne filtry. */
export type Board = 'market' | 'ads'

interface MarketStore {
  filters: Record<Board, MarketFilters>
  setFilters(board: Board, patch: Partial<MarketFilters>): void
  /** Czyści filtry; ustawienia trybu „dla pojazdu” zostają. */
  clearFilters(board: Board): void
}

export const useMarketFilters = create<MarketStore>()((set, get) => ({
  filters: { market: DEFAULT_FILTERS, ads: DEFAULT_FILTERS },
  setFilters: (board, patch) => set({ filters: { ...get().filters, [board]: { ...get().filters[board], ...patch } } }),
  clearFilters: (board) => {
    const { vehicleKm, afterBasket, hideLate } = get().filters[board]
    set({ filters: { ...get().filters, [board]: { ...DEFAULT_FILTERS, vehicleKm, afterBasket, hideLate } } })
  },
}))
