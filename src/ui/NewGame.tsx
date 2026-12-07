import { useMemo, useState } from 'react'
import { catalogTrailer, catalogVehicle, makeModel } from '../data/catalog'
import { SCENARIOS, type ScenarioId, defaultPlatePrefix, startingFleet } from '../data/fleet'
import { TOWNS, baseIn, nameMatches, normalizeName } from '../data/places'
import { fleetDaily } from '../sim/ownership'
import { useGame } from '../store/game'
import { fmtMoney } from './format'

const LIST_LIMIT = 40

/** Koszty floty scenariusza na dobę (raty i ubezpieczenie), jak po starcie gry. */
function scenarioDaily(id: ScenarioId): number {
  const now = Date.now()
  const { vehicles, trailers } = startingFleet(baseIn(TOWNS[0]), now, 1, id)
  const d = fleetDaily([...vehicles.map((unit) => ({ kind: 'vehicle' as const, unit })), ...trailers.map((unit) => ({ kind: 'trailer' as const, unit }))], now)
  return d.insurance + d.lease
}

/**
 * Okno nowej gry: wybór miejscowości bazy i scenariusza floty. Przy pierwszym uruchomieniu nie da się go zamknąć;
 * otwarte z paska („Nowa gra”) ostrzega, że obecny stan zniknie.
 */
export function NewGame() {
  const started = useGame((s) => s.started)
  const open = useGame((s) => s.setupOpen)
  if (started && !open) return null
  return <NewGameDialog canCancel={started} />
}

function NewGameDialog({ canCancel }: { canCancel: boolean }) {
  const base = useGame((s) => s.base)
  const current = useGame((s) => s.scenario)
  const newGame = useGame((s) => s.newGame)
  const close = () => useGame.getState().setSetupOpen(false)

  const [townId, setTownId] = useState(() => (TOWNS.some((t) => t.id === base.id) ? base.id : 'lodz'))
  const [query, setQuery] = useState('')
  const [scenario, setScenario] = useState<ScenarioId>(current)

  const towns = useMemo(() => {
    const q = normalizeName(query)
    const list = q ? TOWNS.filter((t) => nameMatches(t.name, q)) : TOWNS
    return [...list].sort((a, b) => b.pop - a.pop).slice(0, LIST_LIMIT)
  }, [query])
  const town = TOWNS.find((t) => t.id === townId)!
  const daily = useMemo(() => Object.fromEntries(SCENARIOS.map((s) => [s.id, scenarioDaily(s.id)])), [])

  const start = () => newGame({ townId, scenario })

  return (
    <div className="modal-backdrop" onKeyDown={(e) => e.key === 'Escape' && canCancel && close()}>
      <div className="modal" role="dialog" aria-label="Nowa gra">
        <h2>Nowa gra</h2>
        <div className="modal-cols">
          <section>
            <h3>Baza</h3>
            <input className="search" placeholder="Szukaj miejscowości…" value={query} onChange={(e) => setQuery(e.target.value)} autoFocus />
            <ul className="pick-list">
              {towns.map((t) => (
                <li key={t.id}>
                  <button className={t.id === townId ? 'active' : ''} onClick={() => setTownId(t.id)} onDoubleClick={start}>
                    <span>{t.name}</span>
                    <span className="muted small">{Math.round(t.pop / 1000)} tys.</span>
                  </button>
                </li>
              ))}
              {!towns.length && <li className="muted small">Brak miejscowości „{query}”.</li>}
            </ul>
            <p className="muted small">
              Wybrana: <strong>{town.name}</strong>, tablice nowych pojazdów „{defaultPlatePrefix(baseIn(town))} …” (zmienisz w panelu bazy).
            </p>
          </section>
          <section>
            <h3>Start firmy</h3>
            {SCENARIOS.map((s) => (
              <label key={s.id} className={`pick-card${s.id === scenario ? ' active' : ''}`}>
                <input type="radio" name="scenario" checked={s.id === scenario} onChange={() => setScenario(s.id)} />
                <span>
                  <strong>{s.name}</strong>
                  <span className="muted small"> · {s.vehicles.length} poj., {s.trailers.length} nacz.</span>
                  <br />
                  <span className="small">{s.description}</span>
                  <br />
                  {s.vehicles.length > 0 && (
                    <>
                      <span className="muted small">
                        {[...s.vehicles.map(([n, c]) => `${n} ${makeModel(catalogVehicle(c))}`), ...s.trailers.map(([n, c]) => `${n} ${makeModel(catalogTrailer(c))}`)].join(', ')}
                      </span>
                      <br />
                    </>
                  )}
                  <span className="muted small">
                    Gotówka {fmtMoney(s.balance)}.{' '}
                    {s.vehicles.length > 0
                      ? `Flota w leasingu; raty i ubezpieczenie ok. ${fmtMoney(Math.round(daily[s.id]))} na dobę; po jednym kierowcy na pojazd.`
                      : `Pojazdy kupujesz w Sklepie, kierowców zatrudniasz (od startu ${s.startPool} kandydatów kat. B).`}
                  </span>
                </span>
              </label>
            ))}
          </section>
        </div>
        <div className="modal-actions">
          {canCancel && <span className="error small">Obecna gra zostanie usunięta.</span>}
          {canCancel && <button onClick={close}>Anuluj</button>}
          <button className="primary" onClick={start}>
            Zacznij grę
          </button>
        </div>
      </div>
    </div>
  )
}
