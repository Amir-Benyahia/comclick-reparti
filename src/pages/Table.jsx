// La table tactile : espace de groupe.
// Comme la v1 : une zone par client sur les bords, deux en haut et deux en bas.
// Chaque client présélectionne sur son téléphone et fait son choix final dans sa zone.
// Le centre montre qui a validé et sert à envoyer la commande en cuisine.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useParams } from 'react-router-dom'
import { socket, useJoin, useMessage } from '../socket.js'
import { MSG } from '../../shared/messages.js'
import { QRCodeSVG } from 'qrcode.react'
import { canValidate, isPending } from '../../shared/rules.js'
import { CATEGORIES, DRINKS, DRINK_CATEGORIES, findDish, dishPhoto } from '../../shared/menu.js'
import ConnectionBadge from '../components/ConnectionBadge.jsx'
import SeatZone, { PhoneIcon, ClockIcon } from '../components/SeatZone.jsx'
import DrinksModal from '../components/DrinksModal.jsx'
import './table.css'

export default function Table() {
  const tableId = Number(useParams().tableId)
  const connected = useJoin('table', tableId)
  const [table, setTable] = useState(null)
  const [ip, setIp] = useState(location.hostname)
  const [justSent, setJustSent] = useState(false)
  // Le récap montré quelques secondes après l'envoi : les plats de chaque place partent vers le centre.
  const [recap, setRecap] = useState(null)
  const [drinksSide, setDrinksSide] = useState(null)
  const [drinksSent, setDrinksSent] = useState(false)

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
    choose: (seat, dishId) => socket.emit(MSG.ORDER_CHOOSE, { tableId, seat, dishId }),
    remove: (seat, itemId) => socket.emit(MSG.ORDER_REMOVE, { tableId, seat, itemId }),
    validate: (seat, validated) => socket.emit(MSG.SEAT_VALIDATE, { tableId, seat, validated }),
    leaveShare: (seat, itemId) => socket.emit(MSG.SHARE_LEAVE, { tableId, seat, itemId }),
  }

  function send() {
    setRecap(table.items.filter((i) => i.status === 'choisi'))
    socket.emit(MSG.ORDER_SEND, { tableId })
    setJustSent(true)
    setTimeout(() => { setJustSent(false); setRecap(null) }, 3600)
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

  // Mode repas : une première commande est partie en cuisine.
  // La table se vide et ne garde qu'une barre par place sur le bord, et elle annonce
  // chaque vague (entrées, plats, desserts) quand la cuisine l'a terminée.
  // Si quelqu'un recommande, ça se passe dans sa zone, la table reste en mode repas.
  const mealMode = !justSent && table.items.some((i) => i.status !== 'choisi')
  // Pendant la commande, le centre montre les pastilles des places et le bouton d'envoi,
  // dès qu'un téléphone est lié, même si personne n'a encore rien choisi.
  const choosing = !justSent && (roundOpen || (!orderWaiting && !orderReady && table.clients.some((c) => c.clientId)))

  function handleDrinksSent() {
    setDrinksSide(null)
    setDrinksSent(true)
    setTimeout(() => setDrinksSent(false), 3000)
  }

  const drinksModal = drinksSide && (
    <DrinksModal
      tableId={tableId}
      side={drinksSide}
      seatCount={seatCount}
      clients={table.clients}
      drinkOrders={table.drinkOrders}
      connected={connected}
      onClose={() => setDrinksSide(null)}
      onSent={handleDrinksSent}
    />
  )
  const call = () => socket.emit(MSG.ASSIST_REQUEST, { tableId })

  // Le serveur apporte une vague : la table montre où poser chaque assiette.
  // L'appel du serveur et les boissons restent accessibles des deux côtés.
  if (table.serving) {
    const seatView = (number) => (
      <div key={number} className="service-seat">
        {table.items.filter((i) => i.seat === number && i.status === 'pret' && findDish(i.dishId)?.category === table.serving.category)
          .map((i) => <img key={i.id} src={dishPhoto(i.dishId)} alt={findDish(i.dishId)?.name || ''} />)}
      </div>
    )
    const quick = (
      <TableQuickActions connected={connected} drinksSent={drinksSent} assistance={!!table.assistance}
        onDrinks={() => setDrinksSide('all')} onCall={call} />
    )
    return (
      <div className="table-service-visual">
        <div className="service-seat-row">{topSeats.map(seatView)}</div>
        <div className="v4-service-bar">
          <div className="v4-flip">{quick}</div>
          <span className="v4-service-msg"><span className="v4-flip">Le serveur vous sert</span><span>Le serveur vous sert</span></span>
          <div>{quick}</div>
        </div>
        <div className="service-seat-row">{bottomSeats.map(seatView)}</div>
        {drinksModal}
      </div>
    )
  }

  if (mealMode) {
    const finish = () => socket.emit(MSG.COURSE_FINISHED, { tableId })
    return (
      <MealMode
        tableId={tableId}
        topSeats={topSeats}
        bottomSeats={bottomSeats}
        seatClients={table.clients}
        items={table.items}
        assistance={!!table.assistance}
        connected={connected}
        paid={paid}
        clients={clients}
        onCall={call}
        service={table.service}
        onFinish={finish}
        qrUrl={(seat) => `http://${ip}:${location.port}/m/${tableId}/${seat}`}
      />
    )
  }

  // Un QR par place : il contient le numéro de place, donc le téléphone
  // se lie directement à la zone qui est devant le client.
  const zone = (seat, flipped) => (
    <SeatZone
      seat={seat}
      client={table.clients.find((c) => c.seat === seat)}
      items={table.items.filter((i) => i.seat === seat && !i.sharedWith)}
      shared={table.items.filter((i) => i.sharedWith?.includes(seat))}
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
        <div className="center-left">
          <TableQuickActions
            connected={connected}
            drinksSent={drinksSent}
            assistance={!!table.assistance}
            onDrinks={() => setDrinksSide('left')}
            onCall={() => socket.emit(MSG.ASSIST_REQUEST, { tableId })}
          />
          <div className="muted v4-table-name">
            {linked ? `Tables ${tableIds.join(' + ')}` : `Table ${tableId}`}
          </div>
        </div>
        <div className="center-action">
          {choosing ? (
            <div className="v4-center-mid">
              <SharePlates
                flipped
                items={table.items.filter((i) => i.sharedWith && i.status === 'choisi')}
                onJoin={(seat, itemId) => socket.emit(MSG.SHARE_JOIN, { tableId, seat, itemId })}
              />
              <SendHub
                topSeats={topSeats}
                bottomSeats={bottomSeats}
                clients={table.clients}
                ready={ready}
                validated={validated}
                total={clients}
                onSend={send}
              />
              <SharePlates
                items={table.items.filter((i) => i.sharedWith && i.status === 'choisi')}
                onJoin={(seat, itemId) => socket.emit(MSG.SHARE_JOIN, { tableId, seat, itemId })}
              />
            </div>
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
            <p className="muted">Bienvenue · Scannez le QR de votre place</p>
          )}
        </div>
        <div className="center-logo">
          {/* Le logo est écrit deux fois pour être lu des deux côtés de la table. */}
          <span className="logo-two-way">
            <span className="flipped" aria-hidden="true">COMCLICK</span>
            <span>COMCLICK</span>
          </span>
          <ConnectionBadge connected={connected} />
          <TableQuickActions
            connected={connected}
            drinksSent={drinksSent}
            assistance={!!table.assistance}
            onDrinks={() => setDrinksSide('right')}
            onCall={() => socket.emit(MSG.ASSIST_REQUEST, { tableId })}
          />
        </div>
      </div>

      {bottomSeats.length > 0 && (
        <div className={`row${bottomSeats.length === 1 ? ' single-seat' : ''}`}>
          {bottomSeats.map((seat) => <div className="table-seat-slot" key={seat}>{zone(seat, false)}</div>)}
        </div>
      )}

      {drinksSide && (
        <DrinksModal
          tableId={tableId}
          side={drinksSide}
          seatCount={seatCount}
          clients={table.clients}
          drinkOrders={table.drinkOrders}
          connected={connected}
          onClose={() => setDrinksSide(null)}
          onSent={handleDrinksSent}
        />
      )}

      {recap && <Recap items={recap} topSeats={topSeats} bottomSeats={bottomSeats} />}
    </div>
  )
}

// Le récap après l'envoi : chaque place voit ses plats glisser vers le centre de la table,
// puis le médaillon confirme que la commande part en cuisine.
function Recap({ items, topSeats, bottomSeats }) {
  const seatRow = (seats, row) => (
    <div className={'v4-recap-row ' + row}>
      {seats.map((seat) => {
        const mine = items.filter((i) => i.seat === seat)
        return (
          <div key={seat} className="v4-recap-seat">
            {mine.map((it, n) => (
              <img key={it.id} src={dishPhoto(it.dishId)} alt="" style={{ animationDelay: `${0.5 + n * 0.15}s` }} />
            ))}
          </div>
        )
      })}
    </div>
  )
  return (
    <div className="v4-recap" role="status" aria-live="polite">
      {seatRow(topSeats, 'top')}
      <div className="table-order-medallion two-way v4-recap-medallion">
        <MedallionHalf flipped><strong>Commande envoyée</strong><span className="table-medallion-caption">{items.length} plats en cuisine</span></MedallionHalf>
        <span className="table-medallion-icon" aria-hidden="true">✓</span>
        <MedallionHalf><strong>Commande envoyée</strong><span className="table-medallion-caption">{items.length} plats en cuisine</span></MedallionHalf>
      </div>
      {seatRow(bottomSeats, 'bottom')}
    </div>
  )
}

// Le centre pendant la commande : un bouton rond, avec une pastille par place autour,
// placée du côté de la place. Vert quand la personne a validé. Le texte est écrit
// deux fois, une moitié tournée pour les places d'en face.
function SendHub({ topSeats, bottomSeats, clients, ready, validated, total, onSend }) {
  const stateOf = (seat) => {
    const c = clients.find((x) => x.seat === seat)
    if (!c?.clientId) return 'free'
    return c.validated ? 'ok' : 'on'
  }
  const dot = (seat, row, i, n) => {
    const side = n === 1 ? 'mid' : i === 0 ? 'left' : 'right'
    const state = stateOf(seat)
    return (
      <span key={seat} className={`v4-dot ${row} ${side} ${state}`} title={'Place ' + seat}>
        {state === 'ok' ? <CheckSmall /> : <span className={row === 'top' ? 'flipped' : ''}>{seat}</span>}
      </span>
    )
  }
  const label = ready ? 'Envoyer' : `${validated} / ${total}`
  return (
    <div className="v4-hub">
      {topSeats.map((s, i) => dot(s, 'top', i, topSeats.length))}
      <button className={'v4-send' + (ready ? ' ready' : '')} disabled={!ready} onClick={onSend}
        aria-label={ready ? 'Envoyer la commande en cuisine' : `${validated} sur ${total} ont validé`}>
        <span className="v4-send-half flipped" aria-hidden="true">{label}</span>
        <span className="v4-send-icon" aria-hidden="true">{ready ? <SendIcon /> : <CheckSmall />}</span>
        <span className="v4-send-half" aria-hidden="true">{label}</span>
      </button>
      {bottomSeats.map((s, i) => dot(s, 'bottom', i, bottomSeats.length))}
    </div>
  )
}

// Les plats à partager, au milieu de la table, une fois de chaque côté du bouton
// d'envoi pour que les places d'en face les aient aussi sous la main. Chacun fait
// glisser l'assiette vers sa zone : le prix est divisé entre ceux qui la prennent.
function SharePlates({ items, onJoin, flipped }) {
  const [drag, setDrag] = useState(null)
  const start = useRef(null)
  if (items.length === 0) return null

  function down(e, item) {
    e.currentTarget.setPointerCapture(e.pointerId)
    start.current = { x: e.clientX, y: e.clientY }
    setDrag({ id: item.id, dishId: item.dishId, x: e.clientX, y: e.clientY, pointer: e.pointerId })
  }
  function move(e) {
    if (drag?.pointer === e.pointerId) setDrag({ ...drag, x: e.clientX, y: e.clientY })
  }
  function up(e) {
    if (drag?.pointer !== e.pointerId) return
    const zone = document.elementsFromPoint(e.clientX, e.clientY)
      .map((el) => el.closest?.('[data-seat]')).find(Boolean)
    if (zone) onJoin(Number(zone.dataset.seat), drag.id)
    setDrag(null)
  }

  return (
    <div className={'v4-shares' + (flipped ? ' flipped' : '')}>
      {items.map((item) => {
        const dish = findDish(item.dishId)
        const n = item.sharedWith.length
        return (
          <div key={item.id} className="v4-share">
            <button
              className={'v4-share-plate' + (drag?.id === item.id ? ' lifted' : '')}
              onPointerDown={(e) => down(e, item)}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={() => setDrag(null)}
              aria-label={'Partager ' + dish.name + ' : glissez vers votre zone'}
            >
              <img src={dishPhoto(item.dishId)} alt="" draggable={false} />
              <span className="v4-share-count">{n} <PeopleIcon /></span>
            </button>
            <span className="v4-share-hint" aria-hidden="true">Glissez chez vous</span>
          </div>
        )
      })}
      {drag && createPortal(
        <img className="v4-share-ghost" src={dishPhoto(drag.dishId)} alt="" style={{ left: drag.x, top: drag.y }} />,
        document.body,
      )}
    </div>
  )
}

function PeopleIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
      <circle cx="9" cy="8" r="3.2" /><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" /><path d="M16 4.6a3.2 3.2 0 0 1 0 6.3M18 14.3c1.9.8 3 2.9 3 5.7" />
    </svg>
  )
}

function SendIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 12h15" /><path d="m13 6 6 6-6 6" />
    </svg>
  )
}

function CheckSmall() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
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
}

// « Vos entrées sont prêtes », « Vos plats et vos desserts sont prêts »…
function waveTitle(categories) {
  const waves = categories.map((c) => WAVES[c] ?? { name: c.toLowerCase(), f: false })
  const names = waves.map((w, i) => (i === 0 ? 'Vos ' : 'vos ') + w.name).join(' et ')
  return names + (waves.every((w) => w.f) ? ' sont prêtes' : ' sont prêts')
}

// La table en mode repas. Pendant le repas, les assiettes occupent le milieu de la table :
// tout ce qu'on peut toucher est donc sur les bords, devant chaque place, et répété pour
// chaque convive. Le milieu ne garde qu'un repère discret par place.
function MealMode({ tableId, topSeats, bottomSeats, seatClients = [], items, assistance, connected, paid, clients, service, onCall, onFinish, qrUrl }) {
  // Le panneau ouvert dans chaque zone ('order', 'drinks' ou rien).
  // Il ne s'ouvre que devant la personne qui l'a demandé, les autres gardent leur repas.
  const [panels, setPanels] = useState({})
  // Après un envoi, le bouton de la place affiche "Envoyé" quelques secondes.
  const [sentFlash, setSentFlash] = useState({})
  const toggle = (seat, kind) => setPanels((p) => ({ ...p, [seat]: p[seat] === kind ? null : kind }))
  const close = (seat) => setPanels((p) => ({ ...p, [seat]: null }))
  function sentFrom(seat, kind) {
    const key = seat + kind
    close(seat)
    setSentFlash((f) => ({ ...f, [key]: true }))
    setTimeout(() => setSentFlash((f) => ({ ...f, [key]: false })), 3000)
  }

  // Les plats en train d'être choisis dans un panneau ne comptent pas pour l'état du repas.
  const sent = items.filter((it) => it.status !== 'choisi')
  const categoryOf = (it) => findDish(it.dishId)?.category
  // Une vague est prête quand un de ses plats attend d'être servi.
  const readyWaves = CATEGORIES.filter((c) => sent.some((it) => categoryOf(it) === c && it.status === 'pret'))
  const cooking = sent.some((it) => it.status === 'envoye' || it.status === 'preparation')
  const canFinish = !!service?.servedAt && !service?.finishedAt
  const requestedClear = !!service?.finishedAt

  // Le repas est fini quand tout est servi et que les desserts sont passés :
  // la table attend que le serveur la libère.
  const finished = sent.every((it) => it.status === 'servi')
    && sent.some((it) => categoryOf(it) === 'Desserts')

  let title = 'Bon appétit'
  let caption = 'Appelez le serveur si besoin.'
  let tone = 'calm'
  if (requestedClear) {
    title = 'Serveur prévenu'
    caption = 'Il vient débarrasser votre table.'
    tone = 'calm'
  } else if (canFinish) {
    title = 'Bon appétit'
    caption = 'Quand vous avez terminé, demandez à débarrasser.'
  } else if (finished && clients > 0 && paid === clients) {
    title = 'Addition réglée'
    caption = 'Merci et à bientôt chez COMCLICK.'
    tone = 'done'
  } else if (finished) {
    title = 'Merci pour votre visite'
    caption = paid > 0 ? `L'addition est sur vos téléphones · ${paid} / ${clients} réglé` : "L'addition est sur vos téléphones."
    tone = 'done'
  } else if (readyWaves.length > 0) {
    title = waveTitle(readyWaves)
    caption = 'Le serveur arrive.'
    tone = 'ready'
  } else if (cooking) {
    const next = CATEGORIES.find((c) => sent.some((it) => categoryOf(it) === c && (it.status === 'envoye' || it.status === 'preparation')))
    title = next ? 'Vos ' + (WAVES[next]?.name ?? next.toLowerCase()) + ' en cuisine' : 'En cuisine'
    caption = 'La table vous prévient dès que c\'est prêt.'
    tone = 'cook'
  }

  const icon = tone === 'ready' ? '✦' : tone === 'cook' ? '♨' : tone === 'done' ? '✓' : '❧'

  // La barre d'une place, collée au bord de la table devant le client.
  // Son panneau s'ouvre juste au-dessus, vers le milieu, sans toucher aux autres places.
  const edge = (seat, flipped) => {
    const client = seatClients.find((c) => c.seat === seat)
    if (!client) return <div key={seat} />
    const panel = panels[seat]
    const drafts = items.filter((i) => i.seat === seat && i.status === 'choisi').length
    const badge = drafts || (client.picks?.length ?? 0)
    return (
      <div key={seat} className={'v4-edge-wrap' + (flipped ? ' flipped' : '')} data-seat={seat}>
        {panel === 'order' ? (
          <OrderStrip tableId={tableId} seat={seat} client={client} items={items} connected={connected}
            qrUrl={qrUrl(seat)} onClose={() => close(seat)} onSent={() => sentFrom(seat, 'order')} />
        ) : panel === 'drinks' ? (
          <DrinkStrip tableId={tableId} seat={seat} connected={connected}
            onClose={() => close(seat)} onSent={() => sentFrom(seat, 'drinks')} />
        ) : (
        <div className="v4-edge">
          <div className={'v4-edge-status ' + tone}>
            <span className="v4-edge-icon" aria-hidden="true">{icon}</span>
            <span className="v4-edge-text"><strong>{title}</strong><span>{caption}</span></span>
          </div>
          <div className="v4-edge-actions">
            <button className={'v4-edge-btn bell' + (assistance ? ' on' : '')} disabled={!connected || assistance} onClick={onCall}>
              <BellIcon /><span>{assistance ? 'Appelé' : 'Serveur'}</span>
            </button>
            <button className={'v4-edge-btn' + (sentFlash[seat + 'drinks'] ? ' on' : '')}
              disabled={!connected} onClick={() => toggle(seat, 'drinks')}>
              <DrinkIcon /><span>{sentFlash[seat + 'drinks'] ? 'Envoyé' : 'Boissons'}</span>
            </button>
            {canFinish && (
              <button className="v4-edge-btn done" disabled={!connected} onClick={onFinish}>
                <span aria-hidden="true">✓</span><span>Terminé</span>
              </button>
            )}
            {!finished && (
              <button className={'v4-edge-btn' + (sentFlash[seat + 'order'] ? ' on' : '')} onClick={() => toggle(seat, 'order')}>
                <span aria-hidden="true">{sentFlash[seat + 'order'] ? '✓' : '＋'}</span><span>{sentFlash[seat + 'order'] ? 'Envoyé' : 'Commander'}</span>
                {badge > 0 && <span className="v4-edge-badge">{badge}</span>}
              </button>
            )}
          </div>
        </div>
        )}
      </div>
    )
  }

  return (
    <div className={'tabletop meal-mode v4-meal ' + tone}>
      <ConnectionBadge connected={connected} />
      <div className="v4-edges top">{topSeats.map((s) => edge(s, true))}</div>
      <div className="v4-meal-middle" aria-hidden="true">
        <div className="v4-plates">{topSeats.map((s) => <span key={s} className={seatClients.some((c) => c.seat === s) ? 'v4-plate-mark' : ''} />)}</div>
        <div className="v4-plates">{bottomSeats.map((s) => <span key={s} className={seatClients.some((c) => c.seat === s) ? 'v4-plate-mark' : ''} />)}</div>
      </div>
      <div className="v4-edges bottom">{bottomSeats.map((s) => edge(s, false))}</div>
    </div>
  )
}

const euros = (n) => String(Math.round(n * 100) / 100).replace('.', ',') + ' €'

const SHORT_COURSE = { Entrées: 'Entrée', Plats: 'Plat', Desserts: 'Dessert' }

// Recommander pendant le repas (un dessert, un autre plat), dans la zone de la personne.
// La barre du bord devient un bandeau : les plats ajoutés depuis la carte du téléphone
// défilent sur le côté, on touche ceux qu'on garde et on les envoie sans attendre les autres.
// Rien ne s'ouvre vers le milieu, la place de l'assiette reste libre.
function OrderStrip({ tableId, seat, client, items, connected, qrUrl, onClose, onSent }) {
  const picks = client.picks ?? []
  const mine = items.filter((i) => i.seat === seat && i.status === 'choisi' && !i.sharedWith)
  const myShares = items.filter((i) => i.status === 'choisi' && i.sharedWith?.includes(seat))
  const openShares = items.filter((i) => i.status === 'choisi' && i.sharedWith && !i.sharedWith.includes(seat))
  const toSend = items.filter((i) => i.seat === seat && i.status === 'choisi')
  const blocked = toSend.some(isPending)
  const total = mine.reduce((sum, i) => sum + findDish(i.dishId).price, 0)
    + myShares.reduce((sum, i) => sum + findDish(i.dishId).price / i.sharedWith.length, 0)
  // Les plats présélectionnés, plus ceux déjà gardés (même s'ils ne sont plus présélectionnés).
  const dishIds = [...new Set([...picks, ...mine.map((i) => i.dishId)])]
  const choose = (dishId) => socket.emit(MSG.ORDER_CHOOSE, { tableId, seat, dishId })
  const nothing = dishIds.length === 0 && myShares.length === 0 && openShares.length === 0

  function send() {
    socket.emit(MSG.ORDER_SEND_SEAT, { tableId, seat })
    onSent()
  }

  return (
    <section className="v4-edge v4-strip order" aria-label={'Commander, place ' + seat}>
      <button className="v4-strip-close" aria-label="Fermer" onClick={onClose}>✕</button>

      <div className="v4-strip-scroll">
        {!client.clientId ? (
          <div className="v4-strip-hint">
            <QRCodeSVG value={qrUrl} size={56} bgColor="#fffdf8" fgColor="#4a3022" />
            <span>Scannez pour ouvrir la carte, vos plats arrivent ici.</span>
          </div>
        ) : nothing ? (
          <div className="v4-strip-hint">
            <PhoneIcon big />
            <span>Ajoutez des plats depuis la carte de votre téléphone, ils arrivent ici.</span>
          </div>
        ) : (
          <>
            {CATEGORIES.map((category) => {
              const ids = dishIds.filter((id) => findDish(id)?.category === category)
              if (!ids.length) return null
              return (
                <div key={category} className="v4-strip-group">
                  <span className="v4-strip-label">{SHORT_COURSE[category]}</span>
                  <div className="v4-strip-row">
                    {ids.map((id) => {
                      const dish = findDish(id)
                      const item = mine.find((i) => i.dishId === id)
                      const waiting = item && isPending(item)
                      return (
                        <button key={id} className={'v4-chip' + (item ? ' on' : '')} disabled={!connected || waiting} onClick={() => choose(id)}>
                          <img src={dishPhoto(id)} alt="" />
                          <span className="v4-chip-text"><strong>{dish.name}</strong><span>{dish.price} €</span></span>
                          {item && <span className="v4-chip-mark">{waiting ? <ClockIcon /> : <CheckSmall />}</span>}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
            {(myShares.length > 0 || openShares.length > 0) && (
              <div className="v4-strip-group">
                <span className="v4-strip-label">À partager</span>
                <div className="v4-strip-row">
                  {myShares.map((it) => (
                    <button key={it.id} className="v4-chip on" disabled={!connected || isPending(it)}
                      onClick={() => socket.emit(MSG.SHARE_LEAVE, { tableId, seat, itemId: it.id })}>
                      <img src={dishPhoto(it.dishId)} alt="" />
                      <span className="v4-chip-text"><strong>{findDish(it.dishId).name}</strong><span>÷{it.sharedWith.length}</span></span>
                      <span className="v4-chip-mark"><CheckSmall /></span>
                    </button>
                  ))}
                  {client.clientId && openShares.map((it) => (
                    <button key={it.id} className="v4-chip share" disabled={!connected}
                      onClick={() => socket.emit(MSG.SHARE_JOIN, { tableId, seat, itemId: it.id })}>
                      <img src={dishPhoto(it.dishId)} alt="" />
                      <span className="v4-chip-text"><strong>{findDish(it.dishId).name}</strong><span>÷{it.sharedWith.length + 1}</span></span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      <div className="v4-strip-end">
        {blocked
          ? <span className="v4-wait"><ClockIcon /> Réponse attendue</span>
          : <span className="v4-total">{total > 0 ? euros(total) : ''}</span>}
        <button className="v4-strip-send" disabled={!connected || toSend.length === 0 || blocked} onClick={send}>
          <SendIcon /><span>{toSend.length ? 'Envoyer' : 'Touchez un plat'}</span>
        </button>
      </div>
    </section>
  )
}

const DRINK_TABS = { 'Boissons froides': 'Froides', 'Boissons chaudes': 'Chaudes', Alcools: 'Alcools' }

// Les boissons d'une seule place, dans le même bandeau : pas besoin de demander "pour quelle place".
// Toucher une boisson en ajoute une, le petit moins en retire une.
function DrinkStrip({ tableId, seat, connected, onClose, onSent }) {
  const [category, setCategory] = useState(DRINK_CATEGORIES[0])
  const [cart, setCart] = useState({})
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const lines = Object.entries(cart).filter(([, qty]) => qty > 0)
  const count = lines.reduce((sum, [, qty]) => sum + qty, 0)
  const total = lines.reduce((sum, [id, qty]) => sum + (DRINKS.find((d) => d.id === id)?.price ?? 0) * qty, 0)
  const change = (id, delta) => setCart((c) => ({ ...c, [id]: Math.max(0, (c[id] ?? 0) + delta) }))

  function submit() {
    if (!count || sending) return
    setSending(true)
    setError('')
    const order = lines.map(([drinkId, qty]) => ({ seat, drinkId, qty }))
    socket.timeout(5000).emit(MSG.DRINK_ORDER, { tableId, items: order }, (err, res) => {
      setSending(false)
      if (err || res?.error) return setError(res?.error || 'Pas envoyé, réessayez.')
      onSent()
    })
  }

  return (
    <section className="v4-edge v4-strip drinks" aria-label={'Boissons, place ' + seat}>
      <button className="v4-strip-close" aria-label="Fermer" onClick={onClose}>✕</button>

      <nav className="v4-strip-tabs">
        {DRINK_CATEGORIES.map((c) => {
          const n = DRINKS.filter((d) => d.category === c).reduce((sum, d) => sum + (cart[d.id] ?? 0), 0)
          return (
            <button key={c} className={category === c ? 'on' : ''} onClick={() => setCategory(c)}>
              {DRINK_TABS[c] ?? c}{n > 0 && <span className="v4-tab-count">{n}</span>}
            </button>
          )
        })}
      </nav>

      <div className="v4-strip-scroll">
        <div className="v4-strip-row">
          {DRINKS.filter((d) => d.category === category).map((d) => {
            const qty = cart[d.id] ?? 0
            return (
              <div key={d.id} className={'v4-chip drink' + (qty > 0 ? ' on' : '')}>
                <button className="v4-chip-add" aria-label={'Ajouter ' + d.name} onClick={() => change(d.id, 1)}>
                  <img src={d.image} alt="" />
                  <span className="v4-chip-text"><strong>{d.name}</strong><span>{euros(d.price)}</span></span>
                  {qty > 0 && <span className="v4-chip-mark qty">{qty}</span>}
                </button>
                {qty > 0 && <button className="v4-chip-minus" aria-label={'Retirer ' + d.name} onClick={() => change(d.id, -1)}>−</button>}
              </div>
            )
          })}
        </div>
      </div>

      <div className="v4-strip-end">
        {error
          ? <span className="v4-strip-error">{error}</span>
          : <span className="v4-total">{count > 0 ? euros(total) : ''}</span>}
        <button className="v4-strip-send" disabled={!connected || count === 0 || sending} onClick={submit}>
          <DrinkIcon /><span>{sending ? 'Envoi…' : count > 0 ? 'Commander' : 'Touchez une boisson'}</span>
        </button>
      </div>
    </section>
  )
}

/**
 * Raccourcis symétriques boissons et appel serveur affichés à gauche et à droite de la table.
 */
function TableQuickActions({ connected, drinksSent, assistance, onDrinks, onCall }) {
  return (
    <div className="table-center-actions">
      <button
        type="button"
        className={'table-icon-btn drinks' + (drinksSent ? ' sent' : '')}
        disabled={!connected}
        onClick={onDrinks}
        aria-label="Boissons"
        title={drinksSent ? 'Boissons envoyées ✓' : 'Boissons'}
      >
        <DrinkIcon />
      </button>
      <button
        type="button"
        className={'table-icon-btn bell' + (assistance ? ' called' : '')}
        disabled={!connected || assistance}
        onClick={onCall}
        aria-label={assistance ? 'Serveur appelé' : 'Appeler le serveur'}
        title={assistance ? 'Serveur appelé' : 'Appeler le serveur'}
      >
        <BellIcon />
      </button>
    </div>
  )
}

function DrinkIcon() {
  return (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 7h10l-1.2 13a1.5 1.5 0 0 1-1.5 1.3H9.7A1.5 1.5 0 0 1 8.2 20L7 7Z" />
      <path d="M7.6 12h8.8" />
      <path d="M13 7 15.5 2.5H18" />
    </svg>
  )
}

function BellIcon() {
  return (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  )
}
