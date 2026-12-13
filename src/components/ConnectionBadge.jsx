// Voyant de connexion commun à tous les dispositifs.
// Uniquement un point visible ; statut explicite conservé pour l'accessibilité.
export default function ConnectionBadge({ connected }) {
  const label = connected ? 'Connecté' : 'Déconnecté'
  return (
    <span
      className={'badge connection-dot ' + (connected ? 'ok' : 'ko')}
      role="status"
      aria-label={label}
      title={label}
    />
  )
}
