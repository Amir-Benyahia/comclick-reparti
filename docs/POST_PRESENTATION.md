# COMCLICK – retours post-présentation

Base : `b18749d716f3db99bf0564fa72b5596d31c23508`.

## Démarrage
```
npm ci
npm run dev
```

- Administration : http://localhost:5173/admin
- Alexis : http://localhost:5173/serveur/1
- Hugo : http://localhost:5173/serveur/2
- Table 1 : http://localhost:5173/table/1
- Cuisine : http://localhost:5173/cuisine

La console admin est ouverte sans code en développement local si aucun code n'est configuré.
Pour protéger les nouvelles opérations admin, définir `COMCLICK_ADMIN_TOKEN` dans
l'environnement du serveur Node (pas dans le bundle React). En production
(`NODE_ENV=production`), la connexion admin est refusée sans ce paramètre.
Les anciens rôles sont ceux du prototype, sans authentification complète.

## Scénarios de validation manuelle
1. Ouvrir trois places à la table 1 depuis l'administration, sans plats : les
   trois zones restent de même taille ; la quatrième est neutre et inactive.
2. Fermer puis initialiser avec deux places, une entrée servie et un plat prêt.
   La table montre le repas en cours ; le suivi serveur indique les états.
   Chaque plat choisi pour l'initialisation est reproduit à chaque place.
3. Depuis le suivi des tables, réaffecter la table 1 de Alexis à Hugo. Les cartes
   et les tâches doivent disparaître chez Alexis et apparaître chez Hugo.
   Les tables liées, ou associées à des réservations groupées non terminées,
   suivent le transfert pour préserver la cohérence du groupe.
4. Sur une réservation confirmée, utiliser « Changer les tables » ; le serveur
   vérifie la capacité, les chevauchements et le secteur du groupe.
5. Avec une table de trois personnes, ouvrir les QR des places 1, 2 et 3
   sur des téléphones/navigateurs distincts. Proposer un plat à partager depuis
   le premier. Une moitié reste au centre ; glisser dans la zone de la place 2.
   La moitié disparaît du centre ; la place 3 ne peut pas la prendre.
   Si la place 2 quitte le partage avant envoi, la moitié redevient disponible.
   La commande part avec deux convives, chacun à la moitié du prix.
   Un partage incomplet ne part pas en cuisine (annuler le partage si nécessaire).
6. Depuis l'administration, fermer une table en préparation ou pendant le repas.
   Les clients, commandes, boissons et tâches disparaissent ; une éventuelle
   table couplée ferme aussi et la réservation installée passe à terminée.

Les affectations de serveurs sont sauvegardées avec les réservations. Les sessions
actives des tables restent en mémoire du processus, comme dans la version initiale.
Le déploiement doit mettre à jour le frontend et le serveur Node Socket.IO.

## Tests
```
npm run build
node --test tests/post-presentation.test.js
```
Le dernier test lance un serveur isolé, sans modifier les réservations locales.
Cinq tests historiques de réservation échouent déjà sur la version de base.

## V2 – ergonomie tablette
Le suivi du serveur affiche ses tables occupées et les réservations du jour.
Le transfert se fait directement depuis la carte concernée ; seules les tables
ouvertes ou associées à une réservation confirmée non passée sont transférables
par leur serveur actuel. Les réservations à venir peuvent aussi être transférées
dans l'onglet Réservations. L'administration conserve la gestion globale.
Les groupes de tables liées ou de réservations groupées non passées restent
ensemble et l'affectation du secteur est conservée après le transfert.

Les notifications et les bons de cuisine deviennent compacts, sur deux
colonnes lorsque la largeur le permet. La cuisine a un filtre « Prêtes » distinct.
La table tactile garde des repères doux, une petite indication de numéro de
table et des transitions courtes, désactivées si la réduction des animations
est demandée par le système.

## V3 – visibilité commune et historiques
Les vues Planning et En direct de Réservations montrent les 20 tables aux
deux serveurs, avec leur affectation. La bordure accentuée identifie son
propre secteur. Les tâches, les fiches clients et les actions restent locales
au serveur responsable. Le planning commun ne contient pas les noms ni les
coordonnées des clients.

L'icône Historique du serveur conserve les 40 dernières notifications de
la session (non persistées après rechargement). En cuisine, l'icône Historique
ouvre les plats déjà servis du poste courant tant que les tables sont ouvertes.
Ce ne sont pas des journaux d'audit persistants.
