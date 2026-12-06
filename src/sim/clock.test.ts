import { describe, expect, it } from 'vitest'
import { gameTime, realtimeClock, withSpeed } from './clock'

describe('zegar gry', () => {
  it('domyślnie płynie 1:1 z czasem rzeczywistym', () => {
    const c = realtimeClock(1000)
    expect(gameTime(c, 5000)).toBe(5000)
  })

  it('zmiana prędkości nie przeskakuje czasu', () => {
    const c = withSpeed(realtimeClock(0), 60, 1000)
    expect(gameTime(c, 1000)).toBe(1000)
    expect(gameTime(c, 2000)).toBe(1000 + 60_000)
  })

  it('pauza zatrzymuje czas', () => {
    const c = withSpeed(realtimeClock(0), 0, 1000)
    expect(gameTime(c, 99_000)).toBe(1000)
  })
})
