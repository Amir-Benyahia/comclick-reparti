// Une tablette par poste de cuisine : entrées, plats ou desserts.
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { socket, useJoin, useMessage } from '../socket.js'
import { MSG } from '../../shared/messages.js'
import { findDish, dishPhoto, modsSummary } from '../../shared/menu.js'
import ConnectionBadge from '../components/ConnectionBadge.jsx'
import ItemStatus from '../components/ItemStatus.jsx'
import Countdown from '../components/Countdown.jsx'
import './cuisine.css'

// Durées indicatives pour ordonner le travail, à ajuster en cuisine.
const PREP_MINUTES = {
  burrata: 5, veloute: 8, tartare: 8, carpaccio: 6, chevre: 9,
  boeuf: 15, bar: 12, risotto: 14, poulet: 18, pates: 12,
  fondant: 7, tarte: 3, pavlova: 5, tiramisu: 4, cremebrulee: 5,
}
function elapsed(ms, now) {
  if (!ms || !Number.isFinite(ms) || ms === Number.MAX_SAFE_INTEGER) return '—'
  const seconds = Math.max(0, Math.floor((now - ms) / 1000))
  const minutes = Math.floor(seconds / 60)
  const remainder = String(seconds % 60).padStart(2, '0')
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min ${remainder} s` : `${String(minutes).padStart(2, '0')}:${remainder}`
}
// Priorité par service de table, pas par plat isolé.
// La durée permet d'anticiper; l'ancienneté départage les services comparables.
// Les heures sont indicatives : on ne prétend pas prédire la fin du repas.
function priority(table, category) {
  const relevant = table.items.filter(i =>
    findDish(i.dishId)?.category === category && ['envoye', 'preparation', 'pret'].includes(i.status))
  const maxPrep = Math.max(0, ...relevant.map(i => PREP_MINUTES[i.dishId] ?? 8))
  const active = table.service?.category
  const unfinished = relevant.some(i => i.status !== 'pret')
  if (table.service?.done) return { rank: 2, label: 'Plus tard', reason: 'Repas terminé' }
  if (!active || active === category) {
    return { rank: 0, label: 'À préparer', reason: unfinished
      ? 'Service attendu · Plats à coordonner pour cette table'
      : 'Service attendu · Préparations prêtes' }
  }

  const requestedIndex = STATIONS.findIndex(s => s.name === category)
  const activeIndex = STATIONS.findIndex(s => s.name === active)
  if (requestedIndex < activeIndex)
    return { rank: 2, label: 'Plus tard', reason: 'Service précédent déjà passé' }

  // Les plats longs peuvent être commencés pendant les entrées, mais
  // leur finition reste sous le contrôle du cuisinier.
  if (category === 'Plats' && active === 'Entrées' && table.service?.servedAt && maxPrep >= 12)
    return { rank: 1, label: 'À anticiper', reason: table.service.finishedAt
      ? 'Entrées terminées · Débarrassage attendu · Préparation longue'
      : `Entrées en cours · Préparation longue (${maxPrep} min)` }

  if (table.service?.finishedAt)
    return { rank: 1, label: 'À anticiper', reason: `${active} terminés · Débarrassage attendu` }

  return { rank: 2, label: 'Plus tard', reason: `${active} pas encore terminés` }
}

// Les cuissons engagées ne sont jamais interrompues : le tri
// conseille uniquement quelle NOUVELLE commande commencer ensuite.
function kitchenOrder(table, category) {
  const items = table.items.filter(i => ['envoye', 'preparation', 'pret'].includes(i.status))
  const sent = Math.min(...items.map(i => i.sentAt || Number.MAX_SAFE_INTEGER))
  const longest = Math.max(0, ...items.map(i => PREP_MINUTES[i.dishId] ?? 8))
  const preparing = items.some(i => i.status === 'preparation')
  const oldest = sent === Number.MAX_SAFE_INTEGER ? 0 : Date.now() - sent
  return { rank: priority(table, category).rank, sent, longest, preparing, overdue: oldest >= 12 * 60 * 1000 }
}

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
    // Un plat partagé est une seule préparation, pas une portion par convive.
    // Ne jamais le fusionner avec une commande individuelle du même plat.
    const key = special ? 'demande:' + item.id
      : item.sharedWith?.length ? 'partage:' + item.id
      : JSON.stringify([item.dishId, item.status])
    if (!groups.has(key)) groups.set(key, { key, items: [], first: item })
    groups.get(key).items.push(item)
  }
  return [...groups.values()].sort((a, b) => {
    const aPending = a.first.request?.status === 'en_attente' ? 0 : 1
    const bPending = b.first.request?.status === 'en_attente' ? 0 : 1
    return aPending - bPending || (PREP_MINUTES[b.first.dishId] ?? 8) - (PREP_MINUTES[a.first.dishId] ?? 8) || a.first.seat - b.first.seat
  })
}

export default function Cuisine() {
  const { station } = useParams()
  const current = STATIONS.find((s) => s.slug === station)
  const connected = useJoin('cuisine')
  const [tables, setTables] = useState([])
  const [view, setView] = useState('all')
  const [now, setNow] = useState(() => Date.now())
  // Un vrai chrono visible : rafraîchi chaque seconde, sans requête réseau.
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer) }, [])
  useMessage(MSG.ALL_STATE, setTables)

  // /cuisine sert à choisir son poste ; chaque tablette conserve ensuite son adresse.
  if (!current) {
    return (
      <main className="page kitchen-station-page kitchen-v4">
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
    .sort((a,b) => {
      const aPending = a.items.some(i => i.request?.status === 'en_attente') ? -1 : 0
      const bPending = b.items.some(i => i.request?.status === 'en_attente') ? -1 : 0
      const x = kitchenOrder(a, current.name), y = kitchenOrder(b, current.name)
      return aPending - bPending
        || Number(y.preparing) - Number(x.preparing)
        || x.rank - y.rank
        || Number(y.overdue) - Number(x.overdue)
        || (x.overdue && y.overdue ? x.sent - y.sent : 0)
        || y.longest - x.longest
        || x.sent - y.sent
        || a.id - b.id
    })

  // Historique des plats déjà servis sur les tables encore ouvertes.
  // Les anciennes commandes restent dans l'état serveur ; elles ne doivent
  // pas réapparaître parmi les préparations actives.
  const servedHistory = tables
    .filter(table => table.open)
    .map(table => ({
      id: table.id,
      items: (table.items ?? []).filter(item =>
        item.status === 'servi' && findDish(item.dishId)?.category === current.name),
    }))
    .filter(table => table.items.length > 0)
    .sort((a, b) => a.id - b.id)

  const levels = [
    { key: 'all', label: 'Toutes', count: tickets.length },
    { key: 'now', label: 'À préparer', count: tickets.filter(t => priority(t, current.name).rank === 0).length },
    { key: 'early', label: 'À anticiper', count: tickets.filter(t => priority(t, current.name).rank === 1).length },
    { key: 'later', label: 'Plus tard', count: tickets.filter(t => priority(t, current.name).rank === 2).length },
  ]
  const visibleTickets = tickets.filter(t => view === 'all' || priority(t, current.name).rank === ({ now: 0, early: 1, later: 2 }[view]))

  function answerRequest(tableId, itemId, accepted) {
    socket.emit(MSG.EDIT_ANSWER, { tableId, itemId, accepted })
  }

  return (
    <main className="page kitchen-station-page kitchen-v4">
      <header className="k4-header">
        <div className="k4-brandline">
          <ConnectionBadge connected={connected} />
        </div>
        <div className="k4-heading">
          <h1>{current.name}</h1>
        </div>
        {/* Chaque cuisinier garde son poste : pas de navigation entre stations. */}
      </header>

      <section className="k4-toolbar" aria-label="Filtres de priorité">
        <div className="k4-filters">
          {levels.map(level => <button key={level.key} className={`k4-filter ${view === level.key ? 'active' : ''}`} type="button" aria-pressed={view === level.key} onClick={() => setView(level.key)}>{level.label}<span>{level.count}</span></button>)}
        </div>
      </section>
      {visibleTickets.length === 0 && (
        <section className="k4-empty">{tickets.length === 0 ? 'Aucune commande.' : 'Aucune commande ici.'}</section>
      )}

      <div className="kitchen-station-tickets k4-board">
        {visibleTickets.map((table) => (
          <section className="kitchen-station-ticket" key={table.id}>
            <div className="k4-ticket-head">
              <div className="k4-ticket-top">
                <div className="k4-table-title">
                  <span className="k4-table-icon" aria-hidden="true">T</span>
                  <div><small>SERVEUR {table.id <= 10 ? 1 : 2}</small><h2>Table {table.id}</h2></div>
                </div>
                <span className={`k4-priority priority-${priority(table, current.name).rank}`} title={priority(table, current.name).reason}>{priority(table, current.name).label}</span>
              </div>
              
              <div className="k4-ticket-metrics">
                <span title="Depuis l’envoi">◷ <strong>{elapsed(Math.min(...table.items.map(i => i.sentAt || Number.MAX_SAFE_INTEGER)), now)}</strong></span>
                <span title="Durée maximale estimée">≈ <strong>{Math.max(...table.items.map(i => PREP_MINUTES[i.dishId] ?? 8))} min</strong></span>
              </div>
            </div>
            {(() => {
              const categoryItems = (tables.find((t) => t.id === table.id)?.items ?? [])
                .filter((item) => findDish(item.dishId)?.category === current.name && item.status !== 'choisi')
              const allReady = categoryItems.length > 0 && categoryItems.every((item) => ['pret', 'servi'].includes(item.status))
                && categoryItems.some((item) => item.status === 'pret')
              return allReady ? <p className="kitchen-station-sent">✓ Prêt · Serveur {table.id <= 10 ? 1 : 2}</p> : null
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
                  <div className={`kitchen-station-item k4-dish ${item.status === "preparation" ? "k4-working" : ""}`} key={group.key}>
                    <img className="k4-photo" src={dishPhoto(item.dishId)} alt="" loading="lazy" onError={e => { e.currentTarget.style.visibility = "hidden" }} />
                    <div className="kitchen-station-place k4-quantity">{count > 1 ? `×${count}` : `P${item.seat}`}</div>
                    <div className="kitchen-station-info">
                      <div className="k4-dish-title">
                        <strong>{dish?.name ?? 'Plat inconnu'}</strong>
                        {item.sharedWith?.length > 0 && <span className="k4-shared" title="Une seule assiette à partager entre les convives">À partager · {item.sharedWith.length} pers.</span>}
                        <span className={`k4-state state-${item.status}`}>{({envoye: "À lancer", preparation: "En préparation", pret: "Prêt", choisi: "Demande"})[item.status] ?? item.status}</span>
                      </div>
                      <p className="kitchen-priority-times"><span>≈ {PREP_MINUTES[item.dishId] ?? 8} min</span> <span>· ◷ {elapsed(item.sentAt, now)}</span>{current.name === 'Desserts' && ['tarte', 'pavlova'].includes(item.dishId) && priority(table,current.name).rank > 0 ? ' · Finition au service' : ''}</p>
                      {item.sharedWith?.length > 0
                        ? <p className="kitchen-station-seats"><strong>1 plat à partager</strong> · Places : {item.sharedWith.map(seat => `P${seat}`).join(', ')}</p>
                        : count > 1 && <p className="kitchen-station-seats">Places : {seats.map((seat) => `P${seat}`).join(', ')}{seats.length < count ? ` · ${count} portions` : ''}</p>}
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
                        <button className="k4-action start" disabled={!connected} onClick={() => runGroup(MSG.TICKET_START)}>Commencer →</button>
                      ) : item.status === 'preparation' ? (
                        <button className="k4-action ready" disabled={!connected} onClick={() => runGroup(MSG.TICKET_READY)}>✓ Marquer prêt</button>
                      ) : <ItemStatus status={item.status} />}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
        ))}
      </div>
      {servedHistory.length > 0 && (
        <section className="k4-history" aria-labelledby="k4-history-title">
          <h2 id="k4-history-title">Commandes déjà servies</h2>
          <p>Les anciennes commandes restent consultables tant que la table est ouverte. Elles ne sont plus à préparer.</p>
          {servedHistory.map(table => (
            <div className="k4-history-table" key={table.id}>
              <h3>Table {table.id} <span>· Serveur {table.id <= 10 ? 1 : 2}</span></h3>
              <ul>
                {groupItems(table).map(group => {
                  const item = group.first
                  return (
                    <li key={group.key}>
                      <span className="k4-history-dish">{findDish(item.dishId)?.name ?? 'Plat inconnu'}</span>
                      <span className="k4-history-meta">
                        {item.sharedWith?.length
                          ? `1 plat partagé · Places ${item.sharedWith.map(seat => 'P' + seat).join(', ')}`
                          : group.items.length > 1
                            ? `${group.items.length} portions · Places ${group.items.map(i => 'P' + i.seat).join(', ')}`
                            : `Place P${item.seat}`}
                      </span>
                      <span className="k4-history-served">✓ Servi</span>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </section>
      )}
    </main>
  )
}
