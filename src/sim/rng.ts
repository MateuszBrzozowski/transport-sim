/** Deterministyczne losowanie: te same ziarno i klucz dają ten sam ciąg liczb. */

/** Generator mulberry32; zwraca liczby z [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Miesza dwie liczby całkowite w jedno ziarno. */
export function hashSeed(a: number, b: number): number {
  let h = (Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35)) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0
  return (h ^ (h >>> 16)) >>> 0
}

/** Liczba z rozkładu Poissona o średniej `mean` (metoda Knutha, dla małych średnich). */
export function poisson(mean: number, rand: () => number): number {
  const limit = Math.exp(-mean)
  let k = 0
  let p = rand()
  while (p > limit) {
    k++
    p *= rand()
  }
  return k
}

/** Losowanie ważone; `weights[i]` to waga `items[i]`. */
export function weightedPick<T>(items: T[], weights: number[], rand: () => number): T {
  let total = 0
  for (const w of weights) total += w
  let r = rand() * total
  for (let i = 0; i < items.length; i++) {
    r -= weights[i]
    if (r < 0) return items[i]
  }
  return items[items.length - 1]
}
