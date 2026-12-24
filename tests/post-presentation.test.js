import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { io } from 'socket.io-client'
import { MSG } from '../shared/messages.js'
import { nextDays } from '../shared/booking.js'
import { tableLayout } from '../shared/tableLayout.js'
import { canSendGroup, isOpenShare, shareOf } from '../shared/rules.js'

test('géométrie stable : deux emplacements par rangée, chaque place active une fois',()=>{
  for(let n=1;n<=4;n++){
    const {top,bottom}=tableLayout(n)
    assert.equal(top.length,2);assert.equal(bottom.length,2)
    assert.deepEqual([...top,...bottom].filter(Boolean).sort(),Array.from({length:n},(_,i)=>i+1))
  }
})
test('un partage est réservé à deux personnes et ne part pas tant que la moitié est libre',()=>{
  const item={status:'choisi',sharedWith:[1]}
  const table={items:[item],clients:[{seat:1,validated:true},{seat:2,validated:true}]}
  assert.equal(isOpenShare(item),true)
  assert.equal(canSendGroup([table]),false)
  assert.equal(shareOf(item,1,14),7)
  item.sharedWith.push(2)
  assert.equal(canSendGroup([table]),true)
  assert.equal(shareOf(item,2,14),7)
})
test('Socket.IO : administration, deux serveurs, partage et fermeture forcée', {timeout:20000}, async()=>{
  const dir=mkdtempSync(join(tmpdir(),'comclick-post-'))
  const port=Number(process.env.TEST_PORT)||31096
  const server=spawn(process.execPath,['server/index.js'],{env:{...process.env,PORT:String(port),COMCLICK_ADMIN_TOKEN:'test-token',COMCLICK_CONTACTS_FILE:join(dir,'contacts.json'),COMCLICK_RESERVATIONS_FILE:join(dir,'reservations.json')},stdio:'inherit'})
  const sockets=[]
  const wait=ms=>new Promise(r=>setTimeout(r,ms))
  const until=async fn=>{for(let i=0;i<120;i++){const value=fn();if(value)return value;await wait(25)}throw Error('État attendu non reçu')}
  const ask=(s,event,data)=>new Promise((resolve,reject)=>s.timeout(3000).emit(event,data,(err,result)=>err?reject(err):resolve(result)))
  async function connect(role,tableId,deviceId){
    const s=io(`http://127.0.0.1:${port}`,{autoConnect:false,reconnection:false,transports:['websocket']});sockets.push(s)
    const state={tables:[],assignments:[],reservations:[],plan:[],table:null}
    s.on(MSG.ALL_STATE,v=>state.tables=v)
    s.on(MSG.WAITER_ASSIGNMENTS,v=>state.assignments=v)
    s.on(MSG.WAITER_RESERVATIONS,v=>state.reservations=v)
    s.on(MSG.WAITER_PLAN_RESERVATIONS,v=>state.plan=v)
    s.on(MSG.TABLE_STATE,v=>state.table=v)
    await new Promise((resolve,reject)=>{s.once('connect',resolve);s.once('connect_error',reject);s.connect()})
    s.emit(MSG.JOIN,{role,tableId,deviceId})
    return {s,state}
  }
  try{
    // Le premier test HTTP peut être asynchrone : attendre explicitement l'écoute.
    for(let i=0;i<80;i++){try{if((await fetch(`http://127.0.0.1:${port}/api/info`)).ok)break}catch{}await wait(30)}
    const admin=await connect('admin'),a=await connect('serveur',undefined,1),b=await connect('serveur',undefined,2)
    assert.ok((await ask(admin.s,MSG.ADMIN_LOGIN,{token:'incorrect'})).error)
    assert.ok((await ask(a.s,MSG.ADMIN_INIT,{tableId:1,seats:3})).error)
    assert.ok((await ask(admin.s,MSG.ADMIN_LOGIN,{token:'test-token'})).ok)
    await until(()=>admin.state.tables.length===20&&a.state.tables.length===10&&b.state.tables.length===10)
    await until(()=>a.state.assignments.length===20&&b.state.assignments.length===20)
    assert.ok((await ask(a.s,MSG.TABLE_ASSIGN_WAITER,{tableId:2,waiterId:2})).error,'Une table libre ne peut pas être transférée par un serveur')
    assert.ok((await ask(admin.s,MSG.ADMIN_INIT,{tableId:1,seats:3,courses:[{dishId:'burrata',status:'servi'},{dishId:'risotto',status:'preparation'}]})).ok)
    await until(()=>a.state.tables.find(t=>t.id===1&&t.open&&t.service?.servedAt))
    await until(()=>[a,b].every(w=>w.state.assignments.some(t=>t.id===1&&t.open&&t.seatLimit===3)))
    assert.ok(!b.state.tables.some(t=>t.id===1))
    assert.ok((await ask(a.s,MSG.TABLE_RELEASE,{tableId:1})).error)
    assert.ok((await ask(b.s,MSG.TABLE_ASSIGN_WAITER,{tableId:1,waiterId:2})).error,'Un serveur ne prend pas une table de son collègue')
    assert.ok((await ask(a.s,MSG.TABLE_ASSIGN_WAITER,{tableId:1,waiterId:2})).ok)
    await until(()=>!a.state.tables.some(t=>t.id===1)&&b.state.tables.some(t=>t.id===1&&t.open))
    await until(()=>[a,b].every(w=>w.state.assignments.some(t=>t.id===1&&t.waiterId===2)))
    assert.ok((await ask(admin.s,MSG.ADMIN_CLOSE,{tableId:1})).ok)
    await until(()=>b.state.tables.some(t=>t.id===1&&!t.open))
    await until(()=>[a,b].every(w=>w.state.assignments.some(t=>t.id===1&&!t.open)))
    assert.ok((await ask(admin.s,MSG.ADMIN_INIT,{tableId:1,seats:3,courses:[]})).ok)
    const table=await connect('table',1),p1=await connect('mobile',1),p2=await connect('mobile',1),p3=await connect('mobile',1)
    await until(()=>table.state.table?.open)
    for(const [p,seat] of [[p1,1],[p2,2],[p3,3]]) assert.equal((await ask(p.s,MSG.CLIENT_JOIN,{tableId:1,seat,clientId:'client-'+seat})).seat,seat)
    p1.s.emit(MSG.SHARE_PROPOSE,{tableId:1,clientId:'client-1',dishId:'burrata'})
    const share=await until(()=>table.state.table.items.find(isOpenShare))
    table.s.emit(MSG.SHARE_JOIN,{tableId:1,seat:2,itemId:share.id})
    await until(()=>table.state.table.items[0]?.sharedWith.length===2)
    table.s.emit(MSG.SHARE_JOIN,{tableId:1,seat:3,itemId:share.id})
    await wait(100)
    assert.deepEqual(table.state.table.items[0].sharedWith,[1,2])
    table.s.emit(MSG.SHARE_LEAVE,{tableId:1,seat:2,itemId:share.id})
    await until(()=>isOpenShare(table.state.table.items[0]))
    table.s.emit(MSG.SHARE_JOIN,{tableId:1,seat:3,itemId:share.id})
    await until(()=>table.state.table.items[0]?.sharedWith.includes(3))
    for(const seat of [1,2,3])table.s.emit(MSG.SEAT_VALIDATE,{tableId:1,seat,validated:true})
    table.s.emit(MSG.ORDER_SEND,{tableId:1})
    await until(()=>table.state.table.items[0]?.status==='envoye')
    assert.ok((await ask(admin.s,MSG.ADMIN_CLOSE,{tableId:1})).ok)
    await until(()=>table.state.table.open===false)
    assert.equal(table.state.table.items.length,0)
    const app=await connect('app',undefined,'booking-test')
    const booking=await ask(app.s,MSG.RESA_CREATE,{name:'Test',phone:'0601230001',date:nextDays()[1],time:'12:00',guests:2})
    assert.equal(booking.resa.status,'confirmee')
    const source=await until(()=>a.state.reservations.some(r=>r.id===booking.resa.id)?a:b.state.reservations.some(r=>r.id===booking.resa.id)?b:null)
    const target=source===a?b:a
    const bookedId=booking.resa.tableIds[0], targetId=source===a?2:1
    await until(()=>[a,b].every(w=>w.state.plan.some(r=>r.date===booking.resa.date&&r.time===booking.resa.time&&r.tableIds.includes(bookedId))))
    for(const w of [a,b])assert.ok(w.state.plan.every(r=>!('name' in r)&&!('phone' in r)))
    assert.ok((await ask(source.s,MSG.TABLE_ASSIGN_WAITER,{tableId:bookedId,waiterId:targetId})).ok,'Une table réservée peut être confiée à son collègue')
    await until(()=>target.state.reservations.some(r=>r.id===booking.resa.id&&r.tableIds[0]===bookedId)&&!source.state.reservations.some(r=>r.id===booking.resa.id))
    assert.ok((await ask(target.s,MSG.TABLE_ASSIGN_WAITER,{tableId:bookedId,waiterId:3-targetId})).ok)
    await until(()=>source.state.reservations.some(r=>r.id===booking.resa.id))
    const newId=target.state.assignments.find(t=>t.waiterId===targetId&&!t.open).id
    assert.ok((await ask(source.s,MSG.RESA_ASSIGN,{id:booking.resa.id,tableIds:[newId]})).error===undefined)
    await until(()=>target.state.reservations.some(r=>r.id===booking.resa.id&&r.tableIds[0]===newId)&&!source.state.reservations.some(r=>r.id===booking.resa.id))
    await until(()=>[a,b].every(w=>w.state.plan.some(r=>r.date===booking.resa.date&&r.time===booking.resa.time&&r.tableIds.includes(newId))))
  }finally{for(const s of sockets)s.close();if(server.exitCode===null){server.kill();await new Promise(r=>server.once('exit',r))}rmSync(dir,{recursive:true,force:true})}
})
