// Écran Réception COMCLICK
// Scénario :
// 1. Reçoit en direct les demandes de réservation (notifications) et vérifie les disponibilités (Intérieur / Extérieur).
// 2. Peut Accepter (+ attribuer les tables), Refuser (motif), ou Proposer une alternative (autre horaire / autre emplacement).
// 3. Reçoit les réponses des clients aux alternatives et gère l'installation le jour J + le plan de salle (ouvrir, libérer, coupler).
import { useState, useMemo, useRef, useEffect } from 'react'
import { useJoin, useMessage, socket } from '../socket.js'
import { MSG } from '../../shared/messages.js'
import {
  TABLES, ZONES, SERVICES, PLACEMENTS,
  tablesNeeded, tablesInZone, zoneOfTable, overlaps,
  nextDays, formatDay, dateKey, toMinutes,
} from '../../shared/booking.js'
import ConnectionBadge from '../components/ConnectionBadge.jsx'

const RESA_STATUS = {
  en_attente: { label: 'En attente', cls: 'envoye' },
  alternative: { label: 'Alternative envoyée', cls: 'preparation' },
  confirmee: { label: 'Confirmée', cls: 'pret' },
  installee: { label: 'Installée', cls: 'pret' },
  refusee: { label: 'Refusée', cls: 'servi' },
  annulee: { label: 'Annulée', cls: 'servi' },
}

const WAIT_STATUS = {
  attente: 'En attente',
  proposee: 'Place proposée',
  convertie: 'Convertie',
  annulee: 'Abandonnée',
}

const QUICK_REFUSE_REASONS = [
  'Complet sur ce créneau horaire',
  'Terrasse extérieure complète sur ce créneau',
  'Plus assez de tables disponibles pour ce nombre de couverts',
]

function isPastSlot(date, time) {
  const now = new Date()
  const today = dateKey(now)
  if (date !== today) return date < today
  return toMinutes(time) <= now.getHours() * 60 + now.getMinutes()
}

// Calcule quelles tables sont prises sur un créneau donné par des réservations confirmées/installées.
function getSlotAvailability(reservations, date, time, excludeId = null) {
  const probe = { date, time }
  const takenMap = {} // tableId -> reservation
  for (const r of reservations) {
    if (r.id === excludeId) continue
    if (r.status !== 'confirmee' && r.status !== 'installee') continue
    if (!overlaps(r, probe)) continue
    for (const tid of r.tableIds ?? []) {
      takenMap[tid] = r
    }
  }
  const interiorIds = tablesInZone('Intérieur')
  const exteriorIds = tablesInZone('Extérieur')
  return {
    takenMap,
    freeInterior: interiorIds.filter((id) => !takenMap[id]),
    freeExterior: exteriorIds.filter((id) => !takenMap[id]),
    freeAll: Array.from({ length: TABLES }, (_, i) => i + 1).filter((id) => !takenMap[id]),
  }
}

export default function Reception() {
  const connected = useJoin('reception')

  const [tables, setTables] = useState([])
  const [resaState, setResaState] = useState({ reservations: [], waitlist: [], reviews: [] })
  const [tab, setTab] = useState('demandes') // 'demandes' | 'salle' | 'dispos' | 'autres'
  const [resaFilter, setResaFilter] = useState('en_attente') // 'en_attente' | 'today' | 'all' | 'history'
  const [roomFilter, setRoomFilter] = useState('all') // 'all' | 'libre' | 'occupee' | 'fermee'
  const [dispoDate, setDispoDate] = useState(() => nextDays()[0])
  const [toast, setToast] = useState(null)
  const [liveNotif, setLiveNotif] = useState(null)

  // Panneau décisionnel actif : { mode: 'accept'|'refuse'|'propose'|'assign', resa }
  const [modal, setModal] = useState(null)
  const [pickedTables, setPickedTables] = useState([])
  const [refuseReason, setRefuseReason] = useState(QUICK_REFUSE_REASONS[0])
  const [altDate, setAltDate] = useState('')
  const [altTime, setAltTime] = useState('')
  const [altPlacement, setAltPlacement] = useState('Intérieur')
  const [altNote, setAltNote] = useState('')
  const [modalError, setModalError] = useState(null)

  // Couplage de 2 tables en salle
  const [linkMode, setLinkMode] = useState(false)
  const [linkSelection, setLinkSelection] = useState([])

  const prevResaSnapshotRef = useRef(null)

  useMessage(MSG.ALL_STATE, setTables)
  useMessage(MSG.RESA_LIST, (payload) => {
    if (!payload) return
    const next = {
      reservations: payload.reservations ?? [],
      waitlist: payload.waitlist ?? [],
      reviews: payload.reviews ?? [],
    }
    setResaState(next)

    // Détection temps réel d'une nouvelle demande ou d'une réponse client sur une alternative
    const prev = prevResaSnapshotRef.current
    if (prev) {
      for (const r of next.reservations) {
        const old = prev.find((x) => x.id === r.id)
        if (!old && r.status === 'en_attente') {
          setLiveNotif({
            title: 'Nouvelle demande de réservation',
            text: `${r.name} · ${formatDay(r.date)} à ${r.time} · ${r.guests} pers. (${r.placement})`,
            resaId: r.id,
          })
        } else if (old && old.status === 'alternative' && r.status === 'confirmee') {
          setLiveNotif({
            title: 'Alternative acceptée par le client',
            text: `${r.name} a confirmé : ${formatDay(r.date)} à ${r.time} (${r.placement}) · Table ${r.tableIds.join(' + ')}`,
            resaId: r.id,
          })
        } else if (old && old.status === 'alternative' && r.status === 'refusee') {
          setLiveNotif({
            title: 'Alternative refusée par le client',
            text: `${r.name} a décliné l'alternative proposée.`,
            resaId: r.id,
          })
        }
      }
    }
    prevResaSnapshotRef.current = next.reservations.map((r) => ({ id: r.id, status: r.status }))
  })

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(timer)
  }, [toast])

  const notify = (text, isError = false) => setToast({ text, isError })

  const { reservations, waitlist, reviews } = resaState
  const todayKey = dateKey(new Date())

  // Indicateurs synthétiques en haut de page
  const counts = useMemo(() => {
    const pending = reservations.filter((r) => r.status === 'en_attente').length
    const alternatives = reservations.filter((r) => r.status === 'alternative').length
    const todayConfirmed = reservations.filter((r) => r.date === todayKey && r.status === 'confirmee').length
    const openTables = tables.filter((t) => t.open)
    const occupiedTables = openTables.filter((t) => (t.clients?.length ?? 0) > 0 || (t.items?.length ?? 0) > 0)
    return {
      pending,
      alternatives,
      todayConfirmed,
      freeRoom: openTables.length - occupiedTables.length,
      occupiedRoom: occupiedTables.length,
      closedRoom: tables.length - openTables.length,
    }
  }, [reservations, tables, todayKey])

  // Liste filtrée des réservations
  const filteredResas = useMemo(() => {
    return reservations.filter((r) => {
      if (resaFilter === 'en_attente') return r.status === 'en_attente' || r.status === 'alternative'
      if (resaFilter === 'today') return r.date === todayKey && (r.status === 'confirmee' || r.status === 'installee')
      if (resaFilter === 'history') return r.status === 'refusee' || r.status === 'annulee'
      return r.status !== 'refusee' && r.status !== 'annulee'
    })
  }, [reservations, resaFilter, todayKey])

  // Filtrage des tables de la salle
  const filteredTables = useMemo(() => {
    return tables.filter((t) => {
      const busy = t.open && ((t.clients?.length ?? 0) > 0 || (t.items?.length ?? 0) > 0)
      if (roomFilter === 'libre') return t.open && !busy
      if (roomFilter === 'occupee') return busy
      if (roomFilter === 'fermee') return !t.open
      return true
    })
  }, [tables, roomFilter])

  // ---- Ouverture des panneaux décisionnels ----
  function openDecision(mode, resa) {
    setModalError(null)
    if (mode === 'accept' || mode === 'assign') {
      const avail = getSlotAvailability(reservations, resa.date, resa.time, resa.id)
      const needed = tablesNeeded(resa.guests)
      let suggestion = []
      if (resa.tableIds?.length === needed) {
        suggestion = [...resa.tableIds]
      } else {
        const preferredPool =
          resa.placement === 'Intérieur' ? avail.freeInterior
            : resa.placement === 'Extérieur' ? avail.freeExterior
              : avail.freeAll
        suggestion = preferredPool.length >= needed
          ? preferredPool.slice(0, needed)
          : avail.freeAll.slice(0, needed)
      }
      setPickedTables(suggestion)
    } else if (mode === 'refuse') {
      setRefuseReason(QUICK_REFUSE_REASONS[0])
    } else if (mode === 'propose') {
      const otherZone = resa.placement === 'Extérieur' ? 'Intérieur' : 'Extérieur'
      setAltDate(resa.date)
      setAltPlacement(otherZone)
      setAltTime(resa.time)
      setAltNote('')
    }
    setModal({ mode, resa })
  }

  // ---- Actions Réceptionniste : Réservations ----
  function submitAccept() {
    const { resa, mode } = modal
    const event = mode === 'accept' ? MSG.RESA_ACCEPT : MSG.RESA_ASSIGN
    socket.emit(event, { id: resa.id, tableIds: pickedTables }, (res) => {
      if (res?.error) return setModalError(res.error)
      notify(
        mode === 'accept'
          ? `Réservation de ${resa.name} acceptée (Table ${pickedTables.join(' + ')}).`
          : `Tables mises à jour pour ${resa.name} (Table ${pickedTables.join(' + ')}).`
      )
      setModal(null)
    })
  }

  function submitRefuse() {
    const { resa } = modal
    socket.emit(MSG.RESA_REFUSE, { id: resa.id, reason: refuseReason }, (res) => {
      if (res?.error) return setModalError(res.error)
      notify(`Demande de ${resa.name} refusée. Le client a été notifié.`)
      setModal(null)
    })
  }

  function submitPropose() {
    const { resa } = modal
    socket.emit(
      MSG.RESA_PROPOSE,
      { id: resa.id, date: altDate, time: altTime, placement: altPlacement, note: altNote },
      (res) => {
        if (res?.error) return setModalError(res.error)
        notify(`Alternative envoyée à ${resa.name} (${formatDay(altDate)} à ${altTime}, ${altPlacement}).`)
        setModal(null)
      }
    )
  }

  function seatGuests(resa) {
    socket.emit(MSG.RESA_SEAT, { id: resa.id }, (res) => {
      if (res?.error) return notify(res.error, true)
      notify(`${resa.name} installé(e) sur Table ${resa.tableIds.join(' + ')}.`)
    })
  }

  // ---- Actions Réceptionniste : Tables ----
  function openTable(tableId) {
    socket.emit(MSG.TABLE_OPEN, { tableId })
    notify(`Table ${tableId} ouverte.`)
  }

  function closeTable(tableId) {
    socket.emit(MSG.TABLE_CLOSE, { tableId })
    notify(`Table ${tableId} libérée.`)
  }

  function unlinkTable(tableId) {
    socket.emit(MSG.TABLE_UNLINK, { tableId })
    notify(`Table ${tableId} découplée.`)
  }

  function toggleLinkPick(table) {
    if (!table.open || table.linked) {
      notify('Seules deux tables ouvertes et non couplées peuvent être associées.', true)
      return
    }
    setLinkSelection((prev) => {
      if (prev.includes(table.id)) return prev.filter((id) => id !== table.id)
      if (prev.length >= 2) return [prev[1], table.id]
      return [...prev, table.id]
    })
  }

  function confirmLink() {
    if (linkSelection.length !== 2) {
      notify('Sélectionnez exactement 2 tables ouvertes à coupler.', true)
      return
    }
    socket.emit(MSG.TABLE_LINK, { tableId: linkSelection[0], otherId: linkSelection[1] })
    notify(`Tables ${linkSelection[0]} et ${linkSelection[1]} couplées.`)
    setLinkSelection([])
    setLinkMode(false)
  }

  // Les bons terminés restent visibles tant que les plats n'ont pas été servis.
  // ALL_STATE est actualisé par Socket.IO après chaque changement en cuisine.
  const readyTables = tables.filter((t) => t.open
    && (t.items?.length ?? 0) > 0
    && t.items.every((item) => item.status === 'pret' || item.status === 'servi')
    && t.items.some((item) => item.status === 'pret'))

  return (
    <main className="page rx-page">
      <ConnectionBadge connected={connected} />

      {/* En-tête éditorial harmonisé avec Cuisine */}
      <header className="rx-header">
        <div>
          <a className="rx-logo" href="/">COMCLICK</a>
          <p className="muted small rx-eyebrow">RÉCEPTION &amp; ACCUEIL</p>
          <h1>L'accueil <em>en salle.</em></h1>
          <p className="muted small">
            Validation des réservations, contrôle des disponibilités et gestion des tables en temps réel.
          </p>
        </div>

        <div className="rx-kpis">
          <button
            type="button"
            className={`rx-kpi-card ${counts.pending > 0 ? 'urgent' : ''}`}
            onClick={() => { setTab('demandes'); setResaFilter('en_attente') }}
          >
            <span className="rx-kpi-val">{counts.pending}</span>
            <span className="rx-kpi-lbl">Demande(s)</span>
          </button>
          <button
            type="button"
            className="rx-kpi-card"
            onClick={() => { setTab('demandes'); setResaFilter('today') }}
          >
            <span className="rx-kpi-val ok-text">{counts.todayConfirmed}</span>
            <span className="rx-kpi-lbl">Prévues aujourd'hui</span>
          </button>
          <button
            type="button"
            className="rx-kpi-card"
            onClick={() => setTab('salle')}
          >
            <span className="rx-kpi-val">{counts.occupiedRoom} / {tables.length}</span>
            <span className="rx-kpi-lbl">Tables occupées</span>
          </button>
        </div>
      </header>

      {/* Commandes prêtes signalées en direct à l'équipe de salle. */}
      {readyTables.length > 0 && (
        <section className="rx-ready-alerts" role="status" aria-live="polite">
          <strong>Commande prête pour le service</strong>
          <div className="rx-ready-list">
            {readyTables.map((t) => (
              <span className="rx-ready-table" key={t.id}>
                Table {t.id} · {(t.items ?? []).filter((item) => item.status === 'pret').length} plat(s) à servir
              </span>
            ))}
          </div>
          <button type="button" className="ghost mini" onClick={() => setTab('salle')}>
            Voir les tables
          </button>
        </section>
      )}

      {/* Bannière de notification en direct */}
      {liveNotif && (
        <div className="rx-notif appear" role="status">
          <div>
            <strong>{liveNotif.title}</strong>
            <p className="small">{liveNotif.text}</p>
          </div>
          <div className="rx-notif-actions">
            <button
              type="button"
              className="mini"
              onClick={() => {
                setTab('demandes')
                setResaFilter('en_attente')
                setLiveNotif(null)
              }}
            >
              Voir
            </button>
            <button type="button" className="ghost mini" onClick={() => setLiveNotif(null)}>
              Fermer
            </button>
          </div>
        </div>
      )}

      {/* Feedback d'action */}
      {toast && (
        <div className={`rx-toast appear ${toast.isError ? 'rx-toast-error' : 'rx-toast-ok'}`}>
          {toast.text}
        </div>
      )}

      {/* Navigation principale entre territoires fonctionnels */}
      <nav className="tabs rx-nav-tabs" aria-label="Sections réception">
        <button
          type="button"
          className={`tab ${tab === 'demandes' ? 'active' : ''}`}
          onClick={() => setTab('demandes')}
        >
          Demandes &amp; Réservations {counts.pending > 0 && `(${counts.pending})`}
        </button>
        <button
          type="button"
          className={`tab ${tab === 'salle' ? 'active' : ''}`}
          onClick={() => setTab('salle')}
        >
          Plan de salle ({tables.length})
        </button>
        <button
          type="button"
          className={`tab ${tab === 'dispos' ? 'active' : ''}`}
          onClick={() => setTab('dispos')}
        >
          Disponibilités
        </button>
        <button
          type="button"
          className={`tab ${tab === 'autres' ? 'active' : ''}`}
          onClick={() => setTab('autres')}
        >
          Liste d'attente ({waitlist.filter((w) => w.status === 'attente').length}) &amp; Avis ({reviews.length})
        </button>
      </nav>

      {/* ==================================================================== */}
      {/* ONGLET 1 : DEMANDES & RÉSERVATIONS (Territoire de stockage & décision) */}
      {/* ==================================================================== */}
      {tab === 'demandes' && (
        <section>
          <div className="rx-subtoolbar">
            <div className="chips">
              <button
                type="button"
                className={`chip-btn ${resaFilter === 'en_attente' ? 'on' : ''}`}
                onClick={() => setResaFilter('en_attente')}
              >
                À traiter ({counts.pending + counts.alternatives})
              </button>
              <button
                type="button"
                className={`chip-btn ${resaFilter === 'today' ? 'on' : ''}`}
                onClick={() => setResaFilter('today')}
              >
                Aujourd'hui ({counts.todayConfirmed})
              </button>
              <button
                type="button"
                className={`chip-btn ${resaFilter === 'all' ? 'on' : ''}`}
                onClick={() => setResaFilter('all')}
              >
                Toutes les actives
              </button>
              <button
                type="button"
                className={`chip-btn ${resaFilter === 'history' ? 'on' : ''}`}
                onClick={() => setResaFilter('history')}
              >
                Refusées / Annulées
              </button>
            </div>
          </div>

          {filteredResas.length === 0 ? (
            <section className="card rx-empty">
              <h2>Aucune réservation dans cette vue</h2>
              <p className="muted">Les nouvelles demandes effectuées depuis l'appli client (/app) apparaîtront ici en direct.</p>
            </section>
          ) : (
            <div className="rx-resa-list">
              {filteredResas.map((resa) => {
                const st = RESA_STATUS[resa.status] ?? { label: resa.status, cls: 'envoye' }
                const avail = getSlotAvailability(reservations, resa.date, resa.time, resa.id)
                const needed = tablesNeeded(resa.guests)
                const zoneFreeCount =
                  resa.placement === 'Intérieur' ? avail.freeInterior.length
                    : resa.placement === 'Extérieur' ? avail.freeExterior.length
                      : avail.freeAll.length
                const zoneAvailable = zoneFreeCount >= needed

                return (
                  <article key={resa.id} className="card rx-resa-card appear">
                    <div className="rx-resa-head">
                      <div>
                        <div className="rx-resa-title-row">
                          <h2>{resa.name}</h2>
                          <span className={`status ${st.cls}`}>{st.label}</span>
                        </div>
                        <p className="muted small">
                          Code <strong>{resa.id}</strong> · {resa.phone} · {formatDay(resa.date, true)} à <strong>{resa.time}</strong>
                        </p>
                      </div>

                      <div className="rx-resa-badges">
                        <span className="rx-pill">{resa.guests} pers. ({needed} table{needed > 1 ? 's' : ''})</span>
                        <span className="rx-pill zone">{resa.placement}</span>
                        {resa.occasion && resa.occasion !== 'Aucune' && (
                          <span className="rx-pill">{resa.occasion}</span>
                        )}
                      </div>
                    </div>

                    {/* Informations particulières / régimes */}
                    {(resa.diets?.length > 0 || resa.guestList?.length > 0 || resa.note) && (
                      <div className="rx-resa-notes small">
                        {resa.diets?.length > 0 && (
                          <div><strong>Régimes annoncés :</strong> {resa.diets.join(', ')}</div>
                        )}
                        {resa.guestList?.length > 0 && (
                          <div>
                            <strong>Invités ({resa.guestList.length}) :</strong>{' '}
                            {resa.guestList.map((g) => `${g.name}${g.diets?.length ? ` (${g.diets.join(', ')})` : ''}${g.allergies ? ` [Allergie: ${g.allergies}]` : ''}`).join(' · ')}
                          </div>
                        )}
                        {resa.note && <div className="muted">« {resa.note} »</div>}
                      </div>
                    )}

                    {/* Vérification directe des disponibilités pour les demandes en attente */}
                    {resa.status === 'en_attente' && (
                      <div className={`rx-avail-box ${zoneAvailable ? 'ok' : 'warn'}`}>
                        <div className="rx-avail-summary">
                          <strong>Disponibilités à {resa.time} ({formatDay(resa.date)}) :</strong>
                          <span>
                            Intérieur : {avail.freeInterior.length}/4 libre(s) · Extérieur : {avail.freeExterior.length}/2 libre(s)
                          </span>
                        </div>
                        {!zoneAvailable && (
                          <p className="small rx-warn-text">
                            Emplacement « {resa.placement} » indisponible pour {needed} table(s).
                            {avail.freeAll.length >= needed
                              ? ` Des tables restent libres dans l'autre zone (${avail.freeInterior.length} int. / ${avail.freeExterior.length} ext.).`
                              : ' Créneau complet : refusez ou proposez un autre horaire.'}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Alternative proposée en attente de validation client */}
                    {resa.status === 'alternative' && resa.alternative && (
                      <div className="hint small" style={{ marginTop: 10 }}>
                        <strong>Alternative proposée :</strong> {formatDay(resa.alternative.date, true)} à {resa.alternative.time} · {resa.alternative.placement}
                        {resa.alternative.note && ` — « ${resa.alternative.note} »`}
                        <span className="muted"> (En attente de réponse du client)</span>
                      </div>
                    )}

                    {/* Motif de refus */}
                    {resa.status === 'refusee' && resa.refuseReason && (
                      <p className="error small" style={{ marginTop: 8 }}>Motif : {resa.refuseReason}</p>
                    )}

                    {/* Tables attribuées */}
                    {resa.tableIds?.length > 0 && (
                      <div className="rx-assigned-line small">
                        <span className="ok-text">
                          Table(s) attribuée(s) : Table {resa.tableIds.join(' + ')} ({resa.tableIds.map(zoneOfTable).join(' / ')})
                        </span>
                        {resa.confirmed && <span className="muted"> · Venue confirmée par le client ✓</span>}
                      </div>
                    )}

                    {/* Actions du réceptionniste */}
                    <footer className="rx-resa-actions">
                      {resa.status === 'en_attente' && (
                        <>
                          <button
                            type="button"
                            disabled={!connected || avail.freeAll.length < needed}
                            onClick={() => openDecision('accept', resa)}
                          >
                            Accepter &amp; attribuer
                          </button>
                          <button
                            type="button"
                            className="ghost"
                            disabled={!connected}
                            onClick={() => openDecision('propose', resa)}
                          >
                            Proposer alternative
                          </button>
                          <button
                            type="button"
                            className="ghost rx-btn-danger"
                            disabled={!connected}
                            onClick={() => openDecision('refuse', resa)}
                          >
                            Refuser
                          </button>
                        </>
                      )}

                      {resa.status === 'alternative' && (
                        <button
                          type="button"
                          className="ghost rx-btn-danger"
                          disabled={!connected}
                          onClick={() => openDecision('refuse', resa)}
                        >
                          Annuler / Refuser
                        </button>
                      )}

                      {resa.status === 'confirmee' && (
                        <>
                          <button
                            type="button"
                            disabled={!connected || resa.tableIds.length === 0}
                            onClick={() => seatGuests(resa)}
                          >
                            Installer à table
                          </button>
                          <button
                            type="button"
                            className="ghost"
                            disabled={!connected}
                            onClick={() => openDecision('assign', resa)}
                          >
                            Changer les tables
                          </button>
                          <button
                            type="button"
                            className="ghost rx-btn-danger"
                            disabled={!connected}
                            onClick={() => openDecision('refuse', resa)}
                          >
                            Annuler
                          </button>
                        </>
                      )}
                    </footer>
                  </article>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* ==================================================================== */}
      {/* ONGLET 2 : PLAN DE SALLE EN DIRECT (Territoire de groupe)            */}
      {/* ==================================================================== */}
      {tab === 'salle' && (
        <section>
          <div className="rx-subtoolbar">
            <div className="chips">
              {[
                { id: 'all', label: `Toutes (${tables.length})` },
                { id: 'libre', label: 'Libres' },
                { id: 'occupee', label: 'Occupées' },
                { id: 'fermee', label: 'Fermées' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`chip-btn ${roomFilter === f.id ? 'on' : ''}`}
                  onClick={() => setRoomFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>

            <div className="rx-link-controls">
              {linkMode ? (
                <>
                  <span className="small">
                    {linkSelection.length}/2 table(s) ouverte(s) sélectionnée(s)
                  </span>
                  <button
                    type="button"
                    className="mini"
                    disabled={linkSelection.length !== 2}
                    onClick={confirmLink}
                  >
                    Valider le couplage
                  </button>
                  <button
                    type="button"
                    className="ghost mini"
                    onClick={() => { setLinkMode(false); setLinkSelection([]) }}
                  >
                    Annuler
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="ghost mini"
                  onClick={() => setLinkMode(true)}
                >
                  Coupler 2 tables
                </button>
              )}
            </div>
          </div>

          {ZONES.map((zoneName) => {
            const zoneTables = filteredTables.filter((t) => zoneOfTable(t.id) === zoneName)
            if (zoneTables.length === 0) return null
            return (
              <div key={zoneName} className="rx-zone-section">
                <h3>{zoneName} {zoneName === 'Extérieur' ? '(Terrasse)' : '(Salle)'}</h3>
                <div className="rx-room-grid">
                  {zoneTables.map((t) => {
                    const isBusy = t.open && ((t.clients?.length ?? 0) > 0 || (t.items?.length ?? 0) > 0)
                    const statusLabel = !t.open ? 'Fermée' : isBusy ? 'Occupée' : 'Libre'
                    const statusCls = !t.open ? 'servi' : isBusy ? 'envoye' : 'pret'
                    const readyCount = (t.items ?? []).filter((i) => i.status === 'pret').length
                    const selected = linkSelection.includes(t.id)

                    return (
                      <div
                        key={t.id}
                        className={`card rx-table-card ${!t.open ? 'closed' : ''} ${selected ? 'selected-link' : ''}`}
                        onClick={() => { if (linkMode) toggleLinkPick(t) }}
                      >
                        <div className="rx-table-top">
                          <div>
                            <span className="eyebrow">{zoneName}</span>
                            <h2>Table {t.id}</h2>
                          </div>
                          <span className={`status ${statusCls}`}>{statusLabel}</span>
                        </div>

                        <div className="rx-table-meta small muted">
                          <div>Capacité : 4 places</div>
                          {t.linked && (
                            <div className="linked">Couplée avec Table {t.linked}</div>
                          )}
                          {t.open && (
                            <div>
                              {(t.clients?.length ?? 0)} client(s) · {(t.items?.length ?? 0)} plat(s)
                              {readyCount > 0 && <span className="ok-text"> · {readyCount} prêt(s)</span>}
                            </div>
                          )}
                          {t.announced?.length > 0 && (
                            <div className="rx-diets-note">
                              Régimes : {t.announced.map((a) => `${a.name} (${a.diets.join(', ')})`).join(' · ')}
                            </div>
                          )}
                        </div>

                        {!linkMode && (
                          <div className="rx-table-actions">
                            {!t.open ? (
                              <button
                                type="button"
                                className="wide"
                                disabled={!connected}
                                onClick={(e) => { e.stopPropagation(); openTable(t.id) }}
                              >
                                Ouvrir la table
                              </button>
                            ) : (
                              <>
                                {t.linked && (
                                  <button
                                    type="button"
                                    className="ghost wide"
                                    disabled={!connected}
                                    onClick={(e) => { e.stopPropagation(); unlinkTable(t.id) }}
                                  >
                                    Découpler
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="ghost wide"
                                  disabled={!connected}
                                  onClick={(e) => { e.stopPropagation(); closeTable(t.id) }}
                                >
                                  Libérer la table
                                </button>
                              </>
                            )}
                          </div>
                        )}

                        {linkMode && (
                          <div className="small rx-link-hint">
                            {selected ? '✓ Sélectionnée' : t.open && !t.linked ? 'Toucher pour coupler' : 'Doit être ouverte et libre de couplage'}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )
          })}
        </section>
      )}

      {/* ==================================================================== */}
      {/* ONGLET 3 : VÉRIFICATION DES DISPONIBILITÉS                           */}
      {/* ==================================================================== */}
      {tab === 'dispos' && (
        <section>
          <div className="card">
            <h3 className="first">Choisir un jour</h3>
            <div className="days">
              {nextDays().map((d) => (
                <button
                  key={d}
                  type="button"
                  className={`day ${d === dispoDate ? 'on' : ''}`}
                  onClick={() => setDispoDate(d)}
                >
                  {formatDay(d)}
                </button>
              ))}
            </div>
          </div>

          {Object.entries(SERVICES).map(([key, srv]) => (
            <section key={key} className="card">
              <h2>{srv.label} · {formatDay(dispoDate, true)}</h2>
              <div className="rx-dispo-grid">
                {srv.slots.map((slotTime) => {
                  const av = getSlotAvailability(reservations, dispoDate, slotTime)
                  const past = isPastSlot(dispoDate, slotTime)
                  return (
                    <div key={slotTime} className={`rx-dispo-slot ${past ? 'past' : ''}`}>
                      <div className="rx-dispo-time">
                        <strong>{slotTime}</strong>
                        {past && <span className="muted small">Passé</span>}
                      </div>
                      <div className="small">
                        <div>Intérieur : <strong>{av.freeInterior.length}</strong> / 4 libre(s)</div>
                        <div>Extérieur : <strong>{av.freeExterior.length}</strong> / 2 libre(s)</div>
                      </div>
                      <div className="rx-mini-tables">
                        {Array.from({ length: TABLES }, (_, i) => i + 1).map((tid) => {
                          const holder = av.takenMap[tid]
                          return (
                            <span
                              key={tid}
                              className={`rx-mini-t ${holder ? 'taken' : 'free'}`}
                              title={holder ? `Table ${tid} (${zoneOfTable(tid)}) : ${holder.name} (${holder.guests}p)` : `Table ${tid} (${zoneOfTable(tid)}) libre`}
                            >
                              T{tid}
                            </span>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          ))}
        </section>
      )}

      {/* ==================================================================== */}
      {/* ONGLET 4 : LISTE D'ATTENTE & AVIS CLIENTS                            */}
      {/* ==================================================================== */}
      {tab === 'autres' && (
        <div className="rx-two-cols">
          <section className="card">
            <h2>Liste d'attente ({waitlist.length})</h2>
            {waitlist.length === 0 ? (
              <p className="muted small">Personne en liste d'attente.</p>
            ) : (
              <ul className="list">
                {waitlist.map((w) => (
                  <li key={w.id} className="col">
                    <div className="item-line">
                      <strong>{w.name}</strong>
                      <span className="status envoye">{WAIT_STATUS[w.status] ?? w.status}</span>
                    </div>
                    <div className="small muted">
                      {formatDay(w.date)} à {w.time} · {w.guests} pers. · {w.phone}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card">
            <h2>Avis des clients ({reviews.length})</h2>
            {reviews.length === 0 ? (
              <p className="muted small">Aucun avis laissé après le repas pour le moment.</p>
            ) : (
              <ul className="list">
                {reviews.map((rev, idx) => (
                  <li key={idx} className="col">
                    <div className="item-line">
                      <strong>Table {rev.tableId}</strong>
                      <span className="rx-stars">{'★'.repeat(rev.stars)}{'☆'.repeat(5 - rev.stars)}</span>
                    </div>
                    {rev.comment && <p className="small" style={{ margin: '4px 0 0' }}>« {rev.comment} »</p>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODALE DÉCISIONNELLE (Accepter / Changer Tables / Alternative / Refus)*/}
      {/* ==================================================================== */}
      {modal && (
        <div className="rx-modal-backdrop" onClick={() => setModal(null)}>
          <div className="card rx-modal appear" onClick={(e) => e.stopPropagation()}>
            {/* 1. ACCEPTER OU MODIFIER TABLES */}
            {(modal.mode === 'accept' || modal.mode === 'assign') && (() => {
              const r = modal.resa
              const avail = getSlotAvailability(reservations, r.date, r.time, r.id)
              const needed = tablesNeeded(r.guests)
              return (
                <>
                  <p className="eyebrow">{modal.mode === 'accept' ? 'ACCEPTER LA DEMANDE' : 'ATTRIBUER LES TABLES'}</p>
                  <h2>{r.name} · {r.guests} personne(s)</h2>
                  <p className="muted small">
                    {formatDay(r.date, true)} à {r.time} · Préférence : <strong>{r.placement}</strong>
                  </p>
                  <p className="hint small">
                    Sélectionnez <strong>{needed} table(s)</strong> disponibles sur ce créneau ({pickedTables.length}/{needed} choisie(s)).
                  </p>

                  {ZONES.map((zone) => (
                    <div key={zone} className="rx-modal-zone">
                      <h3>{zone}</h3>
                      <div className="chips">
                        {tablesInZone(zone).map((tid) => {
                          const holder = avail.takenMap[tid]
                          const on = pickedTables.includes(tid)
                          return (
                            <button
                              key={tid}
                              type="button"
                              disabled={Boolean(holder)}
                              className={`chip-btn ${on ? 'on' : ''}`}
                              onClick={() => {
                                setPickedTables((prev) => {
                                  if (prev.includes(tid)) return prev.filter((x) => x !== tid)
                                  if (needed === 1) return [tid]
                                  if (prev.length >= needed) return [...prev.slice(1), tid]
                                  return [...prev, tid]
                                })
                              }}
                            >
                              Table {tid}{holder ? ` (${holder.name})` : ''}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ))}

                  {modalError && <p className="error small">{modalError}</p>}

                  <div className="rx-modal-actions">
                    <button type="button" className="ghost" onClick={() => setModal(null)}>Annuler</button>
                    <button
                      type="button"
                      disabled={pickedTables.length !== needed}
                      onClick={submitAccept}
                    >
                      {modal.mode === 'accept' ? 'Accepter et confirmer' : 'Enregistrer'}
                    </button>
                  </div>
                </>
              )
            })()}

            {/* 2. PROPOSER UNE ALTERNATIVE */}
            {modal.mode === 'propose' && (() => {
              const r = modal.resa
              const needed = tablesNeeded(r.guests)
              const altAvail = altTime ? getSlotAvailability(reservations, altDate, altTime, r.id) : null
              const altZoneFree = altAvail
                ? (altPlacement === 'Intérieur' ? altAvail.freeInterior.length
                  : altPlacement === 'Extérieur' ? altAvail.freeExterior.length
                    : altAvail.freeAll.length)
                : 0
              const altValid = Boolean(altTime) && !isPastSlot(altDate, altTime) && altZoneFree >= needed

              return (
                <>
                  <p className="eyebrow">PROPOSER UNE ALTERNATIVE</p>
                  <h2>Pour {r.name} ({r.guests} pers.)</h2>
                  <p className="muted small">
                    Demande initiale : {formatDay(r.date)} à {r.time} · {r.placement}
                  </p>

                  <h3>Nouvel emplacement</h3>
                  <div className="chips">
                    {PLACEMENTS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        className={`chip-btn ${altPlacement === p ? 'on' : ''}`}
                        onClick={() => setAltPlacement(p)}
                      >
                        {p}
                      </button>
                    ))}
                  </div>

                  <h3>Date</h3>
                  <div className="days">
                    {nextDays(7).map((d) => (
                      <button
                        key={d}
                        type="button"
                        className={`day ${d === altDate ? 'on' : ''}`}
                        onClick={() => setAltDate(d)}
                      >
                        {formatDay(d)}
                      </button>
                    ))}
                  </div>

                  <h3>Nouveau créneau horaire</h3>
                  {Object.entries(SERVICES).map(([k, srv]) => (
                    <div key={k} className="service">
                      <div className="muted small">{srv.label}</div>
                      <div className="slots">
                        {srv.slots.map((t) => {
                          const past = isPastSlot(altDate, t)
                          const av = getSlotAvailability(reservations, altDate, t, r.id)
                          const zoneFree =
                            altPlacement === 'Intérieur' ? av.freeInterior.length
                              : altPlacement === 'Extérieur' ? av.freeExterior.length
                                : av.freeAll.length
                          const ok = !past && zoneFree >= needed
                          return (
                            <button
                              key={t}
                              type="button"
                              disabled={!ok}
                              className={`slot ${altTime === t && ok ? 'on' : ''}`}
                              onClick={() => setAltTime(t)}
                              title={ok ? `${zoneFree} table(s) libre(s)` : 'Indisponible'}
                            >
                              {t}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ))}

                  <label className="field">
                    Message pour le client (facultatif)
                    <input
                      value={altNote}
                      placeholder="Ex. Terrasse complète à 20h, table en salle disponible."
                      onChange={(e) => setAltNote(e.target.value)}
                    />
                  </label>

                  {modalError && <p className="error small">{modalError}</p>}

                  <div className="rx-modal-actions">
                    <button type="button" className="ghost" onClick={() => setModal(null)}>Annuler</button>
                    <button type="button" disabled={!altValid} onClick={submitPropose}>
                      Envoyer l'alternative
                    </button>
                  </div>
                </>
              )
            })()}

            {/* 3. REFUSER LA RÉSERVATION */}
            {modal.mode === 'refuse' && (() => {
              const r = modal.resa
              return (
                <>
                  <p className="eyebrow">REFUSER LA DEMANDE</p>
                  <h2>{r.name} · {formatDay(r.date)} à {r.time}</h2>
                  <p className="muted small">Choisissez ou précisez le motif communiqué au client :</p>

                  <div className="chips" style={{ marginBottom: 12 }}>
                    {QUICK_REFUSE_REASONS.map((txt) => (
                      <button
                        key={txt}
                        type="button"
                        className={`chip-btn ${refuseReason === txt ? 'on' : ''}`}
                        onClick={() => setRefuseReason(txt)}
                      >
                        {txt}
                      </button>
                    ))}
                  </div>

                  <label className="field">
                    Motif personnalisé
                    <input value={refuseReason} onChange={(e) => setRefuseReason(e.target.value)} />
                  </label>

                  {modalError && <p className="error small">{modalError}</p>}

                  <div className="rx-modal-actions">
                    <button type="button" className="ghost" onClick={() => setModal(null)}>Retour</button>
                    <button type="button" className="rx-btn-danger-solid" onClick={submitRefuse}>
                      Confirmer le refus
                    </button>
                  </div>
                </>
              )
            })()}
          </div>
        </div>
      )}
    </main>
  )
}
