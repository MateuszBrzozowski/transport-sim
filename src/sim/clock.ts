/**
 * Zegar gry. Domyślnie płynie 1:1 z czasem rzeczywistym.
 * Mnożnik służy do testów (x60, x600) i pauzy (0).
 * Zegar zapamiętuje punkt zaczepienia, więc po zamknięciu karty czas leci dalej.
 */
export interface ClockState {
  realAnchor: number
  gameAnchor: number
  speed: number
}

export function realtimeClock(realNow: number): ClockState {
  return { realAnchor: realNow, gameAnchor: realNow, speed: 1 }
}

export function gameTime(clock: ClockState, realNow: number): number {
  return clock.gameAnchor + (realNow - clock.realAnchor) * clock.speed
}

export function withSpeed(clock: ClockState, speed: number, realNow: number): ClockState {
  return { realAnchor: realNow, gameAnchor: gameTime(clock, realNow), speed }
}
