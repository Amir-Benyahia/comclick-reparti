// L'appli téléphone hors du restaurant : compte client, menus, réserver, notifications.
// Le serveur lui envoie son compte, ses réservations et sa liste d'attente dès qu'ils changent.
import { useState } from 'react'
import { getDeviceId, useJoin, useMessage, socket } from '../../socket.js'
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

function AccountSetup({ onCreated }) {
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState(null)

  function submit(e) {
    e.preventDefault()
    socket.emit(MSG.ACCOUNT_SET, { name, phone, email }, (res) => {
      if (res?.error) return setError(res.error)
      setError(null)
      onCreated?.()
    })
  }

  return (
    <section className="card appear">
      <p className="eyebrow">ESPACE CLIENT</p>
      <h2>Créer mon compte</h2>
      <p className="muted small">
        Identifiez-vous pour consulter les menus du jour, envoyer vos demandes de réservation et recevoir les réponses de la réception.
      </p>
      {error && <p className="error small">{error}</p>}
      <form onSubmit={submit}>
        <label className="field">
          Nom complet
          <input value={name} placeholder="Ex. Camille Moreau" onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          Téléphone
          <input type="tel" value={phone} placeholder="06 12 34 56 78" onChange={(e) => setPhone(e.target.value)} />
        </label>
        <label className="field">
          Email (facultatif)
          <input type="email" value={email} placeholder="camille@exemple.fr" onChange={(e) => setEmail(e.target.value)} />
        </label>
        <button type="submit" className="wide" disabled={!name.trim() || !phone.trim()}>
          Accéder au restaurant
        </button>
      </form>
    </section>
  )
}

export default function AppHome() {
  const deviceId = getDeviceId()
  const connected = useJoin('app', undefined, deviceId)
  const [tab, setTab] = useState('reserver')
  const [mine, setMine] = useState({ account: null, resas: [], waitlist: [] })
  const [editingAccount, setEditingAccount] = useState(false)
  useMessage(MSG.DEVICE_STATE, setMine)

  const alertsCount =
    mine.resas.filter((r) => r.status === 'alternative').length +
    mine.waitlist.filter((w) => w.status === 'proposee').length

  return (
    <div className="app">
      <header className="app-head">
        <div>
          <a className="app-logo" href="/">COMCLICK</a>
          {mine.account && (
            <div className="muted small">
              Bonjour, <strong>{mine.account.name}</strong> ·{' '}
              <button type="button" className="link inline-link" onClick={() => setEditingAccount(!editingAccount)}>
                {editingAccount ? 'Fermer' : 'Modifier'}
              </button>
            </div>
          )}
        </div>
        <ConnectionBadge connected={connected} />
      </header>

      <main className="app-main">
        {(!mine.account || editingAccount) && (
          <AccountSetup onCreated={() => setEditingAccount(false)} />
        )}

        {mine.account && !editingAccount && (
          <>
            <Notices mine={mine} />
            {tab === 'reserver' && <Booking account={mine.account} onSeeMine={() => setTab('mes')} />}
            {tab === 'menus' && <WeeklyMenus onBook={() => setTab('reserver')} />}
            {tab === 'mes' && <MyBookings mine={mine} />}
          </>
        )}
      </main>

      {mine.account && (
        <nav className="app-nav">
          {TABS.map((t) => (
            <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
              {t.label}{t.id === 'mes' && alertsCount > 0 ? ` (${alertsCount})` : ''}
            </button>
          ))}
        </nav>
      )}
    </div>
  )
}
