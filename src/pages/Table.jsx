// La table tactile : espace de groupe.
// Comme la v1 : une zone par client sur les bords, deux en haut et deux en bas.
// Chaque client commande dans sa zone. Le centre sert à envoyer la commande en cuisine.
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import { socket, useJoin, useMessage } from '../socket.js'
import { MSG } from '../../shared/messages.js'
import { canValidate, billSummary, canPay, canRequestBill } from '../../shared/rules.js'
import { CATEGORIES, findDish } from '../../shared/menu.js'
import ConnectionBadge from '../components/ConnectionBadge.jsx'
import SeatZone from '../components/SeatZone.jsx'

export default function Table() {
  const tableId = Number(useParams().tableId)
  const connected = useJoin('table', tableId)
  const [table, setTable] = useState(null)
  const [ip, setIp] = useState(location.hostname)
  const [justSent, setJustSent] = useState(false)
  // Le client peut rouvrir les zones depuis le mode repas pour recommander.
  const [reopened, setReopened] = useState(false)

  useMessage(MSG.TABLE_STATE, setTable)

  // Sans nouveau plat choisi, les zones se referment toutes seules au bout de 45 s.
  useEffect(() => {
    if (!reopened) return
    const timer = setTimeout(() => setReopened(false), 45000)
    return () => clearTimeout(timer)
  }, [reopened])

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

  const bill = table.bill ?? billSummary(table, (id) => findDish(id)?.price ?? 0)
  const readyForBill = canRequestBill(table) && !table.billRequested
  const billingPhase = canPay(table) && !justSent
  const progressPct = bill.total > 0 ? Math.min(100, Math.round((bill.paid / bill.total) * 100)) : 0
  const payUrl = `http://${ip}:${location.port}/payer/${tableId}`

  // Mode repas : la commande est partie et personne ne choisit de plat.
  // La table se vide et ne garde que l'appel du serveur, et elle annonce chaque vague
  // (entrées, plats, desserts) quand la cuisine l'a terminée.
  const mealMode = !roundOpen && !justSent && !reopened && table.items.length > 0 && !table.billRequested

  if (mealMode) {
    const call = () => socket.emit(MSG.ASSIST_REQUEST, { tableId })
    return (
      <MealMode
        tableId={tableId}
        items={table.items}
        assistance={!!table.assistance}
        connected={connected}
        canAskBill={readyForBill}
        billTotal={bill.total}
        onAskBill={() => socket.emit(MSG.BILL_REQUEST, { tableId })}
        onCall={call}
        onReopen={() => setReopened(true)}
      />
    )
  }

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
      seatBill={bill.bySeat?.[seat]}
      billingPhase={billingPhase}
      actions={actions}
    />
  )

  return (
    <div className={`tabletop seats-${seatCount}`}>
      <div className={`row${topSeats.length === 1 ? ' single-seat' : ''}`}>
        {topSeats.map((seat) => <div className="table-seat-slot" key={seat}>{zone(seat, seatCount !== 1)}</div>)}
      </div>

      <div className={'center' + (billingPhase ? ' center-billing' : '')}>
        {billingPhase ? (
          <div className="table-bill-bar">
            <div className="table-bill-summary">
              <span className="eyebrow">ADDITION TABLE {tableId}</span>
              <strong className="table-bill-total">
                {bill.settled ? 'Addition réglée ✓' : `Total : ${bill.total} €`}
              </strong>
              <div className="table-bill-track"><div style={{ width: `${progressPct}%` }} /></div>
              <span className="muted small">
                {bill.settled ? `${bill.total} € payés · Merci !` : `${bill.paid} € payés · Reste ${bill.remaining} €`}
              </span>
            </div>

            <Link to={`/payer/${tableId}`} className="table-bill-qr" title="Ouvrir le paiement mobile">
              <div className="qr"><QRCodeSVG value={payUrl} size={64} /></div>
              <div>
                <strong>Scanner pour payer &amp; noter</strong>
                <span className="muted small">/payer/{tableId}</span>
              </div>
            </Link>

            <div className="table-bill-cta">
              {bill.settled ? (
                <span className="table-bill-done">Table soldée ✓</span>
              ) : (
                <button
                  disabled={!connected || !!table.cashRequest}
                  onClick={() => socket.emit(MSG.PAY_CASH_REQUEST, {
                    tableId,
                    amount: bill.remaining,
                    label: 'Depuis la table',
                  })}
                >
                  {table.cashRequest
                    ? `Serveur appelé · ${table.cashRequest.amount} € ✓`
                    : `Payer en espèces · ${bill.remaining} €`}
                </button>
              )}
              <div className="table-bill-brand">
                <span>COMCLICK</span>
                <ConnectionBadge connected={connected} />
              </div>
            </div>
          </div>
        ) : (
          <>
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
              ) : readyForBill ? (
                <button className="send" disabled={!connected} onClick={() => socket.emit(MSG.BILL_REQUEST, { tableId })}>
                  Terminer le repas · Addition ({bill.total} €)
                </button>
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
          </>
        )}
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

// Les vagues du repas, dans l'ordre de la carte (f : féminin, pour l'accord de « prêt »).
const WAVES = {
  Entrées: { name: 'entrées', f: true },
  Plats: { name: 'plats', f: false },
  Desserts: { name: 'desserts', f: false },
  Boissons: { name: 'boissons', f: true },
}

// « Vos entrées sont prêtes », « Vos plats et vos desserts sont prêts »…
function waveTitle(categories) {
  const waves = categories.map((c) => WAVES[c] ?? { name: c.toLowerCase(), f: false })
  const names = waves.map((w, i) => (i === 0 ? 'Vos ' : 'vos ') + w.name).join(' et ')
  return names + (waves.every((w) => w.f) ? ' sont prêtes' : ' sont prêts')
}

// La table en mode repas : neutre, lisible des deux côtés, avec seulement l'appel du serveur.
function MealMode({ tableId, items, assistance, connected, canAskBill, billTotal, onAskBill, onCall, onReopen }) {
  const categoryOf = (it) => findDish(it.dishId)?.category
  // Une vague est prête quand un de ses plats attend d'être servi.
  const readyWaves = CATEGORIES.filter((c) => items.some((it) => categoryOf(it) === c && it.status === 'pret'))
  const cooking = items.some((it) => it.status === 'envoye' || it.status === 'preparation')

  let title = 'Bon appétit'
  let caption = 'Appelez le serveur si besoin.'
  let tone = 'calm'
  if (readyWaves.length > 0) {
    title = waveTitle(readyWaves)
    caption = 'Le serveur arrive.'
    tone = 'ready'
  } else if (cooking) {
    const next = CATEGORIES.find((c) => items.some((it) => categoryOf(it) === c && (it.status === 'envoye' || it.status === 'preparation')))
    title = next ? 'Vos ' + (WAVES[next]?.name ?? next.toLowerCase()) + ' en cuisine' : 'En cuisine'
    caption = 'La table vous prévient dès que c\'est prêt.'
    tone = 'cook'
  }

  // Une moitié de la table : la même chose pour chaque côté.
  const side = (flipped) => (
    <div className={'meal-side' + (flipped ? ' flipped' : '')} aria-hidden={flipped ? 'true' : undefined}>
      <button className="meal-call" disabled={!connected || assistance} onClick={onCall}>
        {assistance ? 'Serveur appelé' : 'Appeler le serveur'}
      </button>
      <button className="meal-reopen" onClick={onReopen}>Commander autre chose</button>
      {canAskBill && (
        <button className="meal-bill" disabled={!connected} onClick={onAskBill}>
          Terminer le repas · Addition ({billTotal} €)
        </button>
      )}
    </div>
  )

  return (
    <div className={'tabletop meal-mode ' + tone}>
      <ConnectionBadge connected={connected} />
      {side(true)}
      <div className="meal-center" role="status" aria-live="polite">
        <div className={'table-order-medallion two-way meal-medallion' + (tone === 'ready' ? ' table-order-medallion-ready' : '')}>
          <MedallionHalf flipped>
            <strong>{title}</strong>
            <span className="table-medallion-caption">{caption}</span>
          </MedallionHalf>
          <span className="table-medallion-icon" aria-hidden="true">{tone === 'ready' ? '✦' : tone === 'cook' ? '♨' : '❧'}</span>
          <MedallionHalf>
            <strong>{title}</strong>
            <span className="table-medallion-caption">{caption}</span>
          </MedallionHalf>
        </div>
        <p className="meal-table">Table {tableId} · COMCLICK</p>
      </div>
      {side(false)}
    </div>
  )
}
