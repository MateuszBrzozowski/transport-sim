import { describe, expect, it } from 'vitest'
import { BREAK, DAILY_REST, H, MIN, REDUCED_REST, VAN_WEEKLY_REST, WEEKLY_REST, advance, allowance, freshHos, hosOutlook, hosSummary, mondayOf, readyAt, planDrive, restBeforeWork, withTacho } from './hos'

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

describe('dzień pracy (24 h na odpoczynek dobowy)', () => {
  // Jak w grze: dzień od 6:00, ok. 7 h jazdy z przerwą, czekanie i rozładunek do 20:01, dojazd 20 min.
  const day = () => {
    const D6 = new Date(2026, 11, 2, 6).getTime()
    let h = advance(freshHos(D6), 4.5 * H, 'drive')
    h = advance(h, BREAK, 'idle')
    h = advance(h, 2.6 * H, 'drive')
    h = advance(h, new Date(2026, 11, 2, 19, 16).getTime() - h.at, 'idle') // postój < 9 h nie kończy dnia
    h = advance(h, 45 * MIN, 'work') // rozładunek do 20:01
    return advance(h, 20 * MIN, 'drive') // dojazd na załadunek, 20:21
  }

  it('podsumowanie pokazuje początek dnia i najpóźniejszy odpoczynek (15 h przy skróconym)', () => {
    const s = hosSummary(day())
    expect(s.dayStart).toBe(new Date(2026, 11, 2, 6).getTime())
    expect(s.dutyEndAt).toBe(new Date(2026, 11, 2, 21).getTime())
    expect(s.dutyRestMs).toBe(REDUCED_REST)
    expect(s.dayDriveMs).toBeLessThan(7.5 * H)
  })

  it('załadunek, który przekroczyłby koniec dnia pracy, czeka na odpoczynek dobowy mimo zapasu jazdy', () => {
    expect(restBeforeWork(day(), 30 * MIN)).toBe(null) // 20:21 + 30 min < 21:00
    expect(restBeforeWork(day(), 45 * MIN)).toBe('daily') // 21:06 > 21:00
  })

  it('bez dnia pracy nie ma końca dnia', () => {
    expect(hosSummary(freshHos(WED)).dayStart).toBe(null)
    expect(hosSummary(freshHos(WED)).dutyEndAt).toBe(Infinity)
  })
})

describe('co dalej (panel kierowcy)', () => {
  it('wypoczęty: 4,5 h do przerwy, 10 h w dniu, 56 h w tygodniu, wolne najpóźniej za 6 dób na 45 h', () => {
    const o = hosOutlook(freshHos(WED))
    expect(o.next).toEqual({ driveMs: 4.5 * H, kind: 'break', restMs: BREAK })
    expect(o.dayLeftMs).toBe(10 * H)
    expect(o.weekLeftMs).toBe(56 * H)
    expect(new Date(o.weekResetAt).getDay()).toBe(1)
    expect(o.weeklyDueAt).toBe(WED + 144 * H)
    expect(o.weeklyFreeUntil).toBe(WED + 144 * H + WEEKLY_REST)
    expect(o.resting?.weeklyLeftMs).toBe(0)
  })

  it('po pracy i 3 h postoju: ile brakuje do dobowego i tygodniowego', () => {
    let h = advance(freshHos(WED), 4 * H, 'drive')
    h = advance(h, 3 * H, 'idle')
    const o = hosOutlook(h)
    expect(o.resting).toEqual({ forMs: 3 * H, dailyLeftMs: REDUCED_REST - 3 * H, weeklyLeftMs: WEEKLY_REST - 3 * H })
    expect(o.weekLeftMs).toBe(52 * H)
  })

  it('wyczerpany tydzień: zero jazdy w tygodniu', () => {
    let h = freshHos(mondayOf(WED))
    for (let i = 0; i < 6; i++) {
      h = advance(h, 9.5 * H, 'drive')
      h = advance(h, DAILY_REST + 3.5 * H, 'idle')
    }
    expect(hosOutlook(h).weekLeftMs).toBe(0)
  })

  it('od kiedy może pracować: wypoczęty od razu, po dniu jazdy po dokończeniu odpoczynku', () => {
    expect(readyAt(freshHos(WED))).toBe(WED)
    let h = advance(freshHos(WED), 4.5 * H, 'drive')
    expect(readyAt(h)).toBe(h.at + BREAK)
    h = advance(h, BREAK, 'idle')
    h = advance(h, 4.5 * H, 'drive')
    h = advance(h, BREAK, 'idle')
    h = advance(h, H, 'drive')
    // 10 h jazdy: dzień wyczerpany, odpoczynek dobowy (skrócony 9 h); przespane 4 h się liczą.
    h = advance(h, 4 * H, 'idle')
    const ready = readyAt(h)
    expect(ready).toBe(h.at + REDUCED_REST - 4 * H)
    expect(allowance(advance(h, ready - h.at, 'idle')).ms).toBeGreaterThan(0)
    expect(allowance(advance(h, ready - h.at - MIN, 'idle')).ms).toBe(0)
  })

  it('bus w trakcie snu: liczy się już przespany czas', () => {
    let h = advance(withTacho(freshHos(WED), false), 10 * H, 'drive')
    h = advance(h, 4 * H, 'idle')
    expect(readyAt(h)).toBe(h.at + DAILY_REST - 4 * H)
  })
})

describe('bus bez tachografu', () => {
  const bus = (at: number) => withTacho(freshHos(at), false)

  it('flaga tylko dla busa, ciężarówka wraca do 561/2006', () => {
    expect(bus(WED).noTacho).toBe(true)
    expect('noTacho' in withTacho(bus(WED), true)).toBe(false)
  })

  it('po 6 h jazdy przerwa 30 min, po 10 h odpoczynek dobowy 11 h', () => {
    expect(allowance(bus(WED))).toEqual({ ms: 6 * H, kind: 'break' })
    const { rests } = planDrive(bus(WED), 14 * H)
    expect(rests).toEqual([
      { atMs: 6 * H, ms: 30 * MIN, kind: 'break' },
      { atMs: 10 * H, ms: DAILY_REST, kind: 'daily' },
    ])
  })

  it('dzień pracy do 13 h (odpoczynek 11 h musi się zmieścić w dobie)', () => {
    let h = advance(bus(WED), 3 * H, 'drive')
    h = advance(h, 8 * H, 'work')
    expect(hosSummary(h).dutyEndAt).toBe(WED + 13 * H)
    expect(allowance(h)).toEqual({ ms: 2 * H, kind: 'daily' })
  })

  it('rozładunek po 5 h jazdy zalicza przerwę, ale nie dzień: z powrotem jeszcze 5 h jazdy', () => {
    let h = advance(bus(WED), 5 * H, 'drive')
    expect(restBeforeWork(h, H)).toBeNull()
    h = advance(h, H, 'work')
    expect(planDrive(h, 5 * H).rests).toEqual([{ atMs: H, ms: 30 * MIN, kind: 'break' }])
  })

  it('w tygodniu do 48 h jazdy, potem wolne do poniedziałku', () => {
    let h = bus(mondayOf(WED))
    for (let i = 0; i < 4; i++) {
      h = advance(h, 10 * H, 'drive')
      h = advance(h, 14 * H, 'idle')
    }
    expect(hosSummary(h).weekLimitMs).toBe(48 * H)
    expect(allowance(h)).toEqual({ ms: 6 * H, kind: 'break' })
    h = advance(h, 6 * H, 'drive')
    h = advance(h, 30 * MIN, 'idle')
    expect(allowance(h)).toEqual({ ms: 2 * H, kind: 'weekly' })
    h = advance(h, 2 * H, 'drive')
    expect(readyAt(h)).toBe(mondayOf(WED) + 7 * 24 * H)
  })

  it('po 6 dobach wolne 35 h', () => {
    const start = mondayOf(WED)
    let h = bus(start)
    for (let i = 0; i < 6; i++) {
      h = advance(h, 7 * H, 'drive')
      h = advance(h, 17 * H, 'idle')
    }
    // Siódma doba: termin wolnego minął (144 h od startu), więc najpierw postój do 35 h (17 h już stoi).
    expect(allowance(h)).toEqual({ ms: 0, kind: 'weekly' })
    expect(planDrive(h, 5 * H).rests).toEqual([{ atMs: 0, ms: VAN_WEEKLY_REST - 17 * H, kind: 'weekly' }])
    expect(restBeforeWork(h, H)).toBe('weekly')
  })

  it('35 h postoju (np. weekend w bazie) zalicza wolne i liczy termin od nowa', () => {
    let h = advance(bus(WED), 5 * 24 * H, 'drive')
    h = advance(h, VAN_WEEKLY_REST, 'idle')
    expect(h.weeklyRestEnd).toBe(h.at)
    expect(allowance(h)).toEqual({ ms: 6 * H, kind: 'break' })
    expect(hosOutlook(h).resting?.weeklyLeftMs).toBe(0)
  })

  it('wolne wypada w trakcie dnia: kierowca staje wtedy, gdy mija termin', () => {
    let h = advance(bus(WED), 140 * H, 'idle')
    // Postój 140 h zalicza wolne; termin od jego końca. Sztucznie przesuwamy termin: 2 h do końca.
    h = { ...h, weeklyRestEnd: h.at - 142 * H }
    expect(allowance(h)).toEqual({ ms: 2 * H, kind: 'weekly' })
  })

  it('odpoczynek dobowy zawsze 11 h, bez skróconych: 9 h postoju nie zamyka dnia', () => {
    let h = advance(bus(WED), 10 * H, 'drive')
    expect(advance(h, REDUCED_REST, 'idle').dayStart).not.toBeNull()
    h = advance(h, DAILY_REST, 'idle')
    expect(h.dayStart).toBeNull()
    expect(h.reducedUsed).toBe(0)
  })
})
