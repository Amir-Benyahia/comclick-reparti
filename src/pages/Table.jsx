// La table tactile : espace de groupe.
// Comme la v1 : une zone par client sur les bords, deux en haut et deux en bas.
// Chaque client commande dans sa zone. Le centre sert à envoyer la commande en cuisine.
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { socket, useJoin, useMessage } from '../socket.js'
import { MSG } from '../../shared/messages.js'
import { canValidate, canSend } from '../../shared/rules.js'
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

  const roundOpen = table.items.some((i) => i.status === 'choisi')
  const ready = canSend(table)
  // Affiche l'alerte seulement quand tous les plats de la commande sont prêts.
  // Une nouvelle commande en cours masque l'alerte précédente.
  const orderReady = table.items.length > 0
    && table.items.every((item) => item.status === 'pret' || item.status === 'servi')
    && table.items.some((item) => item.status === 'pret')
  const validated = table.clients.filter((c) => c.validated).length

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
    <div className="tabletop">
      <div className="row">{zone(1, true)}{zone(2, true)}</div>

      <div className="center">
        <div className="muted">
          Table {tableId}
        </div>
        <div className="center-action">
          {orderReady && (
            <div className="table-ready-alert" role="status" aria-live="polite">
              <strong>Commande prête !</strong>
              <span>Vos plats sont prêts. Le serveur va venir vous les apporter.</span>
            </div>
          )}
          {!orderReady && justSent && <div className="sent-msg">Commande envoyée en cuisine</div>}
          {!orderReady && !justSent && ready && (
            <button className="send" onClick={send}>Envoyer la commande en cuisine</button>
          )}
          {!orderReady && !justSent && !ready && roundOpen && (
            <p className="muted">{validated} / {table.clients.length} client(s) ont validé</p>
          )}
          {!orderReady && !justSent && !roundOpen && <p className="muted">Bienvenue, touchez votre zone pour commander</p>}
        </div>
        <div className="center-logo">
          COMCLICK
          <ConnectionBadge connected={connected} />
        </div>
      </div>

      <div className="row">{zone(3, false)}{zone(4, false)}</div>
    </div>
  )
}
