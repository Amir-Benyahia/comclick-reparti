// Les réservations faites depuis ce téléphone, et sa liste d'attente.
import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { socket } from '../../socket.js'
import { MSG } from '../../../shared/messages.js'
import { formatDay, dateKey } from '../../../shared/booking.js'

const STATUS = {
  en_attente: 'En attente de validation',
  alternative: 'Alternative proposée',
  confirmee: 'Confirmée',
  refusee: 'Refusée',
  installee: 'Vous êtes à table',
  annulee: 'Annulée',
  terminee: 'Terminée',
}
const STATUS_CLASS = {
  en_attente: 'envoye',
  alternative: 'envoye',
  confirmee: 'pret',
  refusee: 'servi',
  installee: 'pret',
  annulee: 'servi',
}
const WAIT = { attente: "Sur liste d'attente", proposee: 'Table libérée !', annulee: 'Abandonnée' }

function useInviteBase() {
  const [base, setBase] = useState(location.origin)
  useEffect(() => {
    fetch('/api/info').then((r) => r.json()).then((d) => setBase(`http://${d.ip}:${location.port}`)).catch(() => {})
  }, [])
  return base
}

function Invite({ resa, base }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const link = `${base}/app/invite/${resa.id}`

  async function share() {
    if (navigator.share) {
      try { await navigator.share({ title: 'Notre table chez COMCLICK', text: 'Indique tes régimes pour le repas', url: link }) } catch { /* annulé */ }
      return
    }
    try { await navigator.clipboard.writeText(link); setCopied(true) } catch { setOpen(true) }
  }

  return (
    <div className="invite">
      <h3>Mes invités</h3>
      <p className="muted small">
        {resa.guestList.length} / {resa.guests - 1} ont donné leurs régimes. La cuisine les reçoit avant votre arrivée.
      </p>
      {resa.guestList.map((g, i) => (
        <p key={i} className="small">✓ {g.name}{g.diets.length > 0 && ` · ${g.diets.join(', ')}`}{g.allergies && ` · allergie : ${g.allergies}`}</p>
      ))}
      {resa.guests > 1 && resa.guestList.length < resa.guests - 1 && (
        <div className="row-btns">
          <button className="ghost" onClick={share}>{copied ? 'Lien copié ✓' : 'Partager le lien'}</button>
          <button className="ghost" onClick={() => setOpen(!open)}>{open ? 'Masquer' : 'QR code'}</button>
        </div>
      )}
      {open && (
        <div className="invite-qr">
          <div className="qr"><QRCodeSVG value={link} size={140} /></div>
          <p className="small muted">{link}</p>
        </div>
      )}
    </div>
  )
}

export default function MyBookings({ mine }) {
  const base = useInviteBase()
  const { resas, waitlist } = mine
  const [arrivalError,setArrivalError] = useState('')

  if (resas.length === 0 && waitlist.length === 0) return <p className="muted">Aucune réservation pour l'instant.</p>

  return (
    <>
      {arrivalError && <p className="error" role="alert">{arrivalError}</p>}
      {waitlist.map((w) => (
        <section key={w.id} className={'card' + (w.status === 'annulee' ? ' faded' : '')}>
          <div className="item-line">
            <h2>{formatDay(w.date, true)} à {w.time}</h2>
            <span className="status envoye">{WAIT[w.status]}</span>
          </div>
          <p>{w.guests} personne(s). On vous prévient dès qu'une table se libère.</p>
          {w.status === 'attente' && (
            <button className="wide ghost" onClick={() => socket.emit(MSG.WAIT_DECLINE, { id: w.id })}>Quitter la liste d'attente</button>
          )}
        </section>
      ))}

      {resas.map((r) => {
        const inactive = r.status === 'annulee' || r.status === 'refusee'
        return (
          <section key={r.id} className={'card' + (inactive ? ' faded' : '')}>
            <div className="item-line">
              <h2>{formatDay(r.date, true)} à {r.time}</h2>
              <span className={'status ' + (STATUS_CLASS[r.status] ?? 'envoye')}>{STATUS[r.status] ?? r.status}</span>
            </div>
            <p>{r.guests} personne(s) · {r.placement} · au nom de {r.name}</p>
            <p className="muted small">
              Code <strong>{r.id}</strong>
              {r.occasion !== 'Aucune' && ` · ${r.occasion}`}
              {r.confirmed && ' · venue confirmée ✓'}
            </p>
            {r.status === 'en_attente' && (
              <p className="hint small">Demande en cours d'examen par la réception.</p>
            )}
            {r.status === 'refusee' && r.refuseReason && (
              <p className="error small">Motif : {r.refuseReason}</p>
            )}
            {r.status === 'confirmee' && r.tableIds.length > 0 && (
              <p className="ok-text small">Table attribuée : Table {r.tableIds.join(' + ')}</p>
            )}
            {r.status === 'installee' && <p className="small">Table {r.tableIds.join(' + ')}</p>}
            {r.status === 'confirmee' && r.date === dateKey(new Date()) && <button className="wide" disabled={!!r.arrivedAt} onClick={()=>socket.timeout(5000).emit(MSG.RESA_ARRIVAL,{id:r.id},(err,res)=>setArrivalError(err||res?.error?(res?.error||'Pas de réponse du serveur.') : ''))}>{r.arrivedAt?'Arrivée signalée':'Je suis arrivé'}</button>}
            {r.status === 'confirmee' && <Invite resa={r} base={base} />}
            {['en_attente', 'alternative', 'confirmee'].includes(r.status) && (
              <button className="wide ghost" style={{ marginTop: 10 }} onClick={() => socket.emit(MSG.RESA_CANCEL, { id: r.id })}>
                Annuler la réservation
              </button>
            )}
          </section>
        )
      })}
    </>
  )
}
