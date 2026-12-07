// Les règles communes au serveur et à la table.

// Une demande de modification attend la réponse de la cuisine.
export function isPending(item) {
  return item.request?.status === 'en_attente' || item.request?.status === 'alternative'
}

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
    && !table.items.some(isPending)
}

// Même règle pour un groupe de tables couplées : tout le groupe doit être prêt.
export function canSendGroup(group) {
  const clients = group.flatMap((t) => t.clients)
  const items = group.flatMap((t) => t.items)
  return clients.length > 0
    && clients.every((c) => c.validated)
    && items.some((i) => i.status === 'choisi')
    && !items.some(isPending)
}

// Ce que doit un client : ses plats déjà envoyés en cuisine.
export function billOf(table, seat, priceOf) {
  return table.items
    .filter((i) => i.seat === seat && i.status !== 'choisi')
    .reduce((sum, i) => sum + priceOf(i.dishId), 0)
}

// Le passage à l'addition est possible dès que tous les plats envoyés sont servis.
export function canRequestBill(table) {
  if (!table?.open) return false
  const items = table.items ?? []
  const sent = items.filter((i) => i.status !== 'choisi')
  return sent.length > 0 && items.every((i) => i.status === 'servi')
}

// Le paiement n'est disponible qu'une fois le repas terminé (addition demandée) et tous les plats servis.
export function canPay(table) {
  return !!table?.billRequested && canRequestBill(table)
}

/**
 * Calcule l'état détaillé de l'addition d'une table (total, payé, reste et détail par place).
 */
export function billSummary(table, priceOf) {
  const sent = (table?.items ?? []).filter((i) => i.status !== 'choisi')
  const total = +sent.reduce((sum, i) => sum + priceOf(i.dishId), 0).toFixed(2)
  const itemsPaid = +sent.filter((i) => i.paid).reduce((sum, i) => sum + priceOf(i.dishId), 0).toFixed(2)
  const extraPaid = Math.max(0, Number(table?.equalPaid ?? 0))
  const paid = total > 0 ? Math.min(total, +(itemsPaid + extraPaid).toFixed(2)) : 0
  const remaining = Math.max(0, +(total - paid).toFixed(2))
  const settled = total > 0 && remaining <= 0.01

  const seatNums = Array.from(new Set([
    ...(table?.clients ?? []).map((c) => c.seat),
    ...sent.map((i) => i.seat),
  ])).sort((a, b) => a - b)

  const bySeat = {}
  for (const seat of seatNums) {
    const items = sent.filter((i) => i.seat === seat)
    const seatTotal = +items.reduce((sum, i) => sum + priceOf(i.dishId), 0).toFixed(2)
    const seatPaid = settled
      ? seatTotal
      : +items.filter((i) => i.paid).reduce((sum, i) => sum + priceOf(i.dishId), 0).toFixed(2)
    const seatRemaining = Math.max(0, +(seatTotal - seatPaid).toFixed(2))
    bySeat[seat] = {
      seat,
      items,
      total: seatTotal,
      paid: seatPaid,
      remaining: seatRemaining,
      settled: seatTotal > 0 && seatRemaining <= 0.01,
    }
  }

  return {
    total,
    paid,
    remaining,
    settled,
    tips: +(Number(table?.tips ?? 0)).toFixed(2),
    cashRequest: table?.cashRequest ?? null,
    bySeat,
  }
}
