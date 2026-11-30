import { useState, useRef } from 'react'
import { Link } from 'react-router-dom'
import { socket, useJoin, useMessage } from '../socket.js'
import { MSG } from '../../shared/messages.js'
import { findDish, modsSummary } from '../../shared/menu.js'
import ConnectionBadge from '../components/ConnectionBadge.jsx'
import ItemStatus from '../components/ItemStatus.jsx'
import './waiter.css'

export default function Waiter() {
  const [tables, setTables] = useState([])
  const [reservations, setReservations] = useState([])
  const [notices, setNotices] = useState([])
  const [error, setError] = useState('')
  const [tab, setTab] = useState('service')
  const previous = useRef(null)
  const previousRes = useRef(null)
  function notify(messages) { if (messages.length) setNotices(old => [...messages.map((text, i) => ({text, id: `${Date.now()}-${i}-${Math.random()}`})), ...old].slice(0, 60)) }
  useMessage(MSG.ALL_STATE, next => {
    const old = previous.current
    if (old) {
      const messages = []
      for (const t of next) {
        const before = old.find(x => x.id === t.id)
        if (t.assistance && t.assistance.at !== before?.assistance?.at) messages.push(`Table ${t.id} : demande d’assistance`)
        const sent = t.items.filter(i => i.status === 'envoye' && !before?.items.some(j => j.id === i.id && j.status === 'envoye'))
        if (sent.length) messages.push(`Table ${t.id} : ${sent.length} nouveau(x) plat(s) commandé(s)`)
        for (const i of t.items.filter(i => i.status === 'pret' && !before?.items.some(j => j.id === i.id && j.status === 'pret'))) messages.push(`Table ${t.id} : ${findDish(i.dishId)?.name ?? 'Plat'} prêt`)
      }
      notify(messages)
    }
    previous.current = next; setTables(next)
  })
  useMessage(MSG.WAITER_RESERVATIONS, next => {
    if (previousRes.current) notify(next.filter(r => !previousRes.current.some(o => o.id === r.id && o.status === r.status && o.date === r.date && o.time === r.time && String(o.tableIds) === String(r.tableIds))).map(r => `${r.name} · ${r.status === 'installee' ? 'installé' : 'réservation confirmée / mise à jour'} · Table ${r.tableIds.join(' + ')}`))
    previousRes.current = next; setReservations(next)
  })
  const connected = useJoin('serveur')
  function act(event, data) {
    setError('')
    socket.timeout(5000).emit(event, data, (err, res) => { if (err || res?.error) setError(res?.error || 'Pas de réponse du serveur. Vérifiez la connexion.') })
  }
  const open = tables.filter(t => t.open)
  const ready = open.reduce((n,t) => n + t.items.filter(i => i.status === 'pret').length, 0)
  const calls = open.filter(t => t.assistance)
  const today = new Date(); const date = `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`
  const bookings = reservations.filter(r => r.date === date).sort((a,b) => a.time.localeCompare(b.time))
  return <main className="waiter-page">
    <header className="waiter-head"><Link to="/">COMCLICK</Link><ConnectionBadge connected={connected}/></header>
    <p className="waiter-kicker">ESPACE PERSONNEL / SERVICE EN SALLE</p><h1>Le service en <em>salle.</em></h1><p>Coordonnez les arrivées, la cuisine et les demandes des clients.</p>
    <div className="waiter-stats">{[[open.length,'Tables ouvertes'],[ready,'Plats à servir'],[calls.length,'Appels clients'],[bookings.filter(r=>r.status==='confirmee').length,'Arrivées prévues aujourd’hui']].map(([n,l])=><div key={l}><strong>{n}</strong><span>{l}</span></div>)}</div>
    <nav className="waiter-tabs">{[['service','Service & tables'],['reservations','Réservations'],['notifications',`Notifications (${notices.length})`]].map(([k,l])=><button key={k} className={tab===k?'active':''} onClick={()=>setTab(k)}>{l}</button>)}</nav>
    {notices.length > 0 && tab !== 'notifications' && <p className="waiter-latest" role="status">Dernière notification : {notices[0].text}</p>}
    {error && <p role="alert" className="waiter-error">{error}</p>}
    {tab==='service' && <><h2>Appels clients</h2>{!calls.length && <p>Aucune demande en attente.</p>}{calls.map(t=><div className="waiter-call" key={t.id}><strong>Table {t.id} · Assistance demandée</strong><span>{new Date(t.assistance.at).toLocaleTimeString('fr-FR')}</span><button disabled={!connected} onClick={()=>act(MSG.ASSIST_RESOLVE,{tableId:t.id})}>Assistance effectuée</button></div>)}
      <h2>Plan de salle et commandes</h2><div className="waiter-grid">{tables.map(t=>{const items=t.items.filter(i=>i.status!=='choisi'); const pending=items.filter(i=>i.status==='pret'); return <article className="waiter-card" key={t.id}><header><h3>Table {t.id}</h3><span>{t.open?'Occupée / ouverte':'Libre'}</span></header>{t.linked && <p>Couplée à la table {t.linked}</p>}{t.open && <><p>{t.clients.length} place(s) active(s) · {pending.length} plat(s) prêt(s)</p>{!items.length && <p>En attente de commande</p>}{items.map(i=><div className="waiter-dish" key={i.id}><div><strong>{findDish(i.dishId)?.name}</strong><small>Place {i.seat} {modsSummary(i.mods)}</small><ItemStatus status={i.status}/></div>{i.status==='pret' && <button disabled={!connected} onClick={()=>act(MSG.DISH_SERVED,{tableId:t.id,itemId:i.id})}>Servi</button>}</div>)}{items.length>0 && items.every(i=>i.status==='servi') && <p className="waiter-success">Tous les plats envoyés sont servis.</p>}</>}</article>})}</div></>}
    {tab==='reservations' && <><h2>Réservations du jour</h2>{!bookings.length && <p>Aucune réservation aujourd’hui.</p>}{bookings.map(r=><article className="waiter-card waiter-booking" key={r.id}><div><h3>{r.time} · {r.name}</h3><p>{r.guests} personne(s) · Table {r.tableIds.join(' + ')} · {r.placement}</p><p>{r.status==='installee'?'Installée':'Confirmée'}</p></div>{r.status==='confirmee' && <button disabled={!connected || !r.tableIds.length || r.tableIds.some(id=>tables.find(t=>t.id===id)?.open)} onClick={()=>act(MSG.RESA_SEAT,{id:r.id})}>Installer les clients</button>}</article>)}<h2>Autres dates</h2>{reservations.filter(r=>r.date!==date).sort((a,b)=>a.date.localeCompare(b.date)).map(r=><p key={r.id}>{r.date} · {r.time} · {r.name} · Table {r.tableIds.join(' + ')}</p>)}</>}
    {tab==='notifications' && <><div className="waiter-notice-head"><h2>Notifications de cette session</h2><button onClick={()=>setNotices([])}>Effacer</button></div>{!notices.length && <p>Aucune nouvelle notification.</p>}{notices.map(n=><div className="waiter-card" key={n.id}>{n.text}</div>)}</>}
  </main>
}
