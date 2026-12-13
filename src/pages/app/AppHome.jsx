// L'appli téléphone hors du restaurant : compte client, menus, réserver, notifications.
// Le serveur lui envoie son compte, ses réservations et sa liste d'attente dès qu'ils changent.
import { useState } from 'react'
import { getDeviceId, useJoin, useMessage } from '../../socket.js'
import { MSG } from '../../../shared/messages.js'
import ConnectionBadge from '../../components/ConnectionBadge.jsx'
import Booking from './Booking.jsx'
import WeeklyMenus from './WeeklyMenus.jsx'
import MyBookings from './MyBookings.jsx'
import Notices from './Notices.jsx'

const TABS = [
  { id: 'reserver', label: 'Réserver' },
  { id: 'menus', label: 'Menus' },
  { id: 'mes', label: 'Mes réservations' },
]

export default function AppHome() {
  const deviceId = getDeviceId()
  const connected = useJoin('app', undefined, deviceId)
  const [tab, setTab] = useState('reserver')
  const [mine, setMine] = useState({ account: null, resas: [], waitlist: [] })
  useMessage(MSG.DEVICE_STATE, setMine)

  const alertsCount =
    mine.resas.filter((r) => r.status === 'alternative').length

  return (
    <div className="app">
      <header className="app-head">
        <div>
          <a className="app-logo" href="/">COMCLICK</a>

        </div>
        <ConnectionBadge connected={connected} />
      </header>

      <main className="app-main">
        <>
          <Notices mine={mine} />
          {tab === 'reserver' && <Booking account={mine.account} reservations={mine.resas} onSeeMine={() => setTab('mes')} />}
          {tab === 'menus' && <WeeklyMenus onBook={() => setTab('reserver')} />}
          {tab === 'mes' && <MyBookings mine={mine} />}
        </>
      </main>

      <nav className="app-nav">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
              {t.label}{t.id === 'mes' && alertsCount > 0 ? ` (${alertsCount})` : ''}
            </button>
          ))}
        </nav>
    </div>
  )
}
