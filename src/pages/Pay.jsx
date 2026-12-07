// Page téléphone de fin de repas (/payer/:tableId) :
// partage de l'addition (ma part, autre convive, parts égales, toute la table) et avis client.
import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { socket, useJoin, useMessage } from '../socket.js'
import { MSG } from '../../shared/messages.js'
import { findDish } from '../../shared/menu.js'
import { billSummary, canPay } from '../../shared/rules.js'
import ConnectionBadge from '../components/ConnectionBadge.jsx'

const fmt = (n) => `${Number(n || 0).toFixed(2).replace('.', ',')} €`
const priceOf = (id) => findDish(id)?.price ?? 0

export default function Pay() {
  const tableId = Number(useParams().tableId)
  const connected = useJoin('mobile', tableId)
  const [table, setTable] = useState(null)
  const [mode, setMode] = useState('other') // 'mine' | 'other' | 'equal' | 'all'
  const [selectedSeats, setSelectedSeats] = useState([])
  const [uncheckedIds, setUncheckedIds] = useState(new Set())
  const [parts, setParts] = useState(2)
  const [tipRate, setTipRate] = useState(0)
  const [error, setError] = useState('')
  const [cashSent, setCashSent] = useState(false)
  const [paidRecap, setPaidRecap] = useState(null)
  const [stars, setStars] = useState(5)
  const [comment, setComment] = useState('')
  const [reviewSent, setReviewSent] = useState(false)

  useMessage(MSG.TABLE_STATE, setTable)

  const clientId = localStorage.getItem('comclick-client')
  const linkedSeat = table?.clients?.find((c) => clientId && c.clientId === clientId)?.seat ?? null
  const bill = useMemo(() => billSummary(table, priceOf), [table])

  const seatEntries = Object.values(bill.bySeat)
  const unpaidSeats = seatEntries.filter((s) => !s.settled && s.total > 0)

  // Initialise la sélection dès que l'état de la table arrive ou change après paiement.
  useEffect(() => {
    if (!table) return
    const guestCount = Math.max(2, unpaidSeats.length || seatEntries.length || 2)
    setParts(guestCount)

    if (mode === 'mine') {
      const target = linkedSeat ?? unpaidSeats[0]?.seat ?? seatEntries[0]?.seat
      setSelectedSeats(target ? [target] : [])
    } else if (mode === 'other') {
      const others = unpaidSeats.filter((s) => s.seat !== linkedSeat)
      const fallback = others[0]?.seat ?? unpaidSeats[0]?.seat
      setSelectedSeats((prev) => {
        const stillUnpaid = prev.filter((id) => unpaidSeats.some((s) => s.seat === id))
        return stillUnpaid.length ? stillUnpaid : (fallback ? [fallback] : [])
      })
    }
  }, [table, mode, linkedSeat])

  useEffect(() => {
    if (!table?.cashRequest) setCashSent(false)
  }, [table?.cashRequest])

  function toggleSeat(seat) {
    setSelectedSeats((prev) => (prev.includes(seat) ? prev.filter((s) => s !== seat) : [...prev, seat]))
  }

  function toggleDish(itemId) {
    setUncheckedIds((prev) => {
      const next = new Set(prev)
      if (next.has(itemId)) next.delete(itemId)
      else next.add(itemId)
      return next
    })
  }

  const activeSeatItems = useMemo(() => {
    const seatsSet = new Set(selectedSeats)
    return (table?.items ?? []).filter((i) => i.status !== 'choisi' && !i.paid && seatsSet.has(i.seat))
  }, [table, selectedSeats])

  const selectedItemIds = useMemo(
    () => activeSeatItems.filter((i) => !uncheckedIds.has(i.id)).map((i) => i.id),
    [activeSeatItems, uncheckedIds]
  )

  const subtotal = useMemo(() => {
    if (bill.settled) return 0
    if (mode === 'all') return bill.remaining
    if (mode === 'equal') return +(bill.remaining / Math.max(2, parts)).toFixed(2)
    const sum = activeSeatItems
      .filter((i) => !uncheckedIds.has(i.id))
      .reduce((acc, i) => acc + priceOf(i.dishId), 0)
    return Math.min(bill.remaining, +sum.toFixed(2))
  }, [bill, mode, parts, activeSeatItems, uncheckedIds])

  const tipAmount = +(subtotal * tipRate).toFixed(2)
  const totalToPay = +(subtotal + tipAmount).toFixed(2)

  function handlePayCard() {
    if (subtotal <= 0) return
    setError('')
    const payload =
      mode === 'all'
        ? { tableId, scope: 'table', tipAmount }
        : mode === 'equal'
          ? { tableId, scope: 'egal', amount: subtotal, tipAmount }
          : { tableId, scope: 'plats', itemIds: selectedItemIds, tipAmount }

    socket.timeout(5000).emit(MSG.PAY, payload, (err, res) => {
      if (err || res?.error) return setError(res?.error || 'Erreur de connexion.')
      setPaidRecap({ amount: totalToPay, settled: res.bill?.settled })
      setUncheckedIds(new Set())
    })
  }

  function handleCash() {
    if (subtotal <= 0) return
    setError('')
    const label =
      mode === 'all' ? 'Toute l’addition'
        : mode === 'equal' ? `Part égale (÷${parts})`
          : selectedSeats.length ? `Place ${selectedSeats.join(', ')}` : 'Espèces'
    const payload = {
      tableId,
      amount: subtotal,
      label,
      seats: mode === 'mine' || mode === 'other' ? selectedSeats : null,
      itemIds: mode === 'mine' || mode === 'other' ? selectedItemIds : null,
    }
    socket.timeout(5000).emit(MSG.PAY_CASH_REQUEST, payload, (err, res) => {
      if (err || res?.error) return setError(res?.error || 'Erreur de connexion.')
      setCashSent(true)
    })
  }

  function handleReview() {
    setError('')
    socket.timeout(5000).emit(MSG.REVIEW_ADD, { tableId, stars, comment }, (err, res) => {
      if (err || res?.error) return setError(res?.error || 'Impossible d’envoyer l’avis.')
      setReviewSent(true)
    })
  }

  const showReviewStep = !!paidRecap || (bill.settled && bill.total > 0)
  const mealFinished = canPay(table)

  return (
    <div className="page mobile">
      <ConnectionBadge connected={connected} />
      <header className="mobile-brand-head pay-head">
        <a className="mobile-wordmark" href="/">COMCLICK<span>RESTAURANT</span></a>
        <div className="pay-meta">
          <span className="eyebrow">FIN DE REPAS · TABLE {tableId}</span>
          <span className="pay-step-pill">{showReviewStep ? 'Étape 2/2' : 'Étape 1/2'}</span>
        </div>
        <h1>{showReviewStep ? <>Votre <em>avis.</em></> : <>Régler <em>l’addition.</em></>}</h1>
        {!showReviewStep && table?.open && bill.total > 0 && (
          <p className="muted">Total {fmt(bill.total)} · Reste à payer : <strong>{fmt(bill.remaining)}</strong></p>
        )}
      </header>

      {table && !table.open && (
        <section className="card">
          <p className="muted">La table {tableId} n’est pas ouverte pour le moment.</p>
        </section>
      )}

      {table?.open && !mealFinished && !bill.settled && (
        <section className="card">
          <p className="muted">
            Le paiement sera disponible une fois le repas terminé (tous les plats servis et « Terminer le repas » sélectionné sur la table).
          </p>
        </section>
      )}

      {error && <p className="error">{error}</p>}

      {table?.open && mealFinished && bill.total > 0 && !showReviewStep && (
        <>
          <section className="card">
            <div className="pay-kicker">Mode de partage</div>
            <div className="pay-mode-grid">
              <button className={'chip-btn' + (mode === 'mine' ? ' on' : '')} onClick={() => setMode('mine')}>
                Ma part
              </button>
              <button className={'chip-btn' + (mode === 'other' ? ' on' : '')} onClick={() => setMode('other')}>
                Autre convive
              </button>
              <button className={'chip-btn' + (mode === 'equal' ? ' on' : '')} onClick={() => setMode('equal')}>
                Parts égales
              </button>
              <button className={'chip-btn' + (mode === 'all' ? ' on' : '')} onClick={() => setMode('all')}>
                Toute l’addition
              </button>
            </div>
          </section>

          <section className="card">
            {(mode === 'mine' || mode === 'other') && (
              <>
                <div className="pay-kicker">
                  {mode === 'mine' ? 'Votre place' : 'Choisir un ou plusieurs convives'}
                </div>
                <div className="chips pay-seat-chips">
                  {seatEntries.map((s) => {
                    const active = selectedSeats.includes(s.seat)
                    const label = s.seat === linkedSeat ? `Place ${s.seat} (vous)` : `Place ${s.seat}`
                    return (
                      <button
                        key={s.seat}
                        disabled={s.settled}
                        className={'chip-btn' + (active && !s.settled ? ' on' : '')}
                        onClick={() => (mode === 'mine' ? setSelectedSeats([s.seat]) : toggleSeat(s.seat))}
                      >
                        {label} · {s.settled ? 'Payé ✓' : fmt(s.remaining)}
                      </button>
                    )
                  })}
                </div>

                {activeSeatItems.length > 0 && (
                  <ul className="pay-dish-list">
                    {activeSeatItems.map((item) => {
                      const dish = findDish(item.dishId)
                      const checked = !uncheckedIds.has(item.id)
                      return (
                        <li key={item.id}>
                          <label className="pay-dish-check">
                            <span>
                              <input type="checkbox" checked={checked} onChange={() => toggleDish(item.id)} />
                              <span>{dish?.name} <small className="muted">(Place {item.seat})</small></span>
                            </span>
                            <strong>{fmt(dish?.price)}</strong>
                          </label>
                        </li>
                      )
                    })}
                  </ul>
                )}

                {seatEntries.filter((s) => s.settled).map((s) => (
                  <div key={s.seat} className="pay-settled-line muted">
                    <span>Place {s.seat} ({s.items.length} plats)</span>
                    <span className="ok-text">Déjà payé ✓</span>
                  </div>
                ))}
              </>
            )}

            {mode === 'equal' && (
              <>
                <div className="pay-kicker">Diviser le reste ({fmt(bill.remaining)})</div>
                <div className="pay-tip-grid">
                  {[2, 3, 4].map((n) => (
                    <button key={n} className={'chip-btn' + (parts === n ? ' on' : '')} onClick={() => setParts(n)}>
                      ÷ {n} ({fmt(bill.remaining / n)})
                    </button>
                  ))}
                </div>
              </>
            )}

            {mode === 'all' && (
              <>
                <div className="pay-kicker">Solde restant de la table</div>
                <p className="pay-all-summary">
                  Régler l’intégralité des plats restants : <strong>{fmt(bill.remaining)}</strong>
                </p>
              </>
            )}
          </section>

          <section className="card">
            <div className="pay-kicker">Pourboire (optionnel)</div>
            <div className="pay-tip-grid">
              {[0, 0.05, 0.1].map((rate) => (
                <button key={rate} className={'chip-btn' + (tipRate === rate ? ' on' : '')} onClick={() => setTipRate(rate)}>
                  {rate === 0 ? '0 %' : `+${rate * 100} %`}
                </button>
              ))}
            </div>

            <div className="pay-total-row">
              <span>Total à régler</span>
              <strong>{fmt(totalToPay)}</strong>
            </div>

            <button className="wide" disabled={!connected || subtotal <= 0} onClick={handlePayCard}>
              Payer {fmt(totalToPay)} (CB / Apple Pay)
            </button>

            <button
              className="wide ghost"
              disabled={!connected || subtotal <= 0 || cashSent || !!table.cashRequest}
              onClick={handleCash}
            >
              {table.cashRequest || cashSent
                ? `Serveur prévenu (${fmt(table.cashRequest?.amount ?? subtotal)} en espèces) ✓`
                : 'Payer en espèces (serveur)'}
            </button>
          </section>
        </>
      )}

      {table?.open && showReviewStep && (
        <section className="card">
          <div className="pay-valid-banner">
            <strong>
              {paidRecap ? `Paiement validé ✓ · ${fmt(paidRecap.amount)}` : 'Addition soldée à 100 % ✓'}
            </strong>
            <span>
              {bill.settled
                ? `La Table ${tableId} est entièrement réglée.`
                : `Reste à régler sur la table : ${fmt(bill.remaining)}.`}
            </span>
          </div>

          {!reviewSent ? (
            <>
              <div className="pay-kicker">Note globale</div>
              <div className="stars">
                {[1, 2, 3, 4, 5].map((n) => (
                  <button key={n} className={'star' + (n <= stars ? ' on' : '')} onClick={() => setStars(n)}>★</button>
                ))}
              </div>
              <label className="field">
                Un mot (facultatif)
                <textarea
                  rows={3}
                  value={comment}
                  placeholder="Très simple de payer la part d'un ami via le QR !"
                  onChange={(e) => setComment(e.target.value)}
                />
              </label>
              <button className="wide" disabled={!connected || stars < 1} onClick={handleReview}>
                Envoyer mon avis
              </button>
            </>
          ) : (
            <p className="ok-text">Merci ! Votre avis a bien été transmis au serveur ✓</p>
          )}
        </section>
      )}
    </div>
  )
}
