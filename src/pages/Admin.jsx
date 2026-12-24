import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { socket, useJoin, useMessage } from '../socket.js'
import { MSG } from '../../shared/messages.js'
import { MENU, DRINKS, CATEGORIES, findDish } from '../../shared/menu.js'
import ConnectionBadge from '../components/ConnectionBadge.jsx'
import './admin.css'

const statuses = [['choisi','Choisi (non envoyé)'],['envoye','Envoyé'],['preparation','En préparation'],['pret','Prêt'],['servi','Servi']]
const names={1:'Alexis',2:'Hugo'}
const emptyCourses=()=>Object.fromEntries(CATEGORIES.map(c=>[c,{dishId:'',status:'envoye'}]))
export default function Admin(){
  const [tables,setTables]=useState([]),[assignments,setAssignments]=useState([])
  const [token,setToken]=useState(''),[authorized,setAuthorized]=useState(false),[busy,setBusy]=useState(false)
  const [selected,setSelected]=useState(1),[seats,setSeats]=useState(4),[courses,setCourses]=useState(emptyCourses),[drinkId,setDrinkId]=useState(''),[drinkServed,setDrinkServed]=useState(false)
  const [error,setError]=useState(''),[notice,setNotice]=useState('')
  useMessage(MSG.ALL_STATE,setTables)
  useMessage(MSG.WAITER_ASSIGNMENTS,setAssignments)
  const connected=useJoin('admin')
  useEffect(()=>{if(!connected){setAuthorized(false);setTables([]);setAssignments([])}},[connected])
  const table=tables.find(t=>t.id===selected)
  const assignment=assignments.find(t=>t.id===selected)
  function act(event,data,done){
    setBusy(true);setError('');setNotice('')
    socket.timeout(5000).emit(event,data,(err,result)=>{
      setBusy(false)
      if(err||result?.error)return setError(result?.error||'Le serveur ne répond pas.')
      done?.(result)
    })
  }
  function login(e){e.preventDefault();act(MSG.ADMIN_LOGIN,{token},()=>setAuthorized(true))}
  function initialize(e){
    e.preventDefault()
    act(MSG.ADMIN_INIT,{tableId:selected,seats,courses:Object.values(courses).filter(c=>c.dishId),drinkId,drinkServed},()=>setNotice('Table initialisée.'))
  }
  function forceClose(){
    if(!window.confirm(`Fermer la table ${selected}${table.linked?' et la table '+table.linked:''} ? Les commandes en cours, les clients et les boissons seront effacés.`))return
    act(MSG.ADMIN_CLOSE,{tableId:selected},()=>setNotice('Table fermée.'))
  }
  const disabled=!connected||busy
  return <main className="admin-page">
    <header className="admin-header"><div><Link to="/">COMCLICK</Link><h1>Administration</h1></div><ConnectionBadge connected={connected}/></header>
    {error&&<p role="alert" className="admin-error">{error}</p>}
    {notice&&<p role="status" className="admin-notice">{notice}</p>}
    {!authorized?<form className="admin-panel admin-login" onSubmit={login}><h2>Accès de démonstration</h2><label>Code administrateur<input type="password" autoComplete="current-password" value={token} onChange={e=>setToken(e.target.value)} placeholder="Vide en local si aucun code configuré"/></label><button disabled={disabled}>Ouvrir la console</button></form>:<>
      <section className="admin-summary"><strong>{tables.filter(t=>t.open).length} / {tables.length} tables ouvertes</strong><span>Choisissez une table pour consulter ou initialiser son état.</span></section>
      <div className="admin-layout">
        <section className="admin-panel"><h2>Plan des tables</h2><div className="admin-table-grid">{tables.map(t=><button key={t.id} aria-pressed={selected===t.id} className={`admin-table ${t.open?'occupied':'free'} ${selected===t.id?'selected':''}`} onClick={()=>{setSelected(t.id);setError('');setNotice('')}}><strong>{t.id}</strong><span>{t.open?'Occupée':'Libre'}</span><small>{names[assignments.find(a=>a.id===t.id)?.waiterId]||'—'}</small></button>)}</div></section>
        {table&&<section className="admin-panel">
          <div className="admin-panel-heading"><h2>Table {selected}</h2><Link to={`/table/${selected}`} target="_blank" rel="noreferrer">Ouvrir l'écran ↗</Link></div>
          <label>Serveur affecté<select disabled={disabled||!assignment} value={assignment?.waiterId||1} onChange={e=>{const target=Number(e.target.value);if(window.confirm('Réaffecter cette table et les tables associées au même groupe ?'))act(MSG.TABLE_ASSIGN_WAITER,{tableId:selected,waiterId:target},()=>setNotice('Affectation modifiée.'))}}><option value="1">Alexis</option><option value="2">Hugo</option></select></label>
          {table.open?<><p>{table.seatLimit} places · {table.clients.length} clients · {table.items.length} plats</p><div className="admin-courses">{CATEGORIES.map(c=><div key={c}><strong>{c}</strong>{table.items.filter(i=>findDish(i.dishId)?.category===c).map(i=><small key={i.id}>Place {i.seat} · {findDish(i.dishId)?.name} · {statuses.find(([s])=>s===i.status)?.[1]}</small>)}</div>)}</div><button className="admin-danger" disabled={disabled} onClick={forceClose}>Forcer la fermeture</button></>:<form onSubmit={initialize} className="admin-form">
            <label>Nombre de places<select value={seats} onChange={e=>setSeats(Number(e.target.value))}>{[1,2,3,4].map(n=><option key={n}>{n}</option>)}</select></label>
            <h3>État initial (facultatif)</h3><p>Sans plat ni boisson, la table démarre vide. Sinon, le plat choisi est ajouté à chaque place.</p>
            {CATEGORIES.map(c=><div className="admin-course" key={c}><label>{c}<select value={courses[c].dishId} onChange={e=>setCourses(old=>({...old,[c]:{...old[c],dishId:e.target.value}}))}><option value="">Aucun</option>{MENU.filter(d=>d.category===c).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label><label>Statut<select disabled={!courses[c].dishId} value={courses[c].status} onChange={e=>setCourses(old=>({...old,[c]:{...old[c],status:e.target.value}}))}>{statuses.map(([s,l])=><option key={s} value={s}>{l}</option>)}</select></label></div>)}
            <div className="admin-course"><label>Boissons<select value={drinkId} onChange={e=>setDrinkId(e.target.value)}><option value="">Aucune</option>{DRINKS.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label><label>Statut<select disabled={!drinkId} value={drinkServed?'servi':'pret'} onChange={e=>setDrinkServed(e.target.value==='servi')}><option value="pret">À servir</option><option value="servi">Servi</option></select></label></div>
            <button disabled={disabled}>Initialiser la table</button>
          </form>}
        </section>}
      </div>
    </>}
  </main>
}
