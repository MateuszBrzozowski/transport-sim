import { describe, expect, it } from 'vitest'
import { findTown, normalizeName } from './places'

describe('wyszukiwanie miejscowości', () => {
  it('działa bez polskich znaków i po początku nazwy', () => {
    expect(normalizeName('Łódź')).toBe('lodz')
    expect(findTown('lodz')?.name).toBe('Łódź')
    expect(findTown('ŁÓDŹ')?.name).toBe('Łódź')
    expect(findTown('stryk')?.name).toBe('Stryków')
    expect(findTown('piotrk')?.name).toBe('Piotrków Trybunalski')
    expect(findTown('x')).toBeNull()
  })
})
