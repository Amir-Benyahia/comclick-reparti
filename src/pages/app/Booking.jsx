// Demander une réservation : personnes, jour, créneau, emplacement (Intérieur / Extérieur), puis validation.
// La demande est envoyée au réceptionniste qui l'accepte, la refuse ou propose une alternative.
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
    placement: 'Intérieur',
    diets: [],
    note: '',
  })
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)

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
    socket.emit(MSG.RESA_AVAILABILITY, { date, guests }, (res) => setServices(res.services))
  }, [date, guests])

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }))
  const toggleDiet = (d) => set('diets', form.diets.includes(d) ? form.diets.filter((x) => x !== d) : [...form.diets, d])
  const allSlots = services ? Object.values(services).flatMap((s) => s.slots) : []
  const hasFull = allSlots.some((s) => !s.free && !s.past)

  function confirm() {
    const msg = waiting ? MSG.WAIT_JOIN : MSG.RESA_CREATE
    socket.emit(msg, { date, time, guests, ...form }, (res) => {
      if (res.error) { setError(res.error); setStep('choix'); return }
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
      placement: 'Intérieur',
      diets: [],
      note: '',
    })
  }

  if (step === 'fait') {
    return (
      <section className="card center-text appear">
        <div className="big-check">{done.waiting ? '…' : '✓'}</div>
        <h2>{done.waiting ? "Vous êtes sur la liste d'attente" : 'Demande envoyée'}</h2>
        <p>
          {formatDay(done.date, true)} à {done.time}<br />
          {done.guests} personne(s) · {done.placement || 'Salle'}<br />
          Au nom de {done.name}
        </p>
        {done.waiting ? (
          <p className="muted small">On vous prévient ici dès qu'une table se libère.</p>
        ) : (
          <p className="muted small">
            Code <strong>{done.id}</strong>. La réception vérifie les disponibilités et vous répondra ici en temps réel.
          </p>
        )}
        <button className="wide" onClick={onSeeMine}>Suivre ma demande</button>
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

        <label className="field">Nom<input value={form.name} onChange={(e) => set('name', e.target.value)} /></label>
        <label className="field">Téléphone<input type="tel" value={form.phone} onChange={(e) => set('phone', e.target.value)} /></label>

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

        <button className="wide" disabled={!form.name.trim() || !form.phone.trim()} onClick={confirm}>
          {waiting ? "M'inscrire sur la liste d'attente" : 'Envoyer la demande à la réception'}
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
                const selectable = waiting ? !slot.free && !slot.past : !slot.past
                const zoneTight =
                  (form.placement === 'Extérieur' && slot.freeExterior < tablesNeeded(guests)) ||
                  (form.placement === 'Intérieur' && slot.freeInterior < tablesNeeded(guests))
                return (
                  <button
                    key={slot.time}
                    className={'slot' + (time === slot.time ? ' on' : '') + (waiting && selectable ? ' full' : '')}
                    disabled={!selectable}
                    onClick={() => setTime(slot.time)}
                    title={zoneTight ? 'Emplacement souhaité complet — alternative possible' : undefined}
                  >
                    {slot.time}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
        {time && (() => {
          const picked = allSlots.find((s) => s.time === time)
          if (!picked) return null
          const needed = tablesNeeded(guests)
          const extTight = form.placement === 'Extérieur' && picked.freeExterior < needed
          const intTight = form.placement === 'Intérieur' && picked.freeInterior < needed
          if (extTight || intTight) {
            return (
              <p className="hint small" style={{ marginTop: 10 }}>
                La zone <strong>{form.placement}</strong> semble complète à {time}. Vous pouvez tout de même envoyer votre demande : la réception pourra vous proposer une alternative.
              </p>
            )
          }
          return null
        })()}
      </section>

      <button className="wide sticky" disabled={!time} onClick={() => setStep('infos')}>
        {time ? `Continuer · ${formatDay(date)} à ${time}` : 'Choisissez un créneau'}
      </button>
    </>
  )
}
