// Petit outil pour tester la table et l'appli sans les écrans des autres membres.
// Il joue le rôle de la réception et de la cuisine depuis le terminal.
//
//   npm run simuler -- ouvrir 1          ouvre la table 1
//   npm run simuler -- ouvrir 1 2        ouvre les tables 1 et 2 et les couple
//   npm run simuler -- installer CODE    installe une réservation (attribue les tables libres puis ouvre)
//   npm run simuler -- accepter          la cuisine accepte toutes les demandes de modification
//   npm run simuler -- refuser           la cuisine les refuse
//   npm run simuler -- pret              la cuisine marque tous les plats envoyés comme prêts
//   npm run simuler -- liberer 1         libère la table 1
//   npm run simuler -- demo              prépare un scénario complet fin de repas (Tables 1, 2, 4 + avis)
import { io } from 'socket.io-client'
import { MSG } from '../shared/messages.js'
import { tablesNeeded, overlaps } from '../shared/booking.js'

const [command, ...args] = process.argv.slice(2)
const socket = io('http://localhost:3001')
const wait = (ms) => new Promise((r) => setTimeout(r, ms))

// On récupère l'état comme le ferait l'écran de la réception.
const state = { tables: [], resas: null }
socket.on(MSG.ALL_STATE, (t) => { state.tables = t })
socket.on(MSG.RESA_LIST, (d) => { state.resas = d.reservations })

socket.on('connect', async () => {
  socket.emit(MSG.JOIN, { role: 'reception' })
  await wait(300)
  const items = state.tables.flatMap((t) => t.items.map((i) => ({ ...i, tableId: t.id })))

  if (command === 'ouvrir') {
    for (const id of args) socket.emit(MSG.TABLE_OPEN, { tableId: Number(id) })
    if (args.length === 2) {
      await wait(100)
      socket.emit(MSG.TABLE_LINK, { tableId: Number(args[0]), otherId: Number(args[1]) })
    }
    console.log(`Table(s) ${args.join(' + ')} ouverte(s)`)
  } else if (command === 'installer') {
    const resa = state.resas?.find((r) => r.id === args[0])
    if (!resa) { console.log('Réservation introuvable'); return socket.close() }
    // Tables libres maintenant et pas déjà attribuées à une réservation qui chevauche.
    const taken = state.resas.filter((r) => r !== resa && r.status !== 'annulee' && overlaps(r, resa)).flatMap((r) => r.tableIds)
    const free = state.tables.filter((t) => !t.open && !taken.includes(t.id)).map((t) => t.id)
    const tableIds = resa.tableIds.length ? resa.tableIds : free.slice(0, tablesNeeded(resa.guests))
    socket.emit(MSG.RESA_ASSIGN, { id: resa.id, tableIds }, async (res) => {
      if (res?.error) { console.log(res.error); return socket.close() }
      socket.emit(MSG.RESA_SEAT, { id: resa.id })
      await wait(100)
      console.log(`Réservation ${resa.id} installée sur la table ${tableIds.join(' + ')}`)
      socket.close()
    })
    return
  } else if (command === 'accepter' || command === 'refuser') {
    const pending = items.filter((i) => i.request?.status === 'en_attente')
    for (const i of pending) socket.emit(MSG.EDIT_ANSWER, { tableId: i.tableId, itemId: i.id, accepted: command === 'accepter' })
    console.log(`${pending.length} demande(s) ${command === 'accepter' ? 'acceptée(s)' : 'refusée(s)'}`)
  } else if (command === 'pret') {
    const sent = items.filter((i) => i.status === 'envoye')
    for (const i of sent) socket.emit(MSG.TICKET_READY, { tableId: i.tableId, itemId: i.id })
    console.log(`${sent.length} plat(s) prêt(s)`)
  } else if (command === 'liberer') {
    socket.emit(MSG.TABLE_CLOSE, { tableId: Number(args[0]) })
    console.log(`Table ${args[0]} libérée`)
  } else if (command === 'demo') {
    const connectRole = (role, deviceId) => new Promise((resolve) => {
      const s = io('http://localhost:3001')
      s.once('connect', () => {
        s.emit(MSG.JOIN, { role, deviceId })
        resolve(s)
      })
    })
    const waiter1 = await connectRole('serveur', 1)
    const cuisine = await connectRole('cuisine')
    await wait(150)

    const seedOrder = async (tableId, orders, serveAll = true) => {
      socket.emit(MSG.TABLE_CLOSE, { tableId })
      await wait(80)
      socket.emit(MSG.TABLE_OPEN, { tableId })
      await wait(80)
      for (const { seat, dishes } of orders) {
        socket.emit(MSG.SEAT_OPEN, { tableId, seat })
        await wait(30)
        for (const dishId of dishes) socket.emit(MSG.ORDER_ADD, { tableId, seat, dishId })
        await wait(30)
        socket.emit(MSG.SEAT_VALIDATE, { tableId, seat, validated: true })
      }
      await wait(80)
      socket.emit(MSG.ORDER_SEND, { tableId })
      await wait(140)
      if (serveAll) {
        const items = state.tables.find((t) => t.id === tableId)?.items ?? []
        for (const item of items) cuisine.emit(MSG.TICKET_READY, { tableId, itemId: item.id })
        await wait(120)
        for (const item of items) waiter1.emit(MSG.DISH_SERVED, { tableId, itemId: item.id })
        await wait(100)
      }
    }

    await seedOrder(1, [
      { seat: 1, dishes: ['burrata', 'boeuf', 'fondant'] },
      { seat: 2, dishes: ['bar', 'tarte'] },
    ], true)
    socket.emit(MSG.BILL_REQUEST, { tableId: 1 })
    await wait(80)
    socket.emit(MSG.PAY, { tableId: 1, scope: 'convives', seats: [1] })

    await seedOrder(2, [
      { seat: 1, dishes: ['burrata', 'boeuf', 'fondant'] },
      { seat: 2, dishes: ['bar', 'tarte'] },
    ], true)
    socket.emit(MSG.BILL_REQUEST, { tableId: 2 })
    await wait(80)
    socket.emit(MSG.PAY, { tableId: 2, scope: 'table' })

    await seedOrder(4, [
      { seat: 1, dishes: ['tartare', 'risotto'] },
      { seat: 2, dishes: ['veloute', 'pavlova'] },
    ], false)

    socket.emit(MSG.REVIEW_ADD, { tableId: 2, stars: 5, comment: "Très simple de payer la part d'un ami via le QR !" })
    socket.emit(MSG.REVIEW_ADD, { tableId: 4, stars: 4, comment: 'Service fluide, paiement QR rapide.' })
    await wait(150)
    waiter1.close()
    cuisine.close()
    console.log('Démo fin de repas chargée : Table 1 (58/95 €), Table 2 (soldée 95 €), Table 4 (en cours) + 2 avis')
  } else {
    console.log('Commandes : ouvrir, installer, accepter, refuser, pret, liberer, demo')
  }
  await wait(200)
  socket.close()
})
