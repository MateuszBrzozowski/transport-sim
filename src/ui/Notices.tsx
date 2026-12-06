import { type Selection, useGame } from '../store/game'

/** Wyskakujące powiadomienia, np. „ciężarówka skończyła zlecenie” albo „spóźnienie”. */
export function Notices() {
  const notices = useGame((s) => s.notices)
  const dismiss = useGame((s) => s.dismissNotice)
  if (notices.length === 0) return null
  const open = (target: Selection) => {
    const g = useGame.getState()
    if (target?.kind === 'vehicle') g.selectVehicle(target.id)
    else if (target?.kind === 'order') g.selectOrder(target.id)
  }
  return (
    <div className="notices">
      {notices.map((n) => (
        <div key={n.id} className={`notice notice-${n.tone}`}>
          <button
            className="notice-text"
            onClick={() => {
              open(n.target)
              dismiss(n.id)
            }}
          >
            {n.tone === 'warn' ? '⚠' : '✔'} {n.text}
          </button>
          <button className="ghost" aria-label="Zamknij" onClick={() => dismiss(n.id)}>
            ✕
          </button>
        </div>
      ))}
    </div>
  )
}
