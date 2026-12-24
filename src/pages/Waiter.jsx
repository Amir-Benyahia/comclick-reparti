import { useState, useRef } from 'react'
import { useParams } from 'react-router-dom'
import { socket, useJoin, useMessage } from '../socket.js'
import { MSG } from '../../shared/messages.js'
import { findDish } from '../../shared/menu.js'
import { waiterFor, dateKey, MAX_GUESTS, toMinutes, MEAL_DURATION } from '../../shared/booking.js'
import ConnectionBadge from '../components/ConnectionBadge.jsx'
import './waiter.css'

const COURSES = ['Boissons', 'Entrées', 'Plats', 'Desserts']
const WAITER_NAMES = { 1: 'Alexis', 2: 'Hugo' }
const courseItems = (t, c) => (t?.items ?? []).filter(i => i.status !== 'choisi' && findDish(i.dishId)?.category === c)
const readyCourse = (t,c) => { const items=courseItems(t,c); return items.some(i=>i.status==='pret') && items.every(i=>['pret','servi'].includes(i.status)) }
const readyLabel = c => c === 'Boissons' ? 'Boissons prêtes' : c === 'Plats' ? 'Plats prêts' : c === 'Desserts' ? 'Desserts prêts' : 'Entrées prêtes'
function courseStatus(t, c) {
  if (c === 'Boissons') {
    const orders = t?.drinkOrders ?? []
    if (!orders.length) return '—'
    return orders.every((o) => o.served) ? 'Servi' : 'À servir'
  }
  const items = courseItems(t, c)
  if (!items.length) return t?.items.some(i=>i.status==='choisi'&&findDish(i.dishId)?.category===c)?'Choisi':'—'
  if (items.every((i) => i.status === 'servi')) return 'Servi'
  if (readyCourse(t, c)) return 'Prêt'
  if (items.some((i) => i.status === 'preparation')) return 'Préparation'
  return 'Envoyé'
}
function drinkGroupsBySeat(orders) {
  const bySeat = new Map()
  for (const order of orders ?? []) {
    for (const it of order.items ?? []) {
      const seat = it.seat ?? order.seat ?? 0
      if (!bySeat.has(seat)) bySeat.set(seat, new Map())
      const drinks = bySeat.get(seat)
      const key = it.drinkId || it.name
      const prev = drinks.get(key)
      drinks.set(key, { name: it.name, qty: (prev?.qty ?? 0) + (it.qty ?? 1) })
    }
  }
  return [...bySeat.entries()]
    .sort(([a], [b]) => a - b)
    .map(([seat, items]) => ({ seat, items: [...items.values()] }))
}
function drinkLinesText(orders) {
  return drinkGroupsBySeat(orders).map(({ seat, items }) => {
    const text = items.map((d) => `${d.qty}× ${d.name}`).join(', ')
    return seat ? `Place ${seat} : ${text}` : text
  })
}
const statusLabel = {confirmee:'Confirmée',installee:'Installée',terminee:'Terminée',annulee:'Annulée',refusee:'Refusée',en_attente:'En attente',alternative:'Alternative'}
const emptyForm = {name:'',phone:'',email:'',guests:2}

export default function Waiter() {
  const waiterId = Number(useParams().waiterId) === 2 ? 2 : 1
  const [assignments,setAssignments] = useState([])
  const [planReservations,setPlanReservations] = useState([])
  const [tables,setTables] = useState([]), [reservations,setReservations] = useState([]), [contacts,setContacts] = useState([])
  const [notices,setNotices] = useState([]), [tab,setTab] = useState('service'), [error,setError] = useState(''), [busy,setBusy] = useState(false), [success,setSuccess] = useState('')
  const [walk,setWalk] = useState(false), [form,setForm] = useState(emptyForm), [query,setQuery] = useState(''), [day,setDay] = useState(dateKey(new Date()))
  const [unread,setUnread] = useState([]), [view,setView] = useState("list"), [minute,setMinute] = useState(null), [bookingQuery,setBookingQuery] = useState("")
  const prior = useRef(null), priorRes = useRef(null)
  const own = id => prior.current?.some(t=>t.id===id) ?? waiterFor(id)===waiterId
  useMessage(MSG.WAITER_ASSIGNMENTS,setAssignments)
  useMessage(MSG.WAITER_PLAN_RESERVATIONS,setPlanReservations)
  const notify = items => {
    const normalized = items.map((entry) => typeof entry === 'string' ? { text: entry } : entry)
    if (normalized.length) setNotices(old => [...normalized.map((n) => ({ ...n, id: cryptoId(), at: Date.now() })), ...old].slice(0, 40))
  }
  useMessage(MSG.ALL_STATE, next=>{
    const old=prior.current
    if(old){
      const events=[];
      for(const t of next){
        const b=old.find(x=>x.id===t.id);
        if(!b && t.open) events.push(`Table ${t.id} : nouvelle affectation`);
        if(b?.open&&!t.open) events.push(`Table ${t.id} : disponible`);
        if(t.assistance && t.assistance.at!==b?.assistance?.at) events.push(`Table ${t.id} : assistance demandée`)
        if(t.service?.finishedAt && t.service.finishedAt !== b?.service?.finishedAt) events.push(`Table ${t.id} : clients terminés, à débarrasser`)
        for (const d of (t.drinkOrders || []).filter((o) => !o.served && !b?.drinkOrders?.some((x) => x.id === o.id))) {
          const total = d.items.reduce((s, i) => s + i.qty, 0)
          const list = drinkLinesText([d]).join(' · ')
          events.push(`Table ${t.id} : ${total} boisson${total > 1 ? 's' : ''} commandée${total > 1 ? 's' : ''} (${list})`)
        }
        if(t.items.some(i=>i.status==='envoye'&&!b?.items.some(j=>j.id===i.id&&j.status==='envoye'))) events.push(`Table ${t.id} : commande envoyée en cuisine`)
        for(const c of COURSES){ if(courseItems(t,c).some(i=>i.status==='preparation')&&!courseItems(b,c).some(i=>i.status==='preparation')) events.push(`Table ${t.id} : ${c} en cours de préparation`); if(readyCourse(t,c)&&!readyCourse(b,c)) events.push(`Table ${t.id} : ${readyLabel(c)} à servir`) }
      }
      notify(events)
    }
    prior.current=next;setTables(next)
  })
  useMessage(MSG.WAITER_RESERVATIONS, next=>{
    // Le serveur filtre les réservations selon les affectations actuelles.
    const old=priorRes.current, today=dateKey(new Date())
    if(old){
      const fresh=next.filter(r=>r.date===today&&r.status==='confirmee'&&!old.some(o=>o.id===r.id&&o.status==='confirmee'))
      setUnread(ids=>tab==='reservations'?[]:[...new Set([...ids.filter(id=>next.some(r=>r.id===id&&r.date===today&&r.status==='confirmee')), ...fresh.map(r=>r.id)])])
      notify(next.filter(r=>r.status==='installee'&&r.tableIds.some(own)&&old.some(o=>o.id===r.id&&o.status!=='installee')).map(r=>`Clients installés · Table ${r.tableIds.join(' + ')}`))
    }
    priorRes.current=next;setReservations(next)
  })
  useMessage(MSG.WAITER_CONTACTS,setContacts)
  const connected=useJoin('serveur',undefined,waiterId)
  function act(event,data,done){setError('');setSuccess('');setBusy(true);socket.timeout(5000).emit(event,data,(err,res)=>{setBusy(false);if(err||res?.error){setError(res?.error||'Pas de réponse du serveur.');return}done?.(res)})}
  const today=dateKey(new Date()), mine=tables, open=mine.filter(t=>t.open)
  const arrivals=reservations.filter(r=>r.date===today&&r.status==='confirmee').sort((a,b)=>a.time.localeCompare(b.time))
  const tasks=mine.filter(t=>t.open).flatMap(t=>{
    const pendingDrinks=(t.drinkOrders||[]).filter(d=>!d.served&&own(t.id));
    const totalDrinks=pendingDrinks.reduce((sum,d)=>sum+d.items.reduce((s,i)=>s+(i.qty??1),0),0);
    return [
      ...(totalDrinks>0?[{key:`drink-table-${t.id}`,table:t.id,icon:'Boissons',title:`${totalDrinks} boisson${totalDrinks>1?'s':''} commandée${totalDrinks>1?'s':''}`,drinkGroups:drinkGroupsBySeat(pendingDrinks),action:'Boissons servies ✓',event:MSG.DRINK_SERVED,data:{tableId:t.id}}]:[]),
      ...(t.assistance&&own(t.id)?[{key:`a${t.id}`,table:t.id,title:'Assistance demandée',action:'Assistance effectuée',event:MSG.ASSIST_RESOLVE,data:{tableId:t.id}}]:[]),
      ...COURSES.filter(c=>readyCourse(t,c)&&(!t.service || t.service.category===c)&&!t.service?.finishedAt&&(t.courseHelp?.[c]?.accepted?t.courseHelp[c].to===waiterId:own(t.id))).map(c=>({key:`${t.id}${c}`,table:t.id,title:readyLabel(c),detail:courseItems(t,c).filter(i=>i.status==='pret').length+' plat(s) à récupérer',action:'Confirmer le service',event:MSG.COURSE_SERVED,data:{tableId:t.id,category:c}}))
    ]
  }).sort((a,b)=>{const started=t=>tables.find(x=>x.id===t.table)?.serving?.category===t.data.category;return Number(started(b))-Number(started(a)) || COURSES.indexOf(a.data.category)-COURSES.indexOf(b.data.category) || oldest(a)-oldest(b);function oldest(t){return Math.min(...courseItems(tables.find(x=>x.id===t.table),t.data.category).filter(i=>i.status==='pret').map(i=>i.readyAt||0))}})
  const clearTasks=open.filter(t=>t.service?.finishedAt).map(t=>({id:t.id, category:t.service.category}))
  const helpRequests=[] // Secteur personnel uniquement.
  const waitingArrivals=arrivals.filter(r=>r.tableIds.some(own))
  const reservedToday=waitingArrivals.filter(r=>r.tableIds.some(id=>!open.some(t=>t.id===id)))
  const otherWaiter=3-waiterId
  const disabled=!connected||busy
  const canRelease=t=>[t,...tables.filter(x=>x.id===t.linked)].every(x=>x.items.every(i=>i.status==='servi'))
  function release(t){if(window.confirm(`Libérer la table ${t.id}${t.linked?' et la table '+t.linked:''} après le départ des clients ?`))act(MSG.TABLE_RELEASE,{tableId:t.id})}
  function transfer(id,target){
    if(assignments.find(t=>t.id===id)?.waiterId===Number(target))return
    if(window.confirm(`Confier la table ${id} à ${WAITER_NAMES[target]} ? Les tables associées à un même groupe suivent le transfert.`))
      act(MSG.TABLE_ASSIGN_WAITER,{tableId:id,waiterId:Number(target)},res=>setSuccess(`Table(s) ${res.tableIds.join(', ')} réaffectée(s).`))
  }
  const transferButton=(id)=><button className="waiter-secondary waiter-transfer" disabled={disabled} onClick={()=>transfer(id,otherWaiter)} title={`Confier à ${WAITER_NAMES[otherWaiter]}`}><NavIcon name="transfer"/><span>Confier à {WAITER_NAMES[otherWaiter]}</span></button>
  const bookingCard=r=><article className="waiter-card waiter-booking" key={r.id}>
    <div><h3>{r.time} · {r.name}</h3><p>{r.guests} pers. · Table {r.tableIds.join(' + ')||'—'} · {statusLabel[r.status]||r.status}</p>{r.note&&<p className="booking-note">{r.note}</p>}</div>

    {tab!=='service'&&r.status==='confirmee'&&<ReservationAssignment reservation={r} assignments={assignments} disabled={disabled} onSave={tableIds=>act(MSG.RESA_ASSIGN,{id:r.id,tableIds},()=>setSuccess('Affectation de réservation modifiée.'))}/>}
    {tab==='reservations'&&r.status==='confirmee'&&r.date>=today&&r.tableIds.some(own)&&transferButton(r.tableIds.find(own))}
    {r.status==='confirmee'&&r.date===today&&<div className="waiter-booking-actions">{!r.receptionWaiter?<button disabled={disabled||!r.tableIds.length} onClick={()=>act(MSG.RESA_CLAIM,{id:r.id})}>Recevoir</button>:r.receptionWaiter===waiterId?<><button disabled={disabled||r.tableIds.some(id=>tables.find(t=>t.id===id)?.open)} onClick={()=>act(MSG.RESA_SEAT,{id:r.id},()=>{})}>Installer</button></>:null}</div>}
  </article>
  const navItems=[['service','Notifications'],['tables','Suivi des tables'],['reception','Réception'],['reservations','Réservations'],['clients','Clients'],['history','Historique des notifications']]
  const taskCount=tasks.length+waitingArrivals.length+clearTasks.length
  return <main className="waiter-page waiter-simple waiter-sidebar-layout">
    <nav className="waiter-sidebar" aria-label="Navigation du serveur">
      {navItems.map(([k,l])=><button key={k} className={tab===k?'active':''} aria-label={l} aria-current={tab===k?'page':undefined} title={l} onClick={()=>{setTab(k);setError('');if(k==='reservations')setUnread([])}}><NavIcon name={k}/>{((k==='reservations'&&unread.length)||(k==='service'&&taskCount))>0&&<span className="reservation-badge">{k==='service'?taskCount:unread.length}</span>}</button>)}
    </nav>
    <section className="waiter-main">
    <header className="waiter-head"><span className="waiter-brand">{navItems.find(([k])=>k===tab)?.[1]}</span><div className="waiter-profile"><span>{WAITER_NAMES[waiterId]} · {mine.length} tables</span><ConnectionBadge connected={connected}/></div></header>
    {error&&<p className="waiter-error" role="alert">{error}</p>}
    {success&&!success.startsWith('Clients installés')&&<p className="waiter-success" role="status">{success}</p>}
    {tab==='service'&&<section className="waiter-notification-view"><h2>À faire <span className="waiter-count">{taskCount}</span></h2><div className="waiter-notification-grid">{clearTasks.map(t=><article className="waiter-card waiter-task" key={`clear${t.id}`}><div><small>TABLE {t.id}</small><h3>Débarrasser : {t.category}</h3></div><button disabled={disabled} onClick={()=>act(MSG.COURSE_CLEARED,{tableId:t.id})}>Débarrassée</button></article>)}{helpRequests.map(h=><article className="waiter-card waiter-task" key={`${h.tableId}${h.category}`}><div><h3>Assistance · T{h.tableId}</h3><p>{h.category}</p></div><div><button disabled={disabled} onClick={()=>act(MSG.COURSE_HELP_ANSWER,{...h,accepted:true})}>Accepter</button> <button className="waiter-secondary" disabled={disabled} onClick={()=>act(MSG.COURSE_HELP_ANSWER,{...h,accepted:false})}>Refuser</button></div></article>)}{!tasks.length&&!waitingArrivals.length&&!clearTasks.length&&!helpRequests.length&&<div className="waiter-card">Aucune tâche urgente pour le moment.</div>}{waitingArrivals.map(bookingCard)}{tasks.map(t=>{const table=tables.find(x=>x.id===t.table), c=t.data.category, started=table?.serving?.category===c, pending=table?.courseHelp?.[c]?.accepted===false;return <article className={'waiter-card waiter-task'+(t.icon==='Boissons'?' waiter-task-drinks':'')} key={t.key}><div className="task-info"><span className="task-icon"><NavIcon name={t.icon||c||'reception'}/></span><div><small>TABLE {t.table}</small><h3>{t.title}</h3>{t.drinkGroups?<div className="drink-task-lines">{t.drinkGroups.map((g,i)=><p key={i}>{g.seat?`Place ${g.seat} : `:''}{g.items.map((d,j)=><span key={j}>{j>0?', ':''}{d.qty}× <strong>{d.name}</strong></span>)}</p>)}</div>:t.detail&&<p>{t.detail}</p>}</div></div><div className="task-actions">{false&&c&&own(t.table)&&!started&&!pending&&<button className="waiter-secondary" disabled={disabled||!!table.serving} title="Demander de l'aide" onClick={()=>act(MSG.COURSE_HELP,t.data)}> <NavIcon name="reception"/> Aide</button>}<button disabled={disabled||pending||!!(table?.serving&&!started)} onClick={()=>c?act(started?MSG.COURSE_SERVED:MSG.COURSE_START,t.data):act(t.event,t.data)}>{pending?'Aide demandée':c?(started?'Servi':'Servir'):t.action}</button></div></article>})}
      </div></section>}
    {tab==='history'&&<section className="waiter-history-view">
      <h2>Notifications récentes <span className="waiter-count">{notices.length}</span></h2>
      {!notices.length?<p className="waiter-empty">Aucune notification enregistrée pendant cette session.</p>:<ul className="waiter-history-list">{notices.map(n=><li key={n.id}><time dateTime={new Date(n.at).toISOString()}>{new Date(n.at).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit'})}</time><span>{n.text}</span></li>)}</ul>}
    </section>}
    {tab==='tables'&&<section className="waiter-table-view">
      <h2>En cours <span className="waiter-count">{open.length}</span></h2>
      {!open.length&&<p className="waiter-empty">Aucune table occupée.</p>}
      <div className="waiter-active-grid">{open.map(t=><article className="waiter-card waiter-live-table" key={t.id}>
        <header><div><h3>Table {t.id}</h3>{t.linked&&<small>Liée à la table {t.linked}</small>}</div><span className="waiter-occupied">Occupée</span></header>
        <div className="waiter-progress">{COURSES.map(c=>{const state=courseStatus(t,c);return <div key={c} className={'course-state '+({'Servi':'served','Prêt':'ready','À servir':'ready','Préparation':'cooking','Envoyé':'queued'}[state]||'idle')}><strong>{c}</strong><small>{state}</small></div>})}</div>
        <footer>{transferButton(t.id)}<button disabled={disabled||!canRelease(t)} onClick={()=>release(t)}>Libérer</button></footer>
      </article>)}</div>
      <h2>Réservées aujourd'hui <span className="waiter-count">{reservedToday.length}</span></h2>
      {!reservedToday.length&&<p className="waiter-empty">Aucune réservation à installer.</p>}
      <div className="waiter-active-grid">{reservedToday.map(r=><article className="waiter-card waiter-reserved-table" key={r.id}>
        <div><h3>Table {r.tableIds.join(' + ')}</h3><p>{r.time} · {r.name} · {r.guests} pers.</p></div>
        {transferButton(r.tableIds.find(own))}
      </article>)}</div>
    </section>}
    {tab==='reception'&&<><h2>Accueil</h2><div className="waiter-stats compact">{[[tables.length,'Tables'],[tables.filter(t=>!t.open).length,'Libres'],[tables.filter(t=>t.open).length,'Occupées'],[arrivals.length,'Arrivées du jour']].map(([v,l])=><div key={l}><strong>{v}</strong><span>{l}</span></div>)}</div><button className="active" onClick={()=>setWalk(!walk)}>{walk?'Fermer le formulaire':'+ Sans réservation'}</button>
      {walk&&<form className="waiter-card waiter-form" onSubmit={e=>{e.preventDefault();act(MSG.WALK_IN,form,res=>{setWalk(false);setForm(emptyForm);setSuccess(`Clients installés · Table ${res.tableIds.join(' + ')}`)})}}><h3>Nouvel accueil</h3><label>Nombre de personnes<input type="number" min="1" max={MAX_GUESTS} required value={form.guests} onChange={e=>setForm({...form,guests:Number(e.target.value)})}/></label>{[['name','Nom complet','text'],['email','E-mail','email'],['phone','Téléphone','tel']].map(([k,l,type])=><label key={k}>{l}<input required type={type} value={form[k]} onChange={e=>setForm({...form,[k]:e.target.value})}/></label>)}<p></p><button disabled={disabled}>Installer</button></form>}
      <h2>Arrivées du jour</h2><input placeholder="Nom ou code de réservation" value={bookingQuery} onChange={e=>setBookingQuery(e.target.value)}/><div className="waiter-bookings">{arrivals.filter(r=>`${r.name} ${r.id}`.toLowerCase().includes(bookingQuery.toLowerCase())).map(bookingCard)}</div></>}
    {tab==='reservations'&&<><h2>Réservations</h2>{view!=='live'&&<input aria-label="Date des réservations" type="date" value={day} onChange={e=>{setDay(e.target.value);setMinute(null)}}/>}<nav className="waiter-tabs">{[['list','Liste'],['plan','Planning'],['live','En direct']].map(([k,l])=><button key={k} className={view===k?'active':''} onClick={()=>setView(k)}>{l}</button>)}</nav>
    {view==='list'?<div className="waiter-bookings">{reservations.filter(r=>r.date===day).sort((a,b)=>a.time.localeCompare(b.time)).map(bookingCard)}</div>:<RestaurantPlan tables={assignments} reservations={planReservations} waiterId={waiterId} day={day} live={view==='live'} minute={minute} setMinute={setMinute}/>}</>}
    {tab==='clients'&&<><h2>Clients</h2><input className="waiter-search" placeholder="Rechercher un client" value={query} onChange={e=>setQuery(e.target.value)}/>{contacts.filter(c=>`${c.name} ${c.email} ${c.phone}`.toLowerCase().includes(query.toLowerCase())).map((c,i)=><details className="waiter-card" key={i}><summary><strong>{c.name}</strong> · {c.visits} visite(s)</summary><p>E-mail : {c.email||'Non renseigné'}</p><p>Téléphone : {c.phone||'Non renseigné'}</p><p>{c.reservations} réservation(s) · Dernière date : {c.lastDate||'—'}</p>{c.history?.map(h=><p key={h.id}>{h.date} · {h.time} · {h.guests} pers. · {statusLabel[h.status]||h.status}</p>)}</details>)}</>}
    </section>
  </main>
}
function cryptoId(){return `${Date.now()}-${Math.random()}`}

function RestaurantPlan({tables,reservations,waiterId,day,live,minute,setMinute}) {
 const active=reservations.filter(r=>r.date===day&&['confirmee','installee','terminee'].includes(r.status));
 const first=active.length?Math.min(...active.map(r=>toMinutes(r.time))):720;
 const at=minute??first;
 const allTables=[...tables].sort((a,b)=>a.id-b.id);
 return <section className="waiter-card waiter-global-plan">
   {!live&&<label>Heure : {String(Math.floor(at/60)).padStart(2,'0')}:{String(at%60).padStart(2,'0')}<input type="range" min={Math.min(720,first)} max={1380} step={5} value={at} onChange={e=>setMinute(Number(e.target.value))}/></label>}
   <div className="waiter-plan-heading"><strong>{live?'Salle en direct':'Planning de la salle'} · {allTables.length} tables</strong><small>Mes tables : bordure accentuée</small></div>
   {!allTables.length&&<p className="waiter-empty">En attente des données de la salle.</p>}
   <div className="waiter-table-grid">{allTables.map(t=>{
     const r=active.find(r=>r.tableIds.includes(t.id)&&at>=toMinutes(r.time)&&at<toMinutes(r.time)+MEAL_DURATION);
     const state=live?(t.open?(t.ending?'À libérer':'Occupée'):'Libre'):(r?'Réservée':'Libre');
     return <div key={t.id} className={'plan-table '+(state==='Libre'?'free':state==='À libérer'?'ending':'occupied')+(t.waiterId===waiterId?' mine':'')}><strong>Table {t.id}</strong><small>{state}{live&&t.open?` · ${t.seatLimit} places`:!live&&r?` · ${Math.min(4,Math.max(1,r.guests-r.tableIds.indexOf(t.id)*4))} pers.`:''}</small><small className="plan-owner">{WAITER_NAMES[t.waiterId]}</small></div>
   })}</div>
 </section>
}

function NavIcon({name}){const paths={history:'M3 12a9 9 0 1 1 2.6 6.4M3 12V5m0 7h7M12 7v5l3 2',transfer:'M4 8h15m-4-4 4 4-4 4M20 16H5m4-4-4 4 4 4',tables:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',service:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4',reception:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M19 8v6M16 11h6',reservations:'M3 6h18v15H3zM7 3v6M17 3v6M3 11h18',clients:'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M17 4a4 4 0 0 1 0 8M22 21v-2a4 4 0 0 0-3-4',Boissons:'M5 3h14l-2 18H7zM6 9h12',Entrées:'M3 12h18a9 9 0 0 1-18 0ZM8 8l2-4M13 8l2-4',Plats:'M3 16h18M5 16a7 7 0 0 1 14 0M12 6V4M2 20h20',Desserts:'M4 13h16v8H4zM7 13V9h10v4M12 9V5M12 5l1-2'};return <svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]||paths.service}/></svg>}

function ReservationAssignment({reservation,assignments,disabled,onSave}){
  const [editing,setEditing]=useState(false)
  const [ids,setIds]=useState([])
  if(!editing)return <button className="waiter-secondary" disabled={disabled} onClick={()=>{setIds([...reservation.tableIds]);setEditing(true)}}>Changer les tables</button>
  return <div className="waiter-reassign"><p>Choisissez {reservation.tableIds.length} table(s). Les conflits de réservation sont vérifiés par le serveur.</p>
    {ids.map((id,i)=><select key={i} aria-label={'Table '+(i+1)} value={id} onChange={e=>setIds(old=>old.map((v,j)=>j===i?Number(e.target.value):v))}>
      {assignments.map(t=><option key={t.id} value={t.id} disabled={ids.includes(t.id)&&t.id!==id}>Table {t.id} · {WAITER_NAMES[t.waiterId]}{t.open?' · occupée':''}</option>)}
    </select>)}
    <button disabled={disabled} onClick={()=>{onSave(ids);setEditing(false)}}>Valider</button>
    <button className="waiter-secondary" onClick={()=>setEditing(false)}>Annuler</button>
  </div>
}
