// Test réel avec Socket.IO : npm ci, arrêter npm run dev, puis node tests/socket-flow.mjs.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { io } from 'socket.io-client'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MSG } from '../shared/messages.js'
import { waiterFor, dateKey, SERVICES, nextDays } from '../shared/booking.js'
const port=process.env.TEST_PORT||31091
const dir=mkdtempSync(join(tmpdir(),'comclick-flow-'))
const server=spawn(process.execPath,['server/index.js'],{env:{...process.env,PORT:port,COMCLICK_CONTACTS_FILE:join(dir,'contacts.json')},stdio:'inherit'})
const clients=[]
const wait=ms=>new Promise(r=>setTimeout(r,ms))
async function until(fn){for(let i=0;i<100;i++){const value=fn();if(value)return value;await wait(30)}throw Error('État attendu non reçu')}
function ask(s,event,data){return new Promise((resolve,reject)=>s.timeout(3000).emit(event,data,(err,result)=>err?reject(err):resolve(result)))}
async function connect(role,tableId,deviceId){const s=io(`http://localhost:${port}`,{autoConnect:false,reconnection:false});clients.push(s);const state={tables:[],reservations:[],contacts:[],device:null,table:null,ready:[]};s.on(MSG.ALL_STATE,v=>state.tables=v);s.on(MSG.WAITER_RESERVATIONS,v=>state.reservations=v);s.on(MSG.WAITER_CONTACTS,v=>state.contacts=v);s.on(MSG.DEVICE_STATE,v=>state.device=v);s.on(MSG.TABLE_STATE,v=>state.table=v);s.on(MSG.DISH_READY,v=>state.ready.push(v));await new Promise((resolve,reject)=>{s.once('connect',resolve);s.once('connect_error',reject);s.connect()});s.emit(MSG.JOIN,{role,tableId,deviceId});return {s,state}}
try {
  // Wait for HTTP start (the first asynchronous check may be pending).
  for(let i=0;i<80;i++){try{if((await fetch(`http://localhost:${port}/api/info`)).ok)break}catch{}await wait(50)}
  const a=await connect('serveur',undefined,1),b=await connect('serveur',undefined,2),k=await connect('cuisine'),app=await connect('app',undefined,'flow-client')
  await until(()=>a.state.tables.length===20&&b.state.tables.length===20&&app.state.device)
  assert.ok((await ask(app.s,MSG.ACCOUNT_SET,{name:'Client Test',phone:'0601234567',email:'client@example.com'})).account)
  const date=nextDays()[1],time=SERVICES.midi.slots[0],booking=await ask(app.s,MSG.RESA_CREATE,{name:'Client Test',phone:'0601234567',date,time,guests:2,placement:'Pas de préférence'})
  assert.equal(booking.resa.status,'confirmee')
  await until(()=>a.state.reservations.some(r=>r.id===booking.resa.id)&&b.state.reservations.some(r=>r.id===booking.resa.id))
  const today=a.state.reservations.find(r=>r.date===dateKey(new Date())&&r.status==='confirmee')
  assert.ok(today)
  assert.ok((await ask(a.s,MSG.RESA_CLAIM,{id:today.id})).ok)
  assert.ok((await ask(b.s,MSG.RESA_CLAIM,{id:today.id})).error)
  assert.ok((await ask(a.s,MSG.RESA_UNCLAIM,{id:today.id})).ok)
  assert.ok((await ask(b.s,MSG.RESA_CLAIM,{id:today.id})).ok)
  assert.ok((await ask(b.s,MSG.RESA_UNCLAIM,{id:today.id})).ok)
  const arrival=await ask(a.s,MSG.WALK_IN,{name:'Walk In Test',phone:'0601234568',email:'walk@example.com',guests:2})
  assert.ok(arrival.ok,JSON.stringify(arrival));const tid=arrival.tableIds[0],owner=waiterFor(tid)===1?a:b,other=owner===a?b:a
  await until(()=>owner.state.tables.find(t=>t.id===tid&&t.open)&&other.state.tables.find(t=>t.id===tid&&t.open))
  const table=await connect('table',tid)
  await until(()=>table.state.table?.open)
  assert.ok((await ask(table.s,MSG.ASSIST_REQUEST,{tableId:tid})).ok)
  assert.ok((await ask(other.s,MSG.ASSIST_RESOLVE,{tableId:tid})).error)
  assert.ok((await ask(owner.s,MSG.ASSIST_RESOLVE,{tableId:tid})).ok)
  table.s.emit(MSG.SEAT_OPEN,{tableId:tid,seat:1})
  for(const dishId of ['burrata','risotto','fondant'])table.s.emit(MSG.ORDER_ADD,{tableId:tid,seat:1,dishId})
  table.s.emit(MSG.SEAT_VALIDATE,{tableId:tid,seat:1,validated:true})
  table.s.emit(MSG.ORDER_SEND,{tableId:tid})
  const sent=await until(()=>{const t=k.state.tables.find(t=>t.id===tid);return t?.items.length===3&&t.items.every(i=>i.status==='envoye')&&t.items})
  assert.ok((await ask(owner.s,MSG.TABLE_RELEASE,{tableId:tid})).error)
  for(const [index,category] of ['Entrées','Plats','Desserts'].entries()){
    const itemId=sent[index].id
    k.s.emit(MSG.TICKET_START,{tableId:tid,itemId})
    await until(()=>owner.state.tables.find(t=>t.id===tid)?.items.some(i=>i.id===itemId&&i.status==='preparation'))
    k.s.emit(MSG.TICKET_READY,{tableId:tid,itemId})
    await until(()=>owner.state.ready.some(i=>i.itemId===itemId))
    assert.ok(!other.state.ready.some(i=>i.itemId===itemId))
    assert.ok((await ask(other.s,MSG.COURSE_SERVED,{tableId:tid,category})).error)
    assert.ok((await ask(owner.s,MSG.COURSE_SERVED,{tableId:tid,category})).ok)
  }
  assert.ok((await ask(owner.s,MSG.TABLE_RELEASE,{tableId:tid})).ok)
  await until(()=>a.state.tables.find(t=>t.id===tid&&!t.open)&&b.state.tables.find(t=>t.id===tid&&!t.open)&&table.state.table?.open===false)
  await until(()=>a.state.contacts.some(c=>c.email==='walk@example.com'&&c.visits===1&&c.history.some(h=>h.status==='terminee')))
  console.log('OK : réservation, accueil exclusif, walk-in, assistance, trois postes, service ciblé, libération, contacts.')
} finally {for(const s of clients)s.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))};rmSync(dir,{recursive:true,force:true})}
