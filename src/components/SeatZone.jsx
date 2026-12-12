// La zone personnelle d'un client sur la table.
// La carte est sur le téléphone : le client y présélectionne des plats, ils arrivent
// ici en direct sous trois cases (entrée, plat, dessert). Il touche celui qu'il garde
// pour remplir la case, puis il valide. Les zones du haut sont tournées pour les
// clients assis en face.
import { QRCodeSVG } from 'qrcode.react'
import { CATEGORIES, findDish, dishPhoto, modsSummary } from '../../shared/menu.js'
import { isPending } from '../../shared/rules.js'

const SHORT = { Entrées: 'Entrée', Plats: 'Plat', Desserts: 'Dessert' }

export default function SeatZone({ seat, client, items, shared = [], flipped, roundOpen, canValidate, qrUrl, actions }) {
  const cls = 'zone v4' + (flipped ? ' flipped' : '')

  // Pas encore de téléphone : le QR ouvre la carte sur le téléphone du client.
  if (!client?.clientId) {
    return (
      <div className={cls + ' empty'} data-seat={seat}>
        <div className="v4-qr">
          <QRCodeSVG value={qrUrl} size={112} bgColor="#fffdf8" fgColor="#4a3022" />
        </div>
        <div className="v4-qr-text">
          <span className="v4-seat-name">Place {seat}</span>
          <strong><PhoneIcon /> Scannez pour ouvrir la carte</strong>
          <span>Choisissez sur votre téléphone, vos plats arrivent ici.</span>
        </div>
      </div>
    )
  }

  const picks = client.picks ?? []
  const drafts = items.filter((i) => i.status === 'choisi')
  const sharedDrafts = shared.filter((i) => i.status === 'choisi')
  const total = Math.round((drafts.reduce((sum, i) => sum + findDish(i.dishId).price, 0)
    + sharedDrafts.reduce((sum, i) => sum + findDish(i.dishId).price / i.sharedWith.length, 0)) * 100) / 100
  const nothingYet = picks.length === 0 && items.length === 0 && shared.length === 0

  return (
    <div className={cls + ' on' + (client.validated ? ' validated' : '')} data-seat={seat}>
      <div className="v4-head">
        <span className="v4-seat-name">Place {seat}</span>
      </div>

      {nothingYet ? (
        <div className="v4-hint">
          <PhoneIcon big />
          <p>Parcourez la carte sur votre téléphone.<br />Vos plats présélectionnés apparaîtront ici.</p>
        </div>
      ) : (
        <div className="v4-courses">
          {CATEGORIES.map((category) => (
            <Course
              key={category}
              category={category}
              seat={seat}
              client={client}
              items={items.filter((i) => findDish(i.dishId)?.category === category)}
              picks={picks.filter((id) => findDish(id)?.category === category)}
              actions={actions}
            />
          ))}
        </div>
      )}

      <div className="v4-foot">
        <span className="v4-total">{drafts.length + sharedDrafts.length > 0 ? `${String(total).replace('.', ',')} €` : ''}</span>
        {shared.map((it) => (
          <span key={it.id} className="v4-shared-chip">
            <img src={dishPhoto(it.dishId)} alt="" />
            <span>÷{it.sharedWith.length}</span>
            {it.status === 'choisi' && !isPending(it) && (
              <button aria-label={'Ne plus partager ' + findDish(it.dishId).name} onClick={() => actions.leaveShare(seat, it.id)}>✕</button>
            )}
          </span>
        ))}
        {!canValidate && <span className="v4-wait"><ClockIcon /> Une demande attend une réponse</span>}
        {roundOpen && (
          <button
            className={'v4-validate' + (client.validated ? ' done' : '')}
            disabled={!client.validated && !canValidate}
            onClick={() => actions.validate(seat, !client.validated)}
          >
            <CheckIcon /> {client.validated ? 'Validé' : 'Valider'}
          </button>
        )}
      </div>
    </div>
  )
}

// Une case : les plats retenus (un ou plusieurs), et sous elle les plats présélectionnés
// de la même catégorie. Toucher un plat présélectionné l'ajoute, le toucher encore le retire.
function Course({ category, seat, client, items, picks, actions }) {
  const chosen = items.filter((i) => i.status === 'choisi')
  const sent = items.filter((i) => i.status !== 'choisi')
  const shown = chosen.length ? chosen : sent

  return (
    <div className={'v4-course' + (shown.length ? ' filled' : '')}>
      <div className="v4-course-label">
        {SHORT[category] ?? category}
        {chosen.length > 1 && <span className="v4-course-count">×{chosen.length}</span>}
      </div>

      <div className={'v4-slot' + (chosen.length ? ' chosen' : sent.length ? ' sent' : '') + (shown.length > 1 ? ' multi' : '')}>
        {shown.length === 0 && <span className="v4-slot-empty">{picks.length ? 'Touchez un plat' : '—'}</span>}
        {shown.map((it) => {
          const dish = findDish(it.dishId)
          const removable = it.status === 'choisi' && !isPending(it)
          return (
            <div key={it.id} className="v4-slot-dish">
              <img src={dishPhoto(dish.id)} alt="" />
              <div className="v4-slot-text">
                <span className="v4-slot-name">{dish.name}</span>
                <span className="v4-slot-price">{dish.price} €</span>
              </div>
              {removable && (
                <button className="v4-remove" aria-label={'Retirer ' + dish.name} onClick={() => actions.remove(seat, it.id)}>✕</button>
              )}
              <SlotStatus item={it} editing={client.editing === it.id} />
            </div>
          )
        })}
      </div>

      {picks.length > 0 && (
        <div className="v4-picks">
          {picks.map((id) => {
            const d = findDish(id)
            const mine = chosen.find((i) => i.dishId === id)
            return (
              <button
                key={id}
                className={'v4-pick' + (mine ? ' on' : '')}
                disabled={!!mine && isPending(mine)}
                onClick={() => actions.choose(seat, id)}
              >
                <img src={dishPhoto(id)} alt="" />
                <span>{d.name}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// Petite pastille sur la case : où en est le plat ou sa modification.
function SlotStatus({ item, editing }) {
  const r = item.request
  let text = null
  let tone = ''
  if (editing) { text = 'Modification sur le téléphone'; tone = 'wait' }
  else if (r?.status === 'serveur') { text = 'Demande au serveur'; tone = 'wait' }
  else if (r?.status === 'en_attente') { text = 'Demande en cuisine'; tone = 'wait' }
  else if (r?.status === 'alternative') { text = 'Le chef propose un autre plat'; tone = 'wait' }
  else if (r?.status === 'refusee') { text = 'Modification refusée'; tone = 'no' }
  else if (r?.status === 'expiree') { text = 'Pas de réponse'; tone = 'no' }
  else if (item.status !== 'choisi') { text = STATUS[item.status]; tone = 'sent' }
  else if (item.mods) { text = modsSummary(item.mods); tone = 'mod' }
  if (!text) return null
  return <span className={'v4-badge ' + tone}>{text}</span>
}

const STATUS = { envoye: 'En cuisine', preparation: 'En préparation', pret: 'Prêt', servi: 'Servi' }

export function PhoneIcon({ big }) {
  const s = big ? 34 : 16
  return (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
      <path d="M10.5 18.5h3" />
    </svg>
  )
}

function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  )
}

export function ClockIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  )
}
