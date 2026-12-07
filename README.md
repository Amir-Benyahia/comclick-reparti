# COMCLICK réparti — deux serveurs polyvalents

Restaurant connecté : réservation depuis le téléphone, table tactile et trois postes de cuisine. Deux serveurs se partagent la réception ; chacun conserve sa zone de service.

## Lancer

```bash
npm ci
npm run dev
```

| Écran | Adresse |
|---|---|
| Accueil | http://localhost:5173/ |
| Client / réservation | http://localhost:5173/app |
| Serveur 1 — tables 1 à 10 | http://localhost:5173/serveur/1 |
| Serveur 2 — tables 11 à 20 | http://localhost:5173/serveur/2 |
| Table tactile (ex. 1) | http://localhost:5173/table/1 |
| Cuisinier entrées | http://localhost:5173/cuisine/entrees |
| Cuisinier plats | http://localhost:5173/cuisine/plats |
| Cuisinier desserts | http://localhost:5173/cuisine/desserts |

Le téléphone à table continue à utiliser le QR code de sa place. Pour tester sur plusieurs appareils, lancer le projet sur un seul ordinateur, connecter les appareils au même réseau et remplacer `localhost` par l'adresse réseau IPv4 affichée par Vite. Le proxy Socket.IO existant reste inchangé. L'ancienne adresse `/reception` redirige vers le serveur 1 ; le composant historique `Reception.jsx` est conservé dans le code, mais n'est plus un écran du scénario principal.

## Scénario de démonstration

1. Sur `/app`, créer un compte avec nom, e-mail et téléphone. Les autres personnes n'ont pas besoin de compte : invitation/QR/session temporaire existants.
2. Réserver un créneau disponible. La confirmation et l'attribution sont automatiques. Les deux serveurs voient les réservations ; seul le responsable de la zone reçoit la nouvelle réservation comme notification de service.
3. Le jour J, le client peut signaler son arrivée depuis « Mes réservations ». Les deux serveurs voient la tâche. Le premier qui clique « Prendre en charge » devient responsable de l'accueil ; l'autre ne peut pas réclamer la même tâche. Le premier peut la relâcher. Cliquer ensuite « Confirmer l'installation » après avoir installé le groupe.
4. Alternative : dans Réception, « Client sans réservation » : renseigner une personne de contact et la taille du groupe, puis confirmer et installer. La table est attribuée immédiatement et son numéro est affiché. La zone détermine le serveur de service, indépendamment de celui qui a accueilli.
5. Ouvrir la table attribuée (`/table/N`). Ajouter des plats de catégories différentes, valider la commande et l'envoyer en cuisine. Les postes de cuisine existants reçoivent leurs catégories. Le serveur concerné voit les étapes Envoyé, Préparation, Prêt.
6. Dès que tous les plats envoyés d'une catégorie sont prêts, confirmer leur service depuis le tableau de bord. Les plats passent à `servi` et disparaissent du poste de cuisine. Les catégories peuvent être préparées en parallèle ; la priorité de service n'est pas imposée par le système.
7. Tester également « Appeler le serveur » sur la table, puis « Assistance effectuée » sur l'écran de service.
8. Après le départ des clients, cliquer « Libérer la table ». Impossible tant que des plats ne sont pas servis. Pour un groupe sur deux tables, les deux sont libérées ensemble. Les deux serveurs et les tables reçoivent le nouvel état ; la réservation passe à Terminée.
9. Réception affiche les statistiques et les réservations par date ; Clients affiche coordonnées et historique. Les états des tâches actives se resynchronisent après reconnexion ; les notifications récentes sont locales à la page.

## Règles d'attribution

- 20 tables, 4 places par table ; maximum 8 personnes (deux tables couplées), règles héritées.
- Ordre de recherche par défaut sans préférence : 1, 11, 2, 12, 3, 13… 10, 20. Une table occupée ou déjà réservée est ignorée. Si deux tables sont nécessaires, elles appartiennent au même serveur.
- Les préférences Intérieur/Extérieur existantes restent disponibles et peuvent modifier cet ordre. Les zones de service A/B sont indépendantes de ces préférences.
- Les créneaux se chevauchent sur la durée existante de 90 minutes. Une table actuellement ouverte est également exclue des créneaux imminents. Le walk-in vérifie les occupations et les réservations en cours ou proches. Contrôle final au moment de la création côté serveur.
- Les événements de service vérifient la zone du serveur. L'accueil est partagé. Le serveur Node.js central traite les mutations synchroniquement, ce qui empêche deux allocations concurrentes de la même table.
- La liste d'attente et les anciens événements d'alternative restent dans le code pour compatibilité, mais les réservations normales sont automatiquement confirmées.

## Communication Socket.IO

| Événement | Action |
|---|---|
| `join` | Connexion au rôle, serveur 1 ou 2 via `deviceId` |
| `resa:create` | Confirmation et attribution automatiques |
| `resa:arrival` | Arrivée signalée par le client |
| `resa:claim` / `resa:unclaim` | Prendre en charge / relâcher un accueil partagé |
| `resa:seat` | Installation du groupe |
| `resa:walk-in` | Création et installation d'un groupe sans réservation |
| `waiter:reservations` | Planning partagé |
| `waiter:contacts` | Carnet de contacts partagé, réservé aux interfaces serveur |
| `all:state` / `table:state` | Synchronisation des états existants |
| `dish:ready` | Notification ciblée vers `serveur:1` ou `serveur:2` |
| `course:served` | Service de tous les plats prêts d'une catégorie |
| `assist:request` / `assist:resolve` | Appel et traitement de l'assistance |
| `table:release` | Libération et mise à jour des disponibilités |

## Données et limites du prototype

Les comptes et l'historique de contacts réels sont enregistrés dans `data/contacts.json`, ignoré par Git. Ce fichier n'enregistre pas les régimes ou allergies. Les réservations actives, commandes, tables et liste d'attente restent en mémoire, comme dans la version initiale ; elles sont perdues au redémarrage du serveur, contrairement au carnet de contacts. Les réservations fictives de démonstration d'origine sont conservées et adaptées à l'attribution automatique ; elles peuvent occuper certains créneaux.

Les rôles et comptes sont déclaratifs, liés au navigateur, sans authentification réelle ; utiliser des données fictives, ne pas exposer le prototype sur Internet. Les notifications ne sont pas des SMS ou e-mails. Le serveur ne mesure pas physiquement la disponibilité d'un employé : celui qui est libre prend la tâche. Le bouton de libération confirme le départ, sans ajouter d'exigence de paiement (la logique de paiement existante est conservée).

## Vérification

```bash
node --test tests/*.test.js
npm run build
node tests/socket-flow.mjs
```

Les tests métier et contacts fonctionnent sans dépendances ; le test Socket.IO nécessite `npm ci`, utilise un serveur séparé (port 31091), et vérifie le parcours distribué. Les scripts historiques de simulation restent disponibles : `npm run simuler -- ouvrir 1`, `pret`, `liberer 1`, etc.
