// Fixture indépendante du scénario CLI de Hiba. Aucun compte ou réservation créé.
import { findDish, findDrink } from '../shared/menu.js'
export const DEMO_IDS = [1, 2, 3, 4, 11, 12, 13]
const menus = {
  1: [['burrata','boeuf','fondant'], ['burrata','boeuf','fondant']],
  2: [['tartare','risotto','tarte'], ['tartare','risotto','tarte']],
  3: [['burrata','risotto','tarte'], []],
  4: [['veloute','bar','pavlova'], ['burrata','boeuf','fondant']],
  11: [['carpaccio','poulet','tiramisu'], ['chevre','pates','cremebrulee']],
  12: [['veloute','bar','pavlova'], ['veloute','bar','pavlova']],
  13: [['burrata','risotto','tarte'], ['veloute','bar','pavlova']],
}
export function buildDemo(emptyTable, now = Date.now()) {
  let sequence = 0
  const result = {}
  for (const id of DEMO_IDS) {
    const t = emptyTable(id, true, 2)
    t.demo = true
    for (const seat of [1,2]) {
      t.clients.push({seat, validated:false, clientId:null, diets:[], allergies:'', editing:null, paid:false, picks:[]})
      for (const dishId of menus[id][seat-1]) {
        const dish = findDish(dishId)
        if (!dish) throw new Error('Plat inconnu : '+dishId)
        const category = dish.category
        const served = id===13 || ([4,11].includes(id) && category==='Entrées') || (id===11 && category==='Plats') || ([1,2].includes(id) && category==='Entrées') || (id===4 && category==='Plats')
        const item = {id:now + (++sequence)/100, dishId, seat, status:id===3?'choisi':served?'servi':'envoye', mods:null, request:null}
        if (id!==3) item.sentAt=now-12*60000
        if (served) {item.startedAt=now-10*60000;item.readyAt=now-5*60000}
        t.items.push(item)
      }
    }
    if (id!==3) t.service={category:id===11?'Desserts':id===4?'Plats':id===13?null:'Entrées',servedAt:[1,2,4].includes(id)?now-3*60000:null,finishedAt:id===2?now-60000:null,...(id===13?{done:true}:{})}
    if (id===12) t.drinkOrders.push({id:`demo-${now}`,at:now-60000,served:false,items:['citronnade','eau-gazeuse'].map((drinkId,i)=>{const d=findDrink(drinkId);if(!d)throw new Error('Boisson inconnue');return {drinkId,name:d.name,price:d.price,qty:1,seat:i+1}})})
    result[id]=t
  }
  return result
}
