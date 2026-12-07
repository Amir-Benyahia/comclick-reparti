import { useState, useRef } from 'react'
import { Link, useParams } from 'react-router-dom'
import { socket, useJoin, useMessage } from '../socket.js'
import { MSG } from '../../shared/messages.js'
import { findDish } from '../../shared/menu.js'
import { waiterFor, dateKey, MAX_GUESTS } from '../../shared/booking.js'
import ConnectionBadge from '../components/ConnectionBadge.jsx'
import './waiter.css'

const COURSES = ['Entrées', 'Plats', 'Desserts']
const courseItems = (t, c) => (t?.items ?? []).filter(i => i.status !== 'choisi' && findDish(i.dishId)?.category === c)
const readyCourse = (t,c) => { const items=courseItems(t,c); return items.some(i=>i.status==='pret') && items.every(i=>['pret','servi'].includes(i.status)) }
const readyLabel = c => c === 'Plats' ? 'Plats prêts' : c === 'Desserts' ? 'Desserts prêts' : 'Entrées prêtes'
const statusLabel = {confirmee:'Confirmée',installee:'Installée',terminee:'Terminée',annulee:'Annulée',refusee:'Refusée',en_attente:'En attente',alternative:'Alternative'}
const emptyForm = {name:'',phone:'',email:'',guests:2}
const fmt = (n) => `${Number(n || 0).toFixed(2).replace(/\.00$/, '').replace('.', ',')} €`

export default function Waiter() {
  const waiterId = Number(useParams().waiterId) === 2 ? 2 : 1
  const [tables,setTables] = useState([]), [reservations,setReservations] = useState([]), [contacts,setContacts] = useState([]), [reviews,setReviews] = useState([])
  const [notices,setNotices] = useState([]), [tab,setTab] = useState('service'), [error,setError] = useState(''), [busy,setBusy] = useState(false), [success,setSuccess] = useState('')
  const [selected,setSelected] = useState(null), [walk,setWalk] = useState(false), [form,setForm] = useState(emptyForm), [query,setQuery] = useState(''), [day,setDay] = useState(dateKey(new Date()))
  const prior = useRef(null), priorRes = useRef(null)
  const own = id => waiterFor(id) === waiterId
  const notify = texts => { if(texts.length) setNotices(old=>[...texts.map(text=>({text,id:cryptoId()})),...old].slice(0,40)) }
  useMessage(MSG.ALL_STATE, next=>{
    const old=prior.current
    if(old){ const events=[]; for(const t of next){ const b=old.find(x=>x.id===t.id); if(b?.open&&!t.open) events.push(`Table ${t.id} : disponible`); if(!own(t.id)) continue;
      if(t.cashRequest && t.cashRequest.at!==b?.cashRequest?.at) events.push(`Table ${t.id} : encaissement espèces (${fmt(t.cashRequest.amount)})`)
      if(t.bill?.settled && !b?.bill?.settled) events.push(`Table ${t.id} : addition soldée (${fmt(t.bill.total)})`)
      if(t.assistance && t.assistance.at!==b?.assistance?.at) events.push(`Table ${t.id} : assistance demandée`)
      if(t.items.some(i=>i.status==='envoye'&&!b?.items.some(j=>j.id===i.id&&j.status==='envoye'))) events.push(`Table ${t.id} : commande envoyée en cuisine`)
      for(const c of COURSES){ if(courseItems(t,c).some(i=>i.status==='preparation')&&!courseItems(b,c).some(i=>i.status==='preparation')) events.push(`Table ${t.id} : ${c} en cours de préparation`); if(readyCourse(t,c)&&!readyCourse(b,c)) events.push(`Table ${t.id} : ${readyLabel(c)} à servir`) }
    } notify(events) }
    prior.current=next;setTables(next)
  })
  useMessage(MSG.WAITER_RESERVATIONS, next=>{ if(priorRes.current) notify(next.filter(r=>r.status==='confirmee'&&r.tableIds.some(own)&&!priorRes.current.some(o=>o.id===r.id&&o.status===r.status)).map(r=>`Réservation : ${r.name} · Table ${r.tableIds.join(' + ')}`)); if(priorRes.current) notify(next.filter(r=>r.status==='confirmee'&&r.arrivedAt&&!priorRes.current.some(o=>o.id===r.id&&o.arrivedAt)).map(r=>`Accueil : ${r.name} est arrivé · Table ${r.tableIds.join(' + ')}`)); priorRes.current=next;setReservations(next) })
  useMessage(MSG.WAITER_CONTACTS,setContacts)
  useMessage(MSG.WAITER_REVIEWS,setReviews)
  const connected=useJoin('serveur',undefined,waiterId)
  function act(event,data,done){setError('');setSuccess('');setBusy(true);socket.timeout(5000).emit(event,data,(err,res)=>{setBusy(false);if(err||res?.error){setError(res?.error||'Pas de réponse du serveur.');return}done?.(res)})}
  const today=dateKey(new Date()), mine=tables.filter(t=>own(t.id)), open=mine.filter(t=>t.open)
  const arrivals=reservations.filter(r=>r.date===today&&r.status==='confirmee').sort((a,b)=>a.time.localeCompare(b.time))
  const tasks=open.flatMap(t=>[
    ...(t.cashRequest?[{key:`cash-${t.id}`,table:t.id,kind:'cash',title:`Encaisser en espèces · ${fmt(t.cashRequest.amount)}`,detail:`${t.bill?.paid>0?`${fmt(t.bill.paid)} déjà payés · `:''}${t.cashRequest.label||'Sur place'}`,action:`Encaisser ${fmt(t.cashRequest.amount)} ✓`,event:MSG.PAY_CASH_CONFIRM,data:{tableId:t.id}}]:[]),
    ...(t.assistance?[{key:`a${t.id}`,table:t.id,title:'Assistance demandée',action:'Assistance effectuée',event:MSG.ASSIST_RESOLVE,data:{tableId:t.id}}]:[]),
    ...COURSES.filter(c=>readyCourse(t,c)).map(c=>({key:`${t.id}${c}`,table:t.id,title:readyLabel(c),detail:courseItems(t,c).filter(i=>i.status==='pret').length+' plat(s) à récupérer',action:'Confirmer le service',event:MSG.COURSE_SERVED,data:{tableId:t.id,category:c}}))
  ])
  const avgStars = reviews.length ? (reviews.reduce((s, r) => s + r.stars, 0) / reviews.length).toFixed(1).replace('.', ',') : null
  const waitingArrivals=arrivals.filter(r=>(r.arrivedAt||r.receptionWaiter===waiterId)&&(!r.receptionWaiter||r.receptionWaiter===waiterId))
  const disabled=!connected||busy
  const canRelease=t=>[t,...tables.filter(x=>x.id===t.linked)].every(x=>x.items.every(i=>i.status==='servi'))
  function release(t){if(window.confirm(`Libérer la table ${t.id}${t.linked?' et la table '+t.linked:''} après le départ des clients ?`))act(MSG.TABLE_RELEASE,{tableId:t.id},()=>setSelected(null))}
  const bookingCard=r=><article className="waiter-card waiter-booking" key={r.id}>
    <div><h3>{r.time} · {r.name}</h3><p>{r.guests} pers. · Table {r.tableIds.join(' + ')||'—'} · {statusLabel[r.status]||r.status}</p>{r.tableIds.length>0&&<small>Service : serveur {waiterFor(r.tableIds[0])}</small>}{r.status==='confirmee'&&r.receptionWaiter&&<p>Accueil : serveur {r.receptionWaiter}</p>}</div>
    {r.status==='confirmee'&&r.date===today&&<div className="waiter-booking-actions">{!r.receptionWaiter?<button disabled={disabled||!r.tableIds.length} onClick={()=>act(MSG.RESA_CLAIM,{id:r.id})}>Prendre en charge</button>:r.receptionWaiter===waiterId?<><button disabled={disabled||r.tableIds.some(id=>tables.find(t=>t.id===id)?.open)} onClick={()=>act(MSG.RESA_SEAT,{id:r.id},()=>setSuccess(`Clients installés · Table ${r.tableIds.join(' + ')}`))}>Confirmer l’installation</button><button className="waiter-secondary" disabled={disabled} onClick={()=>act(MSG.RESA_UNCLAIM,{id:r.id})}>Relâcher l’accueil</button></>:<small>Pris en charge par l’autre serveur</small>}</div>}
  </article>
  return <main className="waiter-page waiter-simple">
    <header className="waiter-head"><Link to="/">COMCLICK</Link><ConnectionBadge connected={connected}/></header>
    <div className="waiter-heading"><div><p className="waiter-kicker">SERVICE & ACCUEIL</p><h1>Serveur {waiterId}</h1><p>Zone {waiterId===1?'A · Tables 1 à 10':'B · Tables 11 à 20'}</p></div><Link className="waiter-switch" to={`/serveur/${waiterId===1?2:1}`}>Serveur {waiterId===1?2:1} →</Link></div>
    <nav className="waiter-tabs">{[['service','Service'],['tables','Mes tables'],['reception','Réception'],['clients','Clients'],['avis',reviews.length?`Avis (${reviews.length})`:'Avis']].map(([k,l])=><button key={k} className={tab===k?'active':''} onClick={()=>{setTab(k);setError('')}}>{l}{k==='service'&&(tasks.length+waitingArrivals.length)>0?` (${tasks.length+waitingArrivals.length})`:''}</button>)}</nav>
    {error&&<p className="waiter-error" role="alert">{error}</p>}
    {success&&<p className="waiter-success" role="status">{success}</p>}
    {notices.length>0&&<p className="waiter-latest" role="status">{notices[0].text}</p>}
    {tab==='service'&&<><h2>À faire maintenant</h2>{!tasks.length&&!waitingArrivals.length&&<div className="waiter-card">Aucune tâche urgente pour le moment.</div>}{waitingArrivals.map(bookingCard)}{tasks.map(t=><article className={`waiter-card waiter-task${t.kind==='cash'?' waiter-task-cash':''}`} key={t.key}><div><small>TABLE {t.table}</small><h3>{t.title}</h3>{t.detail&&<p>{t.detail}</p>}</div><button disabled={disabled} onClick={()=>act(t.event,t.data)}>{t.action}</button></article>)}
      <h2>Service en cours</h2>{!open.length&&<p>Aucune table occupée.</p>}{open.map(t=><article className="waiter-card" key={t.id}><header><div><h3>Table {t.id}</h3>{t.bill?.total>0&&<small className={t.bill.settled?'waiter-bill-ok':'waiter-bill-due'}>{t.bill.settled?`Addition soldée (${fmt(t.bill.total)}) ✓`:`${fmt(t.bill.paid)} / ${fmt(t.bill.total)} payés`}</small>}</div><button disabled={disabled||!canRelease(t)} onClick={()=>release(t)}>Libérer la table</button></header><div className="waiter-progress">{COURSES.map(c=>{const items=courseItems(t,c);const status=!items.length?'—':items.every(i=>i.status==='servi')?'Servi':readyCourse(t,c)?'Prêt':items.some(i=>i.status==='preparation')?'Préparation':'Envoyé';return <div key={c}><strong>{c}</strong><small>{status}</small></div>})}</div></article>)}
      <details className="waiter-card"><summary>Notifications récentes ({notices.length})</summary>{notices.length?notices.map(n=><p key={n.id}>{n.text}</p>):<p>Aucune nouvelle notification.</p>}</details></>}
    {tab==='tables'&&<><h2>Mes tables</h2><div className="waiter-table-grid">{mine.map(t=><button key={t.id} className={(t.open?(t.bill?.settled?'settled':'occupied'):'free')+(selected===t.id?' selected':'')} onClick={()=>setSelected(t.id)}><strong>T{t.id}</strong><small>{!t.open?'Libre':t.bill?.settled?'Soldée':t.bill?.total>0?`${fmt(t.bill.paid)}/${fmt(t.bill.total)}`:'Occupée'}</small></button>)}</div>{selected&&(()=>{const t=mine.find(x=>x.id===selected);if(!t)return null;return <article className="waiter-card"><h3>Table {t.id}</h3><p>{t.open?'Occupée':'Libre'}{t.linked?' · Couplée à '+t.linked:''}</p>{t.bill?.total>0&&<p className={t.bill.settled?'waiter-bill-ok':'waiter-bill-due'}>Addition : {fmt(t.bill.paid)} / {fmt(t.bill.total)} {t.bill.settled?'(soldée ✓)':`(reste ${fmt(t.bill.remaining)})`}</p>}{t.items.filter(i=>i.status!=='choisi').map(i=><p key={i.id}>{findDish(i.dishId)?.name} · Place {i.seat} · {i.status}{i.paid?' · Payé ✓':''}</p>)}{t.open&&<button disabled={disabled||!canRelease(t)} onClick={()=>release(t)}>Libérer la table</button>}</article>})()}</>}
    {tab==='reception'&&<><h2>Accueil partagé</h2><div className="waiter-stats compact">{[[tables.length,'Tables'],[tables.filter(t=>!t.open).length,'Libres maintenant'],[tables.filter(t=>t.open).length,'Occupées'],[arrivals.length,'Arrivées du jour']].map(([v,l])=><div key={l}><strong>{v}</strong><span>{l}</span></div>)}</div><button className="active" onClick={()=>setWalk(!walk)}>{walk?'Fermer le formulaire':'+ Client sans réservation'}</button>
      {walk&&<form className="waiter-card waiter-form" onSubmit={e=>{e.preventDefault();act(MSG.WALK_IN,form,res=>{setWalk(false);setForm(emptyForm);setSuccess(`Clients installés · Table ${res.tableIds.join(' + ')} · Serveur ${res.waiterId}`)})}}><h3>Nouvel accueil</h3><label>Nombre de personnes<input type="number" min="1" max={MAX_GUESTS} required value={form.guests} onChange={e=>setForm({...form,guests:Number(e.target.value)})}/></label>{[['name','Nom complet','text'],['email','E-mail','email'],['phone','Téléphone','tel']].map(([k,l,type])=><label key={k}>{l}<input required type={type} value={form[k]} onChange={e=>setForm({...form,[k]:e.target.value})}/></label>)}<p>Le système attribue une table disponible, sans empiéter sur les réservations suivantes.</p><button disabled={disabled}>Confirmer et installer</button></form>}
      <h2>Réservations</h2><input aria-label="Date des réservations" type="date" value={day} onChange={e=>setDay(e.target.value)}/><div className="waiter-bookings">{reservations.filter(r=>r.date===day&&['confirmee','installee','terminee'].includes(r.status)).sort((a,b)=>a.time.localeCompare(b.time)).map(bookingCard)}</div></>}
    {tab==='clients'&&<><h2>Contacts clients</h2><input className="waiter-search" placeholder="Rechercher nom, e-mail ou téléphone" value={query} onChange={e=>setQuery(e.target.value)}/>{contacts.filter(c=>`${c.name} ${c.email} ${c.phone}`.toLowerCase().includes(query.toLowerCase())).map((c,i)=><details className="waiter-card" key={i}><summary><strong>{c.name}</strong> · {c.visits} visite(s)</summary><p>E-mail : {c.email||'Non renseigné'}</p><p>Téléphone : {c.phone||'Non renseigné'}</p><p>{c.reservations} réservation(s) · Dernière date : {c.lastDate||'—'}</p>{c.history?.map(h=><p key={h.id}>{h.date} · {h.time} · {h.guests} pers. · {statusLabel[h.status]||h.status}</p>)}</details>)}</>}
    {tab==='avis'&&<><h2>Avis clients {avgStars?`· Moyenne ${avgStars} ★`:''}</h2>{!reviews.length&&<div className="waiter-card">Aucun avis reçu pour l’instant.</div>}{reviews.map(r=><article className="waiter-card waiter-review" key={r.id}><header><h3>Table {r.tableId}</h3><span className="waiter-stars">{'★'.repeat(r.stars)}{'☆'.repeat(5-r.stars)}</span></header><p>{r.comment?`« ${r.comment} »`:'Note sans commentaire.'}</p></article>)}</>}
  </main>
}
function cryptoId(){return `${Date.now()}-${Math.random()}`}
