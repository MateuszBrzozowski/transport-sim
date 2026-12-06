import type { LngLat, Place } from '../sim/types'
import { haversineM } from '../sim/geo'
import rawTowns from './towns.json'

/** Miejscowość, w której mogą być załadunki i rozładunki. */
export interface Town extends Place {
  pop: number
}

/** 216 miejscowości w Polsce powyżej 20 tys. mieszkańców (OpenStreetMap, 2026-12) plus węzły logistyczne (Stryków, Błonie). */
export const TOWNS: Town[] = rawTowns.map((t) => ({ ...t, pos: t.pos as LngLat }))

const byId = new Map(TOWNS.map((t) => [t.id, t]))
export const townById = (id: string): Town => {
  const t = byId.get(id)
  if (!t) throw new Error(`Nieznana miejscowość: ${id}`)
  return t
}

/** Najbliższa miejscowość z listy, do opisu „okolice: …”. */
export function nearestTown(pos: LngLat): Town {
  let best = TOWNS[0]
  let bestD = Infinity
  for (const t of TOWNS) {
    const d = haversineM(pos, t.pos)
    if (d < bestD) {
      bestD = d
      best = t
    }
  }
  return best
}

/** Do wyszukiwania bez polskich znaków i wielkości liter: „lodz” = „Łódź”. */
export const normalizeName = (s: string) =>
  s
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()

/** Miejscowość pasująca do wpisanego tekstu: najpierw dokładnie, potem po początku nazwy (największa). */
/**
 * Czy nazwa miejscowości pasuje do wpisanego tekstu (już znormalizowanego): od początku nazwy
 * albo od początku któregoś członu („kozle” → Kędzierzyn-Koźle). Nie w środku słowa: „lodz” ≠ Kłodzko.
 */
export function nameMatches(name: string, q: string): boolean {
  const n = normalizeName(name)
  return n.startsWith(q) || n.split(/[\s-]+/).some((w) => w.startsWith(q))
}

export function findTown(query: string): Town | null {
  const q = normalizeName(query)
  if (q.length < 2) return null
  return (
    TOWNS.find((t) => normalizeName(t.name) === q) ??
    TOWNS.filter((t) => normalizeName(t.name).startsWith(q)).sort((a, b) => b.pop - a.pop)[0] ??
    null
  )
}

export const DEFAULT_BASE: Place = { id: 'base', name: 'Łódź', pos: [19.4, 51.745] }

/** Baza w wybranej miejscowości (id miejscowości, więc działa podpowiedź wyróżnika tablic). */
export const baseIn = (town: Town): Place => ({ id: town.id, name: town.name, pos: town.pos })
