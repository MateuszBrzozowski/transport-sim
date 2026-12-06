import { useEffect } from 'react'
import { MapView } from './map/MapView'
import { nowInGame, useGame } from './store/game'
import { Drawer } from './ui/Drawer'
import { NewGame } from './ui/NewGame'
import { Notices } from './ui/Notices'
import { Sidebar } from './ui/Sidebar'
import { TopBar } from './ui/TopBar'

export default function App() {
  useEffect(() => {
    // Rozliczamy etapy (także te, które minęły, gdy karta była zamknięta).
    const tick = () => useGame.getState().settle(nowInGame())
    tick()
    const t = setInterval(tick, 500)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && useGame.getState().clearSelection()
    window.addEventListener('keydown', onKey)
    return () => {
      clearInterval(t)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  return (
    <div className="app">
      <TopBar />
      <main className="main">
        <div className="workspace">
          <div className="map-wrap">
            <MapView />
            <Notices />
          </div>
          <Drawer />
        </div>
        <Sidebar />
      </main>
      <NewGame />
    </div>
  )
}
