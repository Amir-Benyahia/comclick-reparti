// Serveur temps réel de COMCLICK.
// Il garde l'état de toutes les tables. Les écrans ne font qu'afficher ce qu'il envoie.
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:http'
import { networkInterfaces } from 'node:os'
import { Server } from 'socket.io'
import { findDish, findDrink } from '../shared/menu.js'
import { MSG, EDIT_DELAY_MS } from '../shared/messages.js'
import { canSendGroup, canValidate, isPending, isOpenShare } from '../shared/rules.js'
import { TABLES, waiterFor, assignWaiter, dateKey } from '../shared/booking.js'
import * as resas from './reservations.js'
import { restoreAccounts, syncContacts, listContacts } from './contacts.js'

const PORT = Number(process.env.PORT) || 3001
const SEATS = 4
const COURSES = ['Entrées', 'Plats', 'Desserts']
const courseOf = item => findDish(item.dishId)?.category
const orderedCourses = table => COURSES.filter(c => table.items.some(i => i.status !== 'choisi' && courseOf(i) === c))
const activeCourse = table => table.service?.category ?? orderedCourses(table)[0]


// ---------- L'état ----------
// Une table : { id, open, clients, items, linked, announced, seatLimit }
//   linked    : la table couplée avec elle pour un groupe de 5 à 8, ou null
//   announced : les régimes donnés à la réservation (privé, pour la cuisine)
// Un client : { seat, validated, clientId (téléphone lié ou null), diets, allergies, editing, paid, picks }
//   picks : les plats présélectionnés sur le téléphone, montrés dans sa zone sur la table
// Un plat :   { id, dishId, seat, status, mods, request, sharedWith }
//   sharedWith : pour un plat à partager, les places qui le partagent (le prix est divisé)
//   status  : choisi -> envoye -> preparation -> pret -> servi
//   request : la demande de modification { mods, status, deadline }
//             status : serveur (le serveur doit répondre), en_attente (transmise à la cuisine),
//                      acceptee, refusee, expiree
const tables = {}
function emptyTable(id, open = false, seatLimit = SEATS) {
  return { id, open, seatLimit, clients: [], items: [], drinkOrders: [], linked: null, announced: [], service: null }
}
for (let id = 1; id <= TABLES; id++) tables[id] = emptyTable(id)
restoreAccounts(resas.accounts)
resas.seed()
const reservationFile = process.env.COMCLICK_RESERVATIONS_FILE || fileURLToPath(new URL('../data/reservations.json', import.meta.url))
try {
  const saved = JSON.parse(readFileSync(reservationFile,'utf8'))
  resas.reservations.push(...(saved.reservations || []).map(r=>r.status==='installee'?{...r,status:'terminee'}:{...r,receptionWaiter:null}))
  resas.waitlist.push(...(saved.waitlist || []))
  for(const [id,owner] of Object.entries(saved.waiterAssignments||{})) if(tables[id]&&[1,2].includes(owner))assignWaiter(id,owner)
} catch(e) { if(e.code!=='ENOENT') console.error('Réservations non restaurées:',e.message) }
function saveReservations(){
  mkdirSync(dirname(reservationFile),{recursive:true})
  writeFileSync(reservationFile+'.tmp',JSON.stringify({reservations:resas.reservations,waitlist:resas.waitlist,waiterAssignments:Object.fromEntries(Object.keys(tables).map(id=>[id,waiterFor(id)]))},null,2),{mode:0o600})
  renameSync(reservationFile+'.tmp',reservationFile)
}

const reviews = []

// La table et celle qui lui est couplée.
function groupOf(table) {
  return [table, tables[table.linked]].filter(Boolean)
}

// ---------- Petit serveur HTTP ----------
// /api/info donne l'adresse IP du PC, pour que la table fabrique des QR codes
// que le téléphone peut ouvrir (localhost ne marche pas depuis un téléphone).
const http = createServer((req, res) => {
  if (req.url === '/api/info') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ ip: localIp() }))
    return
  }
  res.writeHead(404)
  res.end()
})

const io = new Server(http, { cors: { origin: '*' } })

// ---------- Envoi de l'état ----------
// La table et les téléphones reçoivent leur table, sans les régimes ni les allergies :
// ce sont des données privées, seule la cuisine les voit.
// Ils reçoivent aussi un résumé du groupe quand deux tables sont couplées.
// Le personnel reçoit tout.
function publicTable(table) {
  const group = groupOf(table)
  const clients = group.flatMap((t) => t.clients)
  return {
    ...table,
    announced: undefined,
    clients: table.clients.map(({ diets, allergies, ...rest }) => rest),
    group: {
      tableIds: group.map((t) => t.id),
      clients: clients.length,
      validated: clients.filter((c) => c.validated).length,
      paid: clients.filter((c) => c.paid).length,
      roundOpen: group.some((t) => t.items.some((i) => i.status === 'choisi')),
      ready: canSendGroup(group),
    },
  }
}

// Envoie une table (et sa table couplée) à tous ceux qui la regardent.
function sendTable(tableId) {
  for (const t of groupOf(tables[tableId])) {
    io.to('table:' + t.id).emit(MSG.TABLE_STATE, publicTable(t))
  }
  io.to('cuisine').to('reception').to('admin').emit(MSG.ALL_STATE, Object.values(tables))
  for (const id of [1, 2]) io.to('serveur:' + id).emit(MSG.ALL_STATE, Object.values(tables).filter(t => waiterFor(t.id) === id))
  sendAssignments()
}

// Vue commune en lecture seule : pas de commandes, de clients ou de données alimentaires.
function assignmentState() {
  return Object.values(tables).map(t => ({
    id:t.id, waiterId:waiterFor(t.id), open:t.open, linked:t.linked,
    seatLimit:t.seatLimit,
    ending:t.open&&t.items.length>0&&t.items.every(i=>i.status==='servi'),
  }))
}
function planReservations() {
  return resas.reservations
    .filter(r=>['confirmee','installee','terminee'].includes(r.status))
    .map(({date,time,guests,tableIds,status})=>({date,time,guests,tableIds,status}))
}
function sendAssignments() { io.to('serveur').to('admin').emit(MSG.WAITER_ASSIGNMENTS, assignmentState()) }

function waiterReservations() {
  return resas.reservations.map(({id, name, date, time, guests, placement, tableIds, status, walkIn, arrivedAt, receptionWaiter, note}) => ({id, name, date, time, guests, placement, tableIds, status, walkIn, arrivedAt, receptionWaiter, note}))
}

function contacts() { return listContacts(resas.accounts, resas.reservations) }
function reservationsForWaiter(id) {
  return waiterReservations().filter(r => r.tableIds.some(tableId => waiterFor(tableId) === id))
}
function contactsForWaiter(id) {
  return contacts().filter(c => c.history?.some(h => resas.reservations.some(r =>
    r.id === h.id && r.tableIds.some(t => waiterFor(t) === id))))
}
function sendReservations() {
  try { saveReservations() } catch(e) { console.error("Échec de sauvegarde des réservations:",e.message) }
  syncContacts(resas.accounts, resas.reservations)
  io.to('serveur').emit(MSG.WAITER_PLAN_RESERVATIONS, planReservations())
  for (const id of [1, 2]) {
    io.to('serveur:' + id).emit(MSG.WAITER_RESERVATIONS, reservationsForWaiter(id))
    io.to('serveur:' + id).emit(MSG.WAITER_CONTACTS, contactsForWaiter(id))
  }
  io.to('reception').emit(MSG.RESA_LIST, {
    reservations: resas.reservations,
    waitlist: resas.waitlist,
    reviews,
  })
}

// L'appli d'un téléphone reçoit son compte, ses réservations et sa liste d'attente dès qu'ils changent.
function sendDevice(deviceId) {
  if (deviceId) io.to('app:' + deviceId).emit(MSG.DEVICE_STATE, resas.forDevice(deviceId))
}

function getClient(table, seat) {
  return table?.clients.find((c) => c.seat === seat)
}

// Ouvre la zone d'une place si elle ne l'est pas déjà.
function openSeat(table, seat) {
  let client = getClient(table, seat)
  if (!client) {
    client = { seat, validated: false, clientId: null, diets: [], allergies: '', editing: null, paid: false, picks: [] }
    table.clients.push(client)
  }
  return client
}

function unlink(table) {
  const other = tables[table.linked]
  if (other) other.linked = null
  table.linked = null
  return other
}

// ---------- Connexions ----------
io.on('connection', (socket) => {
  socket.on(MSG.JOIN, ({ role, tableId, deviceId }) => {
    // Un navigateur ne conserve pas les anciens salons lorsqu'il change d'écran.
    for (const room of socket.rooms) if (room !== socket.id) socket.leave(room)
    socket.data.deviceId = undefined
    socket.data.waiterId = role === 'serveur' ? (Number(deviceId) === 2 ? 2 : 1) : null
    if (role === 'table' || role === 'mobile') {
      socket.join('table:' + tableId)
      if (tables[tableId]) socket.emit(MSG.TABLE_STATE, publicTable(tables[tableId]))
    } else if (role === 'invite') {
      // Un invité qui ouvre le lien partagé : il pose juste des questions.
    } else if (role === 'app') {
      // L'appli téléphone hors du restaurant : chaque téléphone a son salon.
      socket.data.deviceId = deviceId
      socket.join('app:' + deviceId)
      sendDevice(deviceId)
    } else if (['serveur','cuisine','reception'].includes(role)) {
      socket.join('staff')
      socket.join(role)
      socket.emit(MSG.ALL_STATE, role === 'serveur'
        ? Object.values(tables).filter(t => waiterFor(t.id) === socket.data.waiterId)
        : Object.values(tables))
      if (role === 'reception') sendReservations()
      if (role === 'serveur') { socket.join('serveur:' + socket.data.waiterId); socket.emit(MSG.WAITER_ASSIGNMENTS, assignmentState()); socket.emit(MSG.WAITER_PLAN_RESERVATIONS, planReservations()); socket.emit(MSG.WAITER_RESERVATIONS, reservationsForWaiter(socket.data.waiterId)); socket.emit(MSG.WAITER_CONTACTS, contactsForWaiter(socket.data.waiterId)) }
    }
    console.log(`[join] ${role}${tableId ? ' table ' + tableId : ''}`)
  })

  // ----- Réception : gestion physique des tables -----
  socket.on(MSG.TABLE_OPEN, ({ tableId }) => {
    if (!socket.rooms.has('reception')) return
    if (!tables[tableId] || tables[tableId].open) return
    tables[tableId] = emptyTable(tableId, true)
    sendTable(tableId)
  })

  socket.on(MSG.TABLE_CLOSE, ({ tableId }) => {
    if (!socket.rooms.has('reception')) return
    if (!tables[tableId]) return
    const other = unlink(tables[tableId])
    tables[tableId] = emptyTable(tableId)
    sendTable(tableId)
    if (other) sendTable(other.id)
  })

  // Deux tables de 4 couplées pour un groupe de 5 à 8 : une seule commande, un seul envoi.
  socket.on(MSG.TABLE_LINK, ({ tableId, otherId }) => {
    const a = tables[tableId]
    const b = tables[otherId]
    if (!socket.rooms.has('reception') || !a?.open || !b?.open || a === b || a.linked || b.linked || waiterFor(a.id)!==waiterFor(b.id)) return
    a.linked = b.id
    b.linked = a.id
    sendTable(a.id)
  })

  socket.on(MSG.TABLE_UNLINK, ({ tableId }) => {
    const table = tables[tableId]
    if (!socket.rooms.has('reception') || !table?.linked) return
    const other = unlink(table)
    sendTable(table.id)
    sendTable(other.id)
  })

  // ----- Réception : traitement des demandes de réservation -----
  socket.on(MSG.RESA_ACCEPT, ({ id, tableIds }, reply) => {
    if (!socket.rooms.has('reception')) return reply?.({error:'Accès réservé à la réception historique.'})
    const res = resas.accept(id, tableIds ?? [])
    reply?.({ error: res.error, resa: res.resa })
    if (res.resa) {
      sendReservations()
      sendDevice(res.resa.deviceId)
    }
  })

  socket.on(MSG.RESA_REFUSE, ({ id, reason }, reply) => {
    if (!socket.rooms.has('reception')) return reply?.({error:'Accès réservé à la réception historique.'})
    const res = resas.refuse(id, reason)
    reply?.({ error: res.error, resa: res.resa })
    if (res.resa) {
      sendDevice(res.resa.deviceId)
      for (const w of resas.checkWaitlist(res.resa.date)) sendDevice(w.deviceId)
      sendReservations()
    }
  })

  socket.on(MSG.RESA_PROPOSE, ({ id, date, time, placement, note }, reply) => {
    if (!socket.rooms.has('reception')) return reply?.({error:'Accès réservé à la réception historique.'})
    const res = resas.proposeAlternative(id, { date, time, placement, note })
    reply?.({ error: res.error, resa: res.resa })
    if (res.resa) {
      sendReservations()
      sendDevice(res.resa.deviceId)
    }
  })

  // Réattribution de tables sur une réservation confirmée.
  socket.on(MSG.RESA_ASSIGN, ({ id, tableIds }, reply) => {
    if (!socket.rooms.has('reception') && !socket.rooms.has('serveur')) return reply?.({error:'Accès réservé au personnel.'})
    const r=resas.find(id);
    if (socket.rooms.has('serveur') && (!r || r.status !== 'confirmee' || !r.tableIds.some(t=>waiterFor(t)===socket.data.waiterId))) return reply?.({error:'Réservation hors secteur ou déjà installée.'})
    if(!Array.isArray(tableIds)||tableIds.some(t=>!Number.isInteger(Number(t))||!tables[Number(t)]))return reply?.({error:'Sélection de tables invalide.'})
    if(r?.date===dateKey(new Date()) && tableIds?.some(t=>tables[t]?.open))return reply?.({error:'Une table est actuellement occupée.'})
    const res=resas.assign(id,tableIds??[]);reply?.({error:res.error});if(res.resa){res.resa.receptionWaiter=null;sendReservations();sendDevice(res.resa.deviceId)}
  })

  // A l'arrivée du groupe, la réception l'installe sur les tables attribuées.
  // Avec deux tables, elles sont couplées automatiquement.
  function seatReservation(id, reply) {
    const resa = resas.find(id)
    if (!resa || resa.date !== dateKey(new Date()) || resa.tableIds.length === 0) {
      return reply?.({ error: 'Aucune table attribuée à cette réservation.' })
    }
    const now = new Date(), time = `${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`
    const conflicts = resas.takenTablesAt(resa.date, time, resa)
    if (resa.tableIds.some(id=>conflicts.includes(id))) return reply?.({error:'Ce groupe arrive trop tôt ou trop tard : une autre réservation chevauche le repas.'})
    const occupied = resa.tableIds.filter((tid) => tables[tid]?.open)
    if (occupied.length > 0) {
      return reply?.({ error: `La table ${occupied.join(', ')} est déjà ouverte. Libérez-la d'abord.` })
    }
    if (!resas.seat(id)) {
      return reply?.({ error: 'Impossible d\'installer cette réservation.' })
    }
    const ids = resa.tableIds

    // Les régimes annoncés à la réservation partent en cuisine avec la table.
    const announced = [
      { name: resa.name, diets: resa.diets, allergies: '' },
      ...resa.guestList,
    ].filter((g) => g.diets.length > 0 || g.allergies)
    for (const [index, tid] of ids.entries()) {
      const seats = Math.min(SEATS, Math.max(1, resa.guests - index * SEATS))
      tables[tid] = emptyTable(tid, true, seats)
      tables[tid].announced = announced
    }
    if (ids.length === 2) {
      tables[ids[0]].linked = ids[1]
      tables[ids[1]].linked = ids[0]
    }
    sendTable(ids[0])
    sendReservations()
    sendDevice(resa.deviceId)
    reply?.({ ok: true, tableIds: ids, waiterId: waiterFor(ids[0]) })
  }
  const occupiedIds = () => Object.values(tables).filter(t=>t.open).map(t=>t.id)
  const isWaiter = () => socket.rooms.has('serveur')
  const owns = id => isWaiter() && waiterFor(id) === socket.data.waiterId
  socket.on(MSG.RESA_CLAIM, ({id}, reply) => {
    const r=resas.find(id)
    if (!isWaiter() || !r || r.status !== 'confirmee' || r.date !== dateKey(new Date())) return reply?.({error:'Accueil indisponible.'})
    if (!r.tableIds.some(owns)) return reply?.({error:'Réservation hors de votre secteur.'})
    if (r.receptionWaiter && r.receptionWaiter !== socket.data.waiterId) return reply?.({error:'Accueil indisponible.'})
    r.receptionWaiter = socket.data.waiterId
    r.arrivedAt ||= Date.now()
    sendReservations(); reply?.({ok:true})
  })
  socket.on(MSG.RESA_UNCLAIM, ({id}, reply) => {
    const r=resas.find(id)
    if (!isWaiter() || !r || r.status !== 'confirmee' || r.receptionWaiter !== socket.data.waiterId) return reply?.({error:'Accueil indisponible.'})
    delete r.receptionWaiter
    sendReservations(); reply?.({ok:true})
  })
  socket.on(MSG.RESA_SEAT, ({id}, reply) => {
    if (!isWaiter() && !socket.rooms.has('reception')) return reply?.({error:'Accès réservé au personnel.'})
    const r=resas.find(id)
    if (isWaiter() && (!r?.tableIds.some(owns) || r.receptionWaiter !== socket.data.waiterId)) return reply?.({error:'Accueil indisponible dans votre secteur.'})
    seatReservation(id, reply)
  })
  socket.on(MSG.WALK_IN, (data, reply) => {
    if (!isWaiter()) return reply?.({error:'Accès réservé au personnel.'})
    // Une arrivée sans réservation ne peut recevoir qu'une table du serveur connecté.
    const unavailable = Object.values(tables).filter(t=>t.open || waiterFor(t.id)!==socket.data.waiterId).map(t=>t.id)
    const res = resas.walkIn(data, unavailable)
    if (res.error) return reply?.(res)
    res.resa.receptionWaiter = socket.data.waiterId
    seatReservation(res.resa.id, reply)
  })
  // Réaffectation du secteur : les tables couplées et les réservations groupées
  // restent ensemble. Le serveur destinataire récupère les tâches en cours.
  socket.on(MSG.TABLE_ASSIGN_WAITER, ({tableId, waiterId}, reply) => {
    const id=Number(tableId), target=Number(waiterId)
    if ((!isWaiter() && !socket.rooms.has('admin')) || !tables[id] || ![1,2].includes(target))
      return reply?.({error:'Affectation invalide.'})
    // Les serveurs transmettent uniquement leurs tables occupées ou réservées.
    // Les affectations des tables entièrement libres restent du ressort de l'admin.
    if (!socket.rooms.has('admin')) {
      const reserved=resas.reservations.some(r=>r.status==='confirmee' &&
        r.date>=dateKey(new Date()) && r.tableIds.includes(id))
      if (!owns(id) || (!tables[id].open && !reserved))
        return reply?.({error:'Seule une de vos tables occupées ou réservées peut être transférée.'})
    }
    const ids=new Set([id])
    let previousSize
    do {
      previousSize=ids.size
      for (const tid of [...ids]) if(tables[tid].linked) ids.add(tables[tid].linked)
      for (const r of resas.reservations) if ((r.status==='installee'||(r.status==='confirmee'&&r.date>=dateKey(new Date()))) && r.tableIds.some(t=>ids.has(t))) r.tableIds.forEach(t=>ids.add(t))
    } while(ids.size!==previousSize)
    for (const tid of ids) {
      assignWaiter(tid,target)
      if(tables[tid].serving) tables[tid].serving.waiterId=target
      delete tables[tid].courseHelp
    }
    for (const r of resas.reservations) if(r.status==='confirmee' && r.tableIds.some(t=>ids.has(t))) r.receptionWaiter=null
    for(const tid of ids) sendTable(tid)
    sendReservations()
    reply?.({ok:true, tableIds:[...ids]})
  })

  // Console de démonstration : les actions ne sont possibles qu'après connexion admin.
  // En déploiement, définir COMCLICK_ADMIN_TOKEN côté serveur.
  socket.on(MSG.ADMIN_LOGIN, ({token}={}, reply) => {
    const secret=process.env.COMCLICK_ADMIN_TOKEN
    if ((secret && token!==secret) || (!secret && process.env.NODE_ENV==='production'))
      return reply?.({error:'Code administrateur incorrect ou non configuré.'})
    socket.join('admin')
    socket.emit(MSG.ALL_STATE,Object.values(tables))
    socket.emit(MSG.WAITER_ASSIGNMENTS,assignmentState())
    reply?.({ok:true})
  })

  socket.on(MSG.ADMIN_INIT, ({tableId, seats, courses, drinkId, drinkServed}, reply) => {
    const id=Number(tableId), count=Number(seats)
    if(!socket.rooms.has('admin')) return reply?.({error:'Accès administrateur requis.'})
    if(!tables[id] || tables[id].open || !Number.isInteger(count) || count<1 || count>SEATS)
      return reply?.({error:'Choisissez une table fermée et 1 à 4 places.'})
    const lines=Array.isArray(courses)?courses:[]
    const statuses=['choisi','envoye','preparation','pret','servi']
    if(lines.length>3 || lines.some(l=>!l||typeof l!=='object') || new Set(lines.map(l=>courseOf(l))).size!==lines.length ||
        lines.some(l=>!COURSES.includes(courseOf(l))||!statuses.includes(l.status)) ||
        (drinkId && !findDrink(drinkId))) return reply?.({error:'Configuration invalide.'})
    // Une étape passée ne peut pas rester non servie derrière une étape déjà servie.
    const sorted=[...lines].sort((a,b)=>COURSES.indexOf(courseOf(a))-COURSES.indexOf(courseOf(b)))
    if(sorted.some((l,i)=>l.status==='servi'&&sorted.slice(0,i).some(p=>p.status!=='servi')))
      return reply?.({error:'Les étapes servies doivent se suivre dans l’ordre du repas.'})
    const t=emptyTable(id,true,count)
    for(let seat=1;seat<=count;seat++){
      if(lines.length||drinkId) openSeat(t,seat)
      for(const line of sorted){
        const item={id:Date.now()+Math.random(),seat,dishId:line.dishId,status:line.status,mods:null,request:null}
        if(line.status!=='choisi')item.sentAt=Date.now()
        if(['pret','servi'].includes(line.status))item.readyAt=Date.now()
        t.items.push(item)
      }
    }
    if(drinkId){
      const d=findDrink(drinkId)
      t.drinkOrders=[{id:Date.now()+Math.random(),served:!!drinkServed,items:Array.from({length:count},(_,i)=>({seat:i+1,drinkId:d.id,name:d.name,price:d.price,qty:1}))}]
    }
    const sent=sorted.filter(l=>l.status!=='choisi')
    const lastServed=sent.filter(l=>l.status==='servi').at(-1)
    if(lastServed) t.service={category:courseOf(lastServed),servedAt:Date.now(),finishedAt:null}
    else if(sent.length) t.service={category:courseOf(sent[0]),servedAt:null,finishedAt:null}
    tables[id]=t;sendTable(id);reply?.({ok:true})
  })
  socket.on(MSG.ADMIN_CLOSE, ({tableId}, reply) => {
    if(!socket.rooms.has('admin')) return reply?.({error:'Accès administrateur requis.'})
    const t=tables[Number(tableId)]
    if(!t?.open) return reply?.({error:'Table déjà fermée ou inconnue.'})
    const ids=groupOf(t).map(x=>x.id)
    for(const id of ids) tables[id]=emptyTable(id)
    for(const r of resas.reservations) if(r.status==='installee'&&r.tableIds.some(id=>ids.includes(id))){r.status='terminee';sendDevice(r.deviceId)}
    for(const id of ids) sendTable(id)
    for(const w of resas.checkWaitlist(dateKey(new Date()))) sendDevice(w.deviceId)
    sendReservations();reply?.({ok:true})
  })
  socket.on(MSG.TABLE_RELEASE, ({tableId}, reply) => {
    const table = tables[tableId]
    if (!owns(tableId) || !table?.open) return reply?.({error:'Table indisponible ou hors zone.'})
    const group = groupOf(table)
    if (group.some(t => !owns(t.id))) return reply?.({error:'Table couplée hors zone.'})
    if (group.some(t => t.items.some(i=>i.status !== 'servi'))) return reply?.({error:'Des plats restent à servir.'})
    const ids = group.map(t=>t.id)
    for (const t of group) tables[t.id] = emptyTable(t.id)
    for (const r of resas.reservations) if (r.status === 'installee' && r.tableIds.some(id=>ids.includes(id))) {r.status='terminee';sendDevice(r.deviceId)}
    for (const id of ids) sendTable(id)
    for (const w of resas.checkWaitlist(dateKey(new Date()))) sendDevice(w.deviceId)
    sendReservations()
    reply?.({ok:true})
  })
  const courseReady = (t,c) => {const a=t.items.filter(i=>i.status!=='choisi'&&findDish(i.dishId)?.category===c);return a.some(i=>i.status==='pret')&&a.every(i=>['pret','servi'].includes(i.status))}
  const taskOwner = (t,c) => t.courseHelp?.[c]?.accepted ? t.courseHelp[c].to : waiterFor(t.id)
  socket.on(MSG.COURSE_HELP, ({tableId,category},reply)=>{
    const t=tables[tableId]; if(!t?.open||!owns(tableId)||!courseReady(t,category)||category!==activeCourse(t)||t.serving||t.courseHelp?.[category])return reply?.({error:'Tâche indisponible.'})
    t.courseHelp??={}; t.courseHelp[category]={to:3-socket.data.waiterId,accepted:false};sendTable(tableId);reply?.({ok:true})
  })
  socket.on(MSG.COURSE_HELP_ANSWER, ({tableId,category,accepted},reply)=>{
    const t=tables[tableId], h=t?.courseHelp?.[category];if(!isWaiter()||!h||h.to!==socket.data.waiterId||h.accepted||t.serving)return reply?.({error:'Demande indisponible.'})
    if(accepted)h.accepted=true;else delete t.courseHelp[category];sendTable(tableId);reply?.({ok:true})
  })
  socket.on(MSG.COURSE_START, ({tableId,category},reply)=>{
    const t=tables[tableId];if(!isWaiter()||!t?.open||taskOwner(t,category)!==socket.data.waiterId||!courseReady(t,category)||category!==activeCourse(t)||t.serving||t.courseHelp?.[category]?.accepted===false)return reply?.({error:'Tâche indisponible.'})
    t.serving={category,waiterId:socket.data.waiterId};sendTable(tableId);reply?.({ok:true})
  })
  socket.on(MSG.COURSE_SERVED, ({tableId, category}, reply) => {
    const table = tables[tableId]
    if (!isWaiter() || !table?.open || taskOwner(table,category)!==socket.data.waiterId || (table.serving && (table.serving.category!==category||table.serving.waiterId!==socket.data.waiterId))) return reply?.({error:'Table hors zone ou service déjà engagé.'})
    if (category !== activeCourse(table)) return reply?.({error:'Le service précédent doit être terminé et débarrassé.'})
    const items = table.items.filter(i=>i.status !== 'choisi' && courseOf(i) === category)
    if (!items.some(i=>i.status==='pret') || items.some(i=>!['pret','servi'].includes(i.status))) return reply?.({error:'Cette catégorie n’est pas encore prête.'})
    for (const i of items) i.status='servi'
    delete table.serving; if(table.courseHelp)delete table.courseHelp[category];
    table.service = {category, servedAt: Date.now(), finishedAt: null}
    sendTable(tableId); reply?.({ok:true})
  })
  socket.on(MSG.COURSE_FINISHED, ({tableId}, reply) => {
    const table = tables[tableId]
    const course = table && activeCourse(table)
    const items = table?.items.filter(i => i.status !== 'choisi' && courseOf(i) === course) ?? []
    if (!table?.open || !socket.rooms.has('table:' + tableId) || !table.service?.servedAt ||
        table.service.finishedAt || !items.length || !items.every(i => i.status === 'servi'))
      return reply?.({error:'Vous devez d’abord être servis.'})
    table.service.finishedAt = Date.now()
    sendTable(tableId)
    reply?.({ok:true})
  })
  socket.on(MSG.COURSE_CLEARED, ({tableId}, reply) => {
    const table = tables[tableId]
    if (!owns(tableId) || !table?.open || !table.service?.finishedAt)
      return reply?.({error:'Aucune demande de débarrassage en attente.'})
    const courses = orderedCourses(table)
    const next = courses[courses.indexOf(table.service.category) + 1]
    table.service = next ? {category: next, servedAt: null, finishedAt: null} : {category: null, servedAt: null, finishedAt: null, done: true}
    sendTable(tableId)
    reply?.({ok:true})
  })

  // ----- Appli téléphone : compte client & réservations -----
  socket.on(MSG.ACCOUNT_SET, (data, reply) => {
    const res = resas.setAccount(socket.data.deviceId, data)
    reply?.(res)
    if (res.account) { sendDevice(socket.data.deviceId); sendReservations() }
  })

  socket.on(MSG.RESA_AVAILABILITY, ({ date, guests }, reply) => {
    reply({ services: resas.availability(date, Number(guests), occupiedIds()) })
  })

  socket.on(MSG.RESA_CREATE, (data, reply) => {
    const existing = resas.reservations.find(r=>r.deviceId===socket.data.deviceId&&r.requestId&&r.requestId===data.requestId)
    if(existing)return reply?.({resa:existing})
    const res = resas.create(data, socket.data.deviceId, occupiedIds())
    if(res.resa) { try {saveReservations()} catch(e) {resas.reservations.splice(resas.reservations.indexOf(res.resa),1);return reply({error:"Impossible d’enregistrer la réservation."})} }
    reply(res)
    if (res.resa) {
      sendReservations()
      sendDevice(socket.data.deviceId)
    }
  })

  socket.on(MSG.RESA_ARRIVAL, ({id}, reply) => {
    const r = resas.find(id)
    if (!socket.data.deviceId || r?.deviceId !== socket.data.deviceId || r.status !== 'confirmee' || r.date !== dateKey(new Date())) return reply?.({error:'Arrivée non disponible.'})
    if (!r.arrivedAt) r.arrivedAt = Date.now()
    sendReservations(); sendDevice(r.deviceId); reply?.({ok:true})
  })

  // Le client accepte ou refuse l'alternative proposée par la réception.
  socket.on(MSG.RESA_ALT_ANSWER, ({ id, accepted }, reply) => {
    const res = resas.answerAlternative(id, accepted)
    reply?.({ error: res.error, resa: res.resa })
    if (res.resa) {
      sendDevice(res.resa.deviceId)
      sendReservations()
    }
  })

  // Une annulation libère peut-être un créneau : on prévient la liste d'attente.
  socket.on(MSG.RESA_CANCEL, ({ id }) => {
    const resa = resas.cancel(id)
    if (!resa) return
    sendDevice(resa.deviceId)
    for (const w of resas.checkWaitlist(resa.date)) sendDevice(w.deviceId)
    sendReservations()
  })

  // Le rappel de la veille : le client confirme qu'il vient.
  socket.on(MSG.RESA_CONFIRM, ({ id }) => {
    const resa = resas.confirm(id)
    if (!resa) return
    sendDevice(resa.deviceId)
    sendReservations()
  })

  // Le lien partagé aux invités.
  socket.on(MSG.RESA_INVITE_INFO, ({ code }, reply) => {
    reply(resas.inviteInfo(code))
  })

  socket.on(MSG.RESA_GUEST_ADD, (data, reply) => {
    const res = resas.addGuest(data.code, data)
    reply({ error: res.error })
    if (res.resa) {
      sendDevice(res.resa.deviceId)
      sendReservations()
    }
  })

  // La liste d'attente.
  socket.on(MSG.WAIT_JOIN, (data, reply) => {
    const res = resas.joinWaitlist(data, socket.data.deviceId)
    reply(res)
    if (res.entry) {
      sendDevice(socket.data.deviceId)
      sendReservations()
    }
  })

  socket.on(MSG.WAIT_ACCEPT, ({ id }, reply) => {
    const res = resas.acceptWait(id, occupiedIds())
    reply?.(res)
    sendDevice(socket.data.deviceId)
    sendReservations()
  })

  socket.on(MSG.WAIT_DECLINE, ({ id }) => {
    const w = resas.declineWait(id)
    if (!w) return
    sendDevice(w.deviceId)
    for (const next of resas.checkWaitlist(w.date)) sendDevice(next.deviceId)
    sendReservations()
  })

  // ----- Table : la commande se fait dans la zone de chaque client -----
  socket.on(MSG.SEAT_OPEN, ({ tableId, seat }) => {
    const table = tables[tableId]
    if (!table?.open || !(seat >= 1 && seat <= table.seatLimit)) return
    openSeat(table, seat)
    sendTable(tableId)
  })

  socket.on(MSG.ORDER_ADD, ({ tableId, seat, dishId }) => {
    const table = tables[tableId]
    const client = getClient(table, seat)
    if (!client || !findDish(dishId)) return
    table.items.push({ id: Date.now() + Math.random(), dishId, seat, status: 'choisi', mods: null, request: null })
    client.validated = false // il a changé sa commande, il doit revalider
    sendTable(tableId)
  })

  // La table met un plat de la présélection dans la case de sa catégorie.
  // Une case peut contenir plusieurs plats : toucher un plat déjà choisi le retire.
  socket.on(MSG.ORDER_CHOOSE, ({ tableId, seat, dishId }) => {
    const table = tables[tableId]
    const client = getClient(table, seat)
    if (!client || !findDish(dishId)) return
    const current = table.items.find((i) => i.seat === seat && i.status === 'choisi' && !i.sharedWith && i.dishId === dishId)
    if (current && isPending(current)) return
    if (current) {
      table.items = table.items.filter((i) => i.id !== current.id)
      if (client.editing === current.id) client.editing = null
    } else {
      table.items.push({ id: Date.now() + Math.random(), dishId, seat, status: 'choisi', mods: null, request: null })
    }
    client.validated = false
    sendTable(tableId)
  })

  socket.on(MSG.ORDER_REMOVE, ({ tableId, seat, itemId }) => {
    const table = tables[tableId]
    const client = getClient(table, seat)
    const item = table?.items.find((i) => i.id === itemId)
    if (!client || !item || item.seat !== seat || item.status !== 'choisi' || item.sharedWith || isPending(item)) return
    table.items = table.items.filter((i) => i.id !== itemId)
    if (client.editing === itemId) client.editing = null
    client.validated = false
    sendTable(tableId)
  })

  socket.on(MSG.SEAT_VALIDATE, ({ tableId, seat, validated }) => {
    const table = tables[tableId]
    const client = getClient(table, seat)
    if (!client) return
    if (validated && !canValidate(table, seat)) return
    client.validated = validated
    sendTable(tableId)
  })

  // Le bouton du centre : pour des tables couplées, il envoie la commande des deux tables.
  socket.on(MSG.ORDER_SEND, ({ tableId }) => {
    const table = tables[tableId]
    if (!table) return
    const group = groupOf(table)
    if (!canSendGroup(group)) return
    for (const t of group) {
      for (const item of t.items) {
        if (item.status === 'choisi') { item.status = 'envoye'; item.sentAt = Date.now() }
      }
      if (!t.service) {
        const first = orderedCourses(t)[0]
        if (first) t.service = {category: first, servedAt: null, finishedAt: null}
      }
      for (const client of t.clients) {
        client.validated = false
        client.editing = null
        client.picks = []
      }
    }
    sendTable(tableId)
  })

  // Pendant le repas, un client recommande seul depuis sa zone (un dessert, un autre plat).
  // Pas besoin que toute la table valide : seuls ses plats choisis partent en cuisine.
  socket.on(MSG.ORDER_SEND_SEAT, ({ tableId, seat }) => {
    const table = tables[tableId]
    const client = getClient(table, seat)
    const mine = table?.items.filter((i) => i.seat === seat && i.status === 'choisi') ?? []
    if (!client || mine.length === 0 || mine.some(i=>isPending(i)||isOpenShare(i))) return
    for (const item of mine) { item.status = 'envoye'; item.sentAt = Date.now() }
    if (!table.service || table.service.done) {
      const next = orderedCourses(table).find((c) => mine.some((i) => courseOf(i) === c))
      if (next) table.service = { category: next, servedAt: null, finishedAt: null }
    }
    client.validated = false
    client.editing = null
    client.picks = []
    sendTable(tableId)
  })

  // ----- Téléphone -----
  socket.on(MSG.CLIENT_JOIN, ({ tableId, seat, clientId }, reply) => {
    const table = tables[tableId]
    if (!table?.open) return reply({ error: "La table n'est pas encore ouverte." })

    const already = table.clients.find((c) => c.clientId === clientId)
    if (already) return reply({ seat: already.seat, diets: already.diets, allergies: already.allergies })

    if (!(seat >= 1 && seat <= table.seatLimit)) return reply({ error: 'Place inconnue.' })
    const client = openSeat(table, seat)
    if (client.clientId) return reply({ error: 'Un autre téléphone est déjà lié à cette place.' })
    client.clientId = clientId
    reply({ seat, diets: client.diets, allergies: client.allergies })
    sendTable(tableId)
  })

  // La présélection se fait sur la carte du téléphone, le choix final sur la table.
  socket.on(MSG.PICK_TOGGLE, ({ tableId, clientId, dishId }) => {
    const client = tables[tableId]?.clients.find((c) => c.clientId === clientId)
    if (!client || !findDish(dishId)) return
    client.picks ??= []
    client.picks = client.picks.includes(dishId)
      ? client.picks.filter((id) => id !== dishId)
      : [...client.picks, dishId].slice(-12)
    sendTable(tableId)
  })

  // Partage : un client propose un plat depuis son téléphone, il arrive au centre de la table.
  // Les autres le glissent vers leur zone pour le partager, le prix est divisé entre eux.
  socket.on(MSG.SHARE_PROPOSE, ({ tableId, clientId, dishId }) => {
    const table = tables[tableId]
    const client = table?.clients.find((c) => c.clientId === clientId)
    if (!client || table.seatLimit < 2 || !findDish(dishId)) return
    const open = table.items.filter((i) => i.sharedWith && i.status === 'choisi')
    if (open.some((i) => i.dishId === dishId) || open.length >= 4) return
    table.items.push({ id: Date.now() + Math.random(), dishId, seat: client.seat, status: 'choisi', mods: null, request: null, sharedWith: [client.seat] })
    client.validated = false
    sendTable(tableId)
  })

  socket.on(MSG.SHARE_JOIN, ({ tableId, seat, itemId }) => {
    const table = tables[tableId]
    const client = getClient(table, seat)
    const item = table?.items.find((i) => i.id === itemId)
    if (!client?.clientId || !item || !isOpenShare(item) || isPending(item) || item.sharedWith.includes(seat)) return
    item.sharedWith = [...item.sharedWith, seat].sort((a, b) => a - b)
    for (const c of table.clients) if (item.sharedWith.includes(c.seat)) c.validated = false
    sendTable(tableId)
  })

  socket.on(MSG.SHARE_LEAVE, ({ tableId, seat, itemId }) => {
    const table = tables[tableId]
    const item = table?.items.find((i) => i.id === itemId)
    if (!item?.sharedWith?.includes(seat) || item.status !== 'choisi' || isPending(item)) return
    item.sharedWith = item.sharedWith.filter((s) => s !== seat)
    if (item.sharedWith.length === 0) table.items = table.items.filter((i) => i.id !== itemId)
    else if (item.seat === seat) item.seat = item.sharedWith[0]
    for (const c of table.clients) if (c.seat === seat || item.sharedWith.includes(c.seat)) c.validated = false
    sendTable(tableId)
  })

  socket.on(MSG.DIET_SET, ({ tableId, clientId, diets, allergies }) => {
    const client = tables[tableId]?.clients.find((c) => c.clientId === clientId)
    if (!client) return
    client.diets = diets
    client.allergies = (allergies ?? '').slice(0, 200)
    sendTable(tableId)
  })

  // Bouton Modifier dans la zone : la suite se fait sur le téléphone.
  socket.on(MSG.EDIT_START, ({ tableId, seat, itemId }) => {
    const table = tables[tableId]
    const client = getClient(table, seat)
    const item = table?.items.find((i) => i.id === itemId)
    if (!client?.clientId || !item || item.seat !== seat || item.status !== 'choisi' || isPending(item)) return
    client.editing = itemId
    sendTable(tableId)
  })

  socket.on(MSG.EDIT_CANCEL, ({ tableId, seat }) => {
    const client = getClient(tables[tableId], seat)
    if (!client) return
    client.editing = null
    sendTable(tableId)
  })

  // Sans réponse dans la minute, la demande expire et le client peut choisir autre chose.
  function expireLater(tableId, item, status) {
    const request = item.request
    setTimeout(() => {
      if (item.request === request && request.status === status) {
        request.status = 'expiree'
        sendTable(tableId)
      }
    }, EDIT_DELAY_MS)
  }

  // Le téléphone envoie la modification. Les options prédéfinies (cuisson, retirer
  // un ingrédient) sont acceptées tout de suite. Une précision libre part au serveur,
  // qui a une minute pour répondre ou pour la transmettre à la cuisine.
  socket.on(MSG.EDIT_REQUEST, ({ tableId, clientId, itemId, mods }) => {
    const table = tables[tableId]
    const client = table?.clients.find((c) => c.clientId === clientId)
    const item = table?.items.find((i) => i.id === itemId)
    if (!client || !item || item.seat !== client.seat || client.editing !== itemId) return

    const needsAnswer = !!mods?.note?.trim()
    item.request = { mods, status: needsAnswer ? 'serveur' : 'acceptee', deadline: needsAnswer ? Date.now() + EDIT_DELAY_MS : null }
    if (!needsAnswer) item.mods = mods
    client.editing = null
    client.validated = false
    sendTable(tableId)
    if (needsAnswer) expireLater(tableId, item, 'serveur')
  })

  // Le serveur ne connaît pas la réponse : il passe la demande à la cuisine, qui a une minute.
  socket.on(MSG.EDIT_FORWARD, ({ tableId, itemId }, reply) => {
    const item = tables[tableId]?.items.find((i) => i.id === itemId)
    if (!isWaiter() || item?.request?.status !== 'serveur') return reply?.({ error: 'Demande indisponible.' })
    item.request.status = 'en_attente'
    item.request.forwarded = true
    item.request.deadline = Date.now() + EDIT_DELAY_MS
    sendTable(tableId)
    expireLater(tableId, item, 'en_attente')
    reply?.({ ok: true })
  })

  // L'addition : chacun paie sa part, ou une personne paie pour toute la table.
  socket.on(MSG.PAY, ({ tableId, clientId, scope }) => {
    const table = tables[tableId]
    const client = table?.clients.find((c) => c.clientId === clientId)
    if (!client) return
    const payers = scope === 'table' ? groupOf(table).flatMap((t) => t.clients) : [client]
    for (const c of payers) c.paid = true
    sendTable(tableId)
  })

  socket.on(MSG.REVIEW_ADD, ({ tableId, clientId, stars, comment }) => {
    const client = tables[tableId]?.clients.find((c) => c.clientId === clientId)
    if (!client || !(stars >= 1 && stars <= 5)) return
    reviews.unshift({ tableId, stars, comment: (comment ?? '').slice(0, 300), at: Date.now() })
    sendReservations()
  })

  // ----- Cuisine -----
  socket.on(MSG.EDIT_ANSWER, ({ tableId, itemId, accepted }) => {
    const item = tables[tableId]?.items.find((i) => i.id === itemId)
    if (!item || !isPending(item)) return
    item.request.status = accepted ? 'acceptee' : 'refusee'
    if (accepted) item.mods = item.request.mods
    sendTable(tableId)
  })

  // Une proposition est toujours un vrai plat du menu, de la même catégorie.
  socket.on(MSG.EDIT_PROPOSE, ({ tableId, itemId, dishId }) => {
    const table = tables[tableId]
    const item = table?.items.find((i) => i.id === itemId)
    const currentDish = item && findDish(item.dishId)
    const alternative = findDish(dishId)
    if (!socket.rooms.has('cuisine') || !table?.open || item?.status !== 'choisi'
      || item.request?.status !== 'en_attente' || !alternative || !currentDish
      || alternative.id === currentDish.id || alternative.category !== currentDish.category) return
    item.request.status = 'alternative'
    item.request.proposalDishId = alternative.id
    item.request.deadline = null
    sendTable(tableId)
  })

  // Le client accepte un changement de plat et de prix, ou conserve son plat initial.
  socket.on(MSG.EDIT_PROPOSAL_ANSWER, ({ tableId, clientId, itemId, accepted }) => {
    const table = tables[tableId]
    const client = table?.clients.find((c) => c.clientId === clientId)
    const item = table?.items.find((i) => i.id === itemId)
    const alternative = item && findDish(item.request?.proposalDishId)
    if (!table?.open || !client || !item || item.seat !== client.seat || item.status !== 'choisi'
      || item.request?.status !== 'alternative' || !alternative) return
    if (accepted === true) {
      item.dishId = alternative.id
      item.mods = null
      item.request.status = 'acceptee'
    } else {
      item.request.status = 'refusee'
    }
    client.validated = false
    sendTable(tableId)
  })

  // Chaque poste de cuisine lance un plat individuellement.
  socket.on(MSG.TICKET_START, ({ tableId, itemId }) => {
    const table = tables[tableId]
    const item = table?.items.find((i) => i.id === itemId)
    if (!table?.open || item?.status !== 'envoye' || isPending(item)) return
    item.status = 'preparation'
    item.startedAt = Date.now()
    sendTable(tableId)
  })

  socket.on(MSG.TICKET_READY, ({ tableId, itemId }) => {
    const item = tables[tableId]?.items.find((i) => i.id === itemId)
    if (!item || !['envoye', 'preparation'].includes(item.status)) return
    item.status = 'pret'
    item.readyAt = Date.now()
    sendTable(tableId)
    io.to('serveur:' + waiterFor(tableId)).emit(MSG.DISH_READY, { tableId, itemId, dishName: findDish(item.dishId).name })
  })

  socket.on(MSG.ASSIST_REQUEST, ({ tableId }, reply) => {
    const table = tables[tableId]
    if (!table?.open || !socket.rooms.has('table:' + tableId)) return reply?.({error: 'Table indisponible.'})
    if (!table.assistance) table.assistance = { at: Date.now() }
    sendTable(tableId)
    reply?.({ok: true})
  })
  socket.on(MSG.ASSIST_RESOLVE, ({ tableId }, reply) => {
    const table = tables[tableId]
    if (!owns(tableId) || !table?.open || !table.assistance) return reply?.({error: 'Appel indisponible.'})
    table.assistance = null
    sendTable(tableId)
    reply?.({ok: true})
  })
  // ----- Serveur -----
  socket.on(MSG.DRINK_ORDER, ({ tableId, seat, items } = {}, reply) => {
    const table = tables[tableId]
    if (!table?.open || !socket.rooms.has('table:' + tableId)) return reply?.({ error: 'Table indisponible.' })
    const maxSeats = table.seatLimit || SEATS
    const parseSeat = (s) => {
      const n = Number(s)
      return Number.isInteger(n) && n >= 1 && n <= maxSeats ? n : null
    }
    const fallbackSeat = parseSeat(seat)
    const merged = new Map()
    for (const it of Array.isArray(items) ? items : []) {
      const drink = findDrink(it?.drinkId)
      const qty = Math.floor(Number(it?.qty) || 0)
      const itemSeat = parseSeat(it?.seat) ?? fallbackSeat
      if (!drink || qty <= 0 || !itemSeat) continue
      const key = `${itemSeat}:${drink.id}`
      const prev = merged.get(key)
      merged.set(key, {
        drinkId: drink.id,
        name: drink.name,
        qty: (prev?.qty ?? 0) + qty,
        price: drink.price,
        seat: itemSeat,
      })
    }
    const valid = [...merged.values()]
    if (!valid.length) return reply?.({ error: 'Aucune boisson sélectionnée ou place invalide.' })
    table.drinkOrders.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      items: valid,
      at: Date.now(),
      served: false,
    })
    sendTable(tableId)
    reply?.({ ok: true })
  })

  socket.on(MSG.DRINK_SERVED, ({ tableId, orderId } = {}, reply) => {
    const table = tables[tableId]
    const pending = (table?.drinkOrders ?? []).filter((o) => !o.served && (!orderId || o.id === orderId))
    if (!owns(tableId) || !table?.open || !pending.length) return reply?.({ error: 'Commande de boissons introuvable.' })
    for (const order of pending) order.served = true
    sendTable(tableId)
    reply?.({ ok: true })
  })

  socket.on(MSG.DISH_SERVED, ({ tableId, itemId }, reply) => {
    const item = tables[tableId]?.items.find((i) => i.id === itemId)
    if (!owns(tableId) || item?.status !== 'pret') return reply?.({error: 'Ce plat ne peut pas être servi.'})
    item.status = 'servi'
    sendTable(tableId)
    reply?.({ok: true})
  })
})

function localIp() {
  let interfaces
  try { interfaces=networkInterfaces() } catch { return 'localhost' }
  for (const list of Object.values(interfaces)) {
    for (const net of list) {
      if (net.family === 'IPv4' && !net.internal) return net.address
    }
  }
  return 'localhost'
}

http.listen(PORT, () => {
  console.log(`Serveur COMCLICK prêt sur le port ${PORT}`)
  console.log(`Depuis un téléphone : http://${localIp()}:5173`)
})
