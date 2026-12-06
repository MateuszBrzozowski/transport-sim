import { describe, expect, it } from 'vitest'
import { parseOsrm } from './osrm'

describe('parseOsrm', () => {
  it('składa skumulowane czasy z segmentów', () => {
    const r = parseOsrm({
      code: 'Ok',
      routes: [
        {
          distance: 1234,
          duration: 30,
          geometry: { coordinates: [[0, 0], [0, 1], [1, 1]] },
          legs: [{ annotation: { duration: [10, 20] } }],
        },
      ],
    })
    expect(r.cumTime).toEqual([0, 10, 30])
    expect(r.durationS).toBe(30)
    expect(r.distanceM).toBe(1234)
  })

  it('zgłasza brak trasy', () => {
    expect(() => parseOsrm({ code: 'NoRoute', message: 'Impossible route' })).toThrow('Impossible route')
  })
})
