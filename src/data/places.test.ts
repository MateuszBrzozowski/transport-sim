import { describe, expect, it } from 'vitest'
import { findTown, nameMatches, normalizeName } from './places'

describe('nameMatches', () => {
  const q = (s: string) => normalizeName(s)
  it('pasuje od początku nazwy, bez polskich znaków', () => {
    expect(nameMatches('Łódź', q('lodz'))).toBe(true)
    expect(nameMatches('Łódź', q('Łódź'))).toBe(true)
    expect(nameMatches('Łódź', q('lo'))).toBe(true)
  })
  it('nie pasuje w środku słowa (Kłodzko to nie Łódź)', () => {
    expect(nameMatches('Kłodzko', q('lodz'))).toBe(false)
    expect(nameMatches('Głogów', q('log'))).toBe(false)
  })
  it('pasuje od początku członu nazwy', () => {
    expect(nameMatches('Kędzierzyn-Koźle', q('kozle'))).toBe(true)
    expect(nameMatches('Ostrów Wielkopolski', q('wielko'))).toBe(true)
  })
  it('findTown znajduje Łódź, nie Kłodzko', () => {
    expect(findTown('lodz')?.name).toBe('Łódź')
  })
})
