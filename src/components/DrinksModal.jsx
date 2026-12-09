import { useState } from 'react'
import { DRINK_CATEGORIES, DRINKS } from '../../shared/menu.js'
import { socket } from '../socket.js'
import { MSG } from '../../shared/messages.js'

const fmt = (p) => `${Number(p).toFixed(2).replace(/\.00$/, '').replace('.', ',')} €`

function seatsLayout(seatCount, side) {
  const count = Math.max(1, Math.min(4, seatCount || 4))
  if (count === 4 && side === 'left') return { count, top: [1], bottom: [3] }
  if (count === 4 && side === 'right') return { count, top: [2], bottom: [4] }
  if (count === 3 && side === 'left') return { count, top: [1], bottom: [2] }
  if (count === 3 && side === 'right') return { count, top: [1], bottom: [3] }
  const top = count < 4 ? [1] : [1, 2]
  const bottom = count === 1 ? [] : count === 2 ? [2] : count === 3 ? [2, 3] : [3, 4]
  return { count, top, bottom }
}

export default function DrinksModal({
  tableId,
  side = 'all',
  seatCount = 4,
  clients = [],
  drinkOrders = [],
  connected,
  onClose,
  onSent,
}) {
  const { count, top, bottom } = seatsLayout(seatCount, side)
  const [selectedSeat, setSelectedSeat] = useState(count === 1 ? 1 : null)
  const [category, setCategory] = useState(DRINK_CATEGORIES[0])
  const [cartBySeat, setCartBySeat] = useState({})
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')

  function changeQty(drinkId, delta) {
    if (!selectedSeat) return
    setCartBySeat((prev) => {
      const seatCart = prev[selectedSeat] || {}
      const nextQty = Math.max(0, (seatCart[drinkId] || 0) + delta)
      const nextSeatCart = { ...seatCart }
      if (nextQty === 0) delete nextSeatCart[drinkId]
      else nextSeatCart[drinkId] = nextQty
      const next = { ...prev }
      if (Object.keys(nextSeatCart).length === 0) delete next[selectedSeat]
      else next[selectedSeat] = nextSeatCart
      return next
    })
  }

  const allItems = Object.entries(cartBySeat)
    .sort(([a], [b]) => Number(a) - Number(b))
    .flatMap(([s, seatCart]) =>
      Object.entries(seatCart).map(([drinkId, qty]) => ({ seat: Number(s), drinkId, qty })),
    )
  const cartSeats = [...new Set(allItems.map((it) => it.seat))]
  const totalCount = allItems.reduce((sum, it) => sum + it.qty, 0)
  const totalPrice = allItems.reduce((sum, it) => {
    const drink = DRINKS.find((d) => d.id === it.drinkId)
    return sum + (drink?.price ?? 0) * it.qty
  }, 0)

  function submit() {
    if (!totalCount || sending) return
    setSending(true)
    setError('')
    socket.timeout(5000).emit(MSG.DRINK_ORDER, { tableId, items: allItems }, (err, res) => {
      setSending(false)
      if (err || res?.error) return setError(res?.error || 'Impossible d’envoyer la commande.')
      onSent?.()
    })
  }

  function seatButton(seat) {
    const client = clients.find((c) => c.seat === seat)
    const seatDrinks = drinkOrders.reduce(
      (sum, o) => sum + o.items
        .filter((it) => (it.seat ?? o.seat) === seat)
        .reduce((s, it) => s + (it.qty ?? 1), 0),
      0,
    )
    const pendingCount = Object.values(cartBySeat[seat] || {}).reduce((s, q) => s + q, 0)
    const state = client?.paid ? 'Payé ✓' : client?.clientId ? 'Téléphone lié' : client ? 'En cours' : 'Libre'
    const extras = []
    if (seatDrinks > 0) extras.push(`${seatDrinks} commandée${seatDrinks > 1 ? 's' : ''}`)
    if (pendingCount > 0) extras.push(`${pendingCount} au panier`)
    return (
      <button
        key={seat}
        type="button"
        className={'mini-seat-btn' + (client ? ' active' : '') + (client?.paid ? ' paid' : '')}
        onClick={() => { setSelectedSeat(seat); setError('') }}
      >
        <strong>Place {seat}</strong>
        <span>{extras.length ? `${state} · ${extras.join(' · ')}` : state}</span>
      </button>
    )
  }

  const currentCart = (selectedSeat && cartBySeat[selectedSeat]) || {}
  const drinks = DRINKS.filter((d) => d.category === category)
  const recapLabel = totalCount === 0
    ? `Place ${selectedSeat} · Sélectionnez une ou plusieurs boissons`
    : cartSeats.length > 1
      ? `${totalCount} boissons (Places ${cartSeats.join(', ')}) · ${fmt(totalPrice)}`
      : `Place ${cartSeats[0]} · ${totalCount} boisson${totalCount > 1 ? 's' : ''} · ${fmt(totalPrice)}`

  return (
    <div className="drinks-modal-bg" onClick={onClose}>
      <section className="drinks-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Carte des boissons">
        <header className="drinks-modal-head">
          <div>
            <div className="drinks-head-meta">
              <span className="eyebrow">
                TABLE {tableId} {selectedSeat ? `· POUR PLACE ${selectedSeat}` : '· COMMANDE DIRECTE SERVEUR'}
              </span>
              {selectedSeat && count > 1 && (
                <button type="button" className="drinks-change-seat" onClick={() => setSelectedSeat(null)}>
                  Changer de place
                </button>
              )}
            </div>
            <h2>{selectedSeat ? 'Carte des boissons' : 'Pour quelle place ?'}</h2>
          </div>
          <button className="drinks-close" onClick={onClose} aria-label="Fermer">✕</button>
        </header>

        {!selectedSeat ? (
          <div className="drinks-seat-picker">
            <div className="mini-table-plan" role="group" aria-label={`Plan de la table ${tableId}`}>
              <div className={'mini-table-row' + (top.length === 1 ? ' single' : '')}>
                {top.map(seatButton)}
              </div>
              <div className="mini-table-surface">
                <span>Table {tableId}</span>
              </div>
              {bottom.length > 0 && (
                <div className={'mini-table-row' + (bottom.length === 1 ? ' single' : '')}>
                  {bottom.map(seatButton)}
                </div>
              )}
            </div>
            {totalCount > 0 && (
              <footer className="drinks-modal-foot">
                <div className="drinks-cart-recap">{recapLabel}</div>
                <button type="button" className="drinks-send" disabled={!connected || sending} onClick={submit}>
                  {sending ? 'Envoi…' : 'Commander au serveur ✓'}
                </button>
              </footer>
            )}
          </div>
        ) : (
          <>
            <nav className="drinks-tabs" aria-label="Catégories de boissons">
              {DRINK_CATEGORIES.map((c) => (
                <button key={c} className={category === c ? 'active' : ''} onClick={() => setCategory(c)}>
                  {c}
                </button>
              ))}
            </nav>

            <div className="drinks-grid">
              {drinks.map((d) => {
                const qty = currentCart[d.id] || 0
                return (
                  <article key={d.id} className={'drink-card' + (qty > 0 ? ' selected' : '')}>
                    <img className="drink-art" src={d.image} alt={d.name} />
                    <div className="drink-info">
                      <strong>{d.name}</strong>
                      <span>{fmt(d.price)}</span>
                    </div>
                    <div className="drink-stepper">
                      <button type="button" disabled={qty === 0} onClick={() => changeQty(d.id, -1)} aria-label={`Retirer ${d.name}`}>−</button>
                      <span>{qty}</span>
                      <button type="button" onClick={() => changeQty(d.id, 1)} aria-label={`Ajouter ${d.name}`}>+</button>
                    </div>
                  </article>
                )
              })}
            </div>

            {error && <p className="error small">{error}</p>}

            <footer className="drinks-modal-foot">
              <div className="drinks-cart-recap">{recapLabel}</div>
              <button type="button" className="drinks-send" disabled={!connected || !totalCount || sending} onClick={submit}>
                {sending ? 'Envoi…' : 'Commander au serveur ✓'}
              </button>
            </footer>
          </>
        )}
      </section>
    </div>
  )
}
