import { describe, expect, it } from 'vitest'
import { bearingBetween, poseAt } from './movement'
import type { Route } from './types'

const route: Route = {
  coords: [
    [0, 0],
    [0, 1],
    [1, 1],
  ],
  cumTime: [0, 100, 300],
  distanceM: 0,
  durationS: 300,
}

describe('poseAt', () => {
  it('na starcie stoi w pierwszym punkcie', () => {
    expect(poseAt(route, 0).pos).toEqual([0, 0])
  })

  it('interpoluje w obrębie segmentu wg czasu', () => {
    expect(poseAt(route, 50).pos).toEqual([0, 0.5])
    expect(poseAt(route, 200).pos).toEqual([0.5, 1])
  })

  it('po czasie przejazdu stoi na końcu', () => {
    const p = poseAt(route, 9999)
    expect(p.pos).toEqual([1, 1])
    expect(p.progress).toBe(1)
  })

  it('przed wyjazdem stoi na starcie', () => {
    expect(poseAt(route, -10).pos).toEqual([0, 0])
  })

  it('liczy postęp', () => {
    expect(poseAt(route, 150).progress).toBeCloseTo(0.5)
  })

  it('zwraca kierunek bieżącego segmentu', () => {
    expect(poseAt(route, 50).bearing).toBeCloseTo(0)
    expect(poseAt(route, 200).bearing).toBeCloseTo(90, 0)
  })
})

describe('bearingBetween', () => {
  it('południe i zachód', () => {
    expect(bearingBetween([0, 1], [0, 0])).toBeCloseTo(180)
    expect(bearingBetween([1, 0], [0, 0])).toBeCloseTo(270)
  })
})
