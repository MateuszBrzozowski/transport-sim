import { describe, expect, it } from 'vitest'
import { DISPATCHER_TIERS, dispatcherMissing, dispatcherTier, queueLimit, queueRefusal, queueUsed } from './dispatcher'
import type { Job, Phase } from './types'

const phase = (kind: Phase['kind'], startAt: number, endAt: number): Phase =>
  ({ kind, startAt, endAt, label: kind, ...(kind === 'drive' ? { route: { coords: [[0, 0], [1, 1]], cumTime: [0, 1], distanceM: 1, durationS: 1 } } : {}) }) as Phase
/** Zlecenie: jazda 0–10, załadunek 10–20, jazda 20–30, rozładunek od 30 do 40 (przesunięte o `t`). */
const orderJob = (t: number): Job => ({
  kind: 'order',
  orderId: `o${t}`,
  endPlaceName: 'B',
  phases: [phase('drive', t, t + 10), phase('load', t + 10, t + 20), phase('drive', t + 20, t + 30), phase('unload', t + 30, t + 40)],
})
const returnJob = (t: number): Job => ({ kind: 'return', orderId: null, endPlaceName: 'Baza', phases: [phase('drive', t, t + 10)] })

describe('dyspozytor: limit zleceń w kolejce pojazdu', () => {
  it('bez dyspozytora jedno zlecenie naraz; poziomy dają więcej, najwyższy bez limitu', () => {
    expect(queueLimit(null)).toBe(1)
    expect(DISPATCHER_TIERS.map((t) => queueLimit({ level: t.level }))).toEqual([2, 3, 5, Infinity])
  })
  it('powrót do bazy się nie liczy', () => {
    const v = { jobs: [orderJob(0), returnJob(40)] }
    expect(queueUsed(v, 0)).toBe(1)
    expect(queueRefusal({ jobs: [orderJob(0)] }, null, 0)).toMatch(/kolejka pełna/)
    expect(queueRefusal({ jobs: [returnJob(0)] }, null, 0)).toBeNull()
  })
  it('zlecenie w trakcie rozładunku już nie zajmuje miejsca', () => {
    const v = { jobs: [orderJob(0)] }
    expect(queueRefusal(v, null, 29)).not.toBeNull()
    expect(queueRefusal(v, null, 30)).toBeNull()
  })
  it('kilka naraz (koszyk): limit liczy wszystkie dodawane', () => {
    const v = { jobs: [orderJob(0)] }
    expect(queueRefusal(v, { level: 2 }, 0, 2)).toBeNull()
    expect(queueRefusal(v, { level: 2 }, 0, 3)).toMatch(/3\/3|pełna/)
    expect(queueRefusal(v, { level: 4 }, 0, 50)).toBeNull()
  })
  it('pierwszy poziom po pierwszym dostarczonym zleceniu; wyższe wymagają rozwoju firmy', () => {
    expect(dispatcherMissing(dispatcherTier(1), 0, 1)).toHaveLength(1)
    expect(dispatcherMissing(dispatcherTier(1), 1, 1)).toEqual([])
    expect(dispatcherMissing(dispatcherTier(2), 10, 1)).toHaveLength(1)
    expect(dispatcherMissing(dispatcherTier(3), 500, 1)).toEqual(['poziom banku 2'])
    expect(dispatcherMissing(dispatcherTier(4), 500, 3)).toEqual([])
  })
})
