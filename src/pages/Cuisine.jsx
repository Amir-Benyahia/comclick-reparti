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

// Une ligne par plat et par statut, toutes places confondues.
// Les demandes encore à valider restent individuelles ; les précisions par
// portion (cuisson, ingrédients, allergie) sont affichées sous le groupe.
function groupItems(table) {
  const groups = new Map()
  for (const item of table.items) {
    const special = ['en_attente', 'alternative'].includes(item.request?.status)
    const key = special ? 'demande:' + item.id : JSON.stringify([item.dishId, item.status])
    if (!groups.has(key)) groups.set(key, { key, items: [], first: item })
    groups.get(key).items.push(item)
  }
  return [...groups.values()].sort((a, b) => {
    const aPending = a.first.request?.status === 'en_attente' ? 0 : 1
    const bPending = b.first.request?.status === 'en_attente' ? 0 : 1
    return aPending - bPending || a.first.seat - b.first.seat
  })
}

export default function Cuisine() {
  const { station } = useParams()
  const current = STATIONS.find((s) => s.slug === station)
  const connected = useJoin('cuisine')
  const [tables, setTables] = useState([])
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
              {groupItems(table).map((group) => {
                const item = group.first
                const dish = findDish(item.dishId)
                const request = item.request
                const pending = request?.status === 'en_attente'
                const note = request?.mods?.note?.trim()
                const requestedMods = pending ? modsSummary(request.mods) : ''
                const seats = [...new Set(group.items.map((it) => it.seat))].sort((a, b) => a - b)
                const count = group.items.length
                const runGroup = (event) => {
                  for (const it of group.items) socket.emit(event, { tableId: table.id, itemId: it.id })
                }
                return (
                  <div className="kitchen-station-item" key={group.key}>
                    <div className="kitchen-station-place">{count > 1 ? `×${count}` : `P${item.seat}`}</div>
                    <div className="kitchen-station-info">
                      <strong>{dish?.name ?? 'Plat inconnu'}</strong>
                      {count > 1 && <p className="kitchen-station-seats">Places : {seats.map((seat) => `P${seat}`).join(', ')}{seats.length < count ? ` · ${count} portions` : ''}</p>}
                      {group.items.map((portion) => {
                        const client = (table.clients ?? []).find((c) => c.seat === portion.seat)
                        const mods = modsSummary(portion.mods)
                        const hasDetails = Boolean(mods || client?.allergies || client?.diets?.length)
                        return hasDetails && (
                          <div className="kitchen-station-portion" key={portion.id}>
                            <strong>P{portion.seat}</strong>
                            {mods && <p className="kitchen-station-mod">Modification : {mods}</p>}
                            {!!client?.allergies && <p className="kitchen-station-allergy">⚠ Allergie : {client.allergies}</p>}
                            {!!client?.diets?.length && <p className="kitchen-station-diet">Régime : {client.diets.join(', ')}</p>}
                          </div>
                        )
                      })}
                      {pending && <p className="kitchen-station-mod">Demande : {requestedMods}</p>}
                      {pending && request.deadline && <Countdown deadline={request.deadline} label="Répondre avant" />}
                      {request?.status === 'alternative' && <p className="kitchen-station-mod">Alternative proposée : {findDish(request.proposalDishId)?.name ?? 'Plat'} · En attente du client</p>}
                      {request?.status === 'refusee' && <p className="kitchen-station-rejected">Demande refusée</p>}
                    </div>
                    <div className="kitchen-station-action">
                      {pending && note ? (
                        <div className="kitchen-station-decision">
                          <span>Demande à confirmer</span>
                          <button disabled={!connected} onClick={() => answerRequest(table.id, item.id, true)}>Accepter</button>
                          <button className="kitchen-refuse" disabled={!connected} onClick={() => answerRequest(table.id, item.id, false)}>Refuser</button>
                        </div>
                      ) : request?.status === 'alternative' ? (
                        <span className="kitchen-station-pending">Réponse du client attendue</span>
                      ) : pending ? (
                        <span className="kitchen-station-pending">Validation en cours</span>
                      ) : item.status === 'envoye' ? (
                        <button disabled={!connected} onClick={() => runGroup(MSG.TICKET_START)}>Préparer</button>
                      ) : item.status === 'preparation' ? (
                        <button disabled={!connected} onClick={() => runGroup(MSG.TICKET_READY)}>✓ Prêt</button>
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
