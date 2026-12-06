import type { LngLat, Route } from './types'

export interface Pose {
  pos: LngLat
  /** Kierunek jazdy w stopniach, 0 = północ, zgodnie z ruchem wskazówek zegara. */
  bearing: number
  /** 0..1 */
  progress: number
}

/** Pozycja na trasie po upływie `elapsedS` sekund od wyjazdu. */
export function poseAt(route: Route, elapsedS: number): Pose {
  const { coords, cumTime, durationS } = route
  const last = coords.length - 1
  if (last < 1) return { pos: coords[0], bearing: 0, progress: 1 }

  const t = Math.min(Math.max(elapsedS, 0), cumTime[last])
  // Szukamy segmentu i, dla którego cumTime[i] <= t <= cumTime[i+1].
  let lo = 0
  let hi = last - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (cumTime[mid] <= t) lo = mid
    else hi = mid - 1
  }
  const i = lo
  const a = coords[i]
  const b = coords[i + 1]
  const segT = cumTime[i + 1] - cumTime[i]
  const f = segT > 0 ? (t - cumTime[i]) / segT : 1

  return {
    pos: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f],
    bearing: bearingBetween(a, b),
    progress: durationS > 0 ? t / durationS : 1,
  }
}

export function bearingBetween(a: LngLat, b: LngLat): number {
  const rad = Math.PI / 180
  const f1 = a[1] * rad
  const f2 = b[1] * rad
  const dl = (b[0] - a[0]) * rad
  const y = Math.sin(dl) * Math.cos(f2)
  const x = Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl)
  return (Math.atan2(y, x) / rad + 360) % 360
}
