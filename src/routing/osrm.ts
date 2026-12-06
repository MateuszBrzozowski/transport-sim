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

export async function fetchRoute(from: LngLat, to: LngLat): Promise<Route> {
  const url =
    `${OSRM_URL}/${from[0]},${from[1]};${to[0]},${to[1]}` +
    '?overview=full&geometries=geojson&annotations=duration'
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Serwer tras odpowiedział ${res.status}`)
  return parseOsrm(await res.json())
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
