import { useEffect, useState } from 'react'
import { type Notice, type Selection, useGame } from '../store/game'

/** Ile powiadomień widać naraz; reszta czeka (licznik „+N”). */
const VISIBLE = 3
/** Po ilu sekundach (realnych) powiadomienie znika samo. Ostrzeżenia wiszą dłużej. */
const TTL_MS: Record<Notice['tone'], number> = { ok: 8_000, warn: 20_000 }

/**
 * Wyskakujące powiadomienia, np. „ciężarówka skończyła zlecenie” albo „spóźnienie”.
 * Widać najnowsze trzy; każde znika samo po chwili (licząc od pokazania), najechanie myszą wstrzymuje znikanie.
 * Wszystko, co tu się pojawia, jest też w dzienniku zdarzeń.
 */
export function Notices() {
  const notices = useGame((s) => s.notices)
  const dismiss = useGame((s) => s.dismissNotice)
  const clear = useGame((s) => s.clearNotices)
  const [hover, setHover] = useState(false)
  if (notices.length === 0) return null
  const shown = notices.slice(-VISIBLE).reverse()
  const hidden = notices.length - shown.length
  const open = (target: Selection) => {
    const g = useGame.getState()
    if (target?.kind === 'vehicle') g.selectVehicle(target.id)
    else if (target?.kind === 'order') g.selectOrder(target.id)
  }
  return (
    <div className="notices" onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      {shown.map((n) => (
        <NoticeRow key={n.id} n={n} paused={hover} onOpen={() => open(n.target)} onClose={() => dismiss(n.id)} />
      ))}
      {notices.length > 1 && (
        <div className="notice-more">
          {hidden > 0 && <span className="muted">+{hidden} starszych</span>}
          <button className="ghost" onClick={clear}>
            Zamknij wszystkie
          </button>
        </div>
      )}
    </div>
  )
}

function NoticeRow({ n, paused, onOpen, onClose }: { n: Notice; paused: boolean; onOpen(): void; onClose(): void }) {
  // Odliczanie startuje, gdy powiadomienie jest widoczne; po zjechaniu myszą liczy się od nowa.
  useEffect(() => {
    if (paused) return
    const t = setTimeout(onClose, TTL_MS[n.tone])
    return () => clearTimeout(t)
    // onClose zmienia się przy każdym renderze rodzica; odliczanie zależy tylko od pauzy.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paused, n.id])
  return (
    <div className={`notice notice-${n.tone}`}>
      <button
        className="notice-text"
        onClick={() => {
          onOpen()
          onClose()
        }}
      >
        {n.tone === 'warn' ? '⚠' : '✔'} {n.text}
      </button>
      <button className="ghost" aria-label="Zamknij" onClick={onClose}>
        ✕
      </button>
    </div>
  )
}
