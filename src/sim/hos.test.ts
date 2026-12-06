import { describe, expect, it } from 'vitest'
import { BREAK, DAILY_REST, H, MIN, REDUCED_REST, WEEKLY_REST, advance, allowance, freshHos, hosSummary, mondayOf, planDrive, restBeforeWork } from './hos'

// Środa 2 grudnia 2026, 8:00 czasu lokalnego.
const WED = new Date(2026, 11, 2, 8).getTime()

describe('czas pracy kierowcy', () => {
  it('poniedziałek tygodnia', () => {
    expect(new Date(mondayOf(WED)).getDay()).toBe(1)
    expect(new Date(mondayOf(WED)).getDate()).toBe(30)
  })

  it('krótka jazda bez przerw', () => {
    expect(planDrive(freshHos(WED), 4 * H).rests).toEqual([])
  })

  it('po 4,5 h jazdy przerwa 45 min', () => {
    const { rests } = planDrive(freshHos(WED), 6 * H)
    expect(rests).toEqual([{ atMs: 4.5 * H, ms: BREAK, kind: 'break' }])
  })

  it('po 9 h jazdy odpoczynek dobowy zamiast drugiej przerwy', () => {
    const { rests, end } = planDrive(freshHos(WED), 12 * H)
    expect(rests).toEqual([
      { atMs: 4.5 * H, ms: BREAK, kind: 'break' },
      { atMs: 9 * H, ms: DAILY_REST, kind: 'daily' },
    ])
    expect(end.dayDriveMs).toBe(3 * H)
  })

  it('wydłużony dzień 10 h, najwyżej dwa razy w tygodniu', () => {
    let h = freshHos(WED)
    h = advance(h, 4.5 * H, 'drive')
    h = advance(h, BREAK, 'idle')
    h = advance(h, 4.5 * H, 'drive')
    h = advance(h, BREAK, 'idle')
    // Jeszcze godzina jazdy (10 h dziennie) jest dozwolona.
    expect(allowance(h)).toEqual({ ms: H, kind: 'daily' })
    h = advance(h, H, 'drive')
    expect(hosSummary(h).extLeft).toBe(1)
  })

  it('postój 45 min zeruje jazdę ciągłą, 11 h zeruje dzień, 45 h skrócone odpoczynki', () => {
    let h = advance(freshHos(WED), 4 * H, 'drive')
    h = advance(h, 30 * MIN, 'idle')
    expect(h.contDriveMs).toBe(4 * H)
    h = advance(h, 15 * MIN, 'idle')
    expect(h.contDriveMs).toBe(0)
    expect(h.dayDriveMs).toBe(4 * H)
    h = advance(h, DAILY_REST, 'idle')
    expect(h.dayDriveMs).toBe(0)
    expect(h.dayStart).toBeNull()
  })

  it('skrócony odpoczynek dobowy liczy się przy powrocie do pracy', () => {
    let h = advance(freshHos(WED), 2 * H, 'drive')
    h = advance(h, REDUCED_REST, 'idle')
    expect(h.dayStart).toBeNull()
    h = advance(h, MIN, 'drive')
    expect(h.reducedUsed).toBe(1)
    h = advance(h, WEEKLY_REST, 'idle')
    expect(h.reducedUsed).toBe(0)
  })

  it('limit tygodniowy: odpoczynek do poniedziałku', () => {
    const h = { ...freshHos(WED), weekDriveMs: 55 * H }
    const { rests } = planDrive(h, 2 * H)
    expect(rests).toHaveLength(1)
    expect(rests[0].kind).toBe('weekly')
    expect(rests[0].atMs).toBe(H)
    expect(WED + H + rests[0].ms).toBe(mondayOf(WED) + 7 * 24 * H)
  })

  it('nowy tydzień zeruje licznik tygodniowy, zapamiętuje poprzedni', () => {
    const h = advance({ ...freshHos(WED), weekDriveMs: 40 * H }, 7 * 24 * H, 'idle')
    expect(h.weekDriveMs).toBe(0)
    expect(h.prevWeekDriveMs).toBe(40 * H)
    expect(hosSummary(h).weekLimitMs).toBe(50 * H)
  })

  it('odpoczynek tygodniowy najpóźniej po 6 dobach', () => {
    const h = { ...freshHos(WED), weeklyRestEnd: WED - 144 * H + 30 * MIN }
    const { rests } = planDrive(h, H)
    expect(rests[0]).toEqual({ atMs: 30 * MIN, ms: WEEKLY_REST, kind: 'weekly' })
  })

  it('praca, która nie zmieści się w dniu pracy, czeka na odpoczynek', () => {
    let h = advance(freshHos(WED), 4 * H, 'drive')
    h = advance(h, 8.5 * H, 'work')
    expect(restBeforeWork(h, 30 * MIN)).toBeNull()
    expect(restBeforeWork(h, 3 * H)).toBe('daily')
  })
})
