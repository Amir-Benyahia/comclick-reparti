// La ligne sous un plat qui dit où en est sa modification.
import { findDish, modsSummary } from '../../shared/menu.js'
import Countdown from './Countdown.jsx'

export default function RequestStatus({ item }) {
  const r = item.request
  if (r?.status === 'serveur') {
    return <Countdown deadline={r.deadline} label="Demande au serveur" />
  }
  if (r?.status === 'en_attente') {
    return <Countdown deadline={r.deadline} label={r.forwarded ? 'Le serveur a demandé à la cuisine' : 'Demande en cuisine'} />
  }
  if (r?.status === 'alternative') {
    return <div className="req editing">Le chef propose : {findDish(r.proposalDishId)?.name ?? 'un autre plat'} · Réponse attendue</div>
  }
  if (r?.status === 'refusee' || r?.status === 'expiree') {
    return (
      <div className="req refused">
        {r.status === 'refusee' ? 'Modification refusée' : 'Délai dépassé'} · Vous pouvez modifier votre choix avant d’envoyer la commande
      </div>
    )
  }
  if (item.mods) return <div className="req accepted">✓ {modsSummary(item.mods)}</div>
  return null
}
