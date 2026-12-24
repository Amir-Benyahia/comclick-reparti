// Les règles de réservation, communes au serveur, à l'appli téléphone et à la réception.

export const TABLES = 20 // vingt tables pour les deux serveurs
export const TABLE_ORDER = Array.from({length: 10}, (_, i) => [i+1, i+11]).flat()
const waiterAssignments = new Map()
export const waiterFor = id => waiterAssignments.get(Number(id)) ?? (Number(id) <= 10 ? 1 : 2)
// Affectations du restaurant (source autoritaire : processus serveur).
export function assignWaiter(id, waiterId) { waiterAssignments.set(Number(id), Number(waiterId)) }
export const SEATS_PER_TABLE = 4
export const MAX_GUESTS = 8 // au-delà, on demande d'appeler le restaurant
export const DAYS_AHEAD = 21 // on réserve sur 3 semaines
export const MEAL_DURATION = 90 // une table est occupée 1h30

export const SERVICES = {
  midi: { label: 'Déjeuner', slots: ['12:00', '12:30', '13:00', '13:30'] },
  soir: { label: 'Dîner', slots: ['19:00', '19:30', '20:00', '20:30', '21:00'] },
}

// Répartition de démonstration des zones : les six tables d'origine restent inchangées.
export const ZONES = ['Intérieur', 'Extérieur']

export const TABLE_ZONES = Object.fromEntries(
  Array.from({ length: TABLES }, (_, i) => {
    const id = i + 1
    return [id, (id <= 4 || (id >= 7 && id <= 12)) ? 'Intérieur' : 'Extérieur']
  })
)

export const PLACEMENTS = ['Intérieur', 'Extérieur', 'Pas de préférence']

export const OCCASIONS = ['Aucune', 'Anniversaire', 'Repas d\'affaires', 'En amoureux', 'Fête de famille']

export function zoneOfTable(tableId) {
  return TABLE_ZONES[Number(tableId)] ?? 'Intérieur'
}

export function tablesInZone(placement) {
  if (placement === 'Intérieur' || placement === 'Extérieur') {
    return Object.entries(TABLE_ZONES)
      .filter(([, zone]) => zone === placement)
      .map(([id]) => Number(id))
  }
  return Array.from({ length: TABLES }, (_, i) => i + 1)
}

export function tablesNeeded(guests) {
  return Math.ceil(guests / SEATS_PER_TABLE)
}

export function toMinutes(time) {
  const [h, m] = time.split(':').map(Number)
  return h * 60 + m
}

// Deux réservations du même jour qui se chevauchent (un repas dure 1h30).
export function overlaps(a, b) {
  return a.date === b.date && Math.abs(toMinutes(a.time) - toMinutes(b.time)) < MEAL_DURATION
}

// "2026-11-16" à partir d'une date, en heure locale.
export function dateKey(d) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function fromKey(key) {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

// Les n prochains jours à partir d'aujourd'hui.
export function nextDays(n = DAYS_AHEAD) {
  const today = new Date()
  return Array.from({ length: n }, (_, i) => {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i)
    return dateKey(d)
  })
}

export function formatDay(key, long = false) {
  return fromKey(key).toLocaleDateString('fr-FR', long
    ? { weekday: 'long', day: 'numeric', month: 'long' }
    : { weekday: 'short', day: 'numeric' })
}
