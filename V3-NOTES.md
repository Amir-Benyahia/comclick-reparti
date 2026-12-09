# COMCLICK — V3 tablette

Installation : `npm ci`, puis `npm run dev`. Les dépendances et les données locales ne sont pas incluses. Pour garder vos réservations et comptes, recopiez le dossier `data` de la V2.

## Vérification manuelle
- Créer deux réservations au même créneau : avertissement et confirmation volontaire ; commentaire facultatif.
- Vérifier l'onglet Réservations, choisir une date, utiliser le planning ou le direct ; déplacer une réservation non installée vers une table libre (numéro).
- Accueillir puis installer avec un serveur ; consulter les notifications récentes du serveur responsable.
- Sur une table ouverte, commander des plats distincts par place, les préparer en cuisine, puis cliquer Servir sur le serveur. Vérifier les pictogrammes sur la table et la disparition après Servi.
- Demander Aide pour une tâche prête, accepter/refuser avec l'autre serveur, puis servir avec le serveur désigné.
- Vérifier l'ordre boissons (si intégrées au menu), entrées, plats, desserts.

## Limites
Les pictogrammes SVG locaux sont des illustrations provisoires, pas des photos. Les boissons dépendent du travail du collègue. La réaffectation est manuelle ; les nouvelles réservations tiennent compte de la charge et des annulations, mais pas de rééquilibrage global automatique le jour J. Les anciens endpoints de liste d'attente et d'arrivée sont conservés pour compatibilité ; l'interface client ne les propose plus. Les tests unitaires existants passent ; compilation Vite et tests Socket.IO non exécutés faute de dépendances disponibles localement. Aucune modification du dépôt distant.
