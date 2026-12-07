// Test bout en bout fin de repas (addition partagée, espèces, encaissement ciblé et avis serveur).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { io } from 'socket.io-client'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MSG } from '../shared/messages.js'

const port = Number(process.env.TEST_PORT) || 31092
const dir = mkdtempSync(join(tmpdir(), 'comclick-pay-'))
const server = spawn(process.execPath, ['server/index.js'], {
  env: { ...process.env, PORT: String(port), COMCLICK_CONTACTS_FILE: join(dir, 'contacts.json') },
  stdio: 'ignore',
})
const clients = []
const wait = (ms) => new Promise((r) => setTimeout(r, ms))
async function until(fn) {
  for (let i = 0; i < 100; i++) {
    const v = fn()
    if (v) return v
    await wait(30)
  }
  throw Error('État attendu non reçu')
}
function ask(s, event, data) {
  return new Promise((resolve, reject) => s.timeout(3000).emit(event, data, (err, res) => (err ? reject(err) : resolve(res))))
}
async function connect(role, tableId, deviceId) {
  const s = io(`http://localhost:${port}`, { autoConnect: false, reconnection: false })
  clients.push(s)
  const state = { tables: [], reviews: [], table: null }
  s.on(MSG.ALL_STATE, (v) => { state.tables = v })
  s.on(MSG.WAITER_REVIEWS, (v) => { state.reviews = v })
  s.on(MSG.TABLE_STATE, (v) => { state.table = v })
  await new Promise((resolve, reject) => {
    s.once('connect', resolve)
    s.once('connect_error', reject)
    s.connect()
  })
  s.emit(MSG.JOIN, { role, tableId, deviceId })
  return { s, state }
}

try {
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`http://localhost:${port}/api/info`)).ok) break } catch {}
    await wait(50)
  }
  const w1 = await connect('serveur', undefined, 1)
  const w2 = await connect('serveur', undefined, 2)
  const rec = await connect('reception')
  const cuisine = await connect('cuisine')
  const t1 = await connect('table', 1)
  const mobile = await connect('mobile', 1)

  await until(() => w1.state.tables.length === 20)
  rec.s.emit(MSG.TABLE_OPEN, { tableId: 1 })
  await until(() => t1.state.table?.open)

  t1.s.emit(MSG.SEAT_OPEN, { tableId: 1, seat: 1 })
  t1.s.emit(MSG.SEAT_OPEN, { tableId: 1, seat: 2 })
  for (const d of ['burrata', 'boeuf', 'fondant']) t1.s.emit(MSG.ORDER_ADD, { tableId: 1, seat: 1, dishId: d })
  for (const d of ['bar', 'tarte']) t1.s.emit(MSG.ORDER_ADD, { tableId: 1, seat: 2, dishId: d })
  t1.s.emit(MSG.SEAT_VALIDATE, { tableId: 1, seat: 1, validated: true })
  t1.s.emit(MSG.SEAT_VALIDATE, { tableId: 1, seat: 2, validated: true })
  t1.s.emit(MSG.ORDER_SEND, { tableId: 1 })

  const items = await until(() => {
    const tbl = cuisine.state.tables.find((x) => x.id === 1)
    return tbl?.items.length === 5 && tbl.items.every((i) => i.status === 'envoye') ? tbl.items : null
  })
  // Tant que les plats ne sont pas tous servis, le paiement est refusé
  assert.ok((await ask(mobile.s, MSG.PAY, { tableId: 1, scope: 'table' })).error)

  for (const it of items) cuisine.s.emit(MSG.TICKET_READY, { tableId: 1, itemId: it.id })
  await until(() => w1.state.tables.find((x) => x.id === 1)?.items.every((i) => i.status === 'pret'))
  for (const cat of ['Entrées', 'Plats', 'Desserts']) {
    assert.ok((await ask(w1.s, MSG.COURSE_SERVED, { tableId: 1, category: cat })).ok)
  }

  // Même servis, les clients mangent encore : paiement bloqué tant que le repas n'est pas terminé
  assert.ok((await ask(mobile.s, MSG.PAY, { tableId: 1, scope: 'table' })).error)

  // La table termine le repas et demande l'addition
  assert.ok((await ask(t1.s, MSG.BILL_REQUEST, { tableId: 1 })).ok)
  // Plus possible d'ajouter une place en pleine addition
  t1.s.emit(MSG.SEAT_OPEN, { tableId: 1, seat: 3 })
  await wait(80)
  assert.equal(t1.state.table.clients.some((c) => c.seat === 3), false)

  // Paiement pour Place 1 (58 €) depuis mobile
  const pay1 = await ask(mobile.s, MSG.PAY, { tableId: 1, scope: 'convives', seats: [1] })
  assert.equal(pay1.bill.paid, 58)
  assert.equal(pay1.bill.remaining, 37)

  // Demande d'espèces pour Place 2 (37 €) depuis la table
  assert.ok((await ask(t1.s, MSG.PAY_CASH_REQUEST, { tableId: 1, amount: 37, label: 'Place 2' })).ok)
  await until(() => w1.state.tables.find((x) => x.id === 1)?.cashRequest?.amount === 37)

  // Serveur 2 (zone B) ne peut pas encaisser la table 1 (zone A)
  assert.ok((await ask(w2.s, MSG.PAY_CASH_CONFIRM, { tableId: 1 })).error)
  // Serveur 1 (zone A) encaisse
  assert.ok((await ask(w1.s, MSG.PAY_CASH_CONFIRM, { tableId: 1 })).ok)
  await until(() => mobile.state.table?.bill?.settled === true)

  // Envoi d'avis reçu par les serveurs
  assert.ok((await ask(mobile.s, MSG.REVIEW_ADD, { tableId: 1, stars: 5, comment: 'Parfait' })).ok)
  await until(() => w1.state.reviews.length === 1 && w1.state.reviews[0].comment === 'Parfait')

  // Libération de la table par Serveur 1
  assert.ok((await ask(w1.s, MSG.TABLE_RELEASE, { tableId: 1 })).ok)
  await until(() => t1.state.table?.open === false)
  console.log('OK : addition partagée, espèces, sécurité zone serveur, avis et clôture table.')
} finally {
  for (const s of clients) s.close()
  if (server.exitCode === null) {
    server.kill()
    await new Promise((r) => server.once('exit', r))
  }
  rmSync(dir, { recursive: true, force: true })
}
