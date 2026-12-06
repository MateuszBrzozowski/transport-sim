import type { LngLat, Route } from '../sim/types'

// Publiczny serwer demo OSRM: wystarczy na prototyp, ale nie na produkcję
// (limit ok. 1 zapytania na sekundę, brak gwarancji dostępności).
const OSRM_URL = 'https://router.project-osrm.org/route/v1/driving'

interface OsrmResponse {
  code: string
  message?: string
  routes?: {
    distance: number
    duration: number
    geometry: { coordinates: LngLat[] }
    legs: { annotation: { duration: number[] } }[]
  }[]
}

/** Odstęp między zapytaniami: serwer demo przyjmuje ok. 1 zapytanie na sekundę. */
const GAP_MS = 1100
let nextSlot = 0
const cache = new Map<string, Promise<Route>>()
const CACHE_MAX = 200

/** Trasa samochodowa z OSRM (surowa, profil osobowy). Zapytania idą po kolei, powtórki z pamięci. */
export function fetchRoute(from: LngLat, to: LngLat): Promise<Route> {
  const key = `${from[0]},${from[1]};${to[0]},${to[1]}`
  const hit = cache.get(key)
  if (hit) return hit
  const now = Date.now()
  const wait = Math.max(0, nextSlot - now)
  nextSlot = Math.max(now, nextSlot) + GAP_MS
  const promise = new Promise((r) => setTimeout(r, wait)).then(async () => {
    const res = await fetch(`${OSRM_URL}/${key}?overview=full&geometries=geojson&annotations=duration`)
    if (!res.ok) throw new Error(`Serwer tras odpowiedział ${res.status}`)
    return parseOsrm(await res.json())
  })
  cache.set(key, promise)
  promise.catch(() => cache.delete(key))
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!)
  return promise
}

export function parseOsrm(json: OsrmResponse): Route {
  const r = json.routes?.[0]
  if (json.code !== 'Ok' || !r) throw new Error(json.message ?? `Brak trasy (${json.code})`)

  const coords = r.geometry.coordinates
  const segDurations = r.legs.flatMap((leg) => leg.annotation.duration)
  if (segDurations.length !== coords.length - 1) {
    throw new Error('Niespójna odpowiedź serwera tras')
  }
  const cumTime = [0]
  for (const d of segDurations) cumTime.push(cumTime[cumTime.length - 1] + d)

  return { coords, cumTime, distanceM: r.distance, durationS: cumTime[cumTime.length - 1] }
}
