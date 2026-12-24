// Les règles communes au serveur et à la table.

// Une demande de modification attend une réponse : d'abord le serveur ('serveur'),
// puis la cuisine si le serveur la lui transmet ('en_attente').
export function isPending(item) {
  return ['serveur', 'en_attente', 'alternative'].includes(item.request?.status)
}

// Un partage correspond à deux portions égales. Tant que la seconde n'est
// pas réclamée, le plat reste dans l'espace commun et ne part pas en cuisine.
export const isOpenShare = item => item.status === 'choisi' && item.sharedWith?.length === 1

// Un client peut valider s'il n'a aucune demande en attente.
export function canValidate(table, seat) {
  return !table.items.some((i) => i.seat === seat && isPending(i))
}

// La commande peut partir en cuisine quand tous les clients assis ont validé,
// qu'il y a au moins un plat choisi et qu'aucune demande n'attend la cuisine.
export function canSend(table) {
  return table.clients.length > 0
    && table.clients.every((c) => c.validated)
    && table.items.some((i) => i.status === 'choisi')
    && !table.items.some(i=>isPending(i)||isOpenShare(i))
}

// Même règle pour un groupe de tables couplées : tout le groupe doit être prêt.
export function canSendGroup(group) {
  const clients = group.flatMap((t) => t.clients)
  const items = group.flatMap((t) => t.items)
  return clients.length > 0
    && clients.every((c) => c.validated)
    && items.some((i) => i.status === 'choisi')
    && !items.some(i=>isPending(i)||isOpenShare(i))
}

// Total des boissons commandées pour une place donnée (ou toute la table si seat est null).
export function drinksBillOf(table, seat = null) {
  return (table?.drinkOrders ?? []).reduce(
    (sum, o) => sum + o.items
      .filter((it) => seat === null || (it.seat ?? o.seat) === seat)
      .reduce((s, it) => s + (it.price ?? 0) * (it.qty ?? 1), 0),
    0,
  )
}

// Un plat partagé (sharedWith) est divisé entre ceux qui le partagent.
export function shareOf(item, seat, price) {
  if (item.sharedWith?.length) return item.sharedWith.includes(seat) ? price / 2 : 0
  return item.seat === seat ? price : 0
}

// Ce que doit un client : ses plats déjà envoyés en cuisine (sa part des plats partagés)
// + ses boissons commandées.
export function billOf(table, seat, priceOf) {
  const dishes = (table?.items ?? [])
    .filter((i) => i.status !== 'choisi')
    .reduce((sum, i) => sum + shareOf(i, seat, priceOf(i.dishId)), 0)
  return Math.round((dishes + drinksBillOf(table, seat)) * 100) / 100
}

// Total de toute la table : plats envoyés + toutes les boissons commandées.
export function tableBillOf(table, priceOf) {
  const dishes = (table?.items ?? [])
    .filter((i) => i.status !== 'choisi')
    .reduce((sum, i) => sum + priceOf(i.dishId), 0)
  return Math.round((dishes + drinksBillOf(table, null)) * 100) / 100
}
