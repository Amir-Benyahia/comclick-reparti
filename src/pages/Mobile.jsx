// Le téléphone du client : son espace privé à table.
// Onglet Carte : le client parcourt la carte avec les photos et présélectionne
// des plats. Ils apparaissent en direct dans sa zone sur la table, où il fait
// son choix final. Les plats qui ne vont pas avec son régime sont signalés.
// Onglet Ma commande : ce qui est choisi sur la table, avec le bouton Modifier
// (cuisson, retirer un ingrédient, précision envoyée au serveur), puis
// l'addition et l'avis.
import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { socket, useJoin, useMessage } from '../socket.js'
import { MSG } from '../../shared/messages.js'
import { CATEGORIES, MENU, findDish, dishPhoto, modsSummary, dishWarnings, DIETS } from '../../shared/menu.js'
import { isPending, billOf, tableBillOf, drinksBillOf, shareOf } from '../../shared/rules.js'
import ItemStatus from '../components/ItemStatus.jsx'
import RequestStatus from '../components/RequestStatus.jsx'
import './mobile.css'

const fmtPrice = (p) => `${Number(p).toFixed(2).replace(/\.00$/, '').replace('.', ',')} €`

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
  const [dietOpen, setDietOpen] = useState(false)
  const [tab, setTab] = useState('carte')
  const [category, setCategory] = useState(CATEGORIES[0])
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
    setDietOpen(false)
  }

  const me = table?.clients.find((c) => c.seat === seat)
  // Ses plats, et les plats partagés auxquels il participe.
  const myItems = table?.items.filter((i) => (i.sharedWith ? i.sharedWith.includes(seat) : i.seat === seat)) ?? []
  const myDrinkLines = (table?.drinkOrders ?? []).flatMap((o) =>
    o.items
      .filter((it) => (it.seat ?? o.seat) === seat)
      .map((it, idx) => ({ ...it, key: `${o.id}-${idx}`, served: o.served })),
  )
  const myDrinksCount = myDrinkLines.reduce((sum, it) => sum + (it.qty ?? 1), 0)
  const editingItem = me?.editing ? myItems.find((i) => i.id === me.editing) : null
  const drafts = myItems.filter((i) => i.status === 'choisi')
  const total = Math.round((myItems.reduce((sum, i) => sum + shareOf(i, seat, findDish(i.dishId).price), 0) + drinksBillOf(table, seat)) * 100) / 100
  const openShares = table?.items.filter((i) => i.sharedWith && i.status === 'choisi') ?? []
  // Fin du repas : tout est servi, desserts compris. Le téléphone passe à l'addition.
  const mealDone = myItems.length > 0 && myItems.every((i) => i.status === 'servi')
    && (table?.items ?? []).some((i) => findDish(i.dishId)?.category === 'Desserts')
  const billShown = useRef(false)
  useEffect(() => {
    if (mealDone && !billShown.current) { billShown.current = true; setTab('commande') }
  }, [mealDone])
  const proposeShare = (dishId) => socket.emit(MSG.SHARE_PROPOSE, { tableId, clientId, dishId })
  // Les autres places de la table, pour voir ce que commande tout le groupe.
  const otherSeats = [...new Set([
    ...(table?.clients ?? []).map((c) => c.seat),
    ...(table?.drinkOrders ?? []).flatMap((o) => o.items.map((it) => it.seat ?? o.seat)).filter(Boolean),
  ])].filter((s) => s !== seat).sort((a, b) => a - b)
  const others = otherSeats
    .map((s) => ({
      seat: s,
      items: (table?.items ?? []).filter((i) => i.seat === s),
      drinks: (table?.drinkOrders ?? []).flatMap((o) =>
        o.items
          .filter((it) => (it.seat ?? o.seat) === s)
          .map((it, idx) => ({ ...it, key: `${o.id}-${idx}`, served: o.served })),
      ),
    }))
    .filter((o) => o.items.length > 0 || o.drinks.length > 0)
  // Les problèmes d'un plat pour ce client, en tenant compte des ingrédients déjà retirés.
  const warningsOf = (it) => dishWarnings(findDish(it.dishId), diets, allergies, it.mods?.removed ?? [])
  const added = useNewDish(myItems)
  const addedWarnings = added ? warningsOf(added) : []
  const edit = (itemId) => socket.emit(MSG.EDIT_START, { tableId, seat, itemId })
  const picks = me?.picks ?? []
  const togglePick = (dishId) => socket.emit(MSG.PICK_TOGGLE, { tableId, clientId, dishId })

  // Où en est la commande, en une phrase.
  let step = { label: picks.length ? 'Faites votre choix sur la table' : 'Choisissez sur la carte', tone: '' }
  if (drafts.length > 0) {
    step = me?.validated
      ? { label: 'Validée, en attente des autres convives', tone: 'ok' }
      : { label: 'Pensez à valider sur la table', tone: 'todo' }
  } else if (myItems.some((i) => i.status === 'envoye' || i.status === 'preparation')) {
    step = { label: 'En cuisine', tone: 'cook' }
  } else if (myItems.some((i) => i.status === 'pret')) {
    step = { label: 'Prêt, le serveur arrive', tone: 'ok' }
  } else if (mealDone) {
    step = { label: me?.paid ? 'Payé, merci !' : 'Repas terminé · addition prête', tone: 'ok' }
  } else if (myItems.length > 0) {
    step = { label: 'Bon appétit', tone: 'ok' }
  } else if (myDrinkLines.some((it) => !it.served)) {
    step = { label: 'Boissons en cours', tone: 'cook' }
  } else if (myDrinkLines.length > 0) {
    step = { label: 'Boissons servies', tone: 'ok' }
  }

  const countParts = []
  if (myItems.length > 0) countParts.push(`${myItems.length} plat${myItems.length > 1 ? 's' : ''}`)
  if (myDrinksCount > 0) countParts.push(`${myDrinksCount} boisson${myDrinksCount > 1 ? 's' : ''}`)

  return (
    <div className="phone-app">
      <header className="phone-top">
        <span className="phone-brand">COMCLICK</span>
        <span className={'phone-conn' + (connected ? '' : ' off')}>
          {connected ? (seat ? `Table ${tableId} · Place ${seat}` : `Table ${tableId}`) : 'Reconnexion…'}
        </span>
      </header>

      {table && !table.open && <p className="phone-empty">La table n'est pas encore ouverte.</p>}
      {error && <p className="phone-error">{error}</p>}

      {seat && (
        <nav className="phone-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'carte'} className={tab === 'carte' ? 'on' : ''} onClick={() => setTab('carte')}>
            Carte{picks.length > 0 && <b>{picks.length}</b>}
          </button>
          <button role="tab" aria-selected={tab === 'commande'} className={tab === 'commande' ? 'on' : ''} onClick={() => setTab('commande')}>
            Ma commande{myItems.length > 0 && <b>{myItems.length}</b>}
          </button>
        </nav>
      )}

      {seat && tab === 'carte' && (
        <main className="phone-main">
          {added && (
            <div className="phone-toast" role="status">
              {added.sharedWith ? `Vous partagez : ${findDish(added.dishId).name}` : `${findDish(added.dishId).name} choisi sur la table`}
            </div>
          )}
          {mealDone && !me?.paid && (
            <button className="phone-bill-ready" onClick={() => setTab('commande')}>L'addition est prête <span aria-hidden="true">→</span></button>
          )}
          <DietCard
            diets={diets} allergies={allergies} saved={dietSaved} open={dietOpen}
            onOpen={() => setDietOpen(true)} onToggle={toggleDiet}
            onAllergies={(v) => { setAllergies(v); setDietSaved(false) }} onSave={saveDiet}
          />
          <p className="phone-howto">
            <span aria-hidden="true">♡</span> Ajoutez les plats qui vous tentent. Ils s'affichent dans votre zone sur la table, vous choisissez là-bas.
          </p>
          <div className="phone-cats">
            {CATEGORIES.map((c) => (
              <button key={c} className={c === category ? 'on' : ''} onClick={() => setCategory(c)}>
                {c}
                {picks.some((id) => findDish(id)?.category === c) && <i aria-hidden="true" />}
              </button>
            ))}
          </div>
          <ul className="phone-menu">
            {MENU.filter((d) => d.category === category).map((d) => {
              const warnings = dishWarnings(d, diets, allergies, [])
              const blocked = warnings.some((w) => w.aRetirer.length === 0)
              const picked = picks.includes(d.id)
              const onTable = myItems.some((i) => i.dishId === d.id && i.status === 'choisi')
              return (
                <li key={d.id} className={'phone-menu-dish' + (picked ? ' picked' : '') + (blocked ? ' blocked' : '')}>
                  <img src={dishPhoto(d.id)} alt="" />
                  <div className="phone-menu-text">
                    <p className="phone-dish-name">{d.name}</p>
                    <p className="phone-menu-ing">{d.ingredients.join(' · ')}</p>
                    {warnings.map((w) => (
                      <p key={w.tag} className={'phone-menu-warn' + (w.aRetirer.length ? ' soft' : '')}>
                        ⚠ {w.tag} · {w.raison}{w.aRetirer.length ? ' · retirable' : ''}
                      </p>
                    ))}
                    <div className="phone-menu-foot">
                      <span className="phone-menu-price">{d.price} €</span>
                      {onTable && <span className="phone-menu-ontable">Sur la table ✓</span>}
                      <button className="phone-share" disabled={!connected || openShares.some((i) => i.dishId === d.id)}
                        onClick={() => proposeShare(d.id)} aria-label={'Proposer ' + d.name + ' à partager'}>
                        {openShares.some((i) => i.dishId === d.id) ? '⇄ Proposé' : '⇄ Partager'}
                      </button>
                      <button className={'phone-pick' + (picked ? ' on' : '')} disabled={!connected} onClick={() => togglePick(d.id)}
                        aria-pressed={picked}>
                        {picked ? '♥ Ajouté' : '♡ Ajouter'}
                      </button>
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        </main>
      )}

      {seat && tab === 'commande' && (
        <main className="phone-main">
          {added && (
            <div className={'phone-toast' + (addedWarnings.length > 0 ? ' alert' : '')} role="status">
              {addedWarnings.length > 0
                ? <><strong>Attention</strong> {findDish(added.dishId).name} contient {addedWarnings.map((w) => w.tag).join(', ')}</>
                : <>{findDish(added.dishId).name} ajouté</>}
            </div>
          )}

          {/* Résumé de la commande */}
          <section className="phone-summary">
            <div>
              <p className="phone-kicker"><span className="phone-live" /> En direct</p>
              <p className="phone-total">{fmtPrice(total)}</p>
              <p className="phone-count">{countParts.length ? countParts.join(' · ') : '0 plat'}</p>
            </div>
            <span className={'phone-step ' + step.tone}>{step.label}</span>
          </section>

          {/* Les plats, un par un */}
          {myItems.length === 0 && myDrinkLines.length === 0 ? (
            <div className="phone-empty-card">
              <span className="phone-empty-icon" aria-hidden="true">☞</span>
              <p>Ajoutez des plats depuis la carte, puis choisissez-les sur la table.<br />Ils apparaîtront ici tout de suite.</p>
            </div>
          ) : (
            <ul className="phone-dishes">
              {myItems.map((it) => {
                const dish = findDish(it.dishId)
                const warnings = warningsOf(it)
                const editable = it.status === 'choisi' && !isPending(it) && it.seat === seat
                return (
                  <li key={it.id} className={'phone-dish' + (warnings.length > 0 ? ' warn' : '') + (added?.id === it.id ? ' fresh' : '')}>
                    <div className="phone-dish-main">
                      <img className="phone-dish-photo" src={dishPhoto(dish.id)} alt="" />
                      <div className="phone-dish-text">
                        <p className="phone-dish-name">{dish.name}</p>
                        <p className="phone-dish-meta">
                          {it.sharedWith ? `${fmtPrice(shareOf(it, seat, dish.price))} · partagé à ${it.sharedWith.length}` : `${dish.price} €`}
                          {it.status !== 'choisi' && <ItemStatus status={it.status} />}
                        </p>
                      </div>
                      {editable && (
                        <button className="phone-edit" onClick={() => edit(it.id)}>
                          <span aria-hidden="true">✎</span> Modifier
                        </button>
                      )}
                    </div>
                    <RequestStatus item={it} />
                    {it.request?.status === 'alternative' && (
                      <div className="phone-proposal" role="status">
                        <strong>Le chef propose : {findDish(it.request.proposalDishId)?.name ?? 'Un autre plat'}</strong>
                        <p>
                          {findDish(it.request.proposalDishId)?.price ?? '—'} € au lieu de {dish.price} €.
                          Acceptez-vous de remplacer votre plat ?
                        </p>
                        <p className="muted small">En cas d'allergie, vérifiez les ingrédients avec le personnel avant d'accepter.</p>
                        <div className="phone-proposal-actions">
                          <button disabled={!connected} onClick={() => socket.emit(MSG.EDIT_PROPOSAL_ANSWER, { tableId, clientId, itemId: it.id, accepted: true })}>Accepter</button>
                          <button className="ghost" disabled={!connected} onClick={() => socket.emit(MSG.EDIT_PROPOSAL_ANSWER, { tableId, clientId, itemId: it.id, accepted: false })}>Refuser</button>
                        </div>
                      </div>
                    )}
                    {warnings.map((w) => (
                      <p key={w.tag} className="phone-warning">
                        Contient {w.tag}, pas compatible avec {w.raison.replace('allergie', 'votre allergie')}.
                        {w.aRetirer.length > 0
                          ? ` Retirez : ${w.aRetirer.join(', ').toLowerCase()}.`
                          : ' Ça ne peut pas être retiré, mieux vaut choisir un autre plat.'}
                      </p>
                    ))}
                  </li>
                )
              })}
              {myDrinkLines.map((it) => (
                <li key={it.key} className="phone-dish">
                  <div className="phone-dish-main">
                    <div className="phone-dish-text">
                      <p className="phone-dish-name">{it.qty}× {it.name}</p>
                      <p className="phone-dish-meta">
                        {fmtPrice((it.price ?? 0) * (it.qty ?? 1))}
                        <span className={'status ' + (it.served ? 'servi' : 'envoye')}>
                          {it.served ? 'Servi' : 'Commandé'}
                        </span>
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {others.length > 0 && (
            <section className="phone-card">
              <h2>À la table</h2>
              {others.map((o) => (
                <div key={o.seat} className="phone-other">
                  <p className="phone-other-seat">Place {o.seat}</p>
                  {o.items.map((it) => (
                    <p key={it.id} className="phone-other-line">
                      <span>{findDish(it.dishId).name}</span>
                      {it.status !== 'choisi' && <ItemStatus status={it.status} />}
                    </p>
                  ))}
                  {o.drinks.map((it) => (
                    <p key={it.key} className="phone-other-line">
                      <span>{it.qty}× {it.name}</span>
                      <span className={'status ' + (it.served ? 'servi' : 'envoye')}>
                        {it.served ? 'Servi' : 'Commandé'}
                      </span>
                    </p>
                  ))}
                </div>
              ))}
            </section>
          )}

          {(myItems.some((i) => i.status !== 'choisi') || myDrinkLines.length > 0) && (
            <Bill table={table} seat={seat} me={me} onPay={(scope) => socket.emit(MSG.PAY, { tableId, clientId, scope })} />
          )}

          {me?.paid && (
            <Review onSend={(stars, comment) => socket.emit(MSG.REVIEW_ADD, { tableId, clientId, stars, comment })} />
          )}
        </main>
      )}

      {seat && editingItem && (
        <DishEditor
          key={editingItem.id}
          item={editingItem}
          onSend={(mods) => socket.emit(MSG.EDIT_REQUEST, { tableId, clientId, itemId: editingItem.id, mods })}
          onCancel={() => socket.emit(MSG.EDIT_CANCEL, { tableId, seat })}
          toRemove={warningsOf(editingItem).flatMap((w) => w.aRetirer)}
        />
      )}
    </div>
  )
}

// Régime et allergies : seule la cuisine les voit, la carte s'en sert pour prévenir.
function DietCard({ diets, allergies, saved, open, onOpen, onToggle, onAllergies, onSave }) {
  const hasDiet = diets.length > 0 || allergies.trim() !== ''
  return (
    <section className="phone-card">
      <div className="phone-card-head">
        <div>
          <h2>Régime et allergies</h2>
          <p className="phone-sub">
            {hasDiet && saved
              ? [...diets, allergies.trim() && `allergie : ${allergies.trim()}`].filter(Boolean).join(' · ')
              : 'Seule la cuisine le voit. La carte vous signale les plats qui ne vont pas.'}
          </p>
        </div>
        {!open && <button className="phone-link" onClick={onOpen}>{hasDiet ? 'Changer' : 'Renseigner'}</button>}
      </div>
      {open && (
        <div className="phone-diet">
          <div className="chips">
            {DIETS.map((d) => (
              <button key={d} className={'chip-btn' + (diets.includes(d) ? ' on' : '')} onClick={() => onToggle(d)}>{d}</button>
            ))}
          </div>
          <label className="phone-field">
            Allergies
            <input value={allergies} placeholder="Par exemple : arachides, noisettes" onChange={(e) => onAllergies(e.target.value)} />
          </label>
          <button className="phone-primary" onClick={onSave}>Enregistrer et prévenir la cuisine</button>
        </div>
      )}
    </section>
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

// La modification d'un plat, dans un panneau qui monte du bas de l'écran.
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
    <div className="phone-sheet-bg" onClick={onCancel}>
      <section className="phone-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={'Modifier ' + dish.name}>
        <div className="phone-sheet-grip" />
        <p className="phone-kicker">Modifier le plat</p>
        <h2 className="phone-sheet-title">{dish.name}</h2>

        {dish.cuissons && (
          <>
            <h3>Cuisson</h3>
            <div className="phone-segment">
              {dish.cuissons.map((c) => (
                <button key={c} className={cuisson === c ? 'on' : ''} onClick={() => setCuisson(cuisson === c ? null : c)}>{c}</button>
              ))}
            </div>
          </>
        )}

        {dish.ingredients.length > 0 && (
          <>
            <h3>Ingrédients</h3>
            {toRemove.length > 0 && <p className="phone-warning">Pour votre régime ou vos allergies, retirez ce qui est marqué ⚠.</p>}
            <ul className="phone-ingredients">
              {dish.ingredients.map((ing) => {
                const out = removed.includes(ing)
                return (
                  <li key={ing}>
                    <button className={'phone-ing' + (out ? ' out' : '')} onClick={() => toggle(ing)} aria-pressed={!out}>
                      <span className={toRemove.includes(ing) && !out ? 'flag' : ''}>
                        {toRemove.includes(ing) && !out ? '⚠ ' : ''}{ing}
                      </span>
                      <span className="phone-switch" aria-hidden="true"><i /></span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </>
        )}

        <label className="phone-field">
          Une précision (le serveur vous répond)
          <input value={note} maxLength={80} placeholder="Facultatif" onChange={(e) => setNote(e.target.value)} />
        </label>

        <div className="phone-sheet-actions">
          <button className="phone-primary" disabled={!changed} onClick={() => onSend(mods)}>{mods.note ? 'Envoyer au serveur' : 'Enregistrer'}</button>
          <button className="phone-secondary" onClick={onCancel}>Annuler</button>
        </div>
        <p className="phone-note">{mods.note ? "Le serveur répond en moins d'une minute, ou demande à la cuisine." : 'La cuisson et les ingrédients retirés sont pris en compte tout de suite.'}</p>
      </section>
    </div>
  )
}

// L'addition. Le paiement est simulé : aucune donnée bancaire n'est demandée.
function Bill({ table, seat, me, onPay }) {
  const priceOf = (id) => findDish(id).price
  const mine = billOf(table, seat, priceOf)
  const all = tableBillOf(table, priceOf)
  const [confirming, setConfirming] = useState(null)

  if (me?.paid) {
    return (
      <section className="phone-card">
        <h2>L'addition</h2>
        <p className="ok-text">Payé ✓ Merci !</p>
      </section>
    )
  }

  return (
    <section className="phone-card">
      <h2>L'addition</h2>
      <div className="phone-bill-line"><span>Ma part</span><strong>{fmtPrice(mine)}</strong></div>
      <div className="phone-bill-line muted"><span>Toute la table</span><span>{fmtPrice(all)}</span></div>
      {!confirming && (
        <div className="phone-sheet-actions">
          <button className="phone-primary" onClick={() => setConfirming('moi')}>Payer ma part · {fmtPrice(mine)}</button>
          <button className="phone-secondary" onClick={() => setConfirming('table')}>Payer pour toute la table · {fmtPrice(all)}</button>
        </div>
      )}
      {confirming && (
        <div className="phone-sheet-actions">
          <p className="phone-sub">Paiement simulé de <strong>{confirming === 'moi' ? fmtPrice(mine) : fmtPrice(all)}</strong> pour le prototype.</p>
          <button className="phone-primary" onClick={() => onPay(confirming)}>Confirmer le paiement</button>
          <button className="phone-secondary" onClick={() => setConfirming(null)}>Retour</button>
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
    return <section className="phone-card"><p className="ok-text">Merci pour votre avis !</p></section>
  }
  return (
    <section className="phone-card">
      <h2>Votre avis</h2>
      <div className="stars">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} className={'star' + (n <= stars ? ' on' : '')} onClick={() => setStars(n)}>★</button>
        ))}
      </div>
      <label className="phone-field">Un mot pour l'équipe<input value={comment} placeholder="Facultatif" onChange={(e) => setComment(e.target.value)} /></label>
      <button className="phone-primary" disabled={stars === 0} onClick={() => { onSend(stars, comment); setSent(true) }}>Envoyer mon avis</button>
    </section>
  )
}
