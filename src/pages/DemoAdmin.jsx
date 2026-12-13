import { useState } from 'react'
import { Link } from 'react-router-dom'
import { socket } from '../socket.js'
const rows = [[1,'Entrées servies · plats à anticiper'],[2,'Entrées terminées · débarrassage'],[3,'Commande en cours · place 2 à compléter'],[4,'Plat principal servi'],[11,'Desserts à préparer'],[12,'Entrées à préparer · boissons à servir'],[13,'Repas terminé · addition']]
export default function DemoAdmin() {
  const [token,setToken]=useState(''), [busy,setBusy]=useState(false), [result,setResult]=useState(null)
  function initialize(e) {
    e.preventDefault()
    if (!window.confirm('Réinitialiser les sept tables de démonstration ? Les commandes et associations de ces tables seront remplacées.')) return
    setBusy(true);setResult(null)
    socket.timeout(10000).emit('demo:initialize',{token,confirm:true},(err,res)=>{
      setBusy(false);setResult(err?{error:'Serveur inaccessible ou réponse perdue. Vérifiez les tables avant de réessayer.'}:res)
    })
  }
  return <main style={{maxWidth:760,margin:'32px auto',padding:24,fontFamily:'system-ui',color:'#202a29',background:'#fff',borderRadius:16}}>
    <Link to="/">← COMCLICK</Link><h1>Administration · Démonstration</h1>
    <p>Initialise les sept tables dans des phases différentes. Les autres tables et les réservations restent intactes.</p>
    <table style={{width:'100%',borderCollapse:'collapse'}}><tbody>{rows.map(([id,label])=><tr key={id}><td style={{padding:12,borderBottom:'1px solid #ddd'}}><Link to={'/table/'+id}>Table {id}</Link></td><td style={{padding:12,borderBottom:'1px solid #ddd'}}>{label}</td></tr>)}</tbody></table>
    <form onSubmit={initialize} style={{display:'grid',gap:12,marginTop:24}}><label htmlFor="demo-token">Code admin (COMCLICK_DEMO_TOKEN)</label><input id="demo-token" type="password" autoComplete="off" required value={token} onChange={e=>setToken(e.target.value)} style={{padding:12,border:'1px solid #888',borderRadius:8}}/><button disabled={busy||!token} style={{padding:14,background:'#174d42',color:'white',border:0,borderRadius:8,fontWeight:700}}>{busy?'Initialisation…':'Initialiser le scénario'}</button></form>
    {result&&<p role="status" style={{color:result.ok?'#17663c':'#a32121'}}>{result.ok?'Scénario prêt : tables '+result.tables.join(', ')+'. Actualisez les téléphones déjà liés.':result.error}</p>}
    <p><Link to="/serveur/1">Serveur 1</Link> · <Link to="/serveur/2">Serveur 2</Link> · <Link to="/cuisine/entrees">Entrées</Link> · <Link to="/cuisine/plats">Plats</Link> · <Link to="/cuisine/desserts">Desserts</Link> · <Link to="/app">Réservations</Link></p>
  </main>
}
