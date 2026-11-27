// Les comptes clients, les réservations et la liste d'attente.
// Gardés en mémoire comme le reste : ils disparaissent si on relance le serveur.
import {
  TABLES, MAX_GUESTS, MEAL_DURATION, SERVICES, PLACEMENTS,
  tablesNeeded, tablesInZone, toMinutes, nextDays, dateKey, fromKey, overlaps,
} from '../shared/booking.js'

export const accounts = {} // deviceId -> { deviceId, name, phone, email }
export const reservations = []
export const waitlist = []

export function setAccount(deviceId, { name, phone, email }) {
  if (!deviceId) return { error: 'Appareil non identifié.' }
  if (!name?.trim() || !phone?.trim()) return { error: 'Le nom et le téléphone sont obligatoires.' }
  const account = {
    deviceId,
    name: name.trim().slice(0, 60),
    phone: phone.trim().slice(0, 20),
    email: (email ?? '').trim().slice(0, 80),
  }
  accounts[deviceId] = account
  return { account }
}

// Statuts qui bloquent physiquement des tables sur un créneau.
function blocksTable(r) {
  return r.status === 'confirmee' || r.status === 'installee'
}

// Tables déjà prises autour d'une heure donnée (un repas dure 1h30).
function tablesUsed(date, time) {
  return reservations
    .filter((r) => r.date === date && blocksTable(r)
      && Math.abs(toMinutes(r.time) - toMinutes(time)) < MEAL_DURATION)
    .reduce((sum, r) => sum + tablesNeeded(r.guests), 0)
}

function isPast(date, time) {
  const now = new Date()
  if (date !== dateKey(now)) return date < dateKey(now)
  return toMinutes(time) <= now.getHours() * 60 + now.getMinutes()
}

function isFree(date, time, guests) {
  return !isPast(date, time) && tablesUsed(date, time) + tablesNeeded(guests) <= TABLES
}

// Tables déjà attribuées sur un créneau (ou en attente de réponse).
export function takenTablesAt(date, time, excludeResa = null) {
  const probe = { date, time }
  return reservations
    .filter((o) => o !== excludeResa && blocksTable(o) && overlaps(o, probe))
    .flatMap((o) => o.tableIds)
}

export function freeTablesInZone(date, time, placement, excludeResa = null) {
  const taken = takenTablesAt(date, time, excludeResa)
  return tablesInZone(placement).filter((id) => !taken.includes(id))
}

// Pour chaque service, les créneaux : libres globalement et par zone (Intérieur / Extérieur).
export function availability(date, guests) {
  const needed = tablesNeeded(guests)
  const result = {}
  for (const [key, service] of Object.entries(SERVICES)) {
    result[key] = {
      label: service.label,
      slots: service.slots.map((time) => {
        const past = isPast(date, time)
        const freeInt = past ? 0 : freeTablesInZone(date, time, 'Intérieur').length
        const freeExt = past ? 0 : freeTablesInZone(date, time, 'Extérieur').length
        return {
          time,
          free: !past && (freeInt + freeExt) >= needed && isFree(date, time, guests),
          freeInterior: freeInt,
          freeExterior: freeExt,
          past,
        }
      }),
    }
  }
  return result
}

function checkRequest({ date, time, guests, name, phone }) {
  if (!nextDays().includes(date)) return 'Date hors des 3 semaines de réservation.'
  if (!Object.values(SERVICES).some((s) => s.slots.includes(time))) return 'Créneau inconnu.'
  if (!(guests >= 1 && guests <= MAX_GUESTS)) return 'Nombre de personnes invalide.'
  if (!name?.trim() || !phone?.trim()) return 'Le nom et le téléphone sont obligatoires.'
  return null
}

// Le client envoie une demande de réservation : elle arrive "en_attente" chez le réceptionniste.
export function create(data, deviceId) {
  const guests = Number(data.guests)
  const error = checkRequest({ ...data, guests })
  if (error) return { error }

  const resa = {
    id: Math.random().toString(36).slice(2, 8).toUpperCase(),
    deviceId,
    date: data.date,
    time: data.time,
    guests,
    name: data.name.trim().slice(0, 60),
    phone: data.phone.trim().slice(0, 20),
    occasion: data.occasion ?? 'Aucune',
    placement: PLACEMENTS.includes(data.placement) ? data.placement : 'Pas de préférence',
    diets: data.diets ?? [],
    note: (data.note ?? '').slice(0, 200),
    guestList: [], // les invités qui ont rempli le lien partagé
    confirmed: false, // confirmé après le rappel de la veille
    status: 'en_attente', // en_attente, alternative, confirmee, refusee, installee, annulee
    tableIds: [], // attribuées par la réception
    alternative: null, // { date, time, placement, note }
    refuseReason: '',
    createdAt: Date.now(),
  }
  reservations.unshift(resa)
  return { resa }
}

export function find(id) {
  return reservations.find((r) => r.id === id)
}

export function cancel(id) {
  const r = find(id)
  if (!r || !['en_attente', 'alternative', 'confirmee'].includes(r.status)) return null
  r.status = 'annulee'
  r.tableIds = []
  r.alternative = null
  return r
}

export function confirm(id) {
  const r = find(id)
  if (r && r.status === 'confirmee') r.confirmed = true
  return r
}

// Les tables déjà attribuées à d'autres réservations qui chevauchent celle-ci.
export function takenTables(r) {
  return reservations
    .filter((o) => o !== r && blocksTable(o) && overlaps(o, r))
    .flatMap((o) => o.tableIds)
}

// La réception accepte une demande en attente et lui attribue ses tables.
export function accept(id, tableIds) {
  const r = find(id)
  if (!r || !['en_attente', 'confirmee'].includes(r.status)) return { error: 'Demande introuvable ou déjà traitée.' }
  const ids = [...new Set((tableIds ?? []).map(Number))].filter((t) => t >= 1 && t <= TABLES)
  const needed = tablesNeeded(r.guests)
  if (ids.length !== needed) return { error: `Il faut sélectionner exactement ${needed} table(s).` }
  const taken = takenTables(r)
  if (ids.some((t) => taken.includes(t))) return { error: 'Une de ces tables est déjà prise sur ce créneau.' }
  r.tableIds = ids
  r.status = 'confirmee'
  r.alternative = null
  r.refuseReason = ''
  return { resa: r }
}

// Alias pour réattribuer les tables d'une réservation confirmée.
export function assign(id, tableIds) {
  return accept(id, tableIds)
}

// La réception refuse une demande en cas d'indisponibilité.
export function refuse(id, reason) {
  const r = find(id)
  if (!r || !['en_attente', 'alternative', 'confirmee'].includes(r.status)) return { error: 'Réservation introuvable.' }
  r.status = 'refusee'
  r.refuseReason = (reason ?? '').trim().slice(0, 200) || 'Indisponibilité sur le créneau demandé.'
  r.tableIds = []
  r.alternative = null
  return { resa: r }
}

// La réception propose une alternative (autre horaire et/ou autre emplacement).
export function proposeAlternative(id, { date, time, placement, note }) {
  const r = find(id)
  if (!r || !['en_attente', 'confirmee'].includes(r.status)) return { error: 'Réservation introuvable.' }
  if (!nextDays().includes(date)) return { error: 'Date invalide.' }
  if (!Object.values(SERVICES).some((s) => s.slots.includes(time))) return { error: 'Créneau invalide.' }
  if (isPast(date, time)) return { error: 'Ce créneau est déjà passé.' }
  const chosenPlacement = PLACEMENTS.includes(placement) ? placement : 'Pas de préférence'
  const freeInZone = freeTablesInZone(date, time, chosenPlacement, r)
  if (freeInZone.length < tablesNeeded(r.guests)) {
    return { error: `Pas assez de tables libres en zone ${chosenPlacement} à ${time}.` }
  }

  r.status = 'alternative'
  r.tableIds = []
  r.alternative = {
    date,
    time,
    placement: chosenPlacement,
    note: (note ?? '').trim().slice(0, 200),
  }
  return { resa: r }
}

// Le client accepte ou refuse l'alternative proposée par la réception.
export function answerAlternative(id, accepted) {
  const r = find(id)
  if (!r || r.status !== 'alternative' || !r.alternative) return { error: 'Aucune alternative en attente.' }

  if (!accepted) {
    r.status = 'refusee'
    r.refuseReason = 'Alternative refusée par le client.'
    r.alternative = null
    return { resa: r }
  }

  const { date, time, placement } = r.alternative
  const needed = tablesNeeded(r.guests)
  const freeInZone = freeTablesInZone(date, time, placement, r)
  if (freeInZone.length < needed) {
    return { error: 'Les tables de ce créneau alternatif viennent d\'être prises.' }
  }

  r.date = date
  r.time = time
  r.placement = placement
  r.tableIds = freeInZone.slice(0, needed)
  r.status = 'confirmee'
  r.confirmed = true
  r.alternative = null
  r.refuseReason = ''
  return { resa: r }
}

export function seat(id) {
  const r = find(id)
  if (!r || r.status !== 'confirmee' || r.tableIds.length === 0) return null
  r.status = 'installee'
  return r
}

// ----- Invités -----
export function inviteInfo(code) {
  const r = find(code)
  if (!r || ['annulee', 'refusee'].includes(r.status)) return { error: 'Réservation introuvable.' }
  return {
    info: {
      date: r.date, time: r.time, guests: r.guests, host: r.name,
      joined: r.guestList.map((g) => g.name),
    },
  }
}

export function addGuest(code, { name, diets, allergies }) {
  const r = find(code)
  if (!r || ['annulee', 'refusee'].includes(r.status)) return { error: 'Réservation introuvable.' }
  if (!name?.trim()) return { error: 'Indiquez votre prénom.' }
  if (r.guestList.length >= r.guests - 1) return { error: 'Tous les invités ont déjà répondu.' }
  r.guestList.push({ name: name.trim().slice(0, 40), diets: diets ?? [], allergies: (allergies ?? '').slice(0, 120) })
  return { resa: r }
}

// ----- Liste d'attente -----
export function joinWaitlist(data, deviceId) {
  const guests = Number(data.guests)
  const error = checkRequest({ ...data, guests })
  if (error) return { error }
  const entry = {
    id: 'W' + Math.random().toString(36).slice(2, 7).toUpperCase(),
    deviceId, date: data.date, time: data.time, guests,
    name: data.name.trim().slice(0, 60), phone: data.phone.trim().slice(0, 20),
    status: 'attente', // attente, proposee, convertie, annulee
  }
  waitlist.push(entry)
  return { entry }
}

// Après une annulation ou un refus : les premiers de la liste pour qui ça rentre maintenant sont prévenus.
export function checkWaitlist(date) {
  const changed = []
  for (const w of waitlist) {
    if (w.date === date && w.status === 'attente' && isFree(w.date, w.time, w.guests)) {
      w.status = 'proposee'
      changed.push(w)
    }
  }
  return changed
}

export function acceptWait(id) {
  const w = waitlist.find((x) => x.id === id)
  if (!w || w.status !== 'proposee') return { error: 'Cette proposition n\'est plus valable.' }
  const res = create(w, w.deviceId)
  if (res.error) { w.status = 'attente'; return res }
  // Liste d'attente acceptée : confirme directement avec attribution auto
  const needed = tablesNeeded(w.guests)
  const free = freeTablesInZone(w.date, w.time, 'Pas de préférence')
  if (free.length >= needed) {
    res.resa.status = 'confirmee'
    res.resa.tableIds = free.slice(0, needed)
  }
  w.status = 'convertie'
  return res
}

export function declineWait(id) {
  const w = waitlist.find((x) => x.id === id)
  if (w) w.status = 'annulee'
  return w
}

export function forDevice(deviceId) {
  return {
    account: accounts[deviceId] ?? null,
    resas: reservations.filter((r) => r.deviceId === deviceId),
    waitlist: waitlist.filter((w) => w.deviceId === deviceId && w.status !== 'convertie'),
  }
}

// Données de démonstration réalistes pour que la réception voie des cas concrets dès le démarrage.
export function seed() {
  const days = nextDays()
  const today = days[0]
  const tomorrow = days[1]

  // 1) Deux demandes en attente de validation par la réception (scénario démo)
  reservations.push(
    {
      id: 'REQ01',
      deviceId: null,
      date: today,
      time: '20:00',
      guests: 2,
      name: 'Camille Moreau',
      phone: '06 42 18 90 12',
      occasion: 'En amoureux',
      placement: 'Extérieur',
      diets: ['Végétarien'],
      note: 'Table en terrasse pour fêter nos 2 ans.',
      guestList: [],
      confirmed: false,
      status: 'en_attente',
      tableIds: [],
      alternative: null,
      refuseReason: '',
      createdAt: Date.now() - 120000,
    },
    {
      id: 'REQ02',
      deviceId: null,
      date: today,
      time: '19:30',
      guests: 6,
      name: 'Lucas Lefèvre',
      phone: '06 77 31 04 55',
      occasion: 'Anniversaire',
      placement: 'Intérieur',
      diets: ['Sans gluten'],
      note: 'Besoin de 2 tables côte à côte si possible.',
      guestList: [{ name: 'Chloé', diets: ['Vegan'], allergies: 'Noix' }],
      confirmed: false,
      status: 'en_attente',
      tableIds: [],
      alternative: null,
      refuseReason: '',
      createdAt: Date.now() - 60000,
    },
    // 2) Réservations confirmées du jour (Extérieur T5 & T6 prises à 20:00 -> idéal pour tester une alternative !)
    {
      id: 'RES101',
      deviceId: null,
      date: today,
      time: '20:00',
      guests: 4,
      name: 'Sophie Laurent',
      phone: '06 11 22 33 44',
      occasion: 'Repas d\'affaires',
      placement: 'Extérieur',
      diets: [],
      note: '',
      guestList: [],
      confirmed: true,
      status: 'confirmee',
      tableIds: [5],
      alternative: null,
      refuseReason: '',
      createdAt: Date.now() - 3600000,
    },
    {
      id: 'RES102',
      deviceId: null,
      date: today,
      time: '20:00',
      guests: 3,
      name: 'Antoine Bernard',
      phone: '06 55 66 77 88',
      occasion: 'Aucune',
      placement: 'Extérieur',
      diets: [],
      note: '',
      guestList: [],
      confirmed: true,
      status: 'confirmee',
      tableIds: [6],
      alternative: null,
      refuseReason: '',
      createdAt: Date.now() - 3200000,
    },
    {
      id: 'RES103',
      deviceId: null,
      date: today,
      time: '19:30',
      guests: 4,
      name: 'Nadia Benali',
      phone: '06 99 88 77 66',
      occasion: 'Fête de famille',
      placement: 'Intérieur',
      diets: ['Halal'],
      note: '',
      guestList: [],
      confirmed: true,
      status: 'confirmee',
      tableIds: [1],
      alternative: null,
      refuseReason: '',
      createdAt: Date.now() - 2800000,
    }
  )

  // 3) Remplissage léger des autres jours
  const names = ['Martin', 'Petit', 'Durand', 'Leroy', 'Simon', 'Garcia', 'Roux']
  let n = 7
  const rand = () => (n = (n * 9301 + 49297) % 233280) / 233280
  for (const date of days.slice(1)) {
    const day = fromKey(date).getDay()
    const busy = day === 5 || day === 6 ? 7 : 3
    for (let i = 0; i < busy; i++) {
      const service = i < 2 ? SERVICES.midi : SERVICES.soir
      const time = service.slots[Math.floor(rand() * service.slots.length)]
      const guests = 2 + Math.floor(rand() * 4)
      if (tablesUsed(date, time) + tablesNeeded(guests) > TABLES) continue
      const placement = rand() > 0.65 ? 'Extérieur' : 'Intérieur'
      const resa = {
        id: 'DEMO' + reservations.length,
        deviceId: null,
        date,
        time,
        guests,
        name: names[Math.floor(rand() * names.length)],
        phone: '06 00 00 00 00',
        occasion: 'Aucune',
        placement,
        diets: [],
        note: '',
        guestList: [],
        confirmed: date === tomorrow,
        status: 'confirmee',
        tableIds: [],
        alternative: null,
        refuseReason: '',
        createdAt: Date.now() - 7200000,
      }
      const freeZone = freeTablesInZone(date, time, placement, resa)
      const freeAny = freeTablesInZone(date, time, 'Pas de préférence', resa)
      const pool = freeZone.length >= tablesNeeded(guests) ? freeZone : freeAny
      resa.tableIds = pool.slice(0, tablesNeeded(guests))
      if (resa.tableIds.length > 0) reservations.push(resa)
    }
  }
}
