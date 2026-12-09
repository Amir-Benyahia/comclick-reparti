import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import * as res from '../server/reservations.js'
import { nextDays, TABLE_ORDER, waiterFor, dateKey } from '../shared/booking.js'
const date=nextDays()[1], time='12:00'
const data={date,time,guests:2,name:'Test Client',phone:'0600000000',placement:'Pas de préférence'}
beforeEach(()=>{res.reservations.length=0;res.waitlist.length=0;for(const k of Object.keys(res.accounts))delete res.accounts[k];res.setAccount('test',{name:data.name,phone:data.phone,email:'test@example.com'})})
test('compte avec e-mail obligatoire',()=>{assert.ok(res.setAccount('bad',{name:'X',phone:'123'}).error);assert.ok(res.create(data,'unknown').error)})
test('confirmation automatique et alternance des 20 tables',()=>{for(const id of TABLE_ORDER){const result=res.create(data,'test');assert.equal(result.resa.status,'confirmee');assert.deepEqual(result.resa.tableIds,[id])}assert.ok(res.create(data,'test').error);assert.equal(res.availability(date,2).midi.slots[0].free,false)})
test('créneaux qui se chevauchent et réutilisation après 90 minutes',()=>{assert.deepEqual(res.create(data,'test').resa.tableIds,[1]);assert.deepEqual(res.create({...data,time:'12:30'},'test').resa.tableIds,[11]);assert.deepEqual(res.create({...data,time:'13:30'},'test').resa.tableIds,[1])})
test('deux tables dans la même zone de serveur',()=>{for(let i=0;i<10;i++){const {resa}=res.create({...data,guests:6},'test');assert.equal(resa.tableIds.length,2);assert.equal(waiterFor(resa.tableIds[0]),waiterFor(resa.tableIds[1]))}assert.ok(res.create({...data,guests:6},'test').error)})
test('préférence de placement et disponibilité cohérentes',()=>{const {resa}=res.create({...data,placement:'Extérieur'},'test');assert.equal(resa.placement,'Extérieur');assert.ok([5,6,13,14,15,16,17,18,19,20].includes(resa.tableIds[0]))})
test('walk-in évite les tables ouvertes et la double installation',()=>{const info={name:'Walk In',phone:'0600000001',email:'walk@example.com',guests:2};const {resa}=res.walkIn(info,[1,11,2]);assert.deepEqual(resa.tableIds,[12]);assert.equal(resa.walkIn,true);assert.ok(res.seat(resa.id));assert.equal(res.seat(resa.id),null);assert.ok(res.walkIn(info,TABLE_ORDER).error)})
test('walk-in évite une table réservée dans les 90 prochaines minutes',()=>{const now=new Date(),date=dateKey(now),time=`${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`;res.reservations.push({id:'other',date,time,status:'confirmee',tableIds:[1],guests:2});const {resa}=res.walkIn({name:'Visitor',phone:'0600000002',email:'visitor@example.com',guests:2},[]);assert.deepEqual(resa.tableIds,[11])})
test('annulation libère le créneau',()=>{const r=res.create(data,'test').resa;res.cancel(r.id);assert.deepEqual(res.create(data,'test').resa.tableIds,[1])})

test('la charge en clients prime sur le nombre de tables',()=>{assert.equal(waiterFor(res.create({...data,guests:4},'test').resa.tableIds[0]),1);assert.equal(waiterFor(res.create({...data,guests:1},'test').resa.tableIds[0]),2);assert.equal(waiterFor(res.create({...data,guests:1},'test').resa.tableIds[0]),2)})
