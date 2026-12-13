// Scénario de démonstration reproductible COMCLICK.
// Usage : npm run demo:prepare
// Vérification sans modification : npm run demo:verifier
// Prérequis : npm run dev (serveur Socket.IO sur localhost:3001).
// Ne touche qu'aux tables 1, 2, 11 et 12, et refuse de remplacer des données existantes.
import { io } from 'socket.io-client'
import { MSG } from '../shared/messages.js'
import { findDish } from '../shared/menu.js'

const TARGETS = [1, 2, 11, 12]
const MENU = {
  1: [
    ['burrata', 'boeuf', 'fondant'],
    ['burrata', 'boeuf', 'fondant'],
  ],
  2: [
    ['tartare', 'risotto', 'tarte'],
    ['tartare', 'risotto', 'tarte'],
  ],
  11: [
    ['carpaccio', 'poulet', 'tiramisu'],
    ['chevre', 'pates', 'cremebrulee'],
  ],
  12: [
    ['veloute', 'bar', 'pavlova'],
    ['veloute', 'bar', 'pavlova'],
  ],
}
const URL = process.env.COMCLICK_SERVER_URL || 'http://localhost:3001'
const verification = process.argv.includes('--verifier')
const sockets = []
let tables = []

function client(role, { tableId, deviceId } = {}) {
  const socket = io(URL, { autoConnect: false, reconnection: false, timeout: 5000 })
  sockets.push(socket)
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Connexion impossible au serveur ' + URL)), 7000)
    socket.once('connect_error', err => { clearTimeout(timeout); reject(err) })
    socket.once('connect', () => {
      clearTimeout(timeout)
      socket.emit(MSG.JOIN, { role, tableId, deviceId })
      resolve(socket)
    })
    socket.connect()
  })
}

function pause(ms = 80) { return new Promise(resolve => setTimeout(resolve, ms)) }

function waitFor(description, check, ms = 7000) {
  if (check()) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      watcher.off(MSG.ALL_STATE, changed)
      reject(new Error('État non reçu : ' + description))
    }, ms)
    function changed() {
      if (!check()) return
      clearTimeout(timer)
      watcher.off(MSG.ALL_STATE, changed)
      resolve()
    }
    watcher.on(MSG.ALL_STATE, changed)
  })
}

function table(id) { return tables.find(t => t.id === id) }
function items(id, category) { return (table(id)?.items || []).filter(i => findDish(i.dishId)?.category === category) }
function sendAndWait(socket, event, data, description, condition) {
  socket.emit(event, data)
  return waitFor(description, condition)
}
function ack(socket, event, data) {
  return new Promise((resolve, reject) => {
    socket.timeout(5500).emit(event, data, (err, result) => {
      if (err || result?.error) reject(new Error(event + ' : ' + (result?.error || err.message)))
      else resolve(result)
    })
  })
}

let watcher
try {
  watcher = await client('reception')
  watcher.on(MSG.ALL_STATE, state => { tables = state })
  await waitFor('état initial des 20 tables', () => tables.length >= 20)

  if (verification) {
    for (const id of TARGETS) {
      const t = table(id)
      const byStatus = (status) => t.items.filter(i => i.status === status).length
      console.log(`Table ${id} : ${t.open ? 'ouverte' : 'fermée'} | ${t.items.length} plats | envoi ${byStatus('envoye')} | prêt ${byStatus('pret')} | servi ${byStatus('servi')} | service ${t.service?.category || '—'}${t.service?.finishedAt ? ' · débarrassage attendu' : ''}`)
    }
    process.exitCode = TARGETS.some(id => !table(id)?.open || table(id).items.length < 6) ? 1 : 0
  } else {
    const occupied = TARGETS.filter(id => table(id)?.open || table(id)?.items.length)
    if (occupied.length) {
      throw new Error(`Tables ${occupied.join(', ')} déjà utilisées. Pour éviter d'effacer des commandes, le script s'arrête. Utiliser un serveur de démonstration vierge ou libérer explicitement ces tables.`)
    }

    // Déjà réservées aux clients : les places existent, mais aucun faux téléphone
    // n'est lié. Les vrais téléphones pourront donc scanner le QR pendant la démo.
    for (const id of TARGETS) {
      await sendAndWait(watcher, MSG.TABLE_OPEN, {tableId: id}, `ouverture table ${id}`, () => table(id)?.open)
      for (const seat of [1, 2]) {
        await sendAndWait(watcher, MSG.SEAT_OPEN, {tableId: id, seat}, `place ${seat} table ${id}`,
          () => table(id)?.clients.some(c => c.seat === seat))
        for (const dishId of MENU[id][seat - 1]) {
          await sendAndWait(watcher, MSG.ORDER_CHOOSE, {tableId: id, seat, dishId}, `${dishId} table ${id}`,
            () => table(id).items.some(i => i.seat === seat && i.dishId === dishId))
        }
        await sendAndWait(watcher, MSG.SEAT_VALIDATE, {tableId: id, seat, validated: true},
          `validation place ${seat} table ${id}`, () => table(id).clients.find(c => c.seat === seat)?.validated)
      }
      await sendAndWait(watcher, MSG.ORDER_SEND, {tableId: id}, `envoi table ${id}`,
        () => table(id).items.length === 6 && table(id).items.every(i => i.status === 'envoye'))
      console.log(`✓ Table ${id} : 2 personnes, 6 plats envoyés`)
    }

    // Deux tables déjà servies en entrée. La troisième attend la cuisine.
    for (const id of [1, 2]) {
      for (const item of items(id, 'Entrées')) {
        await sendAndWait(watcher, MSG.TICKET_START, {tableId: id, itemId: item.id},
          `préparation entrée T${id}`, () => table(id).items.find(i => i.id === item.id)?.status === 'preparation')
        await sendAndWait(watcher, MSG.TICKET_READY, {tableId: id, itemId: item.id},
          `entrée prête T${id}`, () => table(id).items.find(i => i.id === item.id)?.status === 'pret')
      }
    }

    const waiter1 = await client('serveur', {deviceId: 1})
    for (const id of [1, 2]) {
      await ack(waiter1, MSG.COURSE_START, {tableId: id, category: 'Entrées'})
      await waitFor(`service engagé T${id}`, () => table(id)?.serving?.category === 'Entrées')
      await ack(waiter1, MSG.COURSE_SERVED, {tableId: id, category: 'Entrées'})
      await waitFor(`entrées servies T${id}`, () => items(id, 'Entrées').every(i => i.status === 'servi') && !!table(id)?.service?.servedAt)
      console.log(`✓ Table ${id} : entrées servies`)
    }

    // Table 2 : les clients ont terminé, le serveur doit encore débarrasser.
    const table2 = await client('table', {tableId: 2})
    await ack(table2, MSG.COURSE_FINISHED, {tableId: 2})
    await waitFor('débarassage demandé T2', () => !!table(2)?.service?.finishedAt)

    // Table 11 : entrées et plats réellement passés par le circuit
    // cuisine -> serveur -> clients -> débarrassage. Les desserts sont
    // donc le service ACTIF au démarrage (À préparer sur l'écran Desserts).
    const waiter2 = await client('serveur', {deviceId: 2})
    const table11 = await client('table', {tableId: 11})
    for (const category of ['Entrées', 'Plats']) {
      for (const item of items(11, category)) {
        await sendAndWait(watcher, MSG.TICKET_START, {tableId: 11, itemId: item.id},
          `préparation ${category} T11`, () => table(11).items.find(i => i.id === item.id)?.status === 'preparation')
        await sendAndWait(watcher, MSG.TICKET_READY, {tableId: 11, itemId: item.id},
          `${category} prêt T11`, () => table(11).items.find(i => i.id === item.id)?.status === 'pret')
      }
      await ack(waiter2, MSG.COURSE_START, {tableId: 11, category})
      await waitFor(`service engagé ${category} T11`, () => table(11)?.serving?.category === category)
      await ack(waiter2, MSG.COURSE_SERVED, {tableId: 11, category})
      await waitFor(`${category} servi T11`, () => items(11, category).every(i => i.status === 'servi') && !!table(11)?.service?.servedAt)
      await ack(table11, MSG.COURSE_FINISHED, {tableId: 11})
      await waitFor(`fin ${category} T11`, () => !!table(11)?.service?.finishedAt)
      await ack(waiter2, MSG.COURSE_CLEARED, {tableId: 11})
      await waitFor(`débarrassage ${category} T11`, () => table(11)?.service?.category !== category)
    }
    console.log('✓ Table 11 : entrées et plats servis, desserts attendus')

    // Table 12 : boissons commandées, serveur 2 doit les apporter.
    const table12 = await client('table', {tableId: 12})
    await ack(table12, MSG.DRINK_ORDER, {
      tableId: 12,
      items: [{seat: 1, drinkId: 'citronnade', qty: 1}, {seat: 2, drinkId: 'eau-gazeuse', qty: 1}],
    })
    await waitFor('boissons en attente T12', () => table(12)?.drinkOrders?.some(o => !o.served))

    // Vérification finale avant d'annoncer le succès.
    if (!(table(1).service?.category === 'Entrées' && table(1).service.servedAt &&
          table(2).service?.finishedAt && table(12).items.every(i => i.status === 'envoye') &&
          table(11).service?.category === 'Desserts' && items(11, 'Desserts').every(i => i.status === 'envoye') &&
          items(11, 'Plats').every(i => i.status === 'servi'))) {
      throw new Error('Scénario partiellement initialisé. Contrôler les tables avant la démo.')
    }
    console.log('')
    console.log('SCÉNARIO PRÊT — ne redémarrez pas le serveur : les commandes sont en mémoire.')
    console.log('T1 (serveur 1) : entrées servies, bœufs à anticiper, desserts en attente.')
    console.log('T2 (serveur 1) : entrées terminées, débarrassage à confirmer.')
    console.log('T11 (serveur 2) : entrées et plats servis/débarrassés, desserts À PRÉPARER.')
    console.log('T12 (serveur 2) : entrées à préparer, boissons à servir.')
    console.log('QR : les places 1 et 2 de chaque table sont libres pour de vrais téléphones.')
    console.log('Contrôle : npm run demo:verifier')
  }
} catch (error) {
  console.error('ÉCHEC DE PRÉPARATION :', error.message)
  process.exitCode = 1
} finally {
  await pause(120)
  for (const socket of sockets) socket.close()
}
