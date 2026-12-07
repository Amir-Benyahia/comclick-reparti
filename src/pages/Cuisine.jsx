// Une tablette par poste de cuisine : entrées, plats ou desserts.
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { socket, useJoin, useMessage } from '../socket.js'
import { MSG } from '../../shared/messages.js'
import { findDish, modsSummary } from '../../shared/menu.js'
import ConnectionBadge from '../components/ConnectionBadge.jsx'
import ItemStatus from '../components/ItemStatus.jsx'
import Countdown from '../components/Countdown.jsx'

const STATIONS = [
  { slug: 'entrees', name: 'Entrées' },
  { slug: 'plats', name: 'Plats' },
  { slug: 'desserts', name: 'Desserts' },
]

export default function Cuisine() {
  const { station } = useParams()
  const current = STATIONS.find((s) => s.slug === station)
  const connected = useJoin('cuisine')
  const [tables, setTables] = useState([])
  const [proposals, setProposals] = useState({})
  useMessage(MSG.ALL_STATE, setTables)

  // /cuisine sert à choisir son poste ; chaque tablette conserve ensuite son adresse.
  if (!current) {
    return (
      <main className="page kitchen-station-page">
        <ConnectionBadge connected={connected} />
        <header className="kitchen-station-header">
          <span className="cuisine-logo">COMCLICK</span>
          <h1>Choisir son poste</h1>
        </header>
        <div className="kitchen-station-choices">
          {STATIONS.map((s) => (
            <Link key={s.slug} className="kitchen-station-choice" to={`/cuisine/${s.slug}`}>
              {s.name} <span aria-hidden="true">→</span>
            </Link>
          ))}
        </div>
      </main>
    )
  }

  const tickets = tables.map((table) => ({
    ...table,
    items: (table.items ?? []).filter((item) => {
      const dish = findDish(item.dishId)
      return dish?.category === current.name
        && (['envoye', 'preparation', 'pret'].includes(item.status)
          || (item.status === 'choisi' && ['en_attente', 'alternative'].includes(item.request?.status)))
    }),
  })).filter((table) => table.open && table.items.length > 0)

  function startItem(tableId, itemId) {
    socket.emit(MSG.TICKET_START, { tableId, itemId })
  }
  function readyItem(tableId, itemId) {
    socket.emit(MSG.TICKET_READY, { tableId, itemId })
  }
  function answerRequest(tableId, itemId, accepted) {
    socket.emit(MSG.EDIT_ANSWER, { tableId, itemId, accepted })
  }
  function proposeAlternative(tableId, itemId) {
    const proposal = (proposals[itemId] ?? '').trim()
    if (!proposal) return
    socket.emit(MSG.EDIT_PROPOSE, { tableId, itemId, proposal })
    setProposals((prev) => ({ ...prev, [itemId]: '' }))
  }

  return (
    <main className="page kitchen-station-page">
      <ConnectionBadge connected={connected} />
      <header className="kitchen-station-header">
        <div>
          <Link to="/cuisine" className="kitchen-station-back">COMCLICK · Cuisine</Link>
          <h1>{current.name}</h1>
        </div>
        <span className="kitchen-station-count">{tickets.length} table(s)</span>
      </header>

      {tickets.length === 0 && (
        <section className="card kitchen-station-empty">Aucune commande pour ce poste.</section>
      )}

      <div className="kitchen-station-tickets">
        {tickets.map((table) => (
          <section className="kitchen-station-ticket" key={table.id}>
            <h2>Table {table.id}</h2>
            {(() => {
              const categoryItems = (tables.find((t) => t.id === table.id)?.items ?? [])
                .filter((item) => findDish(item.dishId)?.category === current.name && item.status !== 'choisi')
              const allReady = categoryItems.length > 0 && categoryItems.every((item) => ['pret', 'servi'].includes(item.status))
                && categoryItems.some((item) => item.status === 'pret')
              return allReady ? <p className="kitchen-station-sent">✓ {current.name} prêtes · Serveur {table.id <= 10 ? 1 : 2} averti</p> : null
            })()}
            <div className="kitchen-station-items">
              {[...table.items].sort((a, b) => a.seat - b.seat).map((item) => {
                const dish = findDish(item.dishId)
                const client = (table.clients ?? []).find((c) => c.seat === item.seat)
                const request = item.request
                const pending = request?.status === 'en_attente'
                const note = request?.mods?.note?.trim()
                const acceptedMods = modsSummary(item.mods)
                const requestedMods = pending ? modsSummary(request.mods) : ''
                return (
                  <div className="kitchen-station-item" key={item.id}>
                    <div className="kitchen-station-place">P{item.seat}</div>
                    <div className="kitchen-station-info">
                      <strong>{dish?.name ?? 'Plat inconnu'}</strong>
                      {acceptedMods && <p className="kitchen-station-mod">Modification : {acceptedMods}</p>}
                      {pending && <p className="kitchen-station-mod">Demande : {requestedMods}</p>}
                      {pending && request.deadline && <Countdown deadline={request.deadline} label="Répondre avant" />}
                      {request?.status === 'alternative' && <p className="kitchen-station-mod">Alternative proposée : {request.proposal} · En attente du client</p>}
                      {!!client?.allergies && <p className="kitchen-station-allergy">⚠ Allergie : {client.allergies}</p>}
                      {!!client?.diets?.length && <p className="kitchen-station-diet">Régime : {client.diets.join(', ')}</p>}
                      {request?.status === 'refusee' && <p className="kitchen-station-rejected">Demande refusée</p>}
                    </div>
                    <div className="kitchen-station-action">
                      {pending && note ? (
                        <div className="kitchen-station-decision">
                          <span>Demande à confirmer</span>
                          <button disabled={!connected} onClick={() => answerRequest(table.id, item.id, true)}>Accepter</button>
                          <input
                            aria-label="Alternative à proposer"
                            maxLength={120}
                            placeholder="Autre proposition..."
                            value={proposals[item.id] ?? ''}
                            onChange={(e) => setProposals((prev) => ({ ...prev, [item.id]: e.target.value }))}
                          />
                          <button disabled={!connected || !(proposals[item.id] ?? '').trim()} onClick={() => proposeAlternative(table.id, item.id)}>Proposer</button>
                          <button className="kitchen-refuse" disabled={!connected} onClick={() => answerRequest(table.id, item.id, false)}>Refuser</button>
                        </div>
                      ) : request?.status === 'alternative' ? (
                        <span className="kitchen-station-pending">Réponse du client attendue</span>
                      ) : pending ? (
                        <span className="kitchen-station-pending">Validation en cours</span>
                      ) : item.status === 'envoye' ? (
                        <button disabled={!connected} onClick={() => startItem(table.id, item.id)}>Préparer</button>
                      ) : item.status === 'preparation' ? (
                        <button disabled={!connected} onClick={() => readyItem(table.id, item.id)}>✓ Prêt</button>
                      ) : <ItemStatus status={item.status} />}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        ))}
      </div>
    </main>
  )
}
