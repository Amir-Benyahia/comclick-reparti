// Le téléphone du client : espace privé.
// Le client commande sur la table, dans sa zone. Chaque plat qu'il touche
// s'affiche aussitôt ici, avec son prix, son état et le total.
// Le téléphone sert aussi à donner ses régimes et allergies, à modifier un plat
// (retirer un ingrédient, cuisson), puis à payer l'addition.
// Si un plat choisi ne va pas avec le régime ou les allergies, le téléphone prévient.
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { socket, useJoin, useMessage } from '../socket.js'
import { MSG } from '../../shared/messages.js'
import { findDish, modsSummary, dishWarnings, DIETS } from '../../shared/menu.js'
import { isPending, billOf } from '../../shared/rules.js'
import ConnectionBadge from '../components/ConnectionBadge.jsx'
import ItemStatus from '../components/ItemStatus.jsx'
import RequestStatus from '../components/RequestStatus.jsx'

// Un identifiant gardé dans le téléphone, pour retrouver sa place si la page recharge.
function getClientId() {
  let id = localStorage.getItem('comclick-client')
  if (!id) {
    id = Math.random().toString(36).slice(2)
    localStorage.setItem('comclick-client', id)
  }
  return id
}

export default function Mobile() {
  const params = useParams()
  const tableId = Number(params.tableId)
  const seatFromQr = Number(params.seat)
  const connected = useJoin('mobile', tableId)
  const [table, setTable] = useState(null)
  const [seat, setSeat] = useState(null)
  const [error, setError] = useState(null)
  const [diets, setDiets] = useState([])
  const [allergies, setAllergies] = useState('')
  const [dietSaved, setDietSaved] = useState(true)
  const clientId = getClientId()

  useMessage(MSG.TABLE_STATE, setTable)

  // Dès que la table est ouverte, on se lie à la place du QR.
  useEffect(() => {
    if (!connected || !table?.open) return
    socket.emit(MSG.CLIENT_JOIN, { tableId, seat: seatFromQr, clientId }, (res) => {
      if (res.error) return setError(res.error)
      setSeat(res.seat)
      setDiets(res.diets)
      setAllergies(res.allergies)
      setError(null)
    })
  }, [connected, table?.open, tableId, seatFromQr, clientId])

  function toggleDiet(d) {
    setDiets((list) => (list.includes(d) ? list.filter((x) => x !== d) : [...list, d]))
    setDietSaved(false)
  }

  function saveDiet() {
    socket.emit(MSG.DIET_SET, { tableId, clientId, diets, allergies })
    setDietSaved(true)
  }

  const me = table?.clients.find((c) => c.seat === seat)
  const myItems = table?.items.filter((i) => i.seat === seat) ?? []
  const editingItem = me?.editing ? myItems.find((i) => i.id === me.editing) : null
  const drafts = myItems.filter((i) => i.status === 'choisi')
  const draftTotal = drafts.reduce((sum, i) => sum + findDish(i.dishId).price, 0)
  // Les autres places de la table, pour voir ce que commande tout le groupe.
  const others = (table?.clients ?? []).filter((c) => c.seat !== seat)
    .map((c) => ({ seat: c.seat, items: table.items.filter((i) => i.seat === c.seat) }))
    .filter((o) => o.items.length > 0)
  // Les problèmes d'un plat pour ce client, en tenant compte des ingrédients déjà retirés.
  const warningsOf = (it) => dishWarnings(findDish(it.dishId), diets, allergies, it.mods?.removed ?? [])
  const added = useNewDish(myItems)
  const addedWarnings = added ? warningsOf(added) : []
  const edit = (itemId) => socket.emit(MSG.EDIT_START, { tableId, seat, itemId })

  return (
    <div className="page mobile">
      <ConnectionBadge connected={connected} />
      <header className="mobile-brand-head">
        <a className="mobile-wordmark" href="/">COMCLICK<span>RESTAURANT</span></a>
        <p className="eyebrow">{seat ? `TABLE ${tableId} · PLACE ${seat}` : `TABLE ${tableId}`}</p>
        <h1>Ma <em>commande.</em></h1>
        <p className="muted">Choisissez vos plats dans votre zone sur la table, ils s'affichent ici en direct.</p>
      </header>

      {table && !table.open && <p className="muted">La table n'est pas encore ouverte.</p>}
      {error && <p className="error">{error}</p>}

      {seat && editingItem && (
        <DishEditor
          key={editingItem.id}
          item={editingItem}
          onSend={(mods) => socket.emit(MSG.EDIT_REQUEST, { tableId, clientId, itemId: editingItem.id, mods })}
          onCancel={() => socket.emit(MSG.EDIT_CANCEL, { tableId, seat })}
          toRemove={warningsOf(editingItem).flatMap((w) => w.aRetirer)}
        />
      )}

      {seat && !editingItem && (
        <>
          {added && addedWarnings.length === 0 && (
            <div className="phone-toast">{findDish(added.dishId).name} ajouté depuis la table</div>
          )}
          {added && addedWarnings.length > 0 && (
            <div className="phone-toast alert" role="alert">
              <strong>Attention</strong> {findDish(added.dishId).name} contient {addedWarnings.map((w) => w.tag).join(', ')}
            </div>
          )}

          <section className="card live-order">
            <div className="live-head">
              <h2>Mes plats</h2>
              <span className="live-dot">En direct</span>
            </div>
            {myItems.length === 0 && <p className="muted">Touchez un plat dans votre zone sur la table, il apparaîtra ici.</p>}
            <ul className="list">
              {myItems.map((it) => {
                const warnings = warningsOf(it)
                const editable = it.status === 'choisi' && !isPending(it)
                return (
                  <li key={it.id} className={'col appear' + (warnings.length > 0 ? ' has-warning' : '')}>
                    <div className="item-line">
                      <span className="phone-item-name">{findDish(it.dishId).name}</span>
                      {it.status === 'choisi'
                        ? <span className="muted">{findDish(it.dishId).price} €</span>
                        : <ItemStatus status={it.status} />}
                    </div>
                    <RequestStatus item={it} />
                    {warnings.map((w) => (
                      <p key={w.tag} className="diet-warning">
                        ⚠ Contient {w.tag}, pas compatible avec {w.raison === 'allergie' ? 'votre allergie' : w.raison.replace('allergie', 'votre allergie')}.
                        {w.aRetirer.length > 0
                          ? ` Vous pouvez retirer : ${w.aRetirer.join(', ').toLowerCase()}.`
                          : " Ça ne peut pas être retiré, choisissez un autre plat."}
                      </p>
                    ))}
                    {editable && (
                      <div className="phone-item-actions">
                        <button className="mini ghost" onClick={() => edit(it.id)}>Modifier</button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
            {drafts.length > 0 && (
              <>
                <div className="item-line phone-total"><span>Total</span><strong>{draftTotal} €</strong></div>
                <p className={me?.validated ? 'ok-text' : 'muted small'}>
                  {me?.validated ? 'Commande validée sur la table ✓' : 'Pensez à valider votre commande sur la table.'}
                </p>
              </>
            )}
            {myItems.some((i) => i.status === 'choisi' && !isPending(i)) && (
              <p className="hint">Appuyez sur Modifier pour retirer un ingrédient ou choisir la cuisson. La cuisine valide en une minute.</p>
            )}
          </section>

          {others.length > 0 && (
            <section className="card">
              <h2>À la table</h2>
              {others.map((o) => (
                <div key={o.seat} className="table-seat-group">
                  <h3>Place {o.seat}</h3>
                  <ul className="list">
                    {o.items.map((it) => (
                      <li key={it.id} className="appear">
                        <span>{findDish(it.dishId).name}</span>
                        {it.status === 'choisi' ? <span className="muted small">choisi</span> : <ItemStatus status={it.status} />}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          )}

          {myItems.some((i) => i.status !== 'choisi') && (
            <Bill table={table} seat={seat} me={me} onPay={(scope) => socket.emit(MSG.PAY, { tableId, clientId, scope })} />
          )}

          {me?.paid && (
            <Review onSend={(stars, comment) => socket.emit(MSG.REVIEW_ADD, { tableId, clientId, stars, comment })} />
          )}

          <section className="card">
            <h2>Mon régime</h2>
            <p className="muted small">Seule la cuisine le voit, il n'est pas affiché sur la table.</p>
            <div className="chips">
              {DIETS.map((d) => (
                <button key={d} className={'chip-btn' + (diets.includes(d) ? ' on' : '')} onClick={() => toggleDiet(d)}>
                  {d}
                </button>
              ))}
            </div>
            <label className="field">
              Allergies
              <input
                value={allergies}
                placeholder="Par exemple : arachides, fruits de mer"
                onChange={(e) => { setAllergies(e.target.value); setDietSaved(false) }}
              />
            </label>
            {dietSaved && (diets.length > 0 || allergies)
              ? <p className="ok-text">Transmis à la cuisine ✓</p>
              : <button className="wide" disabled={dietSaved} onClick={saveDiet}>Envoyer à la cuisine</button>}
          </section>
        </>
      )}
    </div>
  )
}

// Repère le dernier plat ajouté sur la table pour l'annoncer quelques secondes.
function useNewDish(items) {
  const known = useRef(null)
  const [fresh, setFresh] = useState(null)
  useEffect(() => {
    const ids = items.map((i) => i.id)
    if (known.current) {
      const item = items.find((i) => !known.current.includes(i.id))
      if (item) {
        setFresh(item)
        setTimeout(() => setFresh((f) => (f?.id === item.id ? null : f)), 4000)
      }
    }
    known.current = ids
  }, [items])
  return fresh
}

// L'écran de modification d'un plat.
function DishEditor({ item, onSend, onCancel, toRemove = [] }) {
  const dish = findDish(item.dishId)
  const start = item.mods ?? { cuisson: null, removed: [], note: '' }
  const [cuisson, setCuisson] = useState(start.cuisson)
  const [removed, setRemoved] = useState(start.removed)
  const [note, setNote] = useState(start.note)

  const mods = { cuisson, removed, note: note.trim() }
  const changed = modsSummary(mods) !== modsSummary(item.mods)

  function toggle(ing) {
    setRemoved((list) => (list.includes(ing) ? list.filter((x) => x !== ing) : [...list, ing]))
  }

  return (
    <section className="card editor">
      <p className="eyebrow">MODIFIER LE PLAT</p>
      <h2 className="editor-title">{dish.name}</h2>

      {dish.cuissons && (
        <>
          <h3>Cuisson</h3>
          <div className="chips">
            {dish.cuissons.map((c) => (
              <button key={c} className={'chip-btn' + (cuisson === c ? ' on' : '')} onClick={() => setCuisson(cuisson === c ? null : c)}>
                {c}
              </button>
            ))}
          </div>
        </>
      )}

      {dish.ingredients.length > 0 && (
        <>
          <h3>Retirer un ingrédient</h3>
          {toRemove.length > 0 && <p className="diet-warning">⚠ Pour votre régime ou vos allergies, retirez ce qui est marqué.</p>}
          <div className="chips">
            {dish.ingredients.map((ing) => (
              <button
                key={ing}
                className={'chip-btn' + (removed.includes(ing) ? ' removed' : toRemove.includes(ing) ? ' to-remove' : '')}
                onClick={() => toggle(ing)}
              >
                {removed.includes(ing) ? 'Sans ' + ing.toLowerCase() : (toRemove.includes(ing) ? '⚠ ' : '') + ing}
              </button>
            ))}
          </div>
        </>
      )}

      <label className="field">
        Une précision pour le chef
        <input value={note} maxLength={80} placeholder="Facultatif" onChange={(e) => setNote(e.target.value)} />
      </label>

      <p className="muted small">La cuisine a une minute pour dire si c'est possible.</p>
      <button className="wide" disabled={!changed} onClick={() => onSend(mods)}>Envoyer la demande en cuisine</button>
      <button className="wide ghost" onClick={onCancel}>Annuler</button>
    </section>
  )
}

// L'addition. Le paiement est simulé : aucune donnée bancaire n'est demandée.
function Bill({ table, seat, me, onPay }) {
  const priceOf = (id) => findDish(id).price
  const mine = billOf(table, seat, priceOf)
  const all = table.clients.reduce((sum, c) => sum + billOf(table, c.seat, priceOf), 0)
  const [confirming, setConfirming] = useState(null)

  if (me?.paid) {
    return (
      <section className="card">
        <h2>L'addition</h2>
        <p className="ok-text">Payé ✓ Merci !</p>
      </section>
    )
  }

  return (
    <section className="card">
      <h2>L'addition</h2>
      <div className="item-line"><span>Ma part</span><strong>{mine} €</strong></div>
      <div className="item-line muted"><span>Toute la table</span><span>{all} €</span></div>
      {!confirming && (
        <>
          <button className="wide" onClick={() => setConfirming('moi')}>Payer ma part · {mine} €</button>
          <button className="wide ghost" onClick={() => setConfirming('table')}>Payer pour toute la table · {all} €</button>
        </>
      )}
      {confirming && (
        <div className="pay-confirm">
          <p>Paiement simulé de <strong>{confirming === 'moi' ? mine : all} €</strong> pour le prototype.</p>
          <button className="wide" onClick={() => onPay(confirming)}>Confirmer le paiement</button>
          <button className="wide ghost" onClick={() => setConfirming(null)}>Retour</button>
        </div>
      )}
    </section>
  )
}

// L'avis après le repas, visible par la réception.
function Review({ onSend }) {
  const [stars, setStars] = useState(0)
  const [comment, setComment] = useState('')
  const [sent, setSent] = useState(false)

  if (sent) {
    return <section className="card"><p className="ok-text">Merci pour votre avis !</p></section>
  }
  return (
    <section className="card">
      <h2>Votre avis</h2>
      <div className="stars">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} className={'star' + (n <= stars ? ' on' : '')} onClick={() => setStars(n)}>★</button>
        ))}
      </div>
      <label className="field">Un mot pour l'équipe<input value={comment} placeholder="Facultatif" onChange={(e) => setComment(e.target.value)} /></label>
      <button className="wide" disabled={stars === 0} onClick={() => { onSend(stars, comment); setSent(true) }}>Envoyer mon avis</button>
    </section>
  )
}
