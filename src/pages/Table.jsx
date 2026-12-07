// La table tactile : espace de groupe.
// Comme la v1 : une zone par client sur les bords, deux en haut et deux en bas.
// Chaque client commande dans sa zone. Le centre sert à envoyer la commande en cuisine.
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { socket, useJoin, useMessage } from '../socket.js'
import { MSG } from '../../shared/messages.js'
import { canValidate } from '../../shared/rules.js'
import ConnectionBadge from '../components/ConnectionBadge.jsx'
import SeatZone from '../components/SeatZone.jsx'

export default function Table() {
  const tableId = Number(useParams().tableId)
  const connected = useJoin('table', tableId)
  const [table, setTable] = useState(null)
  const [ip, setIp] = useState(location.hostname)
  const [justSent, setJustSent] = useState(false)

  useMessage(MSG.TABLE_STATE, setTable)

  // On demande l'IP du PC au serveur pour que les QR marchent depuis un téléphone.
  useEffect(() => {
    fetch('/api/info').then((r) => r.json()).then((d) => setIp(d.ip)).catch(() => {})
  }, [])

  if (!table?.open) {
    return (
      <div className="tabletop waiting">
        <ConnectionBadge connected={connected} />
        <h1>COMCLICK</h1>
        <p className="muted">Table {tableId} · en attente de la réception</p>
      </div>
    )
  }

  // Ce que les zones peuvent demander au serveur.
  const actions = {
    open: (seat) => socket.emit(MSG.SEAT_OPEN, { tableId, seat }),
    add: (seat, dishId) => socket.emit(MSG.ORDER_ADD, { tableId, seat, dishId }),
    remove: (seat, itemId) => socket.emit(MSG.ORDER_REMOVE, { tableId, seat, itemId }),
    validate: (seat, validated) => socket.emit(MSG.SEAT_VALIDATE, { tableId, seat, validated }),
    edit: (seat, itemId) => socket.emit(MSG.EDIT_START, { tableId, seat, itemId }),
    cancelEdit: (seat) => socket.emit(MSG.EDIT_CANCEL, { tableId, seat }),
  }

  function send() {
    socket.emit(MSG.ORDER_SEND, { tableId })
    setJustSent(true)
    setTimeout(() => setJustSent(false), 3000)
  }

  // Si la table est couplée, le compteur et le bouton valent pour les deux tables.
  const { roundOpen, ready, validated, clients, paid, tableIds } = table.group
  const linked = tableIds.length > 1
  // Une table installée depuis une réservation affiche uniquement les places prévues.
  // Une table ouverte manuellement conserve ses quatre places.
  const seatCount = Math.max(1, Math.min(4, table.seatLimit ?? 4))
  const topSeats = seatCount === 1 ? [1] : seatCount === 2 ? [1] : seatCount === 3 ? [1] : [1, 2]
  const bottomSeats = seatCount === 1 ? [] : seatCount === 2 ? [2] : seatCount === 3 ? [2, 3] : [3, 4]
  // Dès que tous les plats de cette table sont prêts, prévenir les convives.
  // Une nouvelle commande non prête empêche d'afficher ce message.
  const orderReady = table.items.length > 0
    && table.items.every((item) => item.status === 'pret' || item.status === 'servi')
    && table.items.some((item) => item.status === 'pret')
  // Après l'envoi, la table montre le médaillon C jusqu'à la fin de la préparation.
  const orderWaiting = table.items.some((item) =>
    item.status === 'envoye' || item.status === 'preparation'
  )

  // Un QR par place : il contient le numéro de place, donc le téléphone
  // se lie directement à la zone qui est devant le client.
  const zone = (seat, flipped) => (
    <SeatZone
      seat={seat}
      client={table.clients.find((c) => c.seat === seat)}
      items={table.items.filter((i) => i.seat === seat)}
      flipped={flipped}
      roundOpen={roundOpen}
      canValidate={canValidate(table, seat)}
      qrUrl={`http://${ip}:${location.port}/m/${tableId}/${seat}`}
      actions={actions}
    />
  )

  return (
    <div className={`tabletop seats-${seatCount}`}>
      <div className={`row${topSeats.length === 1 ? ' single-seat' : ''}`}>
        {topSeats.map((seat) => <div className="table-seat-slot" key={seat}>{zone(seat, seatCount !== 1)}</div>)}
      </div>

      <div className="center">
        <div className="muted">
          {linked ? <span className="linked">Tables {tableIds.join(' + ')} couplées</span> : `Table ${tableId}`}
        </div>
        <div className="center-action">
          {roundOpen && !justSent && ready ? (
            <button className="send" onClick={send}>Envoyer la commande en cuisine</button>
          ) : roundOpen && !justSent ? (
            <p className="muted">{validated} / {clients} client(s) ont validé{linked ? ' sur les deux tables' : ''}</p>
          ) : orderWaiting ? (
            <div className="table-order-medallion two-way" role="status" aria-live="polite">
              {/* Le texte est écrit deux fois : une moitié tournée pour les places d'en face. */}
              <MedallionHalf flipped><strong>Votre commande<br />est en cuisine</strong></MedallionHalf>
              <span className="table-medallion-icon" aria-hidden="true">♨</span>
              <MedallionHalf><strong>Votre commande<br />est en cuisine</strong></MedallionHalf>
            </div>
          ) : orderReady ? (
            <div className="table-order-medallion table-order-medallion-ready two-way" role="status" aria-live="polite">
              <MedallionHalf flipped>
                <strong>Commande prête !</strong>
                <span className="table-medallion-caption">Le serveur va vous servir.</span>
              </MedallionHalf>
              <span className="table-medallion-icon" aria-hidden="true">✦</span>
              <MedallionHalf>
                <strong>Commande prête !</strong>
                <span className="table-medallion-caption">Le serveur va vous servir.</span>
              </MedallionHalf>
            </div>
          ) : justSent ? (
            <div className="sent-msg">Commande envoyée en cuisine</div>
          ) : paid > 0 ? (
            <p className={paid === clients ? 'sent-msg' : 'muted'}>
              {paid === clients ? 'Addition réglée, merci !' : `Addition : ${paid} / ${clients} ont payé`}
            </p>
          ) : (
            <p className="muted">Bienvenue, touchez votre zone pour commander</p>
          )}
        </div>
        <div className="center-logo">
          <button disabled={!connected || !!table.assistance} onClick={() => socket.emit(MSG.ASSIST_REQUEST, { tableId })}>
            {table.assistance ? "Serveur appelé" : "Appeler le serveur"}
          </button>
          {/* Le logo est écrit deux fois pour être lu des deux côtés de la table. */}
          <span className="logo-two-way">
            <span className="flipped" aria-hidden="true">COMCLICK</span>
            <span>COMCLICK</span>
          </span>
          <ConnectionBadge connected={connected} />
        </div>
      </div>

      {bottomSeats.length > 0 && (
        <div className={`row${bottomSeats.length === 1 ? ' single-seat' : ''}`}>
          {bottomSeats.map((seat) => <div className="table-seat-slot" key={seat}>{zone(seat, false)}</div>)}
        </div>
      )}
    </div>
  )
}

// Une moitié du médaillon. La moitié du haut est tournée pour les clients assis en face.
function MedallionHalf({ flipped, children }) {
  return (
    <div className={'medallion-half' + (flipped ? ' flipped' : '')} aria-hidden={flipped ? 'true' : undefined}>
      {children}
    </div>
  )
}
