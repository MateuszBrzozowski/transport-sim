import { useGame, useGameNow } from '../store/game'
import { fmtDateTime, fmtMoney } from './format'
import { useTheme } from './theme'

const SPEEDS = [
  { speed: 0, label: '⏸' },
  { speed: 1, label: '1:1' },
  { speed: 60, label: 'x60', test: true },
  { speed: 600, label: 'x600', test: true },
]

export function TopBar() {
  const now = useGameNow(250)
  const speed = useGame((s) => s.clock.speed)
  const setSpeed = useGame((s) => s.setSpeed)
  const newGame = useGame((s) => s.newGame)
  const balance = useGame((s) => s.balance)
  const theme = useTheme((s) => s.theme)
  const toggleTheme = useTheme((s) => s.toggle)

  return (
    <header className="topbar">
      <strong className="brand">Firma transportowa</strong>
      <span className={balance < 0 ? 'balance negative' : 'balance'} title="Saldo">
        {fmtMoney(balance)}
      </span>
      <span className="clock">{fmtDateTime(now)}</span>
      <div className="speeds">
        {SPEEDS.map((s) => (
          <button
            key={s.speed}
            className={s.speed === speed ? 'active' : ''}
            title={s.test ? 'Przyspieszenie tylko do testów' : undefined}
            onClick={() => setSpeed(s.speed)}
          >
            {s.label}
          </button>
        ))}
      </div>
      <button className="ghost" title="Przełącz motyw" onClick={toggleTheme}>
        {theme === 'dark' ? '☀ Jasny' : '☾ Ciemny'}
      </button>
      <button className="ghost" onClick={() => confirm('Zacząć od nowa? Stan gry zostanie usunięty.') && newGame()}>
        Nowa gra
      </button>
    </header>
  )
}
