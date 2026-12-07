// Demander une réservation : personnes, jour, créneau, emplacement (Intérieur / Extérieur), puis validation.
// Le serveur central confirme et attribue automatiquement une table disponible.
import { useEffect, useState } from 'react'
import { socket } from '../../socket.js'
import { MSG } from '../../../shared/messages.js'
import { DIETS } from '../../../shared/menu.js'
import { MAX_GUESTS, OCCASIONS, PLACEMENTS, nextDays, formatDay, tablesNeeded } from '../../../shared/booking.js'

export default function Booking({ account, onSeeMine }) {
  const days = nextDays()
  const [guests, setGuests] = useState(2)
  const [date, setDate] = useState(days[0])
  const [services, setServices] = useState(null)
  const [time, setTime] = useState(null)
  const [waiting, setWaiting] = useState(false)
  const [step, setStep] = useState('choix') // choix, infos, fait
  const [form, setForm] = useState({
    name: account?.name ?? '',
    phone: account?.phone ?? '',
    occasion: 'Aucune',
    placement: 'Pas de préférence',
    diets: [],
    note: '',
  })
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)
  const [sending, setSending] = useState(false)

  useEffect(() => {
    if (account) {
      setForm((f) => ({
        ...f,
        name: f.name || account.name,
        phone: f.phone || account.phone,
      }))
    }
  }, [account])

  useEffect(() => {
    setTime(null)
    setServices(null)
    let active = true
    socket.emit(MSG.RESA_AVAILABILITY, { date, guests }, (res) => { if (active) setServices(res.services) })
    return () => { active = false }
  }, [date, guests, form.placement])

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))
  const toggleDiet = (d) => set('diets', form.diets.includes(d) ? form.diets.filter((x) => x !== d) : [...form.diets, d])
  const allSlots = services ? Object.values(services).flatMap((s) => s.slots) : []
  const hasFull = allSlots.some((s) => !s.free && !s.past)

  function confirm() {
    if (sending) return
    setSending(true)
    const msg = waiting ? MSG.WAIT_JOIN : MSG.RESA_CREATE
    socket.timeout(5000).emit(msg, { date, time, guests, ...form }, (err, res) => {
      setSending(false)
      if (err || res?.error) { setError(res?.error || 'Pas de réponse du serveur. Vérifiez vos réservations avant de réessayer.'); setTime(null); setStep('choix'); socket.emit(MSG.RESA_AVAILABILITY, {date,guests}, r=>setServices(r.services)); return }
      setError(null)
      setDone(res.resa ?? { ...res.entry, waiting: true })
      setStep('fait')
    })
  }

  function restart() {
    setStep('choix')
    setDone(null)
    setWaiting(false)
    setTime(null)
    setForm({
      name: account?.name ?? '',
      phone: account?.phone ?? '',
      occasion: 'Aucune',
      placement: 'Pas de préférence',
      diets: [],
      note: '',
    })
  }

  if (step === 'fait') {
    return (
      <section className="card center-text appear">
        <div className="big-check">{done.waiting ? '…' : '✓'}</div>
        <h2>{done.waiting ? "Vous êtes sur la liste d'attente" : 'Réservation confirmée'}</h2>
        <p>
          {formatDay(done.date, true)} à {done.time}<br />
          {done.guests} personne(s) · {done.placement || 'Salle'}<br />
          Au nom de {done.name}
        </p>
        {done.waiting ? (
          <p className="muted small">On vous prévient ici dès qu'une table se libère.</p>
        ) : (
          <p className="muted small">
            Code <strong>{done.id}</strong>. Votre table est réservée. Présentez ce code à votre arrivée.
          </p>
        )}
        <button className="wide" onClick={onSeeMine}>Voir ma réservation</button>
        <button className="wide ghost" onClick={restart}>Nouvelle demande</button>
      </section>
    )
  }

  if (step === 'infos') {
    return (
      <section className="card appear">
        <button className="link" onClick={() => setStep('choix')}>‹ Retour</button>
        {waiting && <p className="tag-wait">Liste d'attente</p>}
        <h2>{formatDay(date, true)} à {time}</h2>
        <p className="muted">
          {guests} personne(s){tablesNeeded(guests) > 1 && ' · deux tables couplées'}
          {!waiting && ` · ${form.placement}`}
        </p>

        <label className="field">Nom<input value={form.name} readOnly /></label>
        <label className="field">Téléphone<input type="tel" value={form.phone} readOnly /></label>

        {!waiting && (
          <>
            <h3>Occasion</h3>
            <div className="chips">
              {OCCASIONS.map((o) => (
                <button key={o} className={'chip-btn' + (form.occasion === o ? ' on' : '')} onClick={() => set('occasion', o)}>{o}</button>
              ))}
            </div>

            <h3>Vos régimes</h3>
            <p className="muted small">Vos invités pourront donner les leurs avec un lien après confirmation.</p>
            <div className="chips">
              {DIETS.map((d) => (
                <button key={d} className={'chip-btn' + (form.diets.includes(d) ? ' on' : '')} onClick={() => toggleDiet(d)}>{d}</button>
              ))}
            </div>

            <label className="field">Une demande particulière<input value={form.note} placeholder="Facultatif" onChange={(e) => set('note', e.target.value)} /></label>
          </>
        )}

        <button className="wide" disabled={sending || !form.name.trim() || !form.phone.trim()} onClick={confirm}>
          {waiting ? "M'inscrire sur la liste d'attente" : 'Confirmer la réservation'}
        </button>
      </section>
    )
  }

  return (
    <>
      {error && <p className="error">{error}</p>}

      <section className="card">
        <h3 className="first">Nombre de personnes</h3>
        <div className="stepper">
          <button className="ghost" disabled={guests <= 1} onClick={() => setGuests(guests - 1)}>−</button>
          <span>{guests}</span>
          <button className="ghost" disabled={guests >= MAX_GUESTS} onClick={() => setGuests(guests + 1)}>+</button>
        </div>
        {guests > 4 && <p className="muted small">À partir de 5, deux tables couplées sont nécessaires.</p>}
        {guests >= MAX_GUESTS && <p className="muted small">Pour plus de {MAX_GUESTS} personnes, appelez le restaurant.</p>}
      </section>

      <section className="card">
        <h3 className="first">Emplacement souhaité</h3>
        <div className="chips">
          {PLACEMENTS.map((p) => (
            <button key={p} className={'chip-btn' + (form.placement === p ? ' on' : '')} onClick={() => set('placement', p)}>{p}</button>
          ))}
        </div>
      </section>

      <section className="card">
        <h3 className="first">Jour</h3>
        <div className="days">
          {days.map((d) => (
            <button key={d} className={'day' + (d === date ? ' on' : '')} onClick={() => setDate(d)}>{formatDay(d)}</button>
          ))}
        </div>
      </section>

      <section className="card">
        <div className="item-line">
          <h3 className="first">{waiting ? "Créneau pour la liste d'attente" : 'Heure'}</h3>
          {(hasFull || waiting) && (
            <button className="link" onClick={() => { setWaiting(!waiting); setTime(null) }}>
              {waiting ? 'Retour aux créneaux libres' : "Complet ? Liste d'attente"}
            </button>
          )}
        </div>
        {!services && <p className="muted">Chargement…</p>}
        {services && Object.entries(services).map(([key, s]) => (
          <div key={key} className="service">
            <div className="muted small">{s.label}</div>
            <div className="slots">
              {s.slots.map((slot) => {
                const available = form.placement === 'Intérieur' ? slot.availableInterior : form.placement === 'Extérieur' ? slot.availableExterior : slot.free
                const selectable = waiting ? !slot.free && !slot.past : available
                if (!selectable) return null
                return (
                  <button
                    key={slot.time}
                    className={'slot' + (time === slot.time ? ' on' : '') + (waiting && selectable ? ' full' : '')}
                    disabled={!selectable}
                    onClick={() => setTime(slot.time)}
                  >
                    {slot.time}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
        {services && !waiting && !allSlots.some(slot => form.placement === 'Intérieur' ? slot.availableInterior : form.placement === 'Extérieur' ? slot.availableExterior : slot.free) && <p className="muted">Aucun créneau disponible pour ces critères.</p>}
      </section>

      <button className="wide sticky" disabled={!time} onClick={() => setStep('infos')}>
        {time ? `Continuer · ${formatDay(date)} à ${time}` : 'Choisissez un créneau'}
      </button>
    </>
  )
}
