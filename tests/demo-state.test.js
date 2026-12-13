import test from 'node:test'
import assert from 'node:assert/strict'
import { buildDemo, DEMO_IDS } from '../server/demo-state.js'
import { findDish } from '../shared/menu.js'
const empty=(id,open,seatLimit)=>({id,open,seatLimit,clients:[],items:[],drinkOrders:[],linked:null,announced:[],service:null})
test('seven valid independent demo tables',()=>{
 const t=buildDemo(empty,1800000000000)
 assert.deepEqual(Object.keys(t).map(Number),DEMO_IDS)
 assert.equal(t[3].items.every(i=>i.status==='choisi'),true)
 assert.equal(t[3].service,null)
 assert.equal(t[2].service.finishedAt!==null,true)
 assert.equal(t[4].service.category,'Plats')
 assert.equal(t[11].items.filter(i=>findDish(i.dishId).category==='Desserts').every(i=>i.status==='envoye'),true)
 assert.equal(t[12].drinkOrders[0].items.length,2)
 assert.equal(t[13].items.every(i=>i.status==='servi'),true)
 assert.equal(t[13].service.done,true)
 assert.equal(new Set(Object.values(t).flatMap(x=>x.items.map(i=>i.id))).size,Object.values(t).reduce((n,x)=>n+x.items.length,0))
 assert.ok(Object.values(t).every(x=>x.clients.every(c=>c.clientId===null)))
})
